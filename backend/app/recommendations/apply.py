"""Deterministic recommendation apply engine and version materialization."""

from __future__ import annotations

import logging
import tempfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import polars as pl
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models.dataset import Dataset, DatasetColumn, DatasetVersion
from app.db.models.validation import Validation
from app.db.repositories.recommendations import RecommendationRepository
from app.ingestion.readers.registry import MetadataReaderRegistry
from app.ingestion.types import DatasetFormat, DatasetVersionStatus, StagedUpload
from app.recommendations.exceptions import (
    InvalidRecommendationStateError,
    RecommendationNotFoundError,
    RecommendationNotValidatedError,
)
from app.recommendations.types import OperationKind
from app.services.exceptions import DatasetNotFoundError
from app.storage.files import FileStorage

logger = logging.getLogger(__name__)

_SENTINEL_STRINGS: tuple[str, ...] = ("", "n/a", "na", "null", "none", "undefined", "-")


@dataclass(frozen=True, slots=True)
class ApplyOutcome:
    """Result of applying a validated recommendation to create a new version."""

    recommendation_id: UUID
    validation_id: UUID
    dataset_id: UUID
    previous_version_id: UUID
    operation_kind: str
    version: DatasetVersion


def apply_operation_to_frame(
    frame: pl.DataFrame,
    *,
    operation_kind: OperationKind,
    params: dict[str, Any],
    affected_columns: tuple[str, ...],
) -> pl.DataFrame:
    """Apply one constrained recommendation operation deterministically to a DataFrame."""

    col = str(params.get("column") or (affected_columns[0] if affected_columns else ""))

    if operation_kind is OperationKind.REVIEW:
        raise InvalidRecommendationStateError("review_not_applicable")

    if operation_kind is OperationKind.DROP_DUPLICATES:
        return frame.unique(maintain_order=True)

    if not col or col not in frame.columns:
        raise InvalidRecommendationStateError("column_not_found")

    if operation_kind is OperationKind.DROP_COLUMN:
        if len(frame.columns) <= 1:
            raise InvalidRecommendationStateError("cannot_drop_last_column")
        return frame.drop(col)

    if operation_kind is OperationKind.IMPUTE_MISSING:
        series = frame[col]
        strategy = str(params.get("strategy", "mode")).lower()
        fill_value: Any = None
        if strategy == "mean" and series.dtype.is_numeric():
            fill_value = series.mean()
        elif strategy == "median" and series.dtype.is_numeric():
            fill_value = series.median()
        else:
            non_null = series.drop_nulls()
            if not non_null.is_empty():
                fill_value = non_null.mode().sort().item(0)
        if fill_value is None:
            return frame
        return frame.with_columns(pl.col(col).fill_null(pl.lit(fill_value)).alias(col))

    if operation_kind is OperationKind.CAP_OUTLIERS:
        if not frame[col].dtype.is_numeric():
            raise InvalidRecommendationStateError("column_not_numeric")
        threshold = float(params.get("threshold", 0.0))
        return frame.with_columns(
            pl.when(pl.col(col) > threshold)
            .then(pl.lit(threshold))
            .otherwise(pl.col(col))
            .alias(col)
        )

    if operation_kind is OperationKind.CAST_TYPE:
        # Normalize known placeholder sentinels to NULL while preserving valid values.
        as_str = pl.col(col).cast(pl.String, strict=False)
        return frame.with_columns(
            pl.when(as_str.str.strip_chars().str.to_lowercase().is_in(_SENTINEL_STRINGS))
            .then(pl.lit(None))
            .otherwise(pl.col(col))
            .alias(col)
        )

    if operation_kind is OperationKind.GROUP_RARE_CATEGORICAL:
        min_count = max(1, int(params.get("min_count", 5)))
        counts = frame[col].drop_nulls().value_counts()
        rare_values = counts.filter(pl.col("count") < min_count)[col].cast(pl.String).to_list()
        if not rare_values:
            return frame
        as_str = pl.col(col).cast(pl.String, strict=False)
        return frame.with_columns(
            pl.when(as_str.is_in(rare_values))
            .then(pl.lit("Other"))
            .otherwise(as_str)
            .alias(col)
        )

    raise InvalidRecommendationStateError("unsupported_operation")


class RecommendationApplyService:
    """Validate approval preconditions, materialize a new immutable DatasetVersion."""

    def __init__(
        self,
        *,
        session: Session,
        recommendation_repository: RecommendationRepository,
        storage: FileStorage,
        readers: MetadataReaderRegistry,
        settings: Settings,
    ) -> None:
        self.session = session
        self.recommendation_repository = recommendation_repository
        self.storage = storage
        self.readers = readers
        self.settings = settings

    def apply(
        self,
        *,
        dataset_id: UUID,
        recommendation_id: UUID,
        expected_version_id: UUID | None = None,
    ) -> ApplyOutcome:
        dataset = self.session.get(Dataset, dataset_id)
        if dataset is None:
            raise DatasetNotFoundError(dataset_id)

        recommendation = self.recommendation_repository.get(recommendation_id)
        if recommendation is None or recommendation.dataset_id != dataset_id:
            raise RecommendationNotFoundError(recommendation_id)

        if recommendation.operation_kind is None:
            raise InvalidRecommendationStateError("missing_operation")
        try:
            op_kind = OperationKind(
                recommendation.operation_kind.value
                if hasattr(recommendation.operation_kind, "value")
                else str(recommendation.operation_kind)
            )
        except ValueError as exc:
            raise InvalidRecommendationStateError("unknown_operation_kind") from exc
        if op_kind is OperationKind.REVIEW:
            raise InvalidRecommendationStateError("review_not_applicable")

        latest_version = self._latest_version(dataset_id)
        if latest_version is None:
            raise InvalidRecommendationStateError("missing_dataset_version")
        if expected_version_id is not None and latest_version.id != expected_version_id:
            raise RecommendationNotValidatedError("version_conflict")

        validation = self._latest_passing_validation(
            recommendation_id=recommendation.id,
            version_id=latest_version.id,
        )
        if validation is None:
            raise RecommendationNotValidatedError("validation_required_for_latest_version")

        source_path = self._resolve_source_path(latest_version.storage_key)
        fmt = DatasetFormat(latest_version.format)
        frame = self._read_full_frame(source_path, fmt)
        transformed = apply_operation_to_frame(
            frame,
            operation_kind=op_kind,
            params=dict(recommendation.operation_params or {}),
            affected_columns=tuple(recommendation.affected_columns or ()),
        )

        new_version_id = uuid4()
        new_version_number = latest_version.version_number + 1
        storage_key = (
            f"datasets/{dataset_id}/versions/{new_version_id}/original.{fmt.value}"
        )

        staged: StagedUpload | None = None
        promoted = False
        try:
            staged = self._stage_transformed_frame(
                transformed,
                fmt=fmt,
                original_filename=latest_version.original_filename,
                media_type=latest_version.media_type,
            )
            metadata = self.readers.read(fmt, staged.path)
            self.storage.promote(staged, storage_key)
            promoted = True

            new_version = DatasetVersion(
                id=new_version_id,
                dataset_id=dataset_id,
                version_number=new_version_number,
                format=fmt,
                status=DatasetVersionStatus.STORED,
                original_filename=latest_version.original_filename,
                media_type=latest_version.media_type,
                storage_key=storage_key,
                content_sha256=staged.content_sha256,
                size_bytes=staged.size_bytes,
                row_count=metadata.row_count,
                column_count=metadata.column_count,
            )
            new_version.columns.extend(
                DatasetColumn(
                    dataset_version_id=new_version_id,
                    name=col.name,
                    ordinal_position=col.ordinal_position,
                    physical_type=col.physical_type,
                    logical_type=col.logical_type,
                    nullable=col.nullable,
                )
                for col in metadata.columns
            )
            dataset.updated_at = datetime.now(UTC)
            self.session.add(new_version)
            self.session.commit()
            self.session.refresh(new_version)
        except Exception:
            self.session.rollback()
            if promoted:
                self._delete_after_failure(storage_key)
            elif staged is not None:
                self.storage.discard_stage(staged)
            raise

        logger.info(
            "recommendation_applied",
            extra={
                "dataset_id": str(dataset_id),
                "recommendation_id": str(recommendation.id),
                "validation_id": str(validation.id),
                "previous_version_id": str(latest_version.id),
                "new_version_id": str(new_version.id),
                "version_number": new_version.version_number,
                "operation_kind": op_kind.value,
            },
        )
        return ApplyOutcome(
            recommendation_id=recommendation.id,
            validation_id=validation.id,
            dataset_id=dataset_id,
            previous_version_id=latest_version.id,
            operation_kind=op_kind.value,
            version=new_version,
        )

    def _latest_version(self, dataset_id: UUID) -> DatasetVersion | None:
        return self.session.scalar(
            select(DatasetVersion)
            .where(DatasetVersion.dataset_id == dataset_id)
            .order_by(DatasetVersion.version_number.desc())
            .limit(1)
        )

    def _latest_passing_validation(
        self,
        *,
        recommendation_id: UUID,
        version_id: UUID,
    ) -> Validation | None:
        row = self.session.scalar(
            select(Validation)
            .where(
                Validation.recommendation_id == recommendation_id,
                Validation.dataset_version_id == version_id,
            )
            .order_by(Validation.created_at.desc(), Validation.id.desc())
            .limit(1)
        )
        if row is None:
            return None
        status_val = row.status if isinstance(row.status, str) else row.status.value
        if status_val not in {"valid", "warning"}:
            return None
        return row

    def _resolve_source_path(self, storage_key: str) -> Path:
        try:
            path = self.storage.path_for(storage_key)
        except ValueError as exc:
            raise InvalidRecommendationStateError("invalid_storage_key") from exc
        if not path.is_file():
            raise InvalidRecommendationStateError("source_file_missing")
        return path

    def _read_full_frame(self, path: Path, fmt: DatasetFormat) -> pl.DataFrame:
        try:
            if fmt is DatasetFormat.CSV:
                return pl.read_csv(
                    path,
                    infer_schema_length=self.settings.csv_infer_schema_length,
                    try_parse_dates=True,
                )
            if fmt is DatasetFormat.PARQUET:
                return pl.read_parquet(path)
        except (OSError, UnicodeError, pl.exceptions.PolarsError, ValueError) as exc:
            raise InvalidRecommendationStateError("source_unreadable") from exc
        raise InvalidRecommendationStateError("unsupported_format")

    def _stage_transformed_frame(
        self,
        frame: pl.DataFrame,
        *,
        fmt: DatasetFormat,
        original_filename: str,
        media_type: str | None,
    ) -> StagedUpload:
        suffix = f".{fmt.value}"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp_path = Path(tmp.name)
        try:
            if fmt is DatasetFormat.CSV:
                frame.write_csv(tmp_path)
            else:
                frame.write_parquet(tmp_path)
            with tmp_path.open("rb") as stream:
                return self.storage.stage(
                    stream,
                    original_filename=original_filename,
                    media_type=media_type,
                    max_size_bytes=self.settings.max_upload_size_bytes,
                    chunk_size_bytes=self.settings.upload_chunk_size_bytes,
                )
        finally:
            tmp_path.unlink(missing_ok=True)

    def _delete_after_failure(self, storage_key: str) -> None:
        try:
            self.storage.delete(storage_key)
        except OSError:
            logger.exception(
                "apply_compensation_failed",
                extra={"error_code": "storage_cleanup_failed"},
            )


__all__ = [
    "ApplyOutcome",
    "RecommendationApplyService",
    "apply_operation_to_frame",
]

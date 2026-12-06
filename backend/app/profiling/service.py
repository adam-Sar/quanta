"""Profiling orchestration over a stored dataset version."""

from __future__ import annotations

import logging
import time
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models.dataset import DatasetVersion
from app.db.models.profile import ColumnProfile, DatasetProfile
from app.db.repositories.profiles import ProfileRepository
from app.ingestion.types import DatasetFormat
from app.profiling.exceptions import (
    DatasetNotProfileableError,
    InvalidProfileStateError,
    ProfileStorageError,
)
from app.profiling.metrics import DatasetProfiler, to_column_metrics_dicts
from app.profiling.types import (
    ColumnSamplingFlag,
    DatasetVersionProfile,
    PersistedColumnProfile,
)
from app.services.exceptions import DatasetNotFoundError
from app.storage.files import FileStorage

logger = logging.getLogger(__name__)


class ProfilingService:
    """Compute a profile over a stored dataset version and persist it.

    The service reads the original file via the local file storage, runs
    the deterministic ``DatasetProfiler`` over a bounded Polars frame, and
    commits a new ``DatasetProfile`` row plus ``ColumnProfile`` rows. A
    database failure rolls back the row insert; the original file is never
    mutated by profiling, so no storage compensation is needed.
    """

    def __init__(
        self,
        *,
        session: Session,
        repository: ProfileRepository,
        storage: FileStorage,
        profiler: DatasetProfiler,
        settings: Settings,
    ) -> None:
        self.session = session
        self.repository = repository
        self.storage = storage
        self.profiler = profiler
        self.settings = settings

    def profile_latest_version(self, dataset_id: UUID) -> DatasetProfile:
        """Compute a fresh profile for the most recent dataset version."""

        if not self._dataset_exists(dataset_id):
            raise DatasetNotFoundError(dataset_id)
        version = self._resolve_latest_version(dataset_id)
        if version is None:
            raise DatasetNotProfileableError()
        return self.profile_dataset(dataset_id, version)

    def profile_dataset(
        self,
        dataset_id: UUID,
        dataset_version: DatasetVersion,
    ) -> DatasetProfile:
        path = self._resolve_storage_path(dataset_version)
        # Surface the input file size so a slow Docker volume mount is
        # obvious in the api container stdout (this is the usual
        # culprit when "profiling takes forever" on Windows / WSL2).
        try:
            file_bytes = path.stat().st_size
        except OSError:
            file_bytes = -1
        logger.info(
            "profile_run_started",
            extra={
                "dataset_id": str(dataset_version.dataset_id),
                "dataset_version_id": str(dataset_version.id),
                "format": dataset_version.format,
                "file_bytes": file_bytes,
                "sample_size": self.settings.profile_default_sample_rows,
            },
        )
        started = time.perf_counter()
        try:
            result = self.profiler.profile(
                DatasetFormat(dataset_version.format),
                path,
                dataset_id=dataset_version.dataset_id,
                dataset_version_id=dataset_version.id,
            )
        except FileNotFoundError as exc:
            logger.warning(
                "profile_original_missing",
                extra={
                    "error_code": "profile_original_missing",
                    "dataset_version_id": str(dataset_version.id),
                },
            )
            raise ProfileStorageError from exc
        except OSError as exc:
            logger.exception(
                "profile_storage_error",
                extra={
                    "error_code": "profile_storage_error",
                    "dataset_version_id": str(dataset_version.id),
                },
            )
            raise ProfileStorageError from exc

        profile_id = uuid4()
        duration_ms = int((time.perf_counter() - started) * 1000)
        now = datetime.now(UTC)
        try:
            profile = DatasetProfile(
                id=profile_id,
                dataset_id=dataset_version.dataset_id,
                dataset_version_id=dataset_version.id,
                sample_size=result.sample_size,
                sampled=ColumnSamplingFlag(result.sampled.value),
                started_at=now,
                completed_at=now,
                duration_ms=duration_ms,
                created_at=now,
            )
            column_payloads = to_column_metrics_dicts(result.columns)
            for payload in column_payloads:
                profile.columns.append(
                    ColumnProfile(
                        dataset_profile_id=profile_id,
                        name=payload["name"],
                        ordinal_position=payload["ordinal_position"],
                        metrics=payload["metrics"],
                    )
                )
            self.repository.add(profile)
            self.session.commit()
        except Exception:
            self.session.rollback()
            raise

        # Mirror the *_run_completed pattern used by scoring,
        # detection, and recommendations so operators have a single
        # tail command to confirm a profile run actually finished.
        logger.info(
            "profile_run_completed",
            extra={
                "dataset_id": str(dataset_version.dataset_id),
                "dataset_version_id": str(dataset_version.id),
                "profile_id": str(profile_id),
                "duration_ms": duration_ms,
                "sample_size": result.sample_size,
                "sampled": result.sampled.value,
                "column_count": len(result.columns),
            },
        )

        return profile

    def get_latest(self, dataset_id: UUID) -> DatasetProfile | None:
        if not self._dataset_exists(dataset_id):
            return None
        version = self._resolve_latest_version(dataset_id)
        if version is None:
            return None
        return self.repository.get_latest_for_version(version.id)

    def get_for_version(
        self,
        dataset_id: UUID,
        version_id: UUID,
    ) -> DatasetProfile | None:
        self._ensure_version(dataset_id, version_id)
        return self.repository.get_latest_for_version(version_id)

    def list_for_dataset(
        self,
        dataset_id: UUID,
        *,
        offset: int,
        limit: int,
    ) -> tuple[list[DatasetProfile], int]:
        if not self._dataset_exists(dataset_id):
            raise DatasetNotFoundError(dataset_id)
        items, total = self.repository.list_for_dataset(dataset_id, offset=offset, limit=limit)
        return list(items), total

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _resolve_storage_path(self, version: DatasetVersion) -> Path:
        key = version.storage_key
        try:
            return self.storage.path_for(key)
        except ValueError as exc:
            raise InvalidProfileStateError("invalid_storage_key") from exc

    def _dataset_exists(self, dataset_id: UUID) -> bool:
        statement = (
            select(DatasetVersion.id).where(DatasetVersion.dataset_id == dataset_id).limit(1)
        )
        return self.session.scalar(statement) is not None

    def _resolve_latest_version(self, dataset_id: UUID) -> DatasetVersion | None:
        statement = (
            select(DatasetVersion)
            .where(DatasetVersion.dataset_id == dataset_id)
            .order_by(DatasetVersion.version_number.desc())
            .limit(1)
        )
        return self.session.scalar(statement)

    def _ensure_version(self, dataset_id: UUID, version_id: UUID) -> DatasetVersion:
        version = self.session.scalar(
            select(DatasetVersion).where(
                DatasetVersion.id == version_id,
                DatasetVersion.dataset_id == dataset_id,
            )
        )
        if version is None:
            raise DatasetNotProfileableError()
        return version


def to_api_profile(profile: DatasetProfile) -> DatasetVersionProfile:
    """Map a persisted profile (with eager-loaded columns) to a domain object."""

    columns = tuple(
        PersistedColumnProfile(
            name=column.name,
            ordinal_position=column.ordinal_position,
            metrics=column.metrics,
        )
        for column in profile.columns
    )
    exact_duplicates: int | None = None
    for column in columns:
        raw_dup = (column.metrics or {}).get("exact_row_duplicates")
        if raw_dup is not None:
            exact_duplicates = int(raw_dup)
            break
    return DatasetVersionProfile(
        profile_id=profile.id,
        dataset_id=profile.dataset_id,
        dataset_version_id=profile.dataset_version_id,
        sample_size=profile.sample_size,
        sampled=ColumnSamplingFlag(profile.sampled.value),
        started_at=profile.started_at.isoformat() if profile.started_at else "",
        completed_at=profile.completed_at.isoformat() if profile.completed_at else "",
        duration_ms=profile.duration_ms,
        columns=columns,
        exact_duplicate_count=exact_duplicates,
    )

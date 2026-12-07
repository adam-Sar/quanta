"""Metadata-only Parquet inspection through Polars schema and row-count pushdown."""

from pathlib import Path

import polars as pl

from app.ingestion.exceptions import InvalidDatasetFileError
from app.ingestion.readers.csv import columns_from_polars_schema
from app.ingestion.types import DatasetMetadata
from app.ingestion.validators.files import validate_column_names


class ParquetMetadataReader:
    """Read row count and schema from Parquet metadata without materializing row groups."""

    def read_metadata(self, path: Path) -> DatasetMetadata:
        try:
            schema = pl.read_parquet_schema(path)
            row_count_frame = pl.scan_parquet(path).select(pl.len().alias("row_count")).collect()
            row_count = int(row_count_frame.item(0, "row_count"))
        except (OSError, pl.exceptions.PolarsError, ValueError) as exc:
            raise InvalidDatasetFileError("parquet_metadata_failed") from exc

        validate_column_names(list(schema.keys()))
        columns = columns_from_polars_schema(schema)
        if not columns:
            raise InvalidDatasetFileError("missing_columns")
        return DatasetMetadata(row_count=row_count, columns=columns)

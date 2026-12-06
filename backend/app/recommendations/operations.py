"""Typed 10-operation constrained Polars catalog and declarative filter AST."""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta
from typing import Any, Literal

import polars as pl
from pydantic import BaseModel, Field, ValidationError

from app.recommendations.exceptions import InvalidRecommendationStateError
from app.recommendations.types import OperationKind

FilterOp = Literal[
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "in",
    "is_null",
    "is_not_null",
    "contains",
    "regex_match",
    "regex_not_match",
]


class ColumnFilter(BaseModel):
    """Declarative single-column predicate compiled safely to a Polars expression."""

    column: str = Field(min_length=1, max_length=255)
    op: FilterOp
    value: Any = None


class CrossColumnCheck(BaseModel):
    """Declarative two-column comparison compiled safely to a Polars expression."""

    left_column: str = Field(min_length=1, max_length=255)
    op: Literal["eq", "neq", "gt", "gte", "lt", "lte"]
    right_column: str = Field(min_length=1, max_length=255)


class DropDuplicatesParams(BaseModel):
    subset_columns: list[str] | None = None
    keep: Literal["first", "last"] = "first"
    scope: str = "exact_rows"


class DropColumnParams(BaseModel):
    column: str = Field(min_length=1)
    strategy: str = "drop"


class ImputeMissingParams(BaseModel):
    column: str = Field(min_length=1)
    strategy: Literal["mean", "median", "mode", "constant"] = "mode"
    fill_value: Any = None


class CapOutliersParams(BaseModel):
    column: str = Field(min_length=1)
    lower: float | None = None
    upper: float | None = None
    threshold: float | None = None


class CastTypeParams(BaseModel):
    column: str = Field(min_length=1)
    target_type: Literal["integer", "float", "boolean", "date", "datetime", "string"] | None = None
    strict: bool = False
    reason: str | None = None


class GroupRareParams(BaseModel):
    column: str = Field(min_length=1)
    min_count: int = Field(default=5, ge=1, le=100_000)
    keep_values: list[str] | None = None
    bucket_label: str = Field(default="Other", min_length=1, max_length=64)


class ReplaceValuesParams(BaseModel):
    column: str = Field(min_length=1)
    mapping: dict[str, Any] = Field(min_length=1)
    case_sensitive: bool = True


class NormalizeTextParams(BaseModel):
    column: str = Field(min_length=1)
    trim: bool = True
    case: Literal["none", "lower", "upper", "title"] = "none"
    collapse_whitespace: bool = True


class FilterRowsParams(BaseModel):
    filters: list[ColumnFilter] = Field(min_length=1)
    action: Literal["keep", "remove"] = "remove"


class FillConditionalParams(BaseModel):
    column: str = Field(min_length=1)
    filters: list[ColumnFilter] = Field(min_length=1)
    new_value: Any = None


class ReviewParams(BaseModel):
    column: str | None = None
    reason: str = "manual_review"


_PARAM_SCHEMAS: dict[OperationKind, type[BaseModel]] = {
    OperationKind.DROP_DUPLICATES: DropDuplicatesParams,
    OperationKind.DROP_COLUMN: DropColumnParams,
    OperationKind.IMPUTE_MISSING: ImputeMissingParams,
    OperationKind.CAP_OUTLIERS: CapOutliersParams,
    OperationKind.CAST_TYPE: CastTypeParams,
    OperationKind.GROUP_RARE_CATEGORICAL: GroupRareParams,
    OperationKind.REPLACE_VALUES: ReplaceValuesParams,
    OperationKind.NORMALIZE_TEXT: NormalizeTextParams,
    OperationKind.FILTER_ROWS: FilterRowsParams,
    OperationKind.FILL_CONDITIONAL: FillConditionalParams,
    OperationKind.REVIEW: ReviewParams,
}


def validate_operation_params(kind: OperationKind, params: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize operation parameters against the operation's Pydantic schema."""

    schema = _PARAM_SCHEMAS.get(kind)
    if schema is None:
        raise InvalidRecommendationStateError("unsupported_operation")
    try:
        model = schema.model_validate(params)
    except ValidationError as exc:
        raise InvalidRecommendationStateError(
            f"invalid_operation_params: {exc.errors()[0]['msg']}"
        ) from exc
    return model.model_dump(exclude_none=True)


def validate_filter_columns(
    filters: Sequence[ColumnFilter], available: Sequence[str]
) -> str | None:
    """Return the first missing column referenced by ``filters``, or ``None``."""

    available_set = set(available)
    for f in filters:
        if f.column not in available_set:
            return f.column
    return None


def compile_polars_filter(filters: Sequence[ColumnFilter]) -> pl.Expr:
    """Compile a sequence of declarative ``ColumnFilter`` items into a logical AND ``pl.Expr``."""

    if not filters:
        raise InvalidRecommendationStateError("empty_filters")
    expr: pl.Expr | None = None
    for item in filters:
        col = pl.col(item.column)
        op = item.op
        if op == "is_null":
            clause = col.is_null()
        elif op == "is_not_null":
            clause = col.is_not_null()
        elif op == "eq":
            clause = col.eq(item.value)
        elif op == "neq":
            clause = col.ne(item.value)
        elif op == "gt":
            clause = col.gt(item.value)
        elif op == "gte":
            clause = col.ge(item.value)
        elif op == "lt":
            clause = col.lt(item.value)
        elif op == "lte":
            clause = col.le(item.value)
        elif op == "in":
            values = (
                list(item.value) if isinstance(item.value, (list, tuple, set)) else [item.value]
            )
            clause = col.is_in(values)
        elif op == "contains":
            clause = (
                col.cast(pl.String, strict=False)
                .str.contains(str(item.value or ""), literal=True)
                .fill_null(False)
            )
        elif op == "regex_match":
            clause = (
                col.cast(pl.String, strict=False)
                .str.contains(str(item.value or ""))
                .fill_null(False)
            )
        elif op == "regex_not_match":
            clause = (
                ~col.cast(pl.String, strict=False).str.contains(str(item.value or ""))
            ).fill_null(False)
        else:  # pragma: no cover - guarded by FilterOp Literal
            raise InvalidRecommendationStateError(f"unsupported_filter_op:{op}")
        expr = clause if expr is None else (expr & clause)
    assert expr is not None
    return expr


def compile_cross_column_check(check: CrossColumnCheck) -> pl.Expr:
    """Compile a two-column invariant comparison into a Polars expression."""

    left = pl.col(check.left_column)
    right = pl.col(check.right_column)
    if check.op == "eq":
        return left.eq(right)
    if check.op == "neq":
        return left.ne(right)
    if check.op == "gt":
        return left.gt(right)
    if check.op == "gte":
        return left.ge(right)
    if check.op == "lt":
        return left.lt(right)
    return left.le(right)


def json_safe_value(value: Any) -> Any:
    """Normalize Polars Python values for JSONB storage."""

    if value is None:
        return None
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, timedelta):
        return str(value)
    if isinstance(value, bytes):
        return f"<{len(value)} bytes>"
    if isinstance(value, list):
        return [json_safe_value(v) for v in value]
    if isinstance(value, dict):
        return {str(k): json_safe_value(v) for k, v in value.items()}
    return value


def compute_sample_diffs(
    before: pl.DataFrame,
    after: pl.DataFrame,
    *,
    focus_columns: Sequence[str] = (),
    max_diffs: int = 5,
) -> list[dict[str, Any]]:
    """Build up to ``max_diffs`` before/after row examples for preview inspection."""

    diffs: list[dict[str, Any]] = []
    if before.height == 0:
        return diffs

    before_cols = list(before.columns)
    after_cols = list(after.columns)

    # Column drop diff: show sample rows with the dropped column highlighted.
    if len(after_cols) < len(before_cols):
        dropped = [c for c in before_cols if c not in after_cols]
        cols_to_show = (list(focus_columns) or dropped)[:4]
        for idx, row in enumerate(before.head(max_diffs).to_dicts()):
            diffs.append(
                {
                    "row_index": idx + 1,
                    "before": {c: json_safe_value(row.get(c)) for c in cols_to_show},
                    "after": {c: "<column removed>" for c in dropped},
                }
            )
        return diffs

    # Row removal diff (drop_duplicates / filter_rows): find dropped rows via anti-join.
    if after.height < before.height:
        preview_cols = (list(focus_columns) or before_cols)[:5]
        try:
            removed = before.join(after, on=before_cols, how="anti")
            for idx, row in enumerate(removed.head(max_diffs).to_dicts()):
                diffs.append(
                    {
                        "row_index": idx + 1,
                        "before": {c: json_safe_value(row.get(c)) for c in preview_cols},
                        "after": None,
                    }
                )
            return diffs
        except pl.exceptions.PolarsError:
            return diffs

    # Cell-level modification diff across aligned row count.
    if after.height == before.height:
        compare_cols = [c for c in (list(focus_columns) or before_cols) if c in after_cols]
        b_rows = before.select(compare_cols).to_dicts()
        a_rows = after.select(compare_cols).to_dicts()
        for idx, (b_row, a_row) in enumerate(zip(b_rows, a_rows, strict=False)):
            changed_cols = [c for c in compare_cols if b_row.get(c) != a_row.get(c)]
            if not changed_cols:
                continue
            diffs.append(
                {
                    "row_index": idx + 1,
                    "before": {c: json_safe_value(b_row.get(c)) for c in changed_cols[:5]},
                    "after": {c: json_safe_value(a_row.get(c)) for c in changed_cols[:5]},
                }
            )
            if len(diffs) >= max_diffs:
                break
    return diffs

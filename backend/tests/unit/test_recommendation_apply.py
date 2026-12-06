"""Unit tests for deterministic recommendation apply transformations."""

from __future__ import annotations

import polars as pl
import pytest

from app.recommendations.apply import apply_operation_to_frame
from app.recommendations.exceptions import InvalidRecommendationStateError
from app.recommendations.types import OperationKind


def test_apply_drop_column_removes_target_column() -> None:
    frame = pl.DataFrame({"id": [1, 2], "email": [None, None], "name": ["a", "b"]})
    out = apply_operation_to_frame(
        frame,
        operation_kind=OperationKind.DROP_COLUMN,
        params={"column": "email"},
        affected_columns=("email",),
    )
    assert out.columns == ["id", "name"]
    assert out.height == 2


def test_apply_drop_column_rejects_last_column() -> None:
    frame = pl.DataFrame({"email": [None, "a@b.c"]})
    with pytest.raises(InvalidRecommendationStateError):
        apply_operation_to_frame(
            frame,
            operation_kind=OperationKind.DROP_COLUMN,
            params={"column": "email"},
            affected_columns=("email",),
        )


def test_apply_impute_missing_mean_and_mode() -> None:
    frame = pl.DataFrame({"score": [10.0, 20.0, None], "city": ["NY", "NY", None]})
    out_num = apply_operation_to_frame(
        frame,
        operation_kind=OperationKind.IMPUTE_MISSING,
        params={"column": "score", "strategy": "mean"},
        affected_columns=("score",),
    )
    assert out_num["score"].null_count() == 0
    assert out_num["score"].to_list() == [10.0, 20.0, 15.0]

    out_str = apply_operation_to_frame(
        out_num,
        operation_kind=OperationKind.IMPUTE_MISSING,
        params={"column": "city", "strategy": "mode"},
        affected_columns=("city",),
    )
    assert out_str["city"].to_list() == ["NY", "NY", "NY"]


def test_apply_drop_duplicates_and_cap_outliers() -> None:
    frame = pl.DataFrame({"id": [1, 1, 2], "amount": [5.0, 5.0, 999.0]})
    deduped = apply_operation_to_frame(
        frame,
        operation_kind=OperationKind.DROP_DUPLICATES,
        params={"scope": "exact_rows"},
        affected_columns=("<dataset>",),
    )
    assert deduped.height == 2

    capped = apply_operation_to_frame(
        deduped,
        operation_kind=OperationKind.CAP_OUTLIERS,
        params={"column": "amount", "threshold": 100.0},
        affected_columns=("amount",),
    )
    assert capped["amount"].to_list() == [5.0, 100.0]


def test_apply_cast_type_and_group_rare_categorical() -> None:
    frame = pl.DataFrame({"status": ["ok", "N/A", "ok", "rare_one"]})
    cleaned = apply_operation_to_frame(
        frame,
        operation_kind=OperationKind.CAST_TYPE,
        params={"column": "status"},
        affected_columns=("status",),
    )
    assert cleaned["status"].to_list() == ["ok", None, "ok", "rare_one"]

    grouped = apply_operation_to_frame(
        cleaned,
        operation_kind=OperationKind.GROUP_RARE_CATEGORICAL,
        params={"column": "status", "min_count": 2},
        affected_columns=("status",),
    )
    assert grouped["status"].to_list() == ["ok", None, "ok", "Other"]


def test_apply_review_is_rejected() -> None:
    frame = pl.DataFrame({"id": [1, 2]})
    with pytest.raises(InvalidRecommendationStateError):
        apply_operation_to_frame(
            frame,
            operation_kind=OperationKind.REVIEW,
            params={},
            affected_columns=("id",),
        )

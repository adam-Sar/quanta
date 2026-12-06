"""Schemas shared across API domains."""

from typing import Any

from pydantic import BaseModel, ConfigDict


class ApiModel(BaseModel):
    """Base model for API contracts; unknown response fields are programming errors."""

    model_config = ConfigDict(extra="forbid")


class ErrorDetail(ApiModel):
    code: str
    message: str
    details: dict[str, Any] | list[dict[str, Any]] | None = None
    request_id: str


class ErrorResponse(ApiModel):
    error: ErrorDetail

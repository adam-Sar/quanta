"""API schemas for interactive LangGraph AI agent threads and turns."""

from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.common import ApiModel


class AgentToolEvent(ApiModel):
    name: str
    summary: str


class PendingApplyAction(ApiModel):
    recommendation_id: UUID
    validation_id: UUID | None = None
    expected_version_id: UUID
    title: str
    operation_kind: str
    summary: str
    affected_rows: int | None = None


class AgentMessageResponse(ApiModel):
    message_id: UUID
    thread_id: UUID
    role: Literal["user", "assistant"]
    content: str
    tool_events: list[AgentToolEvent] = Field(default_factory=list)
    proposed_recommendation_ids: list[UUID] = Field(default_factory=list)
    pending_action: PendingApplyAction | None = None
    created_at: str


class AgentThreadResponse(ApiModel):
    thread_id: UUID
    dataset_id: UUID | None = None
    dataset_version_id: UUID | None = None
    focus_recommendation_id: UUID | None = None
    title: str
    provider_name: str
    model_name: str
    created_at: str
    updated_at: str
    messages: list[AgentMessageResponse] = Field(default_factory=list)


class AgentThreadSummaryResponse(ApiModel):
    thread_id: UUID
    dataset_id: UUID | None = None
    dataset_version_id: UUID | None = None
    focus_recommendation_id: UUID | None = None
    title: str
    provider_name: str
    model_name: str
    created_at: str
    updated_at: str


class CreateAgentThreadRequest(ApiModel):
    dataset_id: UUID | None = None
    dataset_version_id: UUID | None = None
    focus_recommendation_id: UUID | None = None
    title: str | None = Field(default=None, max_length=255)


class SendAgentMessageRequest(ApiModel):
    content: str = Field(min_length=1, max_length=8000)
    dataset_id: UUID | None = None
    dataset_version_id: UUID | None = None
    focus_recommendation_id: UUID | None = None


class AgentTurnResponse(ApiModel):
    thread: AgentThreadResponse
    user_message: AgentMessageResponse
    assistant_message: AgentMessageResponse
    updated_recommendations: list[dict[str, Any]] = Field(default_factory=list)

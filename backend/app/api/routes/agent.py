"""HTTP routes for LangGraph AI chat threads and agentic turns."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.agent.service import AgentService
from app.api.dependencies import get_current_user
from app.api.routes.recommendations import _to_response as _rec_to_response
from app.db.models.agent_thread import AgentMessage, AgentThread
from app.db.models.user import User
from app.schemas.agent import (
    AgentMessageResponse,
    AgentThreadResponse,
    AgentThreadSummaryResponse,
    AgentToolEvent,
    AgentTurnResponse,
    CreateAgentThreadRequest,
    PendingApplyAction,
    SendAgentMessageRequest,
)
from app.schemas.common import ErrorResponse

router = APIRouter(prefix="/agent", tags=["agent"])


def _isoformat(value: datetime | object) -> str:
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def _to_message_response(row: AgentMessage) -> AgentMessageResponse:
    return AgentMessageResponse(
        message_id=row.id,
        thread_id=row.thread_id,
        role=row.role,  # type: ignore[arg-type]
        content=row.content,
        tool_events=[
            AgentToolEvent(
                name=str(item.get("name", "")),
                summary=str(item.get("summary", "")),
            )
            for item in (row.tool_events or [])
        ],
        proposed_recommendation_ids=[UUID(val) for val in (row.proposed_recommendation_ids or [])],
        pending_action=(
            PendingApplyAction.model_validate(row.pending_action) if row.pending_action else None
        ),
        created_at=_isoformat(row.created_at),
    )


def _to_thread_response(row: AgentThread) -> AgentThreadResponse:
    return AgentThreadResponse(
        thread_id=row.id,
        dataset_id=row.dataset_id,
        dataset_version_id=row.dataset_version_id,
        focus_recommendation_id=row.focus_recommendation_id,
        title=row.title,
        provider_name=row.provider_name,
        model_name=row.model_name,
        created_at=_isoformat(row.created_at),
        updated_at=_isoformat(row.updated_at),
        messages=[_to_message_response(msg) for msg in (row.messages or [])],
    )


def _to_thread_summary(row: AgentThread) -> AgentThreadSummaryResponse:
    return AgentThreadSummaryResponse(
        thread_id=row.id,
        dataset_id=row.dataset_id,
        dataset_version_id=row.dataset_version_id,
        focus_recommendation_id=row.focus_recommendation_id,
        title=row.title,
        provider_name=row.provider_name,
        model_name=row.model_name,
        created_at=_isoformat(row.created_at),
        updated_at=_isoformat(row.updated_at),
    )


def _get_agent_service(
    service: Annotated[
        AgentService,
        Depends(
            __import__("app.api.dependencies", fromlist=["get_agent_service"]).get_agent_service
        ),
    ],
) -> AgentService:
    return service


@router.post(
    "/threads",
    response_model=AgentThreadResponse,
    status_code=status.HTTP_201_CREATED,
    responses={404: {"model": ErrorResponse}},
    summary="Create a new AI agent conversation thread",
    operation_id="create_agent_thread",
)
def create_agent_thread(
    payload: CreateAgentThreadRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AgentService, Depends(_get_agent_service)],
) -> AgentThreadResponse:
    row = service.create_thread(
        owner_id=current_user.id,
        dataset_id=payload.dataset_id,
        dataset_version_id=payload.dataset_version_id,
        focus_recommendation_id=payload.focus_recommendation_id,
        title=payload.title,
    )
    return _to_thread_response(row)


@router.get(
    "/threads",
    response_model=list[AgentThreadSummaryResponse],
    summary="List agent conversation threads",
    operation_id="list_agent_threads",
)
def list_agent_threads(
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AgentService, Depends(_get_agent_service)],
    dataset_id: Annotated[UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[AgentThreadSummaryResponse]:
    rows = service.list_threads(owner_id=current_user.id, dataset_id=dataset_id, limit=limit)
    return [_to_thread_summary(r) for r in rows]


@router.get(
    "/threads/{thread_id}",
    response_model=AgentThreadResponse,
    responses={404: {"model": ErrorResponse}},
    summary="Get a conversation thread and its message history",
    operation_id="get_agent_thread",
)
def get_agent_thread(
    thread_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AgentService, Depends(_get_agent_service)],
) -> AgentThreadResponse:
    return _to_thread_response(service.get_thread(thread_id, owner_id=current_user.id))


@router.post(
    "/threads/{thread_id}/messages",
    response_model=AgentTurnResponse,
    responses={404: {"model": ErrorResponse}},
    summary="Send a message to the LangGraph Gemini agent",
    operation_id="send_agent_message",
)
def send_agent_message(
    thread_id: UUID,
    payload: SendAgentMessageRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AgentService, Depends(_get_agent_service)],
) -> AgentTurnResponse:
    thread, user_msg, assistant_msg, updated_recs = service.send_message(
        thread_id,
        owner_id=current_user.id,
        content=payload.content,
        dataset_id=payload.dataset_id,
        dataset_version_id=payload.dataset_version_id,
        focus_recommendation_id=payload.focus_recommendation_id,
    )
    return AgentTurnResponse(
        thread=_to_thread_response(thread),
        user_message=_to_message_response(user_msg),
        assistant_message=_to_message_response(assistant_msg),
        updated_recommendations=[
            _rec_to_response(rec).model_dump(mode="json") for rec in updated_recs
        ],
    )

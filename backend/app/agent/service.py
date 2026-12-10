"""Orchestration service for persistent LangGraph agent threads and audit runs."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from uuid import UUID

from langchain_core.language_models.chat_models import BaseChatModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.agent.graph import build_gemini_chat_model, run_agent_chat_turn
from app.agent.tools import (
    AgentRunAccumulator,
    build_agent_context_summary,
    build_agent_tools,
)
from app.ai.exceptions import ProviderError
from app.core.config import Settings
from app.core.exceptions import ApplicationError
from app.db.models.agent_thread import AgentMessage, AgentThread
from app.db.models.dataset import Dataset, DatasetVersion
from app.db.models.recommendation import Recommendation
from app.db.repositories.recommendations import RecommendationRepository
from app.recommendations.exceptions import RecommendationNotFoundError
from app.services.exceptions import DatasetNotFoundError

logger = logging.getLogger(__name__)


class AgentThreadNotFoundError(ApplicationError):
    def __init__(self, thread_id: UUID) -> None:
        super().__init__(
            code="agent_thread_not_found",
            message="The requested conversation thread does not exist.",
            status_code=404,
            details={"thread_id": str(thread_id)},
        )


class AgentThreadMessageLimitError(ApplicationError):
    def __init__(self, limit: int) -> None:
        super().__init__(
            code="chat_message_limit_reached",
            message=(
                f"This chat reached the limit of {limit} messages. "
                "Start a new chat to continue."
            ),
            status_code=409,
            details={"max_messages_per_thread": limit},
        )


class AgentService:
    """Manage persistent agent threads and dispatch LangGraph Gemini turns."""

    def __init__(
        self,
        *,
        session: Session,
        settings: Settings,
        chat_model_override: BaseChatModel | None = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self._chat_model_override = chat_model_override

    def _resolve_model(self) -> tuple[str, str, BaseChatModel | None]:
        if self._chat_model_override is not None:
            return ("test_fake", "fake-model", self._chat_model_override)
        provider = self.settings.resolved_llm_provider
        model_name = self.settings.llm_model or "gemini-3.5-flash-lite"
        api_key = self.settings.resolved_gemini_api_key
        if provider == "gemini" and api_key:
            return (
                "gemini",
                model_name,
                build_gemini_chat_model(api_key=api_key, model_name=model_name),
            )
        return ("noop", model_name, None)

    def create_thread(
        self,
        *,
        owner_id: UUID,
        dataset_id: UUID | None = None,
        dataset_version_id: UUID | None = None,
        focus_recommendation_id: UUID | None = None,
        title: str | None = None,
    ) -> AgentThread:
        dataset: Dataset | None = None
        if dataset_id is not None:
            dataset = self.session.scalar(
                select(Dataset).where(Dataset.id == dataset_id, Dataset.owner_id == owner_id)
            )
            if dataset is None:
                raise DatasetNotFoundError(dataset_id)
            if dataset_version_id is None:
                latest_v = self.session.scalar(
                    select(DatasetVersion)
                    .where(DatasetVersion.dataset_id == dataset_id)
                    .order_by(DatasetVersion.version_number.desc())
                    .limit(1)
                )
                if latest_v is not None:
                    dataset_version_id = latest_v.id

        focus_rec: Recommendation | None = None
        if focus_recommendation_id is not None:
            focus_rec = self.session.scalar(
                select(Recommendation)
                .join(Dataset, Recommendation.dataset_id == Dataset.id)
                .where(
                    Recommendation.id == focus_recommendation_id,
                    Dataset.owner_id == owner_id,
                )
            )
            if focus_rec is None or (dataset_id is not None and focus_rec.dataset_id != dataset_id):
                raise RecommendationNotFoundError(focus_recommendation_id)

        if not title:
            if focus_rec is not None:
                title = f"Review: {focus_rec.title}"[:255]
            elif dataset is not None:
                title = f"{dataset.name} assistant"[:255]
            else:
                title = "Workspace AI chat"

        provider_name, model_name, _ = self._resolve_model()
        thread = AgentThread(
            owner_id=owner_id,
            dataset_id=dataset_id,
            dataset_version_id=dataset_version_id,
            focus_recommendation_id=focus_recommendation_id,
            title=title,
            provider_name=provider_name,
            model_name=model_name,
        )
        self.session.add(thread)
        self.session.commit()
        return self.get_thread(thread.id, owner_id=owner_id)

    def list_threads(
        self,
        *,
        owner_id: UUID,
        dataset_id: UUID | None = None,
        limit: int = 50,
    ) -> list[AgentThread]:
        stmt = (
            select(AgentThread)
            .where(AgentThread.owner_id == owner_id)
            .order_by(AgentThread.updated_at.desc(), AgentThread.id.desc())
            .limit(limit)
        )
        if dataset_id is not None:
            stmt = stmt.where(AgentThread.dataset_id == dataset_id)
        return list(self.session.scalars(stmt).all())

    def get_thread(self, thread_id: UUID, *, owner_id: UUID) -> AgentThread:
        stmt = (
            select(AgentThread)
            .where(AgentThread.id == thread_id, AgentThread.owner_id == owner_id)
            .options(selectinload(AgentThread.messages))
            .execution_options(populate_existing=True)
        )
        thread = self.session.scalar(stmt)
        if thread is None:
            raise AgentThreadNotFoundError(thread_id)
        return thread

    def send_message(
        self,
        thread_id: UUID,
        *,
        owner_id: UUID,
        content: str,
        dataset_id: UUID | None = None,
        dataset_version_id: UUID | None = None,
        focus_recommendation_id: UUID | None = None,
    ) -> tuple[AgentThread, AgentMessage, AgentMessage, list[Recommendation]]:
        thread = self.get_thread(thread_id, owner_id=owner_id)
        user_turns = sum(1 for message in thread.messages if message.role == "user")
        if user_turns >= self.settings.agent_max_messages_per_thread:
            raise AgentThreadMessageLimitError(self.settings.agent_max_messages_per_thread)

        if dataset_id is not None and thread.dataset_id != dataset_id:
            owned_dataset = self.session.scalar(
                select(Dataset.id).where(Dataset.id == dataset_id, Dataset.owner_id == owner_id)
            )
            if owned_dataset is None:
                raise DatasetNotFoundError(dataset_id)
            thread.dataset_id = dataset_id
            thread.dataset_version_id = dataset_version_id
        if dataset_version_id is not None:
            thread.dataset_version_id = dataset_version_id
        if focus_recommendation_id is not None:
            owned_rec = self.session.scalar(
                select(Recommendation.id)
                .join(Dataset, Recommendation.dataset_id == Dataset.id)
                .where(
                    Recommendation.id == focus_recommendation_id,
                    Dataset.owner_id == owner_id,
                )
            )
            if owned_rec is None:
                raise RecommendationNotFoundError(focus_recommendation_id)
            thread.focus_recommendation_id = focus_recommendation_id

        history_messages = [
            {"role": m.role, "content": m.content}
            for m in thread.messages
            if m.role in {"user", "assistant"}
        ]

        user_msg = AgentMessage(
            thread_id=thread.id,
            role="user",
            content=content.strip(),
            tool_events=[],
            proposed_recommendation_ids=[],
        )
        self.session.add(user_msg)
        self.session.flush()

        acc = AgentRunAccumulator()
        context_summary = build_agent_context_summary(
            self.session,
            owner_id=owner_id,
            dataset_id=thread.dataset_id,
            version_id=thread.dataset_version_id,
            focus_recommendation_id=thread.focus_recommendation_id,
        )
        tools = build_agent_tools(
            session=self.session,
            settings=self.settings,
            owner_id=owner_id,
            default_dataset_id=thread.dataset_id,
            default_version_id=thread.dataset_version_id,
            focus_recommendation_id=thread.focus_recommendation_id,
            acc=acc,
        )
        provider_name, model_name, chat_model = self._resolve_model()
        try:
            reply_text = run_agent_chat_turn(
                chat_model=chat_model,
                tools=tools,
                context_summary=context_summary,
                history_messages=history_messages,
                user_content=content.strip(),
                max_tool_steps=self.settings.agent_max_tool_steps,
                acc=acc,
            )
        except ApplicationError:
            raise
        except Exception as exc:
            self.session.rollback()
            logger.warning(
                "agent_provider_turn_failed",
                extra={
                    "thread_id": str(thread.id),
                    "model": model_name,
                    "error_type": type(exc).__name__,
                },
            )
            detail = str(exc).strip() or type(exc).__name__
            raise ProviderError(
                reason=detail[:500],
                message=f"AI model '{model_name}' failed to respond: {detail[:220]}",
            ) from exc

        assistant_msg = AgentMessage(
            thread_id=thread.id,
            role="assistant",
            content=reply_text,
            tool_events=acc.tool_events,
            proposed_recommendation_ids=acc.proposed_recommendation_ids,
            pending_action=acc.pending_action,
        )
        thread.provider_name = provider_name
        thread.model_name = model_name
        thread.updated_at = datetime.now(UTC)
        self.session.add(assistant_msg)
        self.session.commit()

        updated_recs: list[Recommendation] = []
        if acc.proposed_recommendation_ids:
            uuids = [UUID(rid) for rid in acc.proposed_recommendation_ids]
            updated_recs = list(
                self.session.scalars(
                    select(Recommendation).where(Recommendation.id.in_(uuids))
                ).all()
            )
        refreshed = self.get_thread(thread.id, owner_id=owner_id)
        return refreshed, user_msg, assistant_msg, updated_recs

    def generate_recommendations_with_agent(
        self,
        *,
        owner_id: UUID,
        dataset_id: UUID,
        version_id: UUID,
    ) -> list[Recommendation]:
        """Run a one-shot LangGraph audit turn to propose contextual recommendations."""

        provider_name, model_name, chat_model = self._resolve_model()
        if chat_model is None:
            return []

        acc = AgentRunAccumulator()
        context_summary = build_agent_context_summary(
            self.session,
            owner_id=owner_id,
            dataset_id=dataset_id,
            version_id=version_id,
            focus_recommendation_id=None,
        )
        tools = build_agent_tools(
            session=self.session,
            settings=self.settings,
            owner_id=owner_id,
            default_dataset_id=dataset_id,
            default_version_id=version_id,
            focus_recommendation_id=None,
            acc=acc,
        )
        audit_prompt = (
            "Audit the active dataset version using `sample_dataset_rows`, "
            "`inspect_value_distribution`, and `column_quantiles` where needed. "
            "Check for real semantic or structural data quality issues (nulls, duplicates, invalid formats, "
            "sentinel strings, extreme outliers, whitespace/casing inconsistencies). Do NOT recommend collapsing "
            "unique identifiers or lookup keys (such as currency codes/names, IDs, emails) into 'Other'. "
            "Call `propose_recommendation` for each genuinely useful fix (up to 6)."
        )
        run_agent_chat_turn(
            chat_model=chat_model,
            tools=tools,
            context_summary=context_summary,
            history_messages=[],
            user_content=audit_prompt,
            max_tool_steps=self.settings.agent_max_tool_steps,
            acc=acc,
        )
        if not acc.proposed_recommendation_ids:
            return []
        uuids = [UUID(rid) for rid in acc.proposed_recommendation_ids]
        recs = list(
            self.session.scalars(
                select(Recommendation)
                .where(Recommendation.id.in_(uuids))
                .order_by(Recommendation.priority.desc())
            ).all()
        )
        if recs:
            RecommendationRepository(self.session).delete_for_profile_version(
                recs[0].profile_id,
                keep_ids=uuids,
            )
            self.session.commit()
        logger.info(
            "agent_recommendation_audit_completed",
            extra={
                "dataset_id": str(dataset_id),
                "provider": provider_name,
                "model": model_name,
                "count": len(recs),
            },
        )
        return recs

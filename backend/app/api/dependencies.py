"""Dependency composition for HTTP-facing application services."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent.service import AgentService
from app.ai.protocols import LLMProvider
from app.ai.providers.gemini import GeminiProvider
from app.ai.providers.noop import NoopProvider
from app.ai.service import ReasoningService
from app.auth.security import AUTH_COOKIE_NAME
from app.auth.service import AuthService
from app.core.config import Settings, get_settings
from app.db.models.dataset import Dataset
from app.db.models.user import User
from app.db.repositories.ai_interpretations import AIInterpretationRepository
from app.db.repositories.datasets import DatasetRepository
from app.db.repositories.findings import FindingRepository
from app.db.repositories.history_comparisons import HistoryComparisonRepository
from app.db.repositories.jobs import JobRepository
from app.db.repositories.profiles import ProfileRepository
from app.db.repositories.quality_scores import QualityScoreRepository
from app.db.repositories.recommendations import RecommendationRepository
from app.db.repositories.validations import ValidationRepository
from app.db.session import get_db
from app.detection.service import DetectionService
from app.history.service import HistoryService
from app.ingestion.readers import CsvMetadataReader, MetadataReaderRegistry, ParquetMetadataReader
from app.ingestion.types import DatasetFormat
from app.ingestion.validators import DatasetFileValidator
from app.jobs.service import JobService
from app.profiling.metrics import DatasetProfiler
from app.profiling.service import ProfilingService
from app.recommendations.apply import RecommendationApplyService
from app.recommendations.service import RecommendationService
from app.scoring.service import ScoringService
from app.services.dataset_service import DatasetService
from app.services.exceptions import DatasetNotFoundError
from app.storage.files import LocalFileStorage
from app.validation.service import ValidationService


def get_auth_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthService:
    """Compose the cookie-session authentication service."""

    return AuthService(session=session, settings=settings)


def get_current_user(
    request: Request,
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
) -> User:
    """Resolve the active user from the session cookie."""

    return auth_service.authenticate_token(request.cookies.get(AUTH_COOKIE_NAME))


def verify_dataset_access(
    dataset_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_db)],
) -> Dataset:
    """Ensure the requested dataset exists and belongs to the signed-in user."""

    dataset = session.scalar(
        select(Dataset).where(
            Dataset.id == dataset_id,
            Dataset.owner_id == current_user.id,
        )
    )
    if dataset is None:
        raise DatasetNotFoundError(dataset_id)
    return dataset


def get_dataset_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DatasetService:
    readers = MetadataReaderRegistry(
        {
            DatasetFormat.CSV: CsvMetadataReader(settings.csv_infer_schema_length),
            DatasetFormat.PARQUET: ParquetMetadataReader(),
        }
    )
    return DatasetService(
        session=session,
        repository=DatasetRepository(session),
        storage=LocalFileStorage(settings.storage_path),
        validator=DatasetFileValidator(),
        readers=readers,
        settings=settings,
    )


def get_profiling_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ProfilingService:
    """Compose the deterministic Polars profiler with persistence and storage."""

    profiler = DatasetProfiler(
        sample_size=settings.profile_default_sample_rows,
        csv_infer_length=settings.csv_infer_schema_length,
        top_values_limit=settings.profile_top_values_limit,
    )
    return ProfilingService(
        session=session,
        repository=ProfileRepository(session),
        storage=LocalFileStorage(settings.storage_path),
        profiler=profiler,
        settings=settings,
    )


def get_detection_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DetectionService:
    """Compose the detection service with persistence."""

    return DetectionService(
        session=session,
        repository=FindingRepository(session),
        profile_repository=ProfileRepository(session),
        settings=settings,
    )


def get_scoring_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ScoringService:
    """Compose the scoring service with persistence."""

    return ScoringService(
        session=session,
        repository=QualityScoreRepository(session),
        finding_repository=FindingRepository(session),
        settings=settings,
    )


def get_history_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HistoryService:
    """Compose the history service with persistence."""

    return HistoryService(
        session=session,
        repository=HistoryComparisonRepository(session),
        settings=settings,
    )


def get_reasoning_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReasoningService:
    """Compose the AI reasoning service with persistence."""

    provider: LLMProvider
    api_key = settings.resolved_gemini_api_key
    if settings.resolved_llm_provider == "gemini" and api_key:
        provider = GeminiProvider(
            api_key=api_key,
            model_name=settings.llm_model or "gemini-3.5-flash-lite",
        )
    else:
        provider = NoopProvider()

    return ReasoningService(
        session=session,
        repository=AIInterpretationRepository(session),
        provider=provider,
        settings=settings,
    )


def get_recommendation_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> RecommendationService:
    """Compose the deterministic recommendation service with persistence."""

    return RecommendationService(
        session=session,
        repository=RecommendationRepository(session),
        finding_repository=FindingRepository(session),
        score_repository=QualityScoreRepository(session),
        interpretation_repository=AIInterpretationRepository(session),
        settings=settings,
    )


def get_recommendation_apply_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> RecommendationApplyService:
    """Compose the deterministic recommendation apply service."""

    readers = MetadataReaderRegistry(
        {
            DatasetFormat.CSV: CsvMetadataReader(settings.csv_infer_schema_length),
            DatasetFormat.PARQUET: ParquetMetadataReader(),
        }
    )
    return RecommendationApplyService(
        session=session,
        recommendation_repository=RecommendationRepository(session),
        storage=LocalFileStorage(settings.storage_path),
        readers=readers,
        settings=settings,
    )


def get_validation_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ValidationService:
    """Compose the deterministic validation service with persistence."""

    recommendation_service = get_recommendation_service(session, settings)
    return ValidationService(
        session=session,
        repository=ValidationRepository(session),
        recommendation_repository=RecommendationRepository(session),
        recommendation_service=recommendation_service,
        storage=LocalFileStorage(settings.storage_path),
        settings=settings,
    )


def get_agent_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AgentService:
    """Compose the LangGraph Gemini agent service."""

    return AgentService(session=session, settings=settings)


def get_job_service(
    session: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> JobService:
    """Compose the durable analysis jobs service with persistence."""

    return JobService(
        session=session,
        repository=JobRepository(session),
        profiling_service=get_profiling_service(session, settings),
        detection_service=get_detection_service(session, settings),
        scoring_service=get_scoring_service(session, settings),
        history_service=get_history_service(session, settings),
        recommendation_service=get_recommendation_service(session, settings),
        validation_service=get_validation_service(session, settings),
    )

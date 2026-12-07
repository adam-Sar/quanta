"""FastAPI application factory and ASGI entry point."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import request_context_middleware
from app.db.session import SessionLocal, engine
from app.services.dataset_service import purge_expired_datasets
from app.storage.files import LocalFileStorage

logger = logging.getLogger(__name__)
_RETENTION_SWEEP_INTERVAL_SECONDS = 3600


async def _run_retention_loop(settings: Settings) -> None:
    storage = LocalFileStorage(settings.storage_path)
    while True:
        try:
            def _sweep() -> int:
                with SessionLocal() as session:
                    return purge_expired_datasets(
                        session,
                        storage,
                        retention_hours=settings.dataset_retention_hours,
                    )

            deleted = await asyncio.to_thread(_sweep)
            if deleted:
                logger.info(
                    "expired_datasets_purged",
                    extra={
                        "deleted_count": deleted,
                        "retention_hours": settings.dataset_retention_hours,
                    },
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("expired_datasets_purge_failed")
        await asyncio.sleep(_RETENTION_SWEEP_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Run periodic dataset retention and release DB connections on shutdown."""

    settings = getattr(app.state, "settings", None) or get_settings()
    retention_task: asyncio.Task[None] | None = None
    if settings.environment != "test" and settings.dataset_retention_hours > 0:
        retention_task = asyncio.create_task(_run_retention_loop(settings))
    try:
        yield
    finally:
        if retention_task is not None:
            retention_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await retention_task
        engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build an application instance suitable for production and isolated tests."""

    runtime_settings = settings or get_settings()
    configure_logging(runtime_settings)

    application = FastAPI(
        title=runtime_settings.app_name,
        version=runtime_settings.app_version,
        description=(
            "API for dataset ingestion, Polars profiling, anomaly detection, "
            "quality scoring, version drift comparison, dry-run validation, "
            "versioned fixes, and Gemini agent chat."
        ),
        debug=runtime_settings.debug,
        lifespan=lifespan,
    )
    application.state.settings = runtime_settings
    if settings is not None:
        application.dependency_overrides[get_settings] = lambda: runtime_settings

    runtime_settings.storage_path.mkdir(parents=True, exist_ok=True)
    register_exception_handlers(application)
    application.middleware("http")(request_context_middleware)
    application.include_router(api_router)
    return application


app = create_app()

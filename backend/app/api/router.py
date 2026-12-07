"""Top-level API router composition."""

from fastapi import APIRouter

from app.api.routes.agent import router as agent_router
from app.api.routes.ai import router as ai_router
from app.api.routes.auth import router as auth_router
from app.api.routes.datasets import router as datasets_router
from app.api.routes.findings import router as findings_router
from app.api.routes.health import router as health_router
from app.api.routes.history import router as history_router
from app.api.routes.jobs import router as jobs_router
from app.api.routes.ops import router as ops_router
from app.api.routes.profiles import router as profiles_router
from app.api.routes.recommendations import router as recommendations_router
from app.api.routes.scores import router as scores_router
from app.api.routes.validations import router as validations_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(datasets_router)
api_router.include_router(profiles_router)
api_router.include_router(findings_router)
api_router.include_router(scores_router)
api_router.include_router(history_router)
api_router.include_router(ai_router)
api_router.include_router(agent_router)
api_router.include_router(recommendations_router)
api_router.include_router(validations_router)
api_router.include_router(jobs_router)
api_router.include_router(ops_router)

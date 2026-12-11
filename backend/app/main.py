from datetime import datetime, timezone
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.events import router as events_router
from app.api.impact import router as impact_router
from app.api.instruments import router as instruments_router
from app.api.journal import router as journal_router
from app.api.replay import router as replay_router
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging, request_logging_middleware
from app.core.security import CurrentUser, get_current_user
from app.repositories.meta_repo import get_dataset_stats


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title="MARKETFLOW API",
        version="0.1.0",
        description="Educational event-driven Indian equity analysis and historical paper-trading simulator.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
    )

    app.middleware("http")(request_logging_middleware)
    register_exception_handlers(app)
    app.include_router(auth_router)
    app.include_router(dashboard_router)
    app.include_router(instruments_router)
    app.include_router(events_router)
    app.include_router(impact_router)
    app.include_router(replay_router)
    app.include_router(journal_router)
    app.include_router(admin_router)

    @app.get("/health", tags=["health"])
    def health() -> dict:
        return {
            "status": "ok",
            "service": "marketflow-api",
            "env": settings.app_env,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @app.get("/api/meta/stats", tags=["meta"])
    def meta_stats(_user: CurrentUser = Depends(get_current_user)) -> dict:
        return get_dataset_stats()

    return app


app = create_app()

from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.health import router as health_router
from app.api.internal import router as internal_router
from app.config import settings
from app.errors import install_error_handlers
from app.http import docs_enabled, request_context
from app.workflows.checkpointer import CheckpointStore


@asynccontextmanager
async def lifespan(app: FastAPI):
    store = CheckpointStore(settings.mongodb_uri, settings.checkpoint_db_name)
    store.ensure()
    app.state.checkpoint_store = store
    yield
    store.close()


def create_app() -> FastAPI:
    expose_docs = docs_enabled()
    app = FastAPI(
        title="COLLABORA AI Service",
        version=settings.service_version,
        docs_url="/docs" if expose_docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if expose_docs else None,
        lifespan=lifespan,
    )
    app.middleware("http")(request_context)
    install_error_handlers(app)
    app.include_router(health_router)
    app.include_router(internal_router)
    return app


app = create_app()

from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.agents.base import AgentDependencies
from app.api.health import router as health_router
from app.api.internal import router as internal_router
from app.api.v1 import router as v1_router
from app.config import settings
from app.errors import install_error_handlers
from app.http import docs_enabled, request_context
from app.logging_config import configure_logging
from app.schemas.rag import KnowledgeSearchRequest
from app.services.rag_service import search_knowledge
from app.services.vector_store import KnowledgeVectorStore
from app.tools.agent_tools import build_csv_analyzer_tool
from app.tools.interfaces import ToolRegistry, build_knowledge_search_tool
from app.workflows.checkpointer import CheckpointStore

configure_logging(settings.app_env, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    store = CheckpointStore(settings.mongodb_uri, settings.checkpoint_db_name)
    store.ensure()
    vector_store = KnowledgeVectorStore(
        uri=settings.mongodb_uri,
        db_name=settings.resolved_knowledge_db_name,
        collection_name=settings.knowledge_collection,
        search_mode=settings.vector_search_mode,
        atlas_index=settings.atlas_vector_index,
    )
    vector_store.ensure_indexes()

    registry = ToolRegistry()
    registry.register(
        build_knowledge_search_tool(
            lambda workspace_id, query, problem_id=None, top_k=5: search_knowledge(
                KnowledgeSearchRequest(
                    workspace_id=workspace_id,
                    query=query,
                    problem_id=problem_id,
                    top_k=top_k,
                ),
                vector_store=vector_store,
            ).model_dump()
        )
    )
    registry.register(build_csv_analyzer_tool())

    app.state.checkpoint_store = store
    app.state.vector_store = vector_store
    app.state.tool_registry = registry
    app.state.agent_deps = AgentDependencies(
        tool_registry=registry,
        vector_store=vector_store,
    )
    app.state.workflow_graph = None
    yield
    vector_store.close()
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
    app.include_router(v1_router)
    return app


app = create_app()

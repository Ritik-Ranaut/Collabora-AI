import json
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import StreamingResponse

from app.config import settings
from app.errors import AIServiceError
from app.providers.factory import provider_status
from app.schemas.documents import DocumentProcessRequest
from app.schemas.llm import ChatRequest
from app.schemas.rag import KnowledgeSearchRequest, RagQueryRequest
from app.schemas.workflows import WorkflowResumeRequest, WorkflowRunRequest
from app.security import require_internal_token
from app.services.document_service import (
    decode_base64_payload,
    process_and_index_document,
)
from app.services.llm_service import run_chat
from app.services.rag_service import execute_rag_query, search_knowledge
from app.services.vector_store import KnowledgeVectorStore
from app.tools.interfaces import ToolRegistry
from app.workflows.multi_agent_graph import (
    compile_multi_agent_graph,
    get_graph_mermaid,
    get_graph_topology,
    get_workflow_state,
    resume_workflow,
    start_workflow,
    stream_resume_workflow,
    stream_workflow,
)
from app.workflows.state import ProblemContext, WorkspaceContext

router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_internal_token)])


def _vector_store(request: Request) -> KnowledgeVectorStore:
    return request.app.state.vector_store


@router.get("/llm/status")
def llm_status() -> dict:
    return {"success": True, "data": provider_status()}


@router.get("/tools")
def list_registered_tools(request: Request) -> dict:
    registry: ToolRegistry = request.app.state.tool_registry
    return {"success": True, "data": {"tools": registry.list_tools()}}


@router.post("/llm/chat")
def llm_chat(payload: ChatRequest) -> dict:
    response = run_chat(payload)
    return {"success": True, "data": response.model_dump()}


@router.post("/documents/process")
def process_document_json(payload: DocumentProcessRequest, request: Request) -> dict:
    raw_bytes = decode_base64_payload(payload.content_base64)
    result = process_and_index_document(
        workspace_id=payload.workspace_id,
        problem_id=payload.problem_id,
        document_id=payload.document_id,
        filename=payload.filename,
        raw_bytes=raw_bytes,
        vector_store=_vector_store(request),
        title=payload.title,
        source_url=payload.source_url,
        metadata=payload.metadata,
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
    )
    return {"success": True, "data": result.model_dump()}


@router.post("/documents/upload")
async def process_document_upload(
    request: Request,
    file: UploadFile = File(...),
    workspace_id: str = Form(...),
    document_id: str = Form(...),
    problem_id: str | None = Form(default=None),
    title: str | None = Form(default=None),
    source_url: str | None = Form(default=None),
) -> dict:
    raw_bytes = await file.read(settings.max_upload_bytes + 1)
    if len(raw_bytes) > settings.max_upload_bytes:
        limit_mb = round(settings.max_upload_bytes / (1024 * 1024), 1)
        raise AIServiceError(
            413,
            "PAYLOAD_TOO_LARGE",
            f"Document exceeds the {limit_mb} MB limit",
        )
    result = process_and_index_document(
        workspace_id=workspace_id,
        problem_id=problem_id,
        document_id=document_id,
        filename=file.filename or "document.txt",
        raw_bytes=raw_bytes,
        vector_store=_vector_store(request),
        title=title,
        source_url=source_url,
    )
    return {"success": True, "data": result.model_dump()}


@router.delete("/documents/{document_id}")
def delete_document_chunks(
    document_id: str,
    request: Request,
    workspace_id: str = Query(..., min_length=1, max_length=120),
) -> dict:
    deleted = _vector_store(request).delete_document_chunks(
        workspace_id=workspace_id,
        document_id=document_id,
    )
    return {
        "success": True,
        "data": {
            "workspace_id": workspace_id,
            "document_id": document_id,
            "deleted_chunks": deleted,
        },
    }


@router.post("/knowledge/search")
def knowledge_search(payload: KnowledgeSearchRequest, request: Request) -> dict:
    response = search_knowledge(payload, vector_store=_vector_store(request))
    return {"success": True, "data": response.model_dump()}


@router.post("/rag/query")
def rag_query(payload: RagQueryRequest, request: Request) -> dict:
    response = execute_rag_query(payload, vector_store=_vector_store(request))
    return {"success": True, "data": response.model_dump()}


def _workflow_graph(request: Request):
    graph = getattr(request.app.state, "workflow_graph", None)
    if graph is not None:
        return graph

    store = request.app.state.checkpoint_store
    store.ensure()
    if store.saver is None:
        raise AIServiceError(
            503,
            "CHECKPOINT_STORE_UNAVAILABLE",
            "Persistent workflow checkpoint store is unavailable.",
        )

    graph = compile_multi_agent_graph(
        deps=request.app.state.agent_deps,
        checkpointer=store.saver,
    )
    request.app.state.workflow_graph = graph
    return graph


@router.get("/workflows/graph/diagram")
def workflow_diagram(request: Request) -> dict:
    from langgraph.checkpoint.memory import MemorySaver

    graph = getattr(request.app.state, "workflow_graph", None)
    if graph is None:
        graph = compile_multi_agent_graph(
            deps=request.app.state.agent_deps,
            checkpointer=MemorySaver(),
        )
    return {
        "success": True,
        "data": {"format": "mermaid", "diagram": get_graph_mermaid(graph)},
    }


@router.get("/workflows/graph/topology")
def workflow_topology(request: Request) -> dict:
    from langgraph.checkpoint.memory import MemorySaver

    graph = getattr(request.app.state, "workflow_graph", None)
    if graph is None:
        graph = compile_multi_agent_graph(
            deps=request.app.state.agent_deps,
            checkpointer=MemorySaver(),
        )
    return {"success": True, "data": get_graph_topology(graph)}


def _ndjson_stream(iterator):
    try:
        for chunk in iterator:
            yield json.dumps(chunk, ensure_ascii=True) + "\n"
    except AIServiceError as exc:
        yield (
            json.dumps(
                {
                    "kind": "error",
                    "error": {"code": exc.code, "message": exc.message},
                },
                ensure_ascii=True,
            )
            + "\n"
        )
    except Exception as exc:
        yield (
            json.dumps(
                {
                    "kind": "error",
                    "error": {
                        "code": "WORKFLOW_STREAM_ERROR",
                        "message": exc.__class__.__name__,
                    },
                },
                ensure_ascii=True,
            )
            + "\n"
        )


@router.post("/workflows/stream")
def workflow_run_stream(payload: WorkflowRunRequest, request: Request):
    graph = _workflow_graph(request)
    thread_id = payload.thread_id or f"wf-{uuid4()}"
    workspace = WorkspaceContext(
        workspace_id=payload.workspace_id,
        authorized_workspace_ids=payload.authorized_workspace_ids,
        actor_id=payload.actor_id,
        workspace_name=payload.workspace_name,
    )
    problem = ProblemContext(
        problem_id=payload.problem_id,
        title=payload.title,
        description=payload.description,
        domain=payload.domain,
        objectives=payload.objectives,
        constraints=payload.constraints,
        stakeholders=payload.stakeholders,
        document_ids=payload.document_ids,
        raw_csv_data=payload.raw_csv_data,
        csv_filename=payload.csv_filename,
        metadata=payload.metadata,
    )
    gen = stream_workflow(
        graph=graph,
        thread_id=thread_id,
        workspace=workspace,
        problem=problem,
        max_research_iterations=payload.max_research_iterations,
        max_revisions=payload.max_revisions,
        provider=payload.provider,
        model=payload.model,
        max_retries=payload.max_retries,
        timeout_seconds=payload.timeout_seconds,
    )
    return StreamingResponse(
        _ndjson_stream(gen),
        media_type="application/x-ndjson",
    )


@router.post("/workflows/{thread_id}/resume/stream")
def workflow_resume_stream(
    thread_id: str,
    payload: WorkflowResumeRequest,
    request: Request,
):
    graph = _workflow_graph(request)
    gen = stream_resume_workflow(
        graph=graph,
        thread_id=thread_id,
        decision=payload.decision,
        reviewer_id=payload.reviewer_id,
        comment=payload.comment,
        selected_option_id=payload.selected_option_id,
    )
    return StreamingResponse(
        _ndjson_stream(gen),
        media_type="application/x-ndjson",
    )


@router.post("/workflows/run")
def workflow_run(payload: WorkflowRunRequest, request: Request) -> dict:
    graph = _workflow_graph(request)
    thread_id = payload.thread_id or f"wf-{uuid4()}"
    workspace = WorkspaceContext(
        workspace_id=payload.workspace_id,
        authorized_workspace_ids=payload.authorized_workspace_ids,
        actor_id=payload.actor_id,
        workspace_name=payload.workspace_name,
    )
    problem = ProblemContext(
        problem_id=payload.problem_id,
        title=payload.title,
        description=payload.description,
        domain=payload.domain,
        objectives=payload.objectives,
        constraints=payload.constraints,
        stakeholders=payload.stakeholders,
        document_ids=payload.document_ids,
        raw_csv_data=payload.raw_csv_data,
        csv_filename=payload.csv_filename,
        metadata=payload.metadata,
    )
    data = start_workflow(
        graph=graph,
        thread_id=thread_id,
        workspace=workspace,
        problem=problem,
        max_research_iterations=payload.max_research_iterations,
        max_revisions=payload.max_revisions,
        provider=payload.provider,
        model=payload.model,
        max_retries=payload.max_retries,
        timeout_seconds=payload.timeout_seconds,
    )
    return {"success": True, "data": data}


@router.get("/workflows/{thread_id}")
def workflow_status(thread_id: str, request: Request) -> dict:
    graph = _workflow_graph(request)
    data = get_workflow_state(graph=graph, thread_id=thread_id)
    return {"success": True, "data": data}


@router.post("/workflows/{thread_id}/resume")
def workflow_resume(
    thread_id: str,
    payload: WorkflowResumeRequest,
    request: Request,
) -> dict:
    graph = _workflow_graph(request)
    data = resume_workflow(
        graph=graph,
        thread_id=thread_id,
        decision=payload.decision,
        reviewer_id=payload.reviewer_id,
        comment=payload.comment,
        selected_option_id=payload.selected_option_id,
    )
    return {"success": True, "data": data}

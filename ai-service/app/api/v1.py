from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile

from app.config import settings
from app.errors import AIServiceError
from app.providers.factory import provider_status
from app.schemas.documents import DocumentProcessRequest
from app.schemas.llm import ChatRequest
from app.schemas.rag import KnowledgeSearchRequest, RagQueryRequest
from app.security import require_internal_token
from app.services.document_service import (
    decode_base64_payload,
    process_and_index_document,
)
from app.services.llm_service import run_chat
from app.services.rag_service import execute_rag_query, search_knowledge
from app.services.vector_store import KnowledgeVectorStore
from app.tools.interfaces import ToolRegistry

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

import base64
import csv
import hashlib
import io
import logging
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

from app.config import settings
from app.errors import AIServiceError
from app.providers.base import EmbeddingProvider
from app.providers.factory import get_embedding_provider
from app.schemas.documents import (
    ChunkMetadata,
    DocumentProcessResponse,
    SupportedFileType,
)
from app.services.vector_store import KnowledgeVectorStore

logger = logging.getLogger(__name__)

SUPPORTED_EXTENSIONS: dict[str, SupportedFileType] = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".txt": "txt",
    ".md": "md",
    ".csv": "csv",
}


def detect_file_type(filename: str) -> SupportedFileType:
    ext = Path(filename or "").suffix.lower()
    file_type = SUPPORTED_EXTENSIONS.get(ext)
    if file_type is None:
        raise AIServiceError(
            415,
            "UNSUPPORTED_FILE_TYPE",
            "Supported document types: PDF, DOCX, TXT, MD, CSV",
        )
    return file_type


_DOCX_MAGIC_PREFIXES = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")


def _validate_file_signature(raw_bytes: bytes, file_type: SupportedFileType) -> None:
    if file_type == "pdf" and not raw_bytes.startswith(b"%PDF-"):
        raise AIServiceError(
            415,
            "INVALID_FILE_SIGNATURE",
            "File content does not match a valid PDF header",
        )
    if file_type == "docx" and not raw_bytes.startswith(_DOCX_MAGIC_PREFIXES):
        raise AIServiceError(
            415,
            "INVALID_FILE_SIGNATURE",
            "File content does not match a valid DOCX archive header",
        )


def extract_documents(
    raw_bytes: bytes, file_type: SupportedFileType, filename: str
) -> list[Document]:
    if not raw_bytes:
        raise AIServiceError(400, "EMPTY_FILE", "Uploaded document is empty")

    if len(raw_bytes) > settings.max_upload_bytes:
        limit_mb = round(settings.max_upload_bytes / (1024 * 1024), 1)
        raise AIServiceError(
            413,
            "PAYLOAD_TOO_LARGE",
            f"Document exceeds the {limit_mb} MB limit",
        )

    _validate_file_signature(raw_bytes, file_type)

    try:
        if file_type == "pdf":
            reader = PdfReader(io.BytesIO(raw_bytes))
            docs = []
            for page_index, page in enumerate(reader.pages, start=1):
                text = (page.extract_text() or "").strip()
                if text:
                    docs.append(
                        Document(
                            page_content=text,
                            metadata={"page": page_index, "filename": filename},
                        )
                    )
            return docs

        if file_type == "docx":
            doc = DocxDocument(io.BytesIO(raw_bytes))
            parts = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            for table in doc.tables:
                for row in table.rows:
                    cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))
            text = "\n".join(parts).strip()
            return (
                [Document(page_content=text, metadata={"filename": filename})]
                if text
                else []
            )

        if file_type == "csv":
            decoded = raw_bytes.decode("utf-8", errors="replace")
            reader = csv.reader(io.StringIO(decoded))
            rows = list(reader)
            if not rows:
                return []
            header = rows[0]
            docs = []
            batch_size = 25
            for start in range(1, len(rows), batch_size):
                batch = rows[start : start + batch_size]
                lines = []
                for row in batch:
                    pairs = [
                        f"{header[i]}: {row[i]}"
                        for i in range(min(len(header), len(row)))
                        if row[i].strip()
                    ]
                    if pairs:
                        lines.append(" | ".join(pairs))
                if lines:
                    end_row = min(start + batch_size - 1, len(rows) - 1)
                    docs.append(
                        Document(
                            page_content="\n".join(lines),
                            metadata={
                                "filename": filename,
                                "row_range": f"{start}-{end_row}",
                            },
                        )
                    )
            return docs

        # TXT / MD
        text = raw_bytes.decode("utf-8", errors="replace").strip()
        return (
            [Document(page_content=text, metadata={"filename": filename})] if text else []
        )
    except AIServiceError:
        raise
    except Exception as exc:
        raise AIServiceError(
            400,
            "DOCUMENT_PARSE_ERROR",
            (
                f"Could not extract text from {file_type.upper()} document: "
                f"{exc.__class__.__name__}"
            ),
        ) from exc


def decode_base64_payload(content_base64: str) -> bytes:
    try:
        return base64.b64decode(content_base64, validate=True)
    except Exception as exc:
        raise AIServiceError(
            400,
            "INVALID_BASE64",
            "Document content must be valid base64",
        ) from exc


def process_and_index_document(
    *,
    workspace_id: str,
    document_id: str,
    filename: str,
    raw_bytes: bytes,
    vector_store: KnowledgeVectorStore,
    embedding_provider: EmbeddingProvider | None = None,
    problem_id: str | None = None,
    title: str | None = None,
    source_url: str | None = None,
    metadata: dict[str, Any] | None = None,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> DocumentProcessResponse:
    file_type = detect_file_type(filename)
    content_sha256 = hashlib.sha256(raw_bytes).hexdigest()
    embedder = embedding_provider or get_embedding_provider()

    if vector_store.has_document_hash(
        workspace_id=workspace_id,
        document_id=document_id,
        content_sha256=content_sha256,
    ):
        return DocumentProcessResponse(
            workspace_id=workspace_id,
            problem_id=problem_id,
            document_id=document_id,
            filename=filename,
            file_type=file_type,
            content_sha256=content_sha256,
            extracted_chars=0,
            chunk_count=0,
            embedding_provider=embedder.name,
            embedding_model=embedder.model_name(),
            embedding_dimensions=0,
            stored=True,
            deduplicated=True,
            chunks=[],
        )

    base_docs = extract_documents(raw_bytes, file_type, filename)
    if not base_docs:
        raise AIServiceError(
            422,
            "NO_EXTRACTABLE_TEXT",
            "No readable text could be extracted from the uploaded document",
        )

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size or settings.rag_chunk_size,
        chunk_overlap=chunk_overlap
        if chunk_overlap is not None
        else settings.rag_chunk_overlap,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    split_docs = splitter.split_documents(base_docs)
    texts = [doc.page_content for doc in split_docs if doc.page_content.strip()]
    if not texts:
        raise AIServiceError(
            422,
            "NO_EXTRACTABLE_TEXT",
            "No readable text could be extracted from the uploaded document",
        )
    split_docs = [doc for doc in split_docs if doc.page_content.strip()]
    embeddings = embedder.embed_documents(texts)
    dimensions = len(embeddings[0]) if embeddings else 0

    stored_records: list[dict[str, Any]] = []
    summaries: list[ChunkMetadata] = []
    safe_title = (title or Path(filename).stem or filename)[:200]
    extra_meta = metadata or {}

    for idx, (chunk_doc, vector) in enumerate(zip(split_docs, embeddings, strict=True)):
        chunk_id = f"{document_id}:chunk:{idx}"
        page = chunk_doc.metadata.get("page")
        row_range = chunk_doc.metadata.get("row_range")
        stored_records.append(
            {
                "chunk_id": chunk_id,
                "workspace_id": workspace_id,
                "problem_id": problem_id,
                "document_id": document_id,
                "title": safe_title,
                "filename": Path(filename).name[:255],
                "file_type": file_type,
                "source_url": source_url,
                "page": page,
                "row_range": row_range,
                "chunk_index": idx,
                "content": chunk_doc.page_content,
                "content_sha256": content_sha256,
                "embedding": vector,
                "embedding_provider": embedder.name,
                "embedding_model": embedder.model_name(),
                "metadata": extra_meta,
            }
        )
        summaries.append(
            ChunkMetadata(
                chunk_id=chunk_id,
                chunk_index=idx,
                char_count=len(chunk_doc.page_content),
                page=page,
                row_range=row_range,
                preview=chunk_doc.page_content[:180],
            )
        )

    vector_store.replace_document_chunks(
        workspace_id=workspace_id,
        document_id=document_id,
        chunks=stored_records,
    )

    total_chars = sum(len(t) for t in texts)
    logger.info(
        "Document processed and indexed",
        extra={
            "fields": {
                "workspaceId": workspace_id,
                "documentId": document_id,
                "fileType": file_type,
                "chunks": len(stored_records),
                "embeddingProvider": embedder.name,
            }
        },
    )

    return DocumentProcessResponse(
        workspace_id=workspace_id,
        problem_id=problem_id,
        document_id=document_id,
        filename=filename,
        file_type=file_type,
        content_sha256=content_sha256,
        extracted_chars=total_chars,
        chunk_count=len(stored_records),
        embedding_provider=embedder.name,
        embedding_model=embedder.model_name(),
        embedding_dimensions=dimensions,
        stored=True,
        deduplicated=False,
        chunks=summaries,
    )

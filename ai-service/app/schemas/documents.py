from typing import Any, Literal

from pydantic import BaseModel, Field

SupportedFileType = Literal["pdf", "docx", "txt", "md", "csv"]


class DocumentProcessRequest(BaseModel):
    workspace_id: str = Field(min_length=1, max_length=120)
    problem_id: str | None = Field(default=None, max_length=120)
    document_id: str = Field(min_length=1, max_length=160)
    filename: str = Field(min_length=1, max_length=255)
    content_base64: str = Field(min_length=1)
    mime_type: str | None = Field(default=None, max_length=120)
    title: str | None = Field(default=None, max_length=200)
    source_url: str | None = Field(default=None, max_length=1000)
    metadata: dict[str, Any] = Field(default_factory=dict)
    chunk_size: int | None = Field(default=None, ge=100, le=4000)
    chunk_overlap: int | None = Field(default=None, ge=0, le=1000)


class ChunkMetadata(BaseModel):
    chunk_id: str
    chunk_index: int
    char_count: int
    page: int | None = None
    row_range: str | None = None
    preview: str


class DocumentProcessResponse(BaseModel):
    workspace_id: str
    problem_id: str | None = None
    document_id: str
    filename: str
    file_type: SupportedFileType
    content_sha256: str
    extracted_chars: int
    chunk_count: int
    embedding_provider: str
    embedding_model: str
    embedding_dimensions: int
    stored: bool
    deduplicated: bool = False
    chunks: list[ChunkMetadata] = Field(default_factory=list)

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.llm import TokenUsage


class KnowledgeSearchRequest(BaseModel):
    workspace_id: str = Field(min_length=1, max_length=120)
    query: str = Field(min_length=1, max_length=4000)
    problem_id: str | None = Field(default=None, max_length=120)
    document_ids: list[str] | None = None
    top_k: int | None = Field(default=None, ge=1, le=25)
    min_score: float | None = Field(default=None, ge=0.0, le=1.0)


class RetrievedChunk(BaseModel):
    source_id: str
    chunk_id: str
    document_id: str
    workspace_id: str
    problem_id: str | None = None
    title: str
    filename: str
    file_type: str
    source_url: str | None = None
    page: int | None = None
    row_range: str | None = None
    chunk_index: int
    content: str
    score: float
    metadata: dict[str, Any] = Field(default_factory=dict)


class KnowledgeSearchResponse(BaseModel):
    workspace_id: str
    query: str
    search_mode: str
    embedding_provider: str
    embedding_model: str
    total_candidates: int
    results: list[RetrievedChunk] = Field(default_factory=list)


class SourceCitation(BaseModel):
    source_id: str
    document_id: str
    chunk_id: str
    title: str
    filename: str
    source_url: str | None = None
    page: int | None = None
    row_range: str | None = None
    score: float
    excerpt: str


class ConfidenceSummary(BaseModel):
    level: Literal["high", "medium", "low", "insufficient"]
    top_score: float
    average_score: float
    grounded_sources: int
    has_sufficient_evidence: bool
    note: str


class RagQueryRequest(BaseModel):
    workspace_id: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=1, max_length=4000)
    problem_id: str | None = Field(default=None, max_length=120)
    document_ids: list[str] | None = None
    top_k: int | None = Field(default=None, ge=1, le=25)
    min_score: float | None = Field(default=None, ge=0.0, le=1.0)
    provider: Literal["gemini", "ollama"] | None = None
    model: str | None = Field(default=None, max_length=120)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)


class RagQueryResponse(BaseModel):
    workspace_id: str
    question: str
    answer: str
    sufficient_evidence: bool
    confidence: ConfidenceSummary
    citations: list[SourceCitation] = Field(default_factory=list)
    retrieved_chunks: list[RetrievedChunk] = Field(default_factory=list)
    retrieval_metadata: dict[str, Any] = Field(default_factory=dict)
    provider: str | None = None
    model: str | None = None
    usage: TokenUsage = Field(default_factory=TokenUsage)
    latency_ms: int

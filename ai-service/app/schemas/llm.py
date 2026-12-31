from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1, max_length=32000)


class TokenUsage(BaseModel):
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None


class ChatRequest(BaseModel):
    prompt: str | None = Field(default=None, max_length=32000)
    system_prompt: str | None = Field(default=None, max_length=8000)
    messages: list[ChatMessage] | None = None
    provider: Literal["gemini", "ollama"] | None = None
    model: str | None = Field(default=None, max_length=120)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    timeout_seconds: float | None = Field(default=None, gt=0, le=180)
    max_retries: int | None = Field(default=None, ge=0, le=5)
    # Optional JSON Schema dict to enforce structured output parsing.
    response_schema: dict[str, Any] | None = None
    prompt_template: (
        Literal[
            "problem_framing",
            "evidence_summary",
            "structured_analysis",
        ]
        | None
    ) = None
    template_variables: dict[str, str] = Field(default_factory=dict)


class ChatResponse(BaseModel):
    provider: str
    model: str
    content: str
    structured_output: dict[str, Any] | None = None
    usage: TokenUsage = Field(default_factory=TokenUsage)
    latency_ms: int
    retries_used: int = 0


class ProviderStatusResponse(BaseModel):
    default_llm_provider: str
    default_embedding_provider: str
    vector_search_mode: str
    providers: dict[str, dict[str, Any]]

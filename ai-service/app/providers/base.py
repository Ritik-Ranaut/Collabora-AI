from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from app.errors import AIServiceError
from app.schemas.llm import TokenUsage


class ProviderError(AIServiceError):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = 502,
        code: str = "PROVIDER_ERROR",
        retryable: bool = False,
        details=None,
    ) -> None:
        super().__init__(
            status_code=status_code, code=code, message=message, details=details
        )
        self.retryable = retryable


class MissingCredentialsError(ProviderError):
    def __init__(self, provider: str, env_var: str) -> None:
        super().__init__(
            f"{provider} credentials are missing. Set {env_var} in the environment.",
            status_code=503,
            code="PROVIDER_UNCONFIGURED",
            retryable=False,
        )


class ProviderTimeoutError(ProviderError):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"{provider} request timed out.",
            status_code=504,
            code="PROVIDER_TIMEOUT",
            retryable=True,
        )


class ProviderRateLimitError(ProviderError):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"{provider} rate limit reached. Please retry shortly.",
            status_code=429,
            code="RATE_LIMITED",
            retryable=True,
        )


class ProviderAuthError(ProviderError):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"{provider} authentication failed. Verify provider credentials.",
            status_code=401,
            code="PROVIDER_AUTH_ERROR",
            retryable=False,
        )


class StructuredOutputError(ProviderError):
    def __init__(self, provider: str) -> None:
        super().__init__(
            f"{provider} returned output that did not match the requested schema.",
            status_code=502,
            code="STRUCTURED_OUTPUT_PARSE_ERROR",
            retryable=False,
        )


@dataclass
class LLMResult:
    provider: str
    model: str
    content: str
    structured_output: dict[str, Any] | None = None
    usage: TokenUsage = field(default_factory=TokenUsage)
    retries_used: int = 0


class LLMProvider(ABC):
    name: str

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True when required credentials or endpoints are present."""

    @abstractmethod
    def default_model(self) -> str:
        """Return the configured default model identifier."""

    @abstractmethod
    def invoke(
        self,
        messages: list[tuple[str, str]],
        *,
        model: str | None = None,
        temperature: float = 0.2,
        timeout_seconds: float = 30.0,
        max_retries: int = 2,
        response_schema: dict[str, Any] | None = None,
    ) -> LLMResult:
        """Run a chat or structured-output completion using LangChain."""


class EmbeddingProvider(ABC):
    name: str

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True when ready to generate embeddings."""

    @abstractmethod
    def model_name(self) -> str:
        """Return the embedding model identifier."""

    @abstractmethod
    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        """Generate embedding vectors for a batch of document chunks."""

    @abstractmethod
    def embed_query(self, text: str) -> list[float]:
        """Generate an embedding vector for a search query."""

from typing import Any

from langchain_ollama import ChatOllama, OllamaEmbeddings
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import settings
from app.providers.base import EmbeddingProvider, LLMProvider, LLMResult, ProviderError
from app.providers.gemini import _classify_error, _invoke_lc_client, _is_retryable


class OllamaLLMProvider(LLMProvider):
    """100% free local open-source LLM provider backed by Ollama."""

    name = "ollama"

    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        self._base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self._model = model or settings.ollama_model

    def is_configured(self) -> bool:
        return bool(self._base_url)

    def default_model(self) -> str:
        return self._model

    def build_client(
        self,
        *,
        model: str | None = None,
        temperature: float = 0.2,
        timeout_seconds: float = 30.0,
    ) -> ChatOllama:
        return ChatOllama(
            base_url=self._base_url,
            model=model or self._model,
            temperature=temperature,
            client_kwargs={"timeout": timeout_seconds},
        )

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
        chosen_model = model or self._model
        client = self.build_client(
            model=chosen_model,
            temperature=temperature,
            timeout_seconds=timeout_seconds,
        )
        return _invoke_lc_client(
            client=client,
            provider_name=self.name,
            display_name="Ollama",
            model=chosen_model,
            messages=messages,
            max_retries=max_retries,
            response_schema=response_schema,
        )


class OllamaEmbeddingProvider(EmbeddingProvider):
    name = "ollama"

    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        self._base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self._model = model or settings.ollama_embedding_model
        self._client: OllamaEmbeddings | None = None

    def is_configured(self) -> bool:
        return bool(self._base_url)

    def model_name(self) -> str:
        return self._model

    def _get_client(self) -> OllamaEmbeddings:
        if self._client is None:
            self._client = OllamaEmbeddings(
                base_url=self._base_url,
                model=self._model,
            )
        return self._client

    @retry(
        stop=stop_after_attempt(max(1, settings.llm_max_retries + 1)),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
        retry=retry_if_exception(_is_retryable),
        reraise=True,
    )
    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            return self._get_client().embed_documents(texts)
        except ProviderError:
            raise
        except Exception as exc:
            raise _classify_error(exc, "Ollama Embeddings") from exc

    @retry(
        stop=stop_after_attempt(max(1, settings.llm_max_retries + 1)),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
        retry=retry_if_exception(_is_retryable),
        reraise=True,
    )
    def embed_query(self, text: str) -> list[float]:
        try:
            return self._get_client().embed_query(text)
        except ProviderError:
            raise
        except Exception as exc:
            raise _classify_error(exc, "Ollama Embeddings") from exc

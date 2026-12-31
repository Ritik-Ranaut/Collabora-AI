import json
from typing import Any

from langchain_ollama import ChatOllama, OllamaEmbeddings
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import settings
from app.providers.base import (
    EmbeddingProvider,
    LLMProvider,
    LLMResult,
    ProviderError,
)
from app.providers.gemini import (
    _classify_error,
    _extract_usage,
    _is_retryable,
    _to_lc_messages,
)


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
        lc_messages = _to_lc_messages(messages)
        attempts = 0

        @retry(
            stop=stop_after_attempt(max(1, max_retries + 1)),
            wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
            retry=retry_if_exception(_is_retryable),
            reraise=True,
        )
        def _call():
            nonlocal attempts
            attempts += 1
            try:
                if response_schema is not None:
                    runnable = client.with_structured_output(
                        response_schema, include_raw=True
                    )
                    output = runnable.invoke(lc_messages)
                    raw_msg = output.get("raw")
                    parsed = output.get("parsed")
                    content = (
                        json.dumps(parsed, ensure_ascii=True)
                        if isinstance(parsed, dict)
                        else str(getattr(raw_msg, "content", ""))
                    )
                    return content, parsed if isinstance(parsed, dict) else None, raw_msg

                raw_msg = client.invoke(lc_messages)
                content = (
                    raw_msg.content
                    if isinstance(raw_msg.content, str)
                    else json.dumps(raw_msg.content, ensure_ascii=True)
                )
                return content, None, raw_msg
            except ProviderError:
                raise
            except Exception as exc:
                raise _classify_error(exc, "Ollama") from exc

        content, structured, raw_msg = _call()
        return LLMResult(
            provider=self.name,
            model=chosen_model,
            content=content,
            structured_output=structured,
            usage=_extract_usage(raw_msg),
            retries_used=max(0, attempts - 1),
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

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        try:
            return self._get_client().embed_documents(texts)
        except Exception as exc:
            raise _classify_error(exc, "Ollama Embeddings") from exc

    def embed_query(self, text: str) -> list[float]:
        try:
            return self._get_client().embed_query(text)
        except Exception as exc:
            raise _classify_error(exc, "Ollama Embeddings") from exc

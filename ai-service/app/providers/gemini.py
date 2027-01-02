import json
import logging
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import settings
from app.providers.base import (
    EmbeddingProvider,
    LLMProvider,
    LLMResult,
    MissingCredentialsError,
    ProviderAuthError,
    ProviderError,
    ProviderRateLimitError,
    ProviderTimeoutError,
    StructuredOutputError,
)
from app.schemas.llm import TokenUsage

logger = logging.getLogger(__name__)


def _to_lc_messages(messages: list[tuple[str, str]]) -> list:
    converted = []
    for role, content in messages:
        if role == "system":
            converted.append(SystemMessage(content=content))
        elif role == "assistant":
            converted.append(AIMessage(content=content))
        else:
            converted.append(HumanMessage(content=content))
    return converted


def _extract_usage(message: Any) -> TokenUsage:
    meta = getattr(message, "usage_metadata", None)
    if isinstance(meta, dict):
        return TokenUsage(
            prompt_tokens=meta.get("input_tokens"),
            completion_tokens=meta.get("output_tokens"),
            total_tokens=meta.get("total_tokens"),
        )
    resp_meta = getattr(message, "response_metadata", None) or {}
    token_usage = resp_meta.get("token_usage") or {}
    if isinstance(token_usage, dict):
        return TokenUsage(
            prompt_tokens=token_usage.get("prompt_tokens"),
            completion_tokens=token_usage.get("completion_tokens"),
            total_tokens=token_usage.get("total_tokens"),
        )
    return TokenUsage()


def _classify_error(exc: Exception, provider_name: str) -> ProviderError:
    text = str(exc).lower()
    if "timeout" in text or isinstance(exc, TimeoutError):
        return ProviderTimeoutError(provider_name)
    if (
        "api_key_invalid" in text
        or "invalid api key" in text
        or "api key not valid" in text
        or "unauthenticated" in text
        or "permission_denied" in text
        or "unauthorized" in text
        or "401" in text
        or "403" in text
    ):
        return ProviderAuthError(provider_name)
    if (
        "429" in text
        or "rate limit" in text
        or "quota" in text
        or "resourceexhausted" in text
    ):
        return ProviderRateLimitError(provider_name)
    return ProviderError(
        f"{provider_name} request failed: {exc.__class__.__name__}",
        status_code=502,
        code="PROVIDER_ERROR",
        retryable="503" in text or "502" in text or "unavailable" in text,
    )


def _is_retryable(exc: BaseException) -> bool:
    return isinstance(exc, ProviderError) and exc.retryable


def _invoke_lc_client(
    *,
    client: Any,
    provider_name: str,
    display_name: str,
    model: str,
    messages: list[tuple[str, str]],
    max_retries: int,
    response_schema: dict[str, Any] | None,
) -> LLMResult:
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
                parsing_error = output.get("parsing_error")
                if parsing_error is not None or not isinstance(parsed, dict):
                    raise StructuredOutputError(display_name)
                content = json.dumps(parsed, ensure_ascii=True)
                return content, parsed, raw_msg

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
            raise _classify_error(exc, display_name) from exc

    content, structured, raw_msg = _call()
    return LLMResult(
        provider=provider_name,
        model=model,
        content=content,
        structured_output=structured,
        usage=_extract_usage(raw_msg),
        retries_used=max(0, attempts - 1),
    )


class GeminiLLMProvider(LLMProvider):
    name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = (
            api_key if api_key is not None else settings.resolved_gemini_api_key
        )
        self._model = model or settings.gemini_model

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def default_model(self) -> str:
        return self._model

    def build_client(
        self,
        *,
        model: str | None = None,
        temperature: float = 0.2,
        timeout_seconds: float = 30.0,
    ) -> ChatGoogleGenerativeAI:
        if not self.is_configured():
            raise MissingCredentialsError("Google Gemini", "GEMINI_API_KEY")

        return ChatGoogleGenerativeAI(
            model=model or self._model,
            google_api_key=self._api_key,
            temperature=temperature,
            timeout=timeout_seconds,
            max_retries=0,  # Retries are controlled explicitly by tenacity below.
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
            display_name="Google Gemini",
            model=chosen_model,
            messages=messages,
            max_retries=max_retries,
            response_schema=response_schema,
        )


class GeminiEmbeddingProvider(EmbeddingProvider):
    name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = (
            api_key if api_key is not None else settings.resolved_gemini_api_key
        )
        self._model = model or settings.gemini_embedding_model
        self._client: GoogleGenerativeAIEmbeddings | None = None

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def model_name(self) -> str:
        return self._model

    def _get_client(self) -> GoogleGenerativeAIEmbeddings:
        if not self.is_configured():
            raise MissingCredentialsError("Google Gemini Embeddings", "GEMINI_API_KEY")
        if self._client is None:
            self._client = GoogleGenerativeAIEmbeddings(
                model=self._model,
                google_api_key=self._api_key,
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
            raise _classify_error(exc, "Google Gemini Embeddings") from exc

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
            raise _classify_error(exc, "Google Gemini Embeddings") from exc

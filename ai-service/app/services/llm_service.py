import logging
import time

from app.config import settings
from app.errors import AIServiceError
from app.prompts.templates import render_prompt
from app.providers.base import LLMProvider
from app.providers.factory import get_llm_provider
from app.schemas.llm import ChatRequest, ChatResponse

logger = logging.getLogger(__name__)


def _build_messages(request: ChatRequest) -> list[tuple[str, str]]:
    if request.prompt_template:
        try:
            return render_prompt(request.prompt_template, request.template_variables)
        except KeyError as exc:
            raise AIServiceError(
                422,
                "MISSING_TEMPLATE_VARIABLE",
                f"Missing prompt template variable: {exc}",
            ) from exc
        except ValueError as exc:
            raise AIServiceError(400, "INVALID_TEMPLATE", str(exc)) from exc

    if request.messages:
        return [(msg.role, msg.content) for msg in request.messages]

    if not request.prompt or not request.prompt.strip():
        raise AIServiceError(
            422,
            "VALIDATION_ERROR",
            "Provide either prompt, messages, or prompt_template.",
        )

    built: list[tuple[str, str]] = []
    if request.system_prompt:
        built.append(("system", request.system_prompt))
    built.append(("user", request.prompt))
    return built


def run_chat(
    request: ChatRequest,
    *,
    provider_override: LLMProvider | None = None,
) -> ChatResponse:
    provider = provider_override or get_llm_provider(request.provider)
    messages = _build_messages(request)
    started = time.perf_counter()

    result = provider.invoke(
        messages,
        model=request.model,
        temperature=(
            request.temperature
            if request.temperature is not None
            else settings.llm_temperature
        ),
        timeout_seconds=(
            request.timeout_seconds
            if request.timeout_seconds is not None
            else settings.llm_timeout_seconds
        ),
        max_retries=(
            request.max_retries
            if request.max_retries is not None
            else settings.llm_max_retries
        ),
        response_schema=request.response_schema,
    )

    latency_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "LLM chat completed",
        extra={
            "fields": {
                "provider": result.provider,
                "model": result.model,
                "latencyMs": latency_ms,
                "retriesUsed": result.retries_used,
                "totalTokens": result.usage.total_tokens,
            }
        },
    )

    return ChatResponse(
        provider=result.provider,
        model=result.model,
        content=result.content,
        structured_output=result.structured_output,
        usage=result.usage,
        latency_ms=latency_ms,
        retries_used=result.retries_used,
    )

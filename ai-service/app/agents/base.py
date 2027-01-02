import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError

from app.config import settings
from app.errors import AIServiceError
from app.providers.base import (
    EmbeddingProvider,
    LLMProvider,
    LLMResult,
    ProviderError,
    StructuredOutputError,
)
from app.providers.factory import get_llm_provider
from app.schemas.llm import TokenUsage
from app.services.vector_store import KnowledgeVectorStore
from app.tools.interfaces import ToolRegistry
from app.workflows.state import (
    AgentName,
    ExecutionRecord,
    MultiAgentWorkflowState,
    WorkflowError,
    utc_now_iso,
)

logger = logging.getLogger(__name__)

_SOURCE_ID_RE = re.compile(r"\b(S\d+)\b")


@dataclass
class AgentDependencies:
    tool_registry: ToolRegistry
    vector_store: KnowledgeVectorStore | None = None
    embedding_provider: EmbeddingProvider | None = None
    llm_provider: LLMProvider | None = None


def resolve_llm(state: MultiAgentWorkflowState, deps: AgentDependencies) -> LLMProvider:
    if deps.llm_provider is not None:
        return deps.llm_provider
    return get_llm_provider(state.get("provider"))


def _parse_json_object(raw_text: str) -> dict[str, Any] | None:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3:
            text = "\n".join(lines[1:-1]).strip()
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None


def invoke_structured_agent_llm[TModel: BaseModel](
    *,
    state: MultiAgentWorkflowState,
    deps: AgentDependencies,
    messages: list[tuple[str, str]],
    output_model: type[TModel],
) -> tuple[TModel, LLMResult]:
    provider = resolve_llm(state, deps)
    schema = output_model.model_json_schema()
    result = provider.invoke(
        messages,
        model=state.get("model"),
        temperature=settings.llm_temperature,
        timeout_seconds=float(
            state.get("timeout_seconds") or settings.llm_timeout_seconds
        ),
        max_retries=int(
            state.get("max_retries")
            if state.get("max_retries") is not None
            else settings.llm_max_retries
        ),
        response_schema=schema,
    )

    payload = result.structured_output
    if not isinstance(payload, dict):
        payload = _parse_json_object(result.content)
    if not isinstance(payload, dict):
        raise StructuredOutputError(provider.name)

    try:
        parsed = output_model.model_validate(payload)
    except ValidationError as exc:
        raise StructuredOutputError(provider.name) from exc

    return parsed, result


def filter_verified_citations(
    cited_ids: list[str], available_source_ids: set[str]
) -> list[str]:
    """Strip any fabricated source ID not present in retrieved workspace sources."""
    verified: list[str] = []
    for raw in cited_ids or []:
        matches = _SOURCE_ID_RE.findall(str(raw))
        candidates = matches if matches else [str(raw).strip()]
        for sid in candidates:
            if sid in available_source_ids and sid not in verified:
                verified.append(sid)
    return verified


def strip_unverified_inline_citations(text: str, available_source_ids: set[str]) -> str:
    def _replace(match: re.Match[str]) -> str:
        sid = match.group(1)
        return match.group(0) if sid in available_source_ids else ""

    cleaned = re.sub(r"\[(S\d+)\]", _replace, text or "")
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"[ \t]+([.,;:!?])", r"\1", cleaned)
    return cleaned.strip()


def make_execution_record(
    *,
    agent: AgentName,
    status: str,
    started_at: str,
    started_perf: float,
    attempts: int = 1,
    llm_result: LLMResult | None = None,
    summary: str | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    return ExecutionRecord(
        agent=agent,
        status=status,
        started_at=started_at,
        duration_ms=int((time.perf_counter() - started_perf) * 1000),
        attempts=attempts,
        provider=llm_result.provider if llm_result else None,
        model=llm_result.model if llm_result else None,
        usage=llm_result.usage if llm_result else TokenUsage(),
        summary=summary,
        error=error,
    ).model_dump()


def make_workflow_error(agent: AgentName, exc: Exception) -> dict[str, Any]:
    if isinstance(exc, AIServiceError):
        retryable = isinstance(exc, ProviderError) and exc.retryable
        return WorkflowError(
            agent=agent,
            code=exc.code,
            message=exc.message,
            retryable=retryable,
        ).model_dump()
    return WorkflowError(
        agent=agent,
        code=exc.__class__.__name__.upper(),
        message=str(exc) or "Agent execution failed",
        retryable=False,
    ).model_dump()


def log_agent_event(agent: AgentName, event: str, state: MultiAgentWorkflowState) -> None:
    logger.info(
        "Multi-agent %s: %s",
        agent,
        event,
        extra={
            "fields": {
                "threadId": state.get("thread_id"),
                "workspaceId": (state.get("workspace") or {}).get("workspace_id"),
                "agent": agent,
            }
        },
    )


def now_perf() -> tuple[str, float]:
    return utc_now_iso(), time.perf_counter()

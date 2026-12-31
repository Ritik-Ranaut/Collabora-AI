from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field


@dataclass
class ToolExecutionResult:
    tool_name: str
    success: bool
    output: Any = None
    error: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


class KnowledgeSearchToolInput(BaseModel):
    workspace_id: str = Field(description="Workspace scope for retrieval")
    query: str = Field(description="Semantic search query")
    problem_id: str | None = Field(default=None, description="Optional problem filter")
    top_k: int = Field(default=5, ge=1, le=20)


class ToolRegistry:
    """Registry for reusable LangChain tools exposed to future multi-agent graphs."""

    def __init__(self) -> None:
        self._tools: dict[str, StructuredTool] = {}

    def register(self, tool: StructuredTool) -> None:
        self._tools[tool.name] = tool

    def get(self, name: str) -> StructuredTool | None:
        return self._tools.get(name)

    def list_tools(self) -> list[dict[str, str]]:
        return [
            {"name": tool.name, "description": tool.description}
            for tool in self._tools.values()
        ]


def build_knowledge_search_tool(
    search_fn: Callable[..., Any],
) -> StructuredTool:
    def _run(
        workspace_id: str,
        query: str,
        problem_id: str | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        return search_fn(
            workspace_id=workspace_id,
            query=query,
            problem_id=problem_id,
            top_k=top_k,
        )

    return StructuredTool.from_function(
        func=_run,
        name="knowledge_search",
        description=(
            "Search verified documents and evidence chunks strictly within a "
            "single COLLABORA AI workspace."
        ),
        args_schema=KnowledgeSearchToolInput,
    )

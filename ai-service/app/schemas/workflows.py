from typing import Any, Literal

from pydantic import BaseModel, Field


class WorkflowRunRequest(BaseModel):
    thread_id: str | None = Field(default=None, min_length=1, max_length=160)
    workspace_id: str = Field(min_length=1, max_length=120)
    authorized_workspace_ids: list[str] = Field(default_factory=list)
    actor_id: str | None = Field(default=None, max_length=120)
    workspace_name: str | None = Field(default=None, max_length=200)
    problem_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(min_length=1, max_length=20000)
    domain: str | None = Field(default=None, max_length=120)
    objectives: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    stakeholders: list[str] = Field(default_factory=list)
    document_ids: list[str] = Field(default_factory=list)
    raw_csv_data: str | None = Field(default=None, max_length=200000)
    csv_filename: str | None = Field(default=None, max_length=255)
    metadata: dict[str, Any] = Field(default_factory=dict)
    max_research_iterations: int = Field(default=2, ge=0, le=3)
    max_revisions: int = Field(default=1, ge=0, le=2)
    provider: Literal["gemini", "ollama"] | None = None
    model: str | None = Field(default=None, max_length=120)
    max_retries: int = Field(default=2, ge=0, le=4)
    timeout_seconds: float = Field(default=30.0, gt=0, le=180)


class WorkflowResumeRequest(BaseModel):
    decision: Literal["approved", "rejected", "revision_requested"]
    reviewer_id: str | None = Field(default=None, max_length=120)
    comment: str | None = Field(default=None, max_length=4000)
    selected_option_id: str | None = Field(default=None, max_length=120)

from datetime import UTC, datetime
from operator import add
from typing import Annotated, Any, Literal, TypedDict

from pydantic import BaseModel, Field

from app.schemas.llm import TokenUsage

AgentName = Literal[
    "master_orchestrator",
    "problem_analyst",
    "research_agent",
    "data_analyst",
    "critical_reviewer",
    "solution_planner",
]

WorkflowStatus = Literal[
    "initialized",
    "running",
    "awaiting_approval",
    "completed",
    "rejected",
    "failed",
]

ApprovalDecision = Literal[
    "pending",
    "approved",
    "rejected",
    "revision_requested",
]


def utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _merge_evidence_refs(
    existing: list[dict[str, Any]], incoming: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Deduplicate evidence references by chunk_id while preserving order."""
    seen: dict[str, dict[str, Any]] = {}
    ordered_keys: list[str] = []
    for item in existing + incoming:
        key = item.get("chunk_id") or f"{item.get('document_id')}:{item.get('source_id')}"
        if key not in seen:
            ordered_keys.append(key)
            seen[key] = item
        elif item.get("score", 0.0) > seen[key].get("score", 0.0):
            seen[key] = item
    result = []
    for idx, key in enumerate(ordered_keys, start=1):
        entry = dict(seen[key])
        entry.setdefault("source_id", f"S{idx}")
        result.append(entry)
    return result


class WorkspaceContext(BaseModel):
    workspace_id: str = Field(min_length=1, max_length=120)
    authorized_workspace_ids: list[str] = Field(default_factory=list)
    actor_id: str | None = Field(default=None, max_length=120)
    workspace_name: str | None = Field(default=None, max_length=200)


class ProblemContext(BaseModel):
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


class AgentTask(BaseModel):
    task_id: str
    agent: AgentName
    objective: str
    query: str | None = None
    status: Literal["pending", "running", "completed", "failed", "skipped"] = "pending"
    attempts: int = 0
    error: str | None = None


class ProblemAnalysisOutput(BaseModel):
    summary: str
    root_causes: list[str] = Field(default_factory=list)
    objectives: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    subtasks: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    confidence: Literal["high", "medium", "low"] = "medium"


class EvidenceReference(BaseModel):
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


class ResearchFindings(BaseModel):
    summary: str
    key_facts: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    evidence_gaps: list[str] = Field(default_factory=list)
    cited_source_ids: list[str] = Field(default_factory=list)
    queries_executed: list[str] = Field(default_factory=list)
    confidence_level: Literal["high", "medium", "low", "insufficient"] = "insufficient"
    has_sufficient_evidence: bool = False


class DataMetric(BaseModel):
    column: str
    count: int
    missing_count: int = 0
    mean: float
    median: float
    min_value: float
    max_value: float
    std_dev: float
    trend: Literal["increasing", "decreasing", "stable", "insufficient_points"] = (
        "insufficient_points"
    )


class DataAnomaly(BaseModel):
    column: str
    row_index: int
    value: float
    reason: str
    severity: Literal["low", "medium", "high"] = "medium"


class DataAnalysisOutput(BaseModel):
    summary: str
    has_structured_data: bool = False
    filename: str | None = None
    row_count: int = 0
    columns: list[str] = Field(default_factory=list)
    metrics: list[DataMetric] = Field(default_factory=list)
    trends: list[str] = Field(default_factory=list)
    anomalies: list[DataAnomaly] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class RiskItem(BaseModel):
    title: str
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    likelihood: Literal["low", "medium", "high"] = "medium"
    mitigation: str


class ReviewerFeedback(BaseModel):
    decision: Literal["approve", "request_research"] = "approve"
    critique_summary: str
    challenged_assumptions: list[str] = Field(default_factory=list)
    missing_evidence: list[str] = Field(default_factory=list)
    risks: list[RiskItem] = Field(default_factory=list)
    additional_research_queries: list[str] = Field(default_factory=list)
    quality_score: float = Field(default=0.5, ge=0.0, le=1.0)


class SolutionOption(BaseModel):
    option_id: str
    title: str
    summary: str
    estimated_cost: str
    resources_required: list[str] = Field(default_factory=list)
    timeline: str
    feasibility_score: float = Field(default=0.5, ge=0.0, le=1.0)
    impact_score: float = Field(default=0.5, ge=0.0, le=1.0)
    risk_level: Literal["low", "medium", "high"] = "medium"
    pros: list[str] = Field(default_factory=list)
    cons: list[str] = Field(default_factory=list)
    evidence_refs: list[str] = Field(default_factory=list)
    recommended: bool = False


class SolutionPlan(BaseModel):
    summary: str
    recommended_option_id: str | None = None
    options: list[SolutionOption] = Field(default_factory=list)
    implementation_steps: list[str] = Field(default_factory=list)
    uncertainties: list[str] = Field(default_factory=list)
    requires_human_approval: bool = True


class ApprovalState(BaseModel):
    status: ApprovalDecision = "pending"
    reviewer_id: str | None = None
    comment: str | None = None
    selected_option_id: str | None = None
    decided_at: str | None = None


class ExecutionRecord(BaseModel):
    agent: AgentName
    status: Literal["completed", "failed", "skipped", "interrupted"]
    started_at: str
    duration_ms: int = 0
    attempts: int = 1
    provider: str | None = None
    model: str | None = None
    usage: TokenUsage = Field(default_factory=TokenUsage)
    summary: str | None = None
    error: str | None = None


class WorkflowError(BaseModel):
    agent: AgentName
    code: str
    message: str
    retryable: bool = False
    timestamp: str = Field(default_factory=utc_now_iso)


class MultiAgentWorkflowState(TypedDict, total=False):
    thread_id: str
    workflow_status: WorkflowStatus
    workspace: dict[str, Any]
    problem: dict[str, Any]
    objectives: list[str]
    constraints: list[str]
    assumptions: Annotated[list[str], add]
    agent_tasks: list[dict[str, Any]]
    problem_analysis: dict[str, Any] | None
    research_findings: dict[str, Any] | None
    evidence_refs: Annotated[list[dict[str, Any]], _merge_evidence_refs]
    data_analysis: dict[str, Any] | None
    aggregated_findings: dict[str, Any] | None
    reviewer_feedback: dict[str, Any] | None
    risks: list[dict[str, Any]]
    proposed_solutions: dict[str, Any] | None
    approval: dict[str, Any]
    final_result: dict[str, Any] | None
    research_iteration: int
    max_research_iterations: int
    pending_research_queries: list[str]
    revision_iteration: int
    max_revisions: int
    provider: str | None
    model: str | None
    max_retries: int
    timeout_seconds: float
    execution_history: Annotated[list[dict[str, Any]], add]
    errors: Annotated[list[dict[str, Any]], add]


def build_initial_state(
    *,
    thread_id: str,
    workspace: WorkspaceContext,
    problem: ProblemContext,
    max_research_iterations: int = 2,
    max_revisions: int = 1,
    provider: str | None = None,
    model: str | None = None,
    max_retries: int = 2,
    timeout_seconds: float = 30.0,
) -> MultiAgentWorkflowState:
    authorized = list(
        dict.fromkeys(
            workspace.authorized_workspace_ids
            if workspace.authorized_workspace_ids
            else [workspace.workspace_id]
        )
    )
    if workspace.workspace_id not in authorized:
        raise PermissionError(
            "Caller is not authorized to run workflows for this workspace."
        )

    ws_dump = workspace.model_copy(
        update={"authorized_workspace_ids": authorized}
    ).model_dump()

    return MultiAgentWorkflowState(
        thread_id=thread_id,
        workflow_status="initialized",
        workspace=ws_dump,
        problem=problem.model_dump(),
        objectives=list(problem.objectives),
        constraints=list(problem.constraints),
        assumptions=[],
        agent_tasks=[],
        problem_analysis=None,
        research_findings=None,
        evidence_refs=[],
        data_analysis=None,
        aggregated_findings=None,
        reviewer_feedback=None,
        risks=[],
        proposed_solutions=None,
        approval=ApprovalState().model_dump(),
        final_result=None,
        research_iteration=0,
        max_research_iterations=max(0, min(max_research_iterations, 3)),
        pending_research_queries=[],
        revision_iteration=0,
        max_revisions=max(0, min(max_revisions, 2)),
        provider=provider,
        model=model,
        max_retries=max(0, min(max_retries, 4)),
        timeout_seconds=timeout_seconds,
        execution_history=[],
        errors=[],
    )

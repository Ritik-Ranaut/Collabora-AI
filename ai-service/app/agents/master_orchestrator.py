from app.agents.base import (
    log_agent_event,
    make_execution_record,
    now_perf,
)
from app.tools.agent_tools import assert_workspace_authorized
from app.workflows.state import AgentTask, MultiAgentWorkflowState


def initialize_workflow_node(state: MultiAgentWorkflowState) -> dict:
    started_at, started_perf = now_perf()
    workspace = state.get("workspace") or {}
    problem = state.get("problem") or {}
    assert_workspace_authorized(
        str(workspace.get("workspace_id", "")),
        list(workspace.get("authorized_workspace_ids") or []),
        "master_orchestrator",
    )
    log_agent_event("master_orchestrator", "initialized workflow", state)

    return {
        "workflow_status": "running",
        "execution_history": [
            make_execution_record(
                agent="master_orchestrator",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                summary=f"Initialized workflow for problem '{problem.get('title', '')}'.",
            )
        ],
    }


def decompose_tasks_node(state: MultiAgentWorkflowState) -> dict:
    started_at, started_perf = now_perf()
    problem = state.get("problem") or {}
    analysis = state.get("problem_analysis") or {}
    subtasks = list(analysis.get("subtasks") or [])
    title = str(problem.get("title", "")).strip()
    description = str(problem.get("description", "")).strip()

    research_query = subtasks[0] if subtasks else f"{title} {description[:240]}".strip()
    has_csv = bool((problem.get("raw_csv_data") or "").strip())

    tasks = [
        AgentTask(
            task_id="task-research-1",
            agent="research_agent",
            objective="Retrieve and synthesize workspace evidence via RAG.",
            query=research_query,
            status="pending",
        ).model_dump(),
        AgentTask(
            task_id="task-data-1",
            agent="data_analyst",
            objective=(
                "Analyze uploaded CSV dataset for metrics, trends, and anomalies."
                if has_csv
                else "Verify whether structured CSV data is attached."
            ),
            status="pending" if has_csv else "skipped",
        ).model_dump(),
    ]

    log_agent_event("master_orchestrator", "decomposed parallel tasks", state)

    return {
        "agent_tasks": tasks,
        "pending_research_queries": [research_query],
        "execution_history": [
            make_execution_record(
                agent="master_orchestrator",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                summary=(
                    f"Assigned parallel research and data tasks (csv_attached={has_csv})."
                ),
            )
        ],
    }


def aggregate_findings_node(state: MultiAgentWorkflowState) -> dict:
    started_at, started_perf = now_perf()
    research = state.get("research_findings") or {}
    data_analysis = state.get("data_analysis") or {}
    evidence_refs = list(state.get("evidence_refs") or [])

    aggregated = {
        "research_summary": research.get("summary", ""),
        "evidence_count": len(evidence_refs),
        "research_confidence": research.get("confidence_level", "insufficient"),
        "has_sufficient_evidence": bool(research.get("has_sufficient_evidence")),
        "has_structured_data": bool(data_analysis.get("has_structured_data")),
        "data_row_count": int(data_analysis.get("row_count", 0)),
        "data_anomalies_count": len(data_analysis.get("anomalies") or []),
        "error_count": len(state.get("errors") or []),
    }

    log_agent_event("master_orchestrator", "aggregated parallel findings", state)

    return {
        "aggregated_findings": aggregated,
        "execution_history": [
            make_execution_record(
                agent="master_orchestrator",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                summary=(
                    f"Aggregated {aggregated['evidence_count']} evidence refs and "
                    f"{aggregated['data_row_count']} CSV rows."
                ),
            )
        ],
    }


def finalize_workflow_node(state: MultiAgentWorkflowState) -> dict:
    started_at, started_perf = now_perf()
    approval = state.get("approval") or {}
    decision = approval.get("status", "pending")
    solutions = state.get("proposed_solutions") or {}
    reviewer = state.get("reviewer_feedback") or {}

    if decision == "approved":
        workflow_status = "completed"
    elif decision == "rejected":
        workflow_status = "rejected"
    else:
        workflow_status = "awaiting_approval"

    selected_id = approval.get("selected_option_id") or solutions.get(
        "recommended_option_id"
    )
    selected_option = None
    for opt in solutions.get("options") or []:
        if opt.get("option_id") == selected_id:
            selected_option = opt
            break

    total_tokens = sum(
        int(((rec.get("usage") or {}).get("total_tokens")) or 0)
        for rec in (state.get("execution_history") or [])
    )
    total_duration_ms = sum(
        int(rec.get("duration_ms") or 0) for rec in (state.get("execution_history") or [])
    )

    final_result = {
        "status": workflow_status,
        "approval": approval,
        "selected_option": selected_option,
        "solution_summary": solutions.get("summary"),
        "reviewer_quality_score": reviewer.get("quality_score"),
        "evidence_count": len(state.get("evidence_refs") or []),
        "risk_count": len(state.get("risks") or []),
        "total_tokens": total_tokens,
        "total_duration_ms": total_duration_ms,
        "autonomous_execution_blocked": True,
    }

    log_agent_event("master_orchestrator", f"finalized ({workflow_status})", state)

    return {
        "workflow_status": workflow_status,
        "final_result": final_result,
        "execution_history": [
            make_execution_record(
                agent="master_orchestrator",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                summary=f"Workflow finalized with status '{workflow_status}'.",
            )
        ],
    }

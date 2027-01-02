from collections.abc import Iterator
from functools import partial
from typing import Any

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from app.agents import (
    aggregate_findings_node,
    critical_reviewer_node,
    data_analyst_node,
    decompose_tasks_node,
    finalize_workflow_node,
    initialize_workflow_node,
    problem_analyst_node,
    research_agent_node,
    solution_planner_node,
)
from app.agents.base import (
    AgentDependencies,
    log_agent_event,
    make_execution_record,
    now_perf,
)
from app.errors import AIServiceError
from app.workflows.events import (
    NODE_METADATA,
    build_workflow_event,
    extract_events_for_node_update,
    extract_topology_from_graph,
)
from app.workflows.state import (
    ApprovalState,
    MultiAgentWorkflowState,
    ProblemContext,
    WorkspaceContext,
    build_initial_state,
    utc_now_iso,
)

_VALID_DECISIONS = {"approved", "rejected", "revision_requested"}


def _human_approval_node(state: MultiAgentWorkflowState) -> dict:
    started_at, started_perf = now_perf()
    solutions = state.get("proposed_solutions") or {}
    reviewer = state.get("reviewer_feedback") or {}

    approval_payload = {
        "thread_id": state.get("thread_id"),
        "workspace_id": (state.get("workspace") or {}).get("workspace_id"),
        "problem_title": (state.get("problem") or {}).get("title"),
        "message": (
            "Human approval is required before finalizing or acting on "
            "AI-generated solution recommendations."
        ),
        "recommended_option_id": solutions.get("recommended_option_id"),
        "options": solutions.get("options") or [],
        "reviewer_quality_score": reviewer.get("quality_score"),
        "risks": state.get("risks") or [],
        "allowed_decisions": sorted(_VALID_DECISIONS),
    }

    resume_value = interrupt(approval_payload)
    if not isinstance(resume_value, dict):
        raise AIServiceError(
            422,
            "INVALID_APPROVAL_DECISION",
            "Approval resume payload must be a JSON object.",
        )

    raw_decision = str(resume_value.get("decision") or "").strip().lower()
    if raw_decision not in _VALID_DECISIONS:
        raise AIServiceError(
            422,
            "INVALID_APPROVAL_DECISION",
            "decision must be 'approved', 'rejected', or 'revision_requested'.",
        )

    approval = ApprovalState(
        status=raw_decision,
        reviewer_id=resume_value.get("reviewer_id"),
        comment=resume_value.get("comment"),
        selected_option_id=resume_value.get("selected_option_id")
        or solutions.get("recommended_option_id"),
        decided_at=utc_now_iso(),
    ).model_dump()

    log_agent_event("master_orchestrator", f"human approval: {raw_decision}", state)
    return {
        "approval": approval,
        "execution_history": [
            make_execution_record(
                agent="master_orchestrator",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                summary=f"Human approval decision recorded: '{raw_decision}'.",
            )
        ],
    }


def _route_after_review(state: MultiAgentWorkflowState) -> str:
    feedback = state.get("reviewer_feedback") or {}
    decision = feedback.get("decision", "approve")
    iteration = int(state.get("research_iteration") or 0)
    max_iterations = int(state.get("max_research_iterations") or 2)
    extra_queries = list(state.get("pending_research_queries") or [])

    if decision == "request_research" and iteration < max_iterations and extra_queries:
        return "research"
    return "plan"


def _route_after_approval(state: MultiAgentWorkflowState) -> str:
    approval = state.get("approval") or {}
    status = approval.get("status", "pending")
    rev_iter = int(state.get("revision_iteration") or 0)
    max_rev = int(state.get("max_revisions") or 1)

    if status == "revision_requested" and rev_iter < max_rev:
        return "revise"
    return "finalize"


def compile_multi_agent_graph(
    *,
    deps: AgentDependencies,
    checkpointer: BaseCheckpointSaver,
):
    builder = StateGraph(MultiAgentWorkflowState)

    builder.add_node("orchestrator_init", initialize_workflow_node)
    builder.add_node("problem_analyst", partial(problem_analyst_node, deps=deps))
    builder.add_node("task_decomposition", decompose_tasks_node)
    builder.add_node("research_agent", partial(research_agent_node, deps=deps))
    builder.add_node("data_analyst", partial(data_analyst_node, deps=deps))
    builder.add_node("findings_aggregation", aggregate_findings_node)
    builder.add_node("critical_reviewer", partial(critical_reviewer_node, deps=deps))
    builder.add_node("solution_planner", partial(solution_planner_node, deps=deps))
    builder.add_node("human_approval", _human_approval_node)
    builder.add_node("orchestrator_finalize", finalize_workflow_node)

    # Sequential analysis & decomposition
    builder.add_edge(START, "orchestrator_init")
    builder.add_edge("orchestrator_init", "problem_analyst")
    builder.add_edge("problem_analyst", "task_decomposition")

    # Parallel fan-out & fan-in
    builder.add_edge("task_decomposition", "research_agent")
    builder.add_edge("task_decomposition", "data_analyst")
    builder.add_edge("research_agent", "findings_aggregation")
    builder.add_edge("data_analyst", "findings_aggregation")

    # Critical review + bounded conditional research loop
    builder.add_edge("findings_aggregation", "critical_reviewer")
    builder.add_conditional_edges(
        "critical_reviewer",
        _route_after_review,
        {
            "research": "research_agent",
            "plan": "solution_planner",
        },
    )

    # Human approval checkpoint (interrupt) + conditional revision or finalize
    builder.add_edge("solution_planner", "human_approval")
    builder.add_conditional_edges(
        "human_approval",
        _route_after_approval,
        {
            "revise": "solution_planner",
            "finalize": "orchestrator_finalize",
        },
    )
    builder.add_edge("orchestrator_finalize", END)

    return builder.compile(checkpointer=checkpointer)


def _format_snapshot(
    thread_id: str, result: dict[str, Any], pending_interrupt: Any = None
) -> dict[str, Any]:
    is_interrupted = pending_interrupt is not None
    status = "awaiting_approval" if is_interrupted else result.get("workflow_status")

    interrupt_data = None
    if is_interrupted:
        first = (
            pending_interrupt[0]
            if isinstance(pending_interrupt, list | tuple)
            else pending_interrupt
        )
        interrupt_data = getattr(first, "value", first)

    return {
        "thread_id": thread_id,
        "workflow_status": status,
        "interrupted": is_interrupted,
        "pending_approval": interrupt_data,
        "workspace_id": (result.get("workspace") or {}).get("workspace_id"),
        "problem": result.get("problem"),
        "objectives": result.get("objectives") or [],
        "constraints": result.get("constraints") or [],
        "agent_tasks": result.get("agent_tasks") or [],
        "problem_analysis": result.get("problem_analysis"),
        "research_findings": result.get("research_findings"),
        "evidence_refs": result.get("evidence_refs") or [],
        "data_analysis": result.get("data_analysis"),
        "aggregated_findings": result.get("aggregated_findings"),
        "assumptions": result.get("assumptions") or [],
        "reviewer_feedback": result.get("reviewer_feedback"),
        "risks": result.get("risks") or [],
        "proposed_solutions": result.get("proposed_solutions"),
        "approval": result.get("approval"),
        "final_result": result.get("final_result"),
        "research_iteration": int(result.get("research_iteration") or 0),
        "revision_iteration": int(result.get("revision_iteration") or 0),
        "execution_history": result.get("execution_history") or [],
        "errors": result.get("errors") or [],
    }


def start_workflow(
    *,
    graph,
    thread_id: str,
    workspace: WorkspaceContext,
    problem: ProblemContext,
    max_research_iterations: int = 2,
    max_revisions: int = 1,
    provider: str | None = None,
    model: str | None = None,
    max_retries: int = 2,
    timeout_seconds: float = 30.0,
) -> dict[str, Any]:
    try:
        initial_state = build_initial_state(
            thread_id=thread_id,
            workspace=workspace,
            problem=problem,
            max_research_iterations=max_research_iterations,
            max_revisions=max_revisions,
            provider=provider,
            model=model,
            max_retries=max_retries,
            timeout_seconds=timeout_seconds,
        )
    except PermissionError as exc:
        raise AIServiceError(403, "WORKSPACE_ACCESS_DENIED", str(exc)) from exc

    config = {"configurable": {"thread_id": thread_id}}
    result = graph.invoke(initial_state, config=config)
    return _format_snapshot(thread_id, result, result.get("__interrupt__"))


def resume_workflow(
    *,
    graph,
    thread_id: str,
    decision: str,
    reviewer_id: str | None = None,
    comment: str | None = None,
    selected_option_id: str | None = None,
) -> dict[str, Any]:
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = graph.get_state(config)
    if not snapshot or not snapshot.values:
        raise AIServiceError(404, "WORKFLOW_NOT_FOUND", "Workflow thread not found.")

    resume_payload = {
        "decision": decision,
        "reviewer_id": reviewer_id,
        "comment": comment,
        "selected_option_id": selected_option_id,
    }
    result = graph.invoke(Command(resume=resume_payload), config=config)
    return _format_snapshot(thread_id, result, result.get("__interrupt__"))


def get_workflow_state(*, graph, thread_id: str) -> dict[str, Any]:
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = graph.get_state(config)
    if not snapshot or not snapshot.values:
        raise AIServiceError(404, "WORKFLOW_NOT_FOUND", "Workflow thread not found.")

    pending = None
    if snapshot.tasks:
        interrupts = [intr for task in snapshot.tasks for intr in (task.interrupts or ())]
        if interrupts:
            pending = interrupts

    return _format_snapshot(thread_id, dict(snapshot.values), pending)


def get_graph_mermaid(graph) -> str:
    return graph.get_graph().draw_mermaid()


def get_graph_topology(graph) -> dict[str, Any]:
    return extract_topology_from_graph(graph)


def _predict_next_nodes(node_id: str, node_output: dict[str, Any]) -> list[str]:
    if node_id == "orchestrator_init":
        return ["problem_analyst"]
    if node_id == "problem_analyst":
        return ["task_decomposition"]
    if node_id == "task_decomposition":
        return ["research_agent", "data_analyst"]
    if node_id == "findings_aggregation":
        return ["critical_reviewer"]
    if node_id == "critical_reviewer":
        fb = node_output.get("reviewer_feedback") or {}
        if fb.get("decision") == "request_research" and node_output.get(
            "pending_research_queries"
        ):
            return ["research_agent"]
        return ["solution_planner"]
    if node_id == "solution_planner":
        return ["human_approval"]
    return []


def _stream_graph_execution(
    *,
    graph,
    graph_input: Any,
    thread_id: str,
    workspace_id: str,
    problem_id: str,
    initial_events: list[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    config = {"configurable": {"thread_id": thread_id}}
    for event in initial_events:
        yield {"kind": "event", "event": event}

    # Emit start for the entry node before streaming superstep updates.
    if isinstance(graph_input, dict):
        yield {
            "kind": "event",
            "event": build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=thread_id,
                agent_id=NODE_METADATA["orchestrator_init"]["agent_id"],
                event_type="agent.started",
                payload={"node_id": "orchestrator_init", "status": "running"},
            ),
        }

    for update in graph.stream(graph_input, config=config, stream_mode="updates"):
        if not isinstance(update, dict):
            continue

        if "__interrupt__" in update:
            raw_intr = update["__interrupt__"]
            first = raw_intr[0] if isinstance(raw_intr, list | tuple) else raw_intr
            intr_value = getattr(first, "value", first)
            yield {
                "kind": "event",
                "event": build_workflow_event(
                    workspace_id=workspace_id,
                    problem_id=problem_id,
                    workflow_id=thread_id,
                    agent_id="master_orchestrator",
                    event_type="approval.requested",
                    payload={
                        "node_id": "human_approval",
                        "status": "awaiting_approval",
                        "approval_prompt": intr_value,
                    },
                ),
            }
            continue

        for node_id, node_output in update.items():
            if not isinstance(node_output, dict):
                continue
            for evt in extract_events_for_node_update(
                node_id=node_id,
                node_output=node_output,
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=thread_id,
            ):
                yield {"kind": "event", "event": evt}

            for next_node in _predict_next_nodes(node_id, node_output):
                if next_node == "human_approval":
                    continue
                meta = NODE_METADATA.get(next_node, {})
                yield {
                    "kind": "event",
                    "event": build_workflow_event(
                        workspace_id=workspace_id,
                        problem_id=problem_id,
                        workflow_id=thread_id,
                        agent_id=meta.get("agent_id", next_node),
                        event_type="agent.started",
                        payload={"node_id": next_node, "status": "running"},
                    ),
                }

    snapshot = get_workflow_state(graph=graph, thread_id=thread_id)
    yield {"kind": "snapshot", "snapshot": snapshot}


def stream_workflow(
    *,
    graph,
    thread_id: str,
    workspace: WorkspaceContext,
    problem: ProblemContext,
    max_research_iterations: int = 2,
    max_revisions: int = 1,
    provider: str | None = None,
    model: str | None = None,
    max_retries: int = 2,
    timeout_seconds: float = 30.0,
) -> Iterator[dict[str, Any]]:
    try:
        initial_state = build_initial_state(
            thread_id=thread_id,
            workspace=workspace,
            problem=problem,
            max_research_iterations=max_research_iterations,
            max_revisions=max_revisions,
            provider=provider,
            model=model,
            max_retries=max_retries,
            timeout_seconds=timeout_seconds,
        )
    except PermissionError as exc:
        raise AIServiceError(403, "WORKSPACE_ACCESS_DENIED", str(exc)) from exc

    init_event = build_workflow_event(
        workspace_id=workspace.workspace_id,
        problem_id=problem.problem_id,
        workflow_id=thread_id,
        agent_id="master_orchestrator",
        event_type="workflow.started",
        payload={
            "title": problem.title,
            "has_csv": bool((problem.raw_csv_data or "").strip()),
            "provider": provider,
            "model": model,
            "topology": get_graph_topology(graph),
        },
    )

    yield from _stream_graph_execution(
        graph=graph,
        graph_input=initial_state,
        thread_id=thread_id,
        workspace_id=workspace.workspace_id,
        problem_id=problem.problem_id,
        initial_events=[init_event],
    )


def stream_resume_workflow(
    *,
    graph,
    thread_id: str,
    decision: str,
    reviewer_id: str | None = None,
    comment: str | None = None,
    selected_option_id: str | None = None,
) -> Iterator[dict[str, Any]]:
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = graph.get_state(config)
    if not snapshot or not snapshot.values:
        raise AIServiceError(404, "WORKFLOW_NOT_FOUND", "Workflow thread not found.")

    values = dict(snapshot.values)
    workspace_id = str((values.get("workspace") or {}).get("workspace_id") or "")
    problem_id = str((values.get("problem") or {}).get("problem_id") or "")

    resume_event = build_workflow_event(
        workspace_id=workspace_id,
        problem_id=problem_id,
        workflow_id=thread_id,
        agent_id="master_orchestrator",
        event_type="workflow.resumed",
        payload={
            "decision": decision,
            "reviewer_id": reviewer_id,
            "comment": comment,
            "selected_option_id": selected_option_id,
        },
    )

    resume_payload = {
        "decision": decision,
        "reviewer_id": reviewer_id,
        "comment": comment,
        "selected_option_id": selected_option_id,
    }
    yield from _stream_graph_execution(
        graph=graph,
        graph_input=Command(resume=resume_payload),
        thread_id=thread_id,
        workspace_id=workspace_id,
        problem_id=problem_id,
        initial_events=[resume_event],
    )

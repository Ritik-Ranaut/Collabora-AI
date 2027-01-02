from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

# Canonical mapping from LangGraph node id -> agent metadata used by React Flow.
NODE_METADATA: dict[str, dict[str, Any]] = {
    "orchestrator_init": {
        "agent_id": "master_orchestrator",
        "label": "Master Orchestrator",
        "role": "Workflow Intake",
        "description": (
            "Validates workspace authorization, initializes shared state, "
            "and launches coordinated problem analysis."
        ),
        "kind": "orchestrator",
        "position": {"x": 20, "y": 170},
    },
    "problem_analyst": {
        "agent_id": "problem_analyst",
        "label": "Problem Analyst",
        "role": "Root Cause & Framing",
        "description": (
            "Identifies root causes, measurable objectives, constraints, "
            "assumptions, and actionable subtasks."
        ),
        "kind": "agent",
        "position": {"x": 240, "y": 170},
    },
    "task_decomposition": {
        "agent_id": "master_orchestrator",
        "label": "Task Decomposition",
        "role": "Parallel Dispatcher",
        "description": (
            "Splits analysis into parallel Research Agent and Data Analyst "
            "workstreams with bounded retries."
        ),
        "kind": "orchestrator",
        "position": {"x": 460, "y": 170},
    },
    "research_agent": {
        "agent_id": "research_agent",
        "label": "Research Agent",
        "role": "RAG Evidence Specialist",
        "description": (
            "Searches authorized workspace knowledge via RAG, verifies "
            "citations, and flags evidence gaps."
        ),
        "kind": "agent",
        "position": {"x": 690, "y": 60},
    },
    "data_analyst": {
        "agent_id": "data_analyst",
        "label": "Data Analyst",
        "role": "Quantitative Specialist",
        "description": (
            "Runs deterministic statistical analysis on attached CSV data "
            "to surface metrics, trends, and anomalies."
        ),
        "kind": "agent",
        "position": {"x": 690, "y": 280},
    },
    "findings_aggregation": {
        "agent_id": "master_orchestrator",
        "label": "Findings Aggregation",
        "role": "Parallel Join",
        "description": (
            "Combines parallel research evidence and quantitative analysis "
            "into a unified review packet."
        ),
        "kind": "orchestrator",
        "position": {"x": 920, "y": 170},
    },
    "critical_reviewer": {
        "agent_id": "critical_reviewer",
        "label": "Critical Reviewer",
        "role": "Quality & Risk Audit",
        "description": (
            "Challenges assumptions, identifies risks, and conditionally "
            "loops back for targeted research."
        ),
        "kind": "agent",
        "position": {"x": 1140, "y": 170},
    },
    "solution_planner": {
        "agent_id": "solution_planner",
        "label": "Solution Planner",
        "role": "Options & Trade-offs",
        "description": (
            "Generates comparative solution options with cost, resources, "
            "feasibility, impact, and risk ratings."
        ),
        "kind": "agent",
        "position": {"x": 1360, "y": 170},
    },
    "human_approval": {
        "agent_id": "master_orchestrator",
        "label": "Human Approval Gate",
        "role": "Mandatory Checkpoint",
        "description": (
            "Pauses execution via LangGraph interrupt() so a human reviewer "
            "can approve, reject, or request revisions."
        ),
        "kind": "gate",
        "position": {"x": 1580, "y": 170},
    },
    "orchestrator_finalize": {
        "agent_id": "master_orchestrator",
        "label": "Finalize Result",
        "role": "Outcome Summary",
        "description": (
            "Persists final decision, token totals, execution durations, "
            "and blocks autonomous real-world actions."
        ),
        "kind": "orchestrator",
        "position": {"x": 1800, "y": 170},
    },
}


def build_workflow_event(
    *,
    workspace_id: str,
    problem_id: str,
    workflow_id: str,
    event_type: str,
    agent_id: str | None = None,
    payload: dict[str, Any] | None = None,
    event_id: str | None = None,
) -> dict[str, Any]:
    return {
        "event_id": event_id or f"evt-{uuid4()}",
        "workspace_id": str(workspace_id),
        "problem_id": str(problem_id),
        "workflow_id": str(workflow_id),
        "agent_id": agent_id,
        "event_type": event_type,
        "timestamp": datetime.now(UTC).isoformat(),
        "payload": payload or {},
    }


def extract_topology_from_graph(graph) -> dict[str, Any]:
    drawable = graph.get_graph()
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    for node_id in drawable.nodes:
        if node_id in ("__start__", "__end__"):
            continue
        meta = NODE_METADATA.get(node_id, {})
        nodes.append(
            {
                "id": node_id,
                "agent_id": meta.get("agent_id", node_id),
                "label": meta.get("label", node_id.replace("_", " ").title()),
                "role": meta.get("role", "Workflow Step"),
                "description": meta.get("description", ""),
                "kind": meta.get("kind", "agent"),
                "position": meta.get("position", {"x": 0, "y": 0}),
            }
        )

    for idx, edge in enumerate(drawable.edges):
        if edge.source in ("__start__", "__end__") or edge.target in (
            "__start__",
            "__end__",
        ):
            continue
        label = None
        if edge.conditional:
            if edge.source == "critical_reviewer" and edge.target == "research_agent":
                label = "More research"
            elif edge.source == "critical_reviewer" and edge.target == "solution_planner":
                label = "Approved"
            elif edge.source == "human_approval" and edge.target == "solution_planner":
                label = "Revise"
            elif (
                edge.source == "human_approval" and edge.target == "orchestrator_finalize"
            ):
                label = "Decided"
            elif edge.data:
                label = str(edge.data)
        elif edge.source == "task_decomposition":
            label = "Parallel"

        edges.append(
            {
                "id": f"e-{idx}-{edge.source}-{edge.target}",
                "source": edge.source,
                "target": edge.target,
                "conditional": bool(edge.conditional),
                "parallel": edge.source == "task_decomposition",
                "label": label,
            }
        )

    return {"nodes": nodes, "edges": edges}


def extract_events_for_node_update(
    *,
    node_id: str,
    node_output: dict[str, Any],
    workspace_id: str,
    problem_id: str,
    workflow_id: str,
) -> list[dict[str, Any]]:
    meta = NODE_METADATA.get(node_id, {})
    agent_id = meta.get("agent_id", node_id)
    events: list[dict[str, Any]] = []
    history = node_output.get("execution_history") or []
    latest_rec = history[-1] if history else {}
    errors = node_output.get("errors") or []
    node_status = latest_rec.get("status", "completed")

    if node_status == "failed" or errors:
        err = errors[-1] if errors else {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="agent.failed",
                payload={
                    "node_id": node_id,
                    "status": "failed",
                    "duration_ms": latest_rec.get("duration_ms", 0),
                    "attempts": latest_rec.get("attempts", 1),
                    "error": err.get("message") or latest_rec.get("error"),
                    "code": err.get("code") or "AGENT_ERROR",
                },
            )
        )
        return events

    base_payload = {
        "node_id": node_id,
        "status": node_status,
        "duration_ms": latest_rec.get("duration_ms", 0),
        "attempts": latest_rec.get("attempts", 1),
        "summary": latest_rec.get("summary"),
        "usage": latest_rec.get("usage") or {},
        "provider": latest_rec.get("provider"),
        "model": latest_rec.get("model"),
    }

    if node_id == "task_decomposition":
        tasks = node_output.get("agent_tasks") or []
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="task.assigned",
                payload={**base_payload, "tasks": tasks},
            )
        )
    elif node_id == "research_agent":
        refs = node_output.get("evidence_refs") or []
        if refs:
            events.append(
                build_workflow_event(
                    workspace_id=workspace_id,
                    problem_id=problem_id,
                    workflow_id=workflow_id,
                    agent_id=agent_id,
                    event_type="evidence.discovered",
                    payload={
                        "node_id": node_id,
                        "count": len(refs),
                        "sources": [
                            {
                                "source_id": r.get("source_id"),
                                "document_id": r.get("document_id"),
                                "title": r.get("title"),
                                "filename": r.get("filename"),
                                "score": r.get("score"),
                            }
                            for r in refs[:10]
                        ],
                    },
                )
            )
        findings = node_output.get("research_findings") or {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="research.completed",
                payload={
                    **base_payload,
                    "confidence_level": findings.get("confidence_level"),
                    "has_sufficient_evidence": findings.get("has_sufficient_evidence"),
                    "evidence_count": len(refs),
                    "iteration": node_output.get("research_iteration"),
                    "findings": findings,
                },
            )
        )
    elif node_id == "data_analyst":
        data_analysis = node_output.get("data_analysis") or {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="node.completed",
                payload={
                    **base_payload,
                    "has_structured_data": data_analysis.get("has_structured_data"),
                    "row_count": data_analysis.get("row_count", 0),
                    "anomalies_count": len(data_analysis.get("anomalies") or []),
                    "output": data_analysis,
                },
            )
        )
    elif node_id == "critical_reviewer":
        feedback = node_output.get("reviewer_feedback") or {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="reviewer.feedback",
                payload={
                    **base_payload,
                    "decision": feedback.get("decision"),
                    "quality_score": feedback.get("quality_score"),
                    "risks_count": len(feedback.get("risks") or []),
                    "feedback": feedback,
                },
            )
        )
    elif node_id == "solution_planner":
        solutions = node_output.get("proposed_solutions") or {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="node.completed",
                payload={
                    **base_payload,
                    "option_count": len(solutions.get("options") or []),
                    "recommended_option_id": solutions.get("recommended_option_id"),
                    "output": solutions,
                },
            )
        )
    elif node_id == "orchestrator_finalize":
        final_result = node_output.get("final_result") or {}
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="workflow.completed",
                payload={
                    **base_payload,
                    "workflow_status": node_output.get("workflow_status"),
                    "final_result": final_result,
                },
            )
        )
    else:
        output_key = (
            "problem_analysis"
            if node_id == "problem_analyst"
            else "aggregated_findings"
            if node_id == "findings_aggregation"
            else "approval"
            if node_id == "human_approval"
            else None
        )
        events.append(
            build_workflow_event(
                workspace_id=workspace_id,
                problem_id=problem_id,
                workflow_id=workflow_id,
                agent_id=agent_id,
                event_type="node.completed",
                payload={
                    **base_payload,
                    "output": node_output.get(output_key) if output_key else None,
                },
            )
        )

    return events

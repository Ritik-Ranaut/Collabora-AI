import json

from app.agents.base import (
    AgentDependencies,
    invoke_structured_agent_llm,
    log_agent_event,
    make_execution_record,
    make_workflow_error,
    now_perf,
)
from app.prompts.agent_prompts import render_agent_prompt
from app.workflows.state import MultiAgentWorkflowState, ReviewerFeedback


def critical_reviewer_node(
    state: MultiAgentWorkflowState, deps: AgentDependencies
) -> dict:
    started_at, started_perf = now_perf()
    problem = state.get("problem") or {}
    iteration = int(state.get("research_iteration") or 0)
    max_iterations = int(state.get("max_research_iterations") or 2)

    messages = render_agent_prompt(
        "critical_reviewer",
        {
            "title": str(problem.get("title", "")),
            "objectives": ", ".join(state.get("objectives") or []) or "None",
            "constraints": ", ".join(state.get("constraints") or []) or "None",
            "iteration": str(iteration),
            "max_iterations": str(max_iterations),
            "problem_analysis": json.dumps(
                state.get("problem_analysis") or {}, ensure_ascii=True
            ),
            "research_findings": json.dumps(
                state.get("research_findings") or {}, ensure_ascii=True
            ),
            "data_analysis": json.dumps(
                state.get("data_analysis") or {}, ensure_ascii=True
            ),
        },
    )

    try:
        parsed, llm_result = invoke_structured_agent_llm(
            state=state,
            deps=deps,
            messages=messages,
            output_model=ReviewerFeedback,
        )
    except Exception as exc:
        log_agent_event("critical_reviewer", f"failed: {exc.__class__.__name__}", state)
        return {
            "reviewer_feedback": ReviewerFeedback(
                decision="approve",
                critique_summary=(
                    "Automated critique unavailable; proceeding cautiously with "
                    "explicit human review required."
                ),
                missing_evidence=["Automated reviewer step failed; inspect manually."],
                quality_score=0.3,
            ).model_dump(),
            "execution_history": [
                make_execution_record(
                    agent="critical_reviewer",
                    status="failed",
                    started_at=started_at,
                    started_perf=started_perf,
                    error=str(exc),
                )
            ],
            "errors": [make_workflow_error("critical_reviewer", exc)],
        }

    # Enforce bounded research loop so the workflow always terminates.
    decision = parsed.decision
    next_queries = [q.strip() for q in parsed.additional_research_queries if q.strip()]
    if decision == "request_research" and (
        iteration >= max_iterations or not next_queries
    ):
        decision = "approve"
        next_queries = []

    final_feedback = parsed.model_copy(
        update={
            "decision": decision,
            "additional_research_queries": next_queries,
        }
    )

    log_agent_event("critical_reviewer", f"decision={decision}", state)
    return {
        "reviewer_feedback": final_feedback.model_dump(),
        "risks": [r.model_dump() for r in final_feedback.risks],
        "pending_research_queries": next_queries,
        "execution_history": [
            make_execution_record(
                agent="critical_reviewer",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                attempts=llm_result.retries_used + 1,
                llm_result=llm_result,
                summary=(
                    f"Reviewer decision='{decision}' "
                    f"(quality={final_feedback.quality_score:.2f}, "
                    f"risks={len(final_feedback.risks)})."
                ),
            )
        ],
    }

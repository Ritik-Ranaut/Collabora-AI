from app.agents.base import (
    AgentDependencies,
    invoke_structured_agent_llm,
    log_agent_event,
    make_execution_record,
    make_workflow_error,
    now_perf,
)
from app.prompts.agent_prompts import render_agent_prompt
from app.workflows.state import MultiAgentWorkflowState, ProblemAnalysisOutput


def problem_analyst_node(state: MultiAgentWorkflowState, deps: AgentDependencies) -> dict:
    started_at, started_perf = now_perf()
    problem = state.get("problem") or {}

    messages = render_agent_prompt(
        "problem_analyst",
        {
            "title": str(problem.get("title", "")),
            "domain": str(problem.get("domain") or "general"),
            "description": str(problem.get("description", "")),
            "objectives": ", ".join(state.get("objectives") or []) or "Not specified",
            "constraints": ", ".join(state.get("constraints") or []) or "Not specified",
            "stakeholders": ", ".join(problem.get("stakeholders") or [])
            or "Not specified",
        },
    )

    try:
        parsed, llm_result = invoke_structured_agent_llm(
            state=state,
            deps=deps,
            messages=messages,
            output_model=ProblemAnalysisOutput,
        )
    except Exception as exc:
        log_agent_event("problem_analyst", f"failed: {exc.__class__.__name__}", state)
        return {
            "execution_history": [
                make_execution_record(
                    agent="problem_analyst",
                    status="failed",
                    started_at=started_at,
                    started_perf=started_perf,
                    error=str(exc),
                )
            ],
            "errors": [make_workflow_error("problem_analyst", exc)],
        }

    merged_objectives = list(
        dict.fromkeys((state.get("objectives") or []) + parsed.objectives)
    )
    merged_constraints = list(
        dict.fromkeys((state.get("constraints") or []) + parsed.constraints)
    )

    log_agent_event("problem_analyst", "completed analysis", state)
    return {
        "problem_analysis": parsed.model_dump(),
        "objectives": merged_objectives,
        "constraints": merged_constraints,
        "assumptions": parsed.assumptions,
        "execution_history": [
            make_execution_record(
                agent="problem_analyst",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                attempts=llm_result.retries_used + 1,
                llm_result=llm_result,
                summary=(
                    f"Identified {len(parsed.root_causes)} root cause(s) and "
                    f"{len(parsed.subtasks)} subtask(s)."
                ),
            )
        ],
    }

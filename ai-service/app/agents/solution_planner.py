import json

from app.agents.base import (
    AgentDependencies,
    filter_verified_citations,
    invoke_structured_agent_llm,
    log_agent_event,
    make_execution_record,
    make_workflow_error,
    now_perf,
    strip_unverified_inline_citations,
)
from app.prompts.agent_prompts import render_agent_prompt
from app.workflows.state import MultiAgentWorkflowState, SolutionPlan


def solution_planner_node(
    state: MultiAgentWorkflowState, deps: AgentDependencies
) -> dict:
    started_at, started_perf = now_perf()
    problem = state.get("problem") or {}
    refs = list(state.get("evidence_refs") or [])
    available_ids = {r["source_id"] for r in refs if r.get("source_id")}
    approval = state.get("approval") or {}
    revision_comment = str(approval.get("comment") or "None")
    revision_iter = int(state.get("revision_iteration") or 0)

    messages = render_agent_prompt(
        "solution_planner",
        {
            "title": str(problem.get("title", "")),
            "objectives": ", ".join(state.get("objectives") or []) or "None",
            "constraints": ", ".join(state.get("constraints") or []) or "None",
            "available_source_ids": ", ".join(sorted(available_ids)) or "None",
            "problem_analysis": json.dumps(
                state.get("problem_analysis") or {}, ensure_ascii=True
            ),
            "research_findings": json.dumps(
                state.get("research_findings") or {}, ensure_ascii=True
            ),
            "data_analysis": json.dumps(
                state.get("data_analysis") or {}, ensure_ascii=True
            ),
            "reviewer_feedback": json.dumps(
                state.get("reviewer_feedback") or {}, ensure_ascii=True
            ),
            "revision_comment": revision_comment,
        },
    )

    try:
        parsed, llm_result = invoke_structured_agent_llm(
            state=state,
            deps=deps,
            messages=messages,
            output_model=SolutionPlan,
        )
    except Exception as exc:
        log_agent_event("solution_planner", f"failed: {exc.__class__.__name__}", state)
        return {
            "execution_history": [
                make_execution_record(
                    agent="solution_planner",
                    status="failed",
                    started_at=started_at,
                    started_perf=started_perf,
                    error=str(exc),
                )
            ],
            "errors": [make_workflow_error("solution_planner", exc)],
        }

    # Verify every option's evidence_refs against actual retrieved source IDs.
    clean_options = []
    for opt in parsed.options:
        clean_options.append(
            opt.model_copy(
                update={
                    "summary": strip_unverified_inline_citations(
                        opt.summary, available_ids
                    ),
                    "evidence_refs": filter_verified_citations(
                        opt.evidence_refs, available_ids
                    ),
                }
            )
        )

    plan = parsed.model_copy(
        update={
            "summary": strip_unverified_inline_citations(parsed.summary, available_ids),
            "options": clean_options,
            # Safety invariant: AI plans always require human approval.
            "requires_human_approval": True,
        }
    )

    log_agent_event("solution_planner", f"generated {len(plan.options)} option(s)", state)
    return {
        "proposed_solutions": plan.model_dump(),
        "revision_iteration": revision_iter + 1
        if approval.get("status") == "revision_requested"
        else revision_iter,
        "execution_history": [
            make_execution_record(
                agent="solution_planner",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                attempts=llm_result.retries_used + 1,
                llm_result=llm_result,
                summary=(
                    f"Proposed {len(plan.options)} solution option(s); "
                    "awaiting human approval."
                ),
            )
        ],
    }

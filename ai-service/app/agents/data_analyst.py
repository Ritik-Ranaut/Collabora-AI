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
from app.tools.agent_tools import execute_permitted_tool
from app.workflows.state import DataAnalysisOutput, MultiAgentWorkflowState


def data_analyst_node(state: MultiAgentWorkflowState, deps: AgentDependencies) -> dict:
    started_at, started_perf = now_perf()
    workspace = state.get("workspace") or {}
    problem = state.get("problem") or {}
    csv_text = problem.get("raw_csv_data") or ""
    csv_filename = problem.get("csv_filename")

    if not csv_text.strip():
        output = DataAnalysisOutput(
            summary="No CSV dataset was attached for quantitative analysis.",
            has_structured_data=False,
            limitations=[
                "Quantitative metrics, trends, and anomalies require uploaded CSV data."
            ],
        )
        log_agent_event("data_analyst", "skipped (no CSV attached)", state)
        return {
            "data_analysis": output.model_dump(),
            "execution_history": [
                make_execution_record(
                    agent="data_analyst",
                    status="skipped",
                    started_at=started_at,
                    started_perf=started_perf,
                    summary="No structured CSV data provided.",
                )
            ],
        }

    try:
        stats = execute_permitted_tool(
            agent_name="data_analyst",
            tool_name="csv_metrics_analyzer",
            registry=deps.tool_registry,
            args={"csv_text": csv_text, "filename": csv_filename},
            authorized_workspace_ids=list(
                workspace.get("authorized_workspace_ids") or []
            ),
        )
    except Exception as exc:
        log_agent_event("data_analyst", f"tool failed: {exc.__class__.__name__}", state)
        return {
            "data_analysis": DataAnalysisOutput(
                summary="Quantitative analysis failed due to a data tool error.",
                has_structured_data=False,
                limitations=[str(exc)],
            ).model_dump(),
            "execution_history": [
                make_execution_record(
                    agent="data_analyst",
                    status="failed",
                    started_at=started_at,
                    started_perf=started_perf,
                    error=str(exc),
                )
            ],
            "errors": [make_workflow_error("data_analyst", exc)],
        }

    # Preserve exact deterministic stats; let the LLM add concise narrative context.
    deterministic_summary = (
        f"Analyzed {stats['row_count']} rows across {len(stats['columns'])} columns; "
        f"found {len(stats['metrics'])} numeric column(s) and "
        f"{len(stats['anomalies'])} statistical anomaly(ies)."
    )
    llm_result = None
    final_output = DataAnalysisOutput(
        summary=deterministic_summary,
        **stats,
    )

    try:
        messages = render_agent_prompt(
            "data_analyst",
            {
                "title": str(problem.get("title", "")),
                "filename": str(csv_filename or "dataset.csv"),
                "stats_json": json.dumps(stats, ensure_ascii=True),
            },
        )
        narrative, llm_result = invoke_structured_agent_llm(
            state=state,
            deps=deps,
            messages=messages,
            output_model=DataAnalysisOutput,
        )
        # Keep deterministic metrics & anomalies authoritative (never skew numbers).
        final_output = final_output.model_copy(
            update={
                "summary": narrative.summary or deterministic_summary,
                "trends": list(dict.fromkeys(stats["trends"] + narrative.trends)),
                "assumptions": list(
                    dict.fromkeys(stats["assumptions"] + narrative.assumptions)
                ),
                "limitations": list(
                    dict.fromkeys(stats["limitations"] + narrative.limitations)
                ),
            }
        )
    except Exception as exc:
        # Exact computed stats remain valid even if narrative synthesis fails.
        log_agent_event("data_analyst", "using deterministic summary only", state)
        return {
            "data_analysis": final_output.model_dump(),
            "assumptions": final_output.assumptions,
            "execution_history": [
                make_execution_record(
                    agent="data_analyst",
                    status="completed",
                    started_at=started_at,
                    started_perf=started_perf,
                    summary=f"{deterministic_summary} (LLM narrative skipped)",
                )
            ],
            "errors": [make_workflow_error("data_analyst", exc)],
        }

    log_agent_event("data_analyst", "completed quantitative analysis", state)
    return {
        "data_analysis": final_output.model_dump(),
        "assumptions": final_output.assumptions,
        "execution_history": [
            make_execution_record(
                agent="data_analyst",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                attempts=llm_result.retries_used + 1 if llm_result else 1,
                llm_result=llm_result,
                summary=deterministic_summary,
            )
        ],
    }

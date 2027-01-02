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
from app.tools.agent_tools import execute_permitted_tool
from app.workflows.state import MultiAgentWorkflowState, ResearchFindings


def _format_rag_context(refs: list[dict]) -> str:
    blocks = []
    for ref in refs:
        loc = ""
        if ref.get("page") is not None:
            loc = f" (page {ref['page']})"
        elif ref.get("row_range"):
            loc = f" (rows {ref['row_range']})"
        blocks.append(
            f"[{ref['source_id']}] {ref.get('title') or ref.get('filename')}{loc} "
            f"[score={float(ref.get('score', 0.0)):.2f}]\n{ref.get('excerpt', '')}"
        )
    return "\n\n".join(blocks)


def research_agent_node(state: MultiAgentWorkflowState, deps: AgentDependencies) -> dict:
    started_at, started_perf = now_perf()
    workspace = state.get("workspace") or {}
    problem = state.get("problem") or {}
    workspace_id = str(workspace.get("workspace_id", ""))
    authorized_ws = list(workspace.get("authorized_workspace_ids") or [])
    iteration = int(state.get("research_iteration") or 0) + 1

    queries = list(state.get("pending_research_queries") or [])
    if not queries:
        queries = [f"{problem.get('title', '')} {problem.get('description', '')[:200]}"]

    # Gather evidence strictly through the permission-checked knowledge_search tool.
    collected_by_chunk: dict[str, dict] = {}
    errors: list[dict] = []
    for query in queries[:3]:
        try:
            tool_out = execute_permitted_tool(
                agent_name="research_agent",
                tool_name="knowledge_search",
                registry=deps.tool_registry,
                args={
                    "workspace_id": workspace_id,
                    "query": query,
                    "problem_id": problem.get("problem_id"),
                    "top_k": 5,
                },
                authorized_workspace_ids=authorized_ws,
            )
            for hit in (tool_out or {}).get("results") or []:
                cid = hit.get("chunk_id")
                if not cid:
                    continue
                existing = collected_by_chunk.get(cid)
                if existing is None or hit.get("score", 0.0) > existing.get("score", 0.0):
                    collected_by_chunk[cid] = hit
        except Exception as exc:
            errors.append(make_workflow_error("research_agent", exc))

    # Build normalized, numbered evidence references from retrieved chunks.
    existing_refs = list(state.get("evidence_refs") or [])
    existing_by_chunk = {r["chunk_id"]: r for r in existing_refs if r.get("chunk_id")}
    for cid, hit in collected_by_chunk.items():
        if cid not in existing_by_chunk:
            existing_by_chunk[cid] = {
                "source_id": f"S{len(existing_by_chunk) + 1}",
                "document_id": hit["document_id"],
                "chunk_id": cid,
                "title": hit.get("title") or hit.get("filename") or "Source",
                "filename": hit.get("filename") or "document",
                "source_url": hit.get("source_url"),
                "page": hit.get("page"),
                "row_range": hit.get("row_range"),
                "score": float(hit.get("score", 0.0)),
                "excerpt": str(hit.get("content", ""))[:400],
            }

    all_refs = list(existing_by_chunk.values())
    available_ids = {r["source_id"] for r in all_refs}

    if not all_refs:
        findings = ResearchFindings(
            summary=(
                "No matching workspace evidence was found for the current research "
                "queries. Upload supporting documents before acting on recommendations."
            ),
            key_facts=[],
            assumptions=["Conclusions cannot be grounded in workspace documents yet."],
            evidence_gaps=["No relevant workspace documents matched the search queries."],
            cited_source_ids=[],
            queries_executed=queries[:3],
            confidence_level="insufficient",
            has_sufficient_evidence=False,
        )
        log_agent_event("research_agent", "no sufficient evidence found", state)
        return {
            "research_findings": findings.model_dump(),
            "research_iteration": iteration,
            "pending_research_queries": [],
            "execution_history": [
                make_execution_record(
                    agent="research_agent",
                    status="completed",
                    started_at=started_at,
                    started_perf=started_perf,
                    summary="Insufficient workspace evidence; skipped LLM synthesis.",
                )
            ],
            "errors": errors,
        }

    messages = render_agent_prompt(
        "research_agent",
        {
            "title": str(problem.get("title", "")),
            "queries": "; ".join(queries[:3]),
            "context": _format_rag_context(all_refs),
        },
    )

    try:
        parsed, llm_result = invoke_structured_agent_llm(
            state=state,
            deps=deps,
            messages=messages,
            output_model=ResearchFindings,
        )
    except Exception as exc:
        errors.append(make_workflow_error("research_agent", exc))
        log_agent_event("research_agent", f"failed: {exc.__class__.__name__}", state)
        return {
            "research_iteration": iteration,
            "evidence_refs": all_refs,
            "pending_research_queries": [],
            "execution_history": [
                make_execution_record(
                    agent="research_agent",
                    status="failed",
                    started_at=started_at,
                    started_perf=started_perf,
                    error=str(exc),
                )
            ],
            "errors": errors,
        }

    # Strictly strip any fabricated source citations not present in retrieved chunks.
    verified_ids = filter_verified_citations(parsed.cited_source_ids, available_ids)
    sanitized_facts = [
        strip_unverified_inline_citations(f, available_ids) for f in parsed.key_facts
    ]
    sanitized_summary = strip_unverified_inline_citations(parsed.summary, available_ids)
    top_score = max(r["score"] for r in all_refs)
    confidence = "high" if top_score >= 0.65 else "medium" if top_score >= 0.35 else "low"

    clean_findings = parsed.model_copy(
        update={
            "summary": sanitized_summary,
            "key_facts": sanitized_facts,
            "cited_source_ids": verified_ids,
            "queries_executed": queries[:3],
            "confidence_level": confidence,
            "has_sufficient_evidence": True,
        }
    )

    log_agent_event(
        "research_agent",
        f"iteration {iteration} completed ({len(all_refs)} refs)",
        state,
    )
    return {
        "research_findings": clean_findings.model_dump(),
        "evidence_refs": all_refs,
        "assumptions": clean_findings.assumptions,
        "research_iteration": iteration,
        "pending_research_queries": [],
        "execution_history": [
            make_execution_record(
                agent="research_agent",
                status="completed",
                started_at=started_at,
                started_perf=started_perf,
                attempts=llm_result.retries_used + 1,
                llm_result=llm_result,
                summary=(
                    f"Iteration {iteration}: verified {len(verified_ids)} citation(s) "
                    f"across {len(all_refs)} retrieved chunk(s)."
                ),
            )
        ],
        "errors": errors,
    }

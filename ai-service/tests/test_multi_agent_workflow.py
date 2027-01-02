import json
import os

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import MemorySaver

os.environ.setdefault(
    "MONGODB_URI",
    os.environ.get("TEST_MONGODB_URI", "mongodb://127.0.0.1:27017/collabora_ai_pytest"),
)
os.environ.setdefault(
    "INTERNAL_SERVICE_TOKEN", "pytest-internal-service-token-min-24-chars"
)
os.environ.setdefault("CHECKPOINT_DB_NAME", "collabora_ai_pytest")
os.environ.setdefault("KNOWLEDGE_DB_NAME", "collabora_ai_pytest")
os.environ.setdefault("EMBEDDING_PROVIDER", "local_hash")
os.environ.setdefault("GEMINI_API_KEY", "")

from app.agents.base import AgentDependencies
from app.config import settings
from app.errors import AIServiceError
from app.main import create_app
from app.providers.base import LLMProvider, LLMResult, ProviderTimeoutError
from app.providers.local_embeddings import LocalHashEmbeddingProvider
from app.schemas.llm import TokenUsage
from app.schemas.rag import KnowledgeSearchRequest
from app.services.document_service import process_and_index_document
from app.services.rag_service import search_knowledge
from app.services.vector_store import KnowledgeVectorStore
from app.tools.agent_tools import (
    ToolPermissionError,
    analyze_csv_data,
    build_csv_analyzer_tool,
    execute_permitted_tool,
)
from app.tools.interfaces import ToolRegistry, build_knowledge_search_tool
from app.workflows.checkpointer import CheckpointStore
from app.workflows.multi_agent_graph import (
    compile_multi_agent_graph,
    get_graph_mermaid,
    get_workflow_state,
    resume_workflow,
    start_workflow,
)
from app.workflows.state import ProblemContext, WorkspaceContext

INTERNAL_HEADERS = {
    "X-Internal-Service-Token": os.environ["INTERNAL_SERVICE_TOKEN"],
}


class _ScenarioLLMProvider(LLMProvider):
    """Deterministic test double that returns schema-valid structured JSON per agent."""

    name = "scenario_stub"

    def __init__(self, *, request_research_once: bool = False):
        self.request_research_once = request_research_once
        self.review_calls = 0
        self.planner_calls = 0
        self.research_calls = 0

    def is_configured(self) -> bool:
        return True

    def default_model(self) -> str:
        return "scenario-model-v1"

    def invoke(self, messages, **kwargs) -> LLMResult:
        system_msg = messages[0][1] if messages else ""
        if "Problem Analyst agent" in system_msg:
            payload = {
                "summary": "Peak summer cooling drives excessive transit hub demand.",
                "root_causes": [
                    "High solar heat gain on uninsulated station roofs",
                    "Inefficient daytime HVAC cycling",
                ],
                "objectives": ["Reduce peak cooling load by at least 20 percent"],
                "constraints": ["Zero interruption to peak commuter service"],
                "subtasks": [
                    "passive ventilation reflective roof cooling load reduction",
                ],
                "assumptions": ["Existing roof structure supports reflective coating."],
                "confidence": "medium",
            }
        elif "Research Agent" in system_msg:
            self.research_calls += 1
            payload = {
                "summary": "Night-flush ventilation lowered peak load by 22% [S1] [S99].",
                "key_facts": [
                    "Transit hubs achieved 22% peak cooling load reduction [S1] [S99]."
                ],
                "assumptions": ["Comparable climate conditions apply to target hub."],
                "evidence_gaps": ["Local retrofit structural load quote is missing."],
                "cited_source_ids": ["S1", "S99"],
                "queries_executed": [],
                "confidence_level": "high",
                "has_sufficient_evidence": True,
            }
        elif "Data Analyst agent" in system_msg:
            payload = {
                "summary": "Station cooling demand climbed sharply with one spike row.",
                "has_structured_data": True,
                "row_count": 0,
                "columns": [],
                "metrics": [],
                "trends": ["Evening peak surge aligns with heatwave period."],
                "anomalies": [],
                "assumptions": ["Meter readings are hourly aligned."],
                "limitations": ["Only one summer season of data included."],
            }
        elif "Critical Reviewer agent" in system_msg:
            self.review_calls += 1
            if self.request_research_once and self.review_calls == 1:
                payload = {
                    "decision": "request_research",
                    "critique_summary": "Need additional evidence on roof reflectivity.",
                    "challenged_assumptions": [
                        "Assumed existing HVAC controls are compatible."
                    ],
                    "missing_evidence": ["Reflective coating lifespan data"],
                    "risks": [
                        {
                            "title": "Structural weight limit",
                            "severity": "medium",
                            "likelihood": "low",
                            "mitigation": "Run engineering load audit before tender.",
                        }
                    ],
                    "additional_research_queries": ["reflective roof lifespan cooling"],
                    "quality_score": 0.55,
                }
            else:
                payload = {
                    "decision": "approve",
                    "critique_summary": "Evidence is sufficient for planning options.",
                    "challenged_assumptions": [
                        "Retrofit ROI assumes stable electricity tariffs."
                    ],
                    "missing_evidence": ["Detailed vendor installation quotes"],
                    "risks": [
                        {
                            "title": "Maintenance downtime risk",
                            "severity": "medium",
                            "likelihood": "medium",
                            "mitigation": "Schedule work during overnight windows.",
                        }
                    ],
                    "additional_research_queries": [],
                    "quality_score": 0.82,
                }
        elif "Solution Planner agent" in system_msg:
            self.planner_calls += 1
            payload = {
                "summary": (
                    f"Comparative plan v{self.planner_calls} grounded in [S1] [S88]."
                ),
                "recommended_option_id": "opt-passive",
                "options": [
                    {
                        "option_id": "opt-passive",
                        "title": "Passive Ventilation + Reflective Roof",
                        "summary": (
                            "Combine night-flush dampers with cool roof [S1] [S88]."
                        ),
                        "estimated_cost": "$120,000 - $160,000",
                        "resources_required": ["HVAC contractor", "Roofing crew"],
                        "timeline": "10 weeks",
                        "feasibility_score": 0.88,
                        "impact_score": 0.84,
                        "risk_level": "low",
                        "pros": ["Low recurring energy cost", "Minimal downtime"],
                        "cons": ["Upfront roof inspection required"],
                        "evidence_refs": ["S1", "S88"],
                        "recommended": True,
                    },
                    {
                        "option_id": "opt-controls",
                        "title": "Smart Chiller Control Upgrade",
                        "summary": "Deploy predictive setpoint optimization.",
                        "estimated_cost": "$45,000 - $70,000",
                        "resources_required": ["BMS integrator"],
                        "timeline": "5 weeks",
                        "feasibility_score": 0.91,
                        "impact_score": 0.62,
                        "risk_level": "low",
                        "pros": ["Fastest deployment", "Lower capital cost"],
                        "cons": ["Smaller peak reduction ceiling"],
                        "evidence_refs": [],
                        "recommended": False,
                    },
                ],
                "implementation_steps": [
                    "Approve pilot hub budget",
                    "Complete structural roof inspection",
                    "Install dampers and monitor load reduction",
                ],
                "uncertainties": ["Exact contractor quotes pending tender."],
                "requires_human_approval": False,  # Planner node must override to True!
            }
        else:
            raise AssertionError(f"Unexpected prompt: {system_msg[:80]}")

        return LLMResult(
            provider=self.name,
            model=self.default_model(),
            content=json.dumps(payload),
            structured_output=payload,
            usage=TokenUsage(prompt_tokens=100, completion_tokens=60, total_tokens=160),
            retries_used=0,
        )


class _FailingLLMProvider(LLMProvider):
    name = "failing_stub"

    def is_configured(self) -> bool:
        return True

    def default_model(self) -> str:
        return "fail-v1"

    def invoke(self, messages, **kwargs) -> LLMResult:
        raise ProviderTimeoutError("failing_stub")


def test_csv_metrics_analyzer_computes_real_stats_trends_and_anomalies():
    csv_text = "\n".join(
        [
            "day,cooling_kw,note",
            "1,100,normal",
            "2,102,normal",
            "3,104,normal",
            "4,106,normal",
            "5,108,normal",
            "6,110,normal",
            "7,112,normal",
            "8,114,normal",
            "9,116,normal",
            "10,260,spike",
        ]
    )
    stats = analyze_csv_data(csv_text, filename="cooling_log.csv")
    assert stats["has_structured_data"] is True
    assert stats["row_count"] == 10
    kw_metric = next(m for m in stats["metrics"] if m["column"] == "cooling_kw")
    assert kw_metric["min_value"] == 100.0
    assert kw_metric["max_value"] == 260.0
    assert kw_metric["trend"] == "increasing"
    assert len(stats["anomalies"]) == 1
    assert stats["anomalies"][0]["row_index"] == 10
    assert stats["anomalies"][0]["value"] == 260.0


def test_tool_permissions_and_workspace_isolation_enforced():
    registry = ToolRegistry()
    registry.register(
        build_knowledge_search_tool(
            lambda workspace_id, query, problem_id=None, top_k=5: {"results": []}
        )
    )
    registry.register(build_csv_analyzer_tool())

    # problem_analyst is NOT allowed to invoke knowledge_search.
    with pytest.raises(ToolPermissionError) as perm_exc:
        execute_permitted_tool(
            agent_name="problem_analyst",
            tool_name="knowledge_search",
            registry=registry,
            args={"workspace_id": "ws-alpha", "query": "test"},
            authorized_workspace_ids=["ws-alpha"],
        )
    assert perm_exc.value.code == "TOOL_PERMISSION_DENIED"

    # research_agent cannot query an unauthorized workspace.
    with pytest.raises(AIServiceError) as ws_exc:
        execute_permitted_tool(
            agent_name="research_agent",
            tool_name="knowledge_search",
            registry=registry,
            args={"workspace_id": "ws-secret", "query": "test"},
            authorized_workspace_ids=["ws-alpha"],
        )
    assert ws_exc.value.code == "WORKSPACE_ACCESS_DENIED"


def test_full_multi_agent_workflow_with_mongodb_rag_loop_and_human_approval():
    vector_store = KnowledgeVectorStore(
        uri=os.environ["MONGODB_URI"],
        db_name=settings.resolved_knowledge_db_name,
        collection_name="knowledge_chunks_wf_pytest",
        search_mode="local_cosine",
    )
    col = vector_store._get_collection()
    col.delete_many({})

    checkpoint_store = CheckpointStore(
        os.environ["MONGODB_URI"],
        settings.checkpoint_db_name,
    )
    checkpoint_store.connect()
    embedder = LocalHashEmbeddingProvider(dimensions=384)
    thread_id = "wf-pytest-transit-cooling"

    try:
        # Index workspace-scoped evidence for the real test problem.
        process_and_index_document(
            workspace_id="ws-transit",
            problem_id="prob-cooling",
            document_id="doc-cooling-1",
            filename="transit_cooling_study.txt",
            raw_bytes=(
                b"Municipal transit hubs achieved a 22 percent reduction in peak "
                b"cooling energy load using night-flush passive ventilation and "
                b"reflective roof coatings with a 15 year expected lifespan."
            ),
            vector_store=vector_store,
            embedding_provider=embedder,
            title="Transit Hub Cooling Study",
        )
        # Index unrelated workspace doc (must never be retrieved).
        process_and_index_document(
            workspace_id="ws-other",
            problem_id="prob-cooling",
            document_id="doc-secret",
            filename="other.txt",
            raw_bytes=b"Confidential cooling budget for another organization.",
            vector_store=vector_store,
            embedding_provider=embedder,
            title="Other Org Secret",
        )

        registry = ToolRegistry()
        registry.register(
            build_knowledge_search_tool(
                lambda workspace_id, query, problem_id=None, top_k=5: search_knowledge(
                    KnowledgeSearchRequest(
                        workspace_id=workspace_id,
                        query=query,
                        problem_id=problem_id,
                        top_k=top_k,
                        min_score=0.05,
                    ),
                    vector_store=vector_store,
                    embedding_provider=embedder,
                ).model_dump()
            )
        )
        registry.register(build_csv_analyzer_tool())

        llm = _ScenarioLLMProvider(request_research_once=True)
        deps = AgentDependencies(
            tool_registry=registry,
            vector_store=vector_store,
            embedding_provider=embedder,
            llm_provider=llm,
        )
        graph = compile_multi_agent_graph(deps=deps, checkpointer=checkpoint_store.saver)

        # Export live Mermaid diagram from the compiled StateGraph.
        diagram = get_graph_mermaid(graph)
        assert "problem_analyst" in diagram
        assert "research_agent" in diagram
        assert "data_analyst" in diagram
        assert "critical_reviewer" in diagram
        assert "solution_planner" in diagram
        assert "human_approval" in diagram

        csv_data = "day,peak_kw\n1,310\n2,320\n3,330\n4,340\n5,350\n6,360\n7,370\n8,610\n"
        paused = start_workflow(
            graph=graph,
            thread_id=thread_id,
            workspace=WorkspaceContext(
                workspace_id="ws-transit",
                authorized_workspace_ids=["ws-transit"],
                actor_id="user-lead-1",
            ),
            problem=ProblemContext(
                problem_id="prob-cooling",
                title="Reduce Summer Peak Cooling Load in Central Transit Hub",
                description="Peak afternoon cooling loads strain local feeder capacity.",
                domain="urban_infrastructure",
                objectives=["Cut peak cooling demand"],
                constraints=["No commuter disruption"],
                raw_csv_data=csv_data,
                csv_filename="hub_loads.csv",
            ),
            max_research_iterations=2,
            max_revisions=1,
        )

        # Workflow paused at human approval checkpoint.
        assert paused["interrupted"] is True
        assert paused["workflow_status"] == "awaiting_approval"
        assert paused["pending_approval"]["recommended_option_id"] == "opt-passive"

        # Parallel execution ran BOTH Research Agent and Data Analyst.
        agents_ran = {rec["agent"] for rec in paused["execution_history"]}
        assert {
            "master_orchestrator",
            "problem_analyst",
            "research_agent",
            "data_analyst",
            "critical_reviewer",
            "solution_planner",
        }.issubset(agents_ran)

        # Conditional research loop executed twice (initial + reviewer follow-up).
        assert llm.research_calls == 2
        assert llm.review_calls == 2
        assert paused["research_iteration"] == 2

        # Exact CSV stats preserved & anomaly detected.
        assert paused["data_analysis"]["has_structured_data"] is True
        assert paused["data_analysis"]["row_count"] == 8
        assert len(paused["data_analysis"]["anomalies"]) == 1

        # Fabricated citations [S99] and [S88] were stripped; [S1] preserved.
        assert "[S99]" not in paused["research_findings"]["summary"]
        assert paused["research_findings"]["cited_source_ids"] == ["S1"]
        assert "[S88]" not in paused["proposed_solutions"]["summary"]
        assert paused["proposed_solutions"]["options"][0]["evidence_refs"] == ["S1"]
        # Safety invariant: human approval ALWAYS required even if LLM returned false.
        assert paused["proposed_solutions"]["requires_human_approval"] is True
        # No cross-workspace leakage.
        for ref in paused["evidence_refs"]:
            assert ref["document_id"] == "doc-cooling-1"

        # State persists and is readable via get_workflow_state.
        persisted = get_workflow_state(graph=graph, thread_id=thread_id)
        assert persisted["interrupted"] is True
        assert persisted["workflow_status"] == "awaiting_approval"

        # Resume with human revision request -> loops back to solution_planner.
        revised = resume_workflow(
            graph=graph,
            thread_id=thread_id,
            decision="revision_requested",
            reviewer_id="user-lead-1",
            comment="Compare payback period more explicitly.",
        )
        assert revised["interrupted"] is True
        assert revised["revision_iteration"] == 1
        assert llm.planner_calls == 2

        # Resume with human approval -> finalizes workflow cleanly.
        completed = resume_workflow(
            graph=graph,
            thread_id=thread_id,
            decision="approved",
            reviewer_id="user-lead-1",
            comment="Proceed with engineering roof audit.",
            selected_option_id="opt-passive",
        )
        assert completed["interrupted"] is False
        assert completed["workflow_status"] == "completed"
        assert completed["final_result"]["autonomous_execution_blocked"] is True
        assert completed["final_result"]["total_tokens"] > 0
        assert completed["final_result"]["selected_option"]["option_id"] == "opt-passive"
    finally:
        col.delete_many({})
        vector_store.close()
        checkpoint_store.close()


def test_agent_failures_and_unauthorized_workspace_are_tracked():
    registry = ToolRegistry()
    registry.register(
        build_knowledge_search_tool(
            lambda workspace_id, query, problem_id=None, top_k=5: {"results": []}
        )
    )
    registry.register(build_csv_analyzer_tool())

    graph = compile_multi_agent_graph(
        deps=AgentDependencies(
            tool_registry=registry,
            llm_provider=_FailingLLMProvider(),
        ),
        checkpointer=MemorySaver(),
    )

    # Unauthorized workspace rejected immediately.
    with pytest.raises(AIServiceError) as exc_info:
        start_workflow(
            graph=graph,
            thread_id="wf-unauth",
            workspace=WorkspaceContext(
                workspace_id="ws-target",
                authorized_workspace_ids=["ws-other"],
            ),
            problem=ProblemContext(
                problem_id="p-1",
                title="Unauthorized test",
                description="Must fail before any agent runs.",
            ),
        )
    assert exc_info.value.code == "WORKSPACE_ACCESS_DENIED"

    # Provider timeout errors are recorded in errors + execution_history cleanly.
    res = start_workflow(
        graph=graph,
        thread_id="wf-fail-track",
        workspace=WorkspaceContext(workspace_id="ws-ok"),
        problem=ProblemContext(
            problem_id="p-2",
            title="Timeout tracking",
            description="Verify failures are captured cleanly.",
        ),
    )
    assert len(res["errors"]) >= 1
    failed_records = [r for r in res["execution_history"] if r["status"] == "failed"]
    assert len(failed_records) >= 1
    assert any(err["code"] == "PROVIDER_TIMEOUT" for err in res["errors"])


def test_workflow_endpoints_auth_and_diagram():
    app = create_app()
    with TestClient(app) as client:
        assert client.get("/api/v1/workflows/graph/diagram").status_code == 401
        assert client.post("/api/v1/workflows/run", json={}).status_code == 401

        diagram_resp = client.get(
            "/api/v1/workflows/graph/diagram",
            headers=INTERNAL_HEADERS,
        )
        assert diagram_resp.status_code == 200
        body = diagram_resp.json()
        assert body["success"] is True
        assert body["data"]["format"] == "mermaid"
        assert "human_approval" in body["data"]["diagram"]

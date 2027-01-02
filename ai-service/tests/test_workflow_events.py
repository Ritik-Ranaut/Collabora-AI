import os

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
from app.main import create_app
from app.tools.agent_tools import build_csv_analyzer_tool
from app.tools.interfaces import ToolRegistry, build_knowledge_search_tool
from app.workflows.multi_agent_graph import (
    compile_multi_agent_graph,
    get_graph_topology,
    stream_resume_workflow,
    stream_workflow,
)
from app.workflows.state import ProblemContext, WorkspaceContext
from tests.test_multi_agent_workflow import _ScenarioLLMProvider

INTERNAL_HEADERS = {
    "X-Internal-Service-Token": os.environ["INTERNAL_SERVICE_TOKEN"],
}


def test_topology_reflects_compiled_langgraph_structure():
    registry = ToolRegistry()
    registry.register(
        build_knowledge_search_tool(
            lambda workspace_id, query, problem_id=None, top_k=5: {"results": []}
        )
    )
    registry.register(build_csv_analyzer_tool())

    graph = compile_multi_agent_graph(
        deps=AgentDependencies(tool_registry=registry),
        checkpointer=MemorySaver(),
    )
    topology = get_graph_topology(graph)
    node_ids = {n["id"] for n in topology["nodes"]}
    assert {
        "orchestrator_init",
        "problem_analyst",
        "task_decomposition",
        "research_agent",
        "data_analyst",
        "findings_aggregation",
        "critical_reviewer",
        "solution_planner",
        "human_approval",
        "orchestrator_finalize",
    }.issubset(node_ids)

    edges = topology["edges"]
    assert any(
        e["source"] == "task_decomposition"
        and e["target"] == "research_agent"
        and e["parallel"] is True
        for e in edges
    )
    assert any(
        e["source"] == "critical_reviewer"
        and e["target"] == "research_agent"
        and e["conditional"] is True
        for e in edges
    )


def test_stream_workflow_emits_structured_events_and_resumes():
    registry = ToolRegistry()
    registry.register(
        build_knowledge_search_tool(
            lambda workspace_id, query, problem_id=None, top_k=5: {
                "results": [
                    {
                        "source_id": "S1",
                        "chunk_id": "c-1",
                        "document_id": "doc-1",
                        "workspace_id": workspace_id,
                        "title": "Cooling Report",
                        "filename": "cooling.txt",
                        "score": 0.78,
                        "content": "Passive cooling cut peak load by 22%.",
                    }
                ]
            }
        )
    )
    registry.register(build_csv_analyzer_tool())

    graph = compile_multi_agent_graph(
        deps=AgentDependencies(
            tool_registry=registry,
            llm_provider=_ScenarioLLMProvider(request_research_once=False),
        ),
        checkpointer=MemorySaver(),
    )

    items = list(
        stream_workflow(
            graph=graph,
            thread_id="wf-stream-1",
            workspace=WorkspaceContext(workspace_id="ws-stream"),
            problem=ProblemContext(
                problem_id="prob-stream",
                title="Cooling load test",
                description="Reduce summer cooling peaks.",
                raw_csv_data="day,kw\n1,100\n2,120\n3,140\n4,160\n5,320\n",
                csv_filename="kw.csv",
            ),
        )
    )

    events = [item["event"] for item in items if item["kind"] == "event"]
    required_keys = {
        "event_id",
        "workspace_id",
        "problem_id",
        "workflow_id",
        "agent_id",
        "event_type",
        "timestamp",
        "payload",
    }
    for evt in events:
        assert required_keys.issubset(evt.keys())
        assert evt["workspace_id"] == "ws-stream"
        assert evt["problem_id"] == "prob-stream"
        assert evt["workflow_id"] == "wf-stream-1"

    event_types = {e["event_type"] for e in events}
    assert "workflow.started" in event_types
    assert "agent.started" in event_types
    assert "task.assigned" in event_types
    assert "evidence.discovered" in event_types
    assert "research.completed" in event_types
    assert "reviewer.feedback" in event_types
    assert "approval.requested" in event_types

    snapshot = next(item["snapshot"] for item in items if item["kind"] == "snapshot")
    assert snapshot["interrupted"] is True
    assert snapshot["workflow_status"] == "awaiting_approval"

    resumed_items = list(
        stream_resume_workflow(
            graph=graph,
            thread_id="wf-stream-1",
            decision="approved",
            reviewer_id="u-lead",
        )
    )
    resumed_types = {
        item["event"]["event_type"] for item in resumed_items if item["kind"] == "event"
    }
    assert "workflow.resumed" in resumed_types
    assert "workflow.completed" in resumed_types


def test_topology_endpoint_requires_internal_auth():
    app = create_app()
    with TestClient(app) as client:
        assert client.get("/api/v1/workflows/graph/topology").status_code == 401
        resp = client.get(
            "/api/v1/workflows/graph/topology",
            headers=INTERNAL_HEADERS,
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert len(data["nodes"]) == 10
        assert len(data["edges"]) >= 10

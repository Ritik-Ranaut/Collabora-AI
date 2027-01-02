# Multi-Agent Intelligence Workflow

COLLABORA AI runs one coordinated **LangGraph `StateGraph`** workflow with shared typed state, least-privilege tool permissions, parallel specialist branches, a bounded critical-review loop, persistent MongoDB checkpoints, and mandatory human approval before finalizing recommendations.

## Workflow Architecture

```mermaid
flowchart TD
    START([START]) --> INIT["Master Orchestrator: Initialize"]
    INIT --> PA["Problem Analyst<br/>(Root causes, objectives, constraints, subtasks)"]
    PA --> TD["Master Orchestrator: Task Decomposition"]

    TD --> RA["Research Agent<br/>(RAG tool: knowledge_search)"]
    TD --> DA["Data Analyst<br/>(CSV tool: csv_metrics_analyzer)"]

    RA --> AGG["Master Orchestrator: Findings Aggregation"]
    DA --> AGG

    AGG --> CR["Critical Reviewer<br/>(Challenge assumptions, flag risks & gaps)"]
    CR -->|"decision=request_research<br/>(iteration < max_research_iterations)"| RA
    CR -->|"decision=approve OR max reached"| SP["Solution Planner<br/>(Compare options, cost, feasibility, risk)"]

    SP --> HA["Human Approval Checkpoint<br/>(LangGraph interrupt() -> MongoDBSaver)"]
    HA -->|"revision_requested<br/>(revision_iteration < max_revisions)"| SP
    HA -->|"approved / rejected"| FIN["Master Orchestrator: Finalize"]
    FIN --> END([END])
```

A live Mermaid representation generated directly from the compiled graph is exposed at `GET /api/v1/workflows/graph/diagram`.

## Agents & Tool Permissions

| Agent               | Module                           | Approved Tools         | Responsibilities                                                            |
| ------------------- | -------------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| Master Orchestrator | `app/agents/master_orchestrator` | None                   | Init, workspace check, task decomposition, fan-in aggregation, finalization |
| Problem Analyst     | `app/agents/problem_analyst`     | None                   | Root causes, objectives, constraints, assumptions, subtasks                 |
| Research Agent      | `app/agents/research_agent`      | `knowledge_search`     | Workspace-scoped RAG retrieval, verified `[S#]` citations, gaps             |
| Data Analyst        | `app/agents/data_analyst`        | `csv_metrics_analyzer` | Deterministic stats, trends, z-score anomalies, limitations                 |
| Critical Reviewer   | `app/agents/critical_reviewer`   | None                   | Assumption critique, risk matrix, bounded research loop routing             |
| Solution Planner    | `app/agents/solution_planner`    | None                   | Comparative options, costs, resources, feasibility, human gate              |

## Safety Guarantees

- **Workspace isolation**: `build_initial_state`, `initialize_workflow_node`, and `execute_permitted_tool` verify `workspace_id in authorized_workspace_ids` before any tool runs.
- **No fabricated citations**: Both `research_agent` and `solution_planner` strip any source ID not present in retrieved workspace chunks.
- **Explicit uncertainty**: Insufficient evidence skips LLM synthesis and records explicit gaps; CSV numbers always come from the deterministic analyzer tool.
- **Human-in-the-loop**: Every run pauses at `human_approval` using LangGraph `interrupt()` and persists state to MongoDB (`workflow_checkpoints`, `workflow_checkpoint_writes`). No high-impact action executes autonomously (`autonomous_execution_blocked: true`).
- **Bounded loops & retries**: Both research iterations (`max_research_iterations`) and human-requested plan revisions (`max_revisions`) are strictly capped. Transient provider failures use bounded retries with full duration, attempt, and token-usage logging in `execution_history`.

## Persistence & Resumption

- **Start**: `POST /api/v1/workflows/run` executes until `human_approval`, persists checkpoint via `MongoDBSaver`, and returns `workflow_status: "awaiting_approval"` with `pending_approval`.
- **Inspect**: `GET /api/v1/workflows/:threadId` reads the persisted state snapshot across restarts.
- **Resume**: `POST /api/v1/workflows/:threadId/resume` invokes `Command(resume={ decision, reviewer_id, comment, selected_option_id })` to approve, reject, or request a revision.

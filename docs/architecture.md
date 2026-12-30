# Architecture

COLLABORA AI is a collaborative intelligence platform. This phase establishes the runtime boundaries. It does not implement workspaces, problem intake, evidence review, or workflow graphs.

## System

```mermaid
flowchart LR
  subgraph client [Browser]
    React["React client"]
  end

  subgraph edge [Application edge]
    Node["Node.js API and collaboration gateway"]
  end

  subgraph intelligence [AI runtime]
    FastAPI["FastAPI workflow service"]
    Graph["LangGraph runtime"]
  end

  subgraph state [State]
    Mongo["MongoDB"]
    Redis["Redis"]
  end

  React -->|"HTTP /api/v1"| Node
  React -->|"Socket.IO hints"| Node
  Node -->|"internal API and service token"| FastAPI
  FastAPI --> Graph
  Node -->|"persistent records"| Mongo
  Graph -->|"checkpoints"| Mongo
  Node -->|"queues and cache"| Redis
  FastAPI -.->|"transient probe only"| Redis
```

## Responsibilities

| Part         | Owns                                                                                                  | Does not own                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| React client | Rendering, calling the public API, subscribing to realtime hints                                      | Direct calls to FastAPI, MongoDB, or Redis                                 |
| Node.js      | Public API, request identity, collaboration gateway, job dispatch, persistence of application records | Model execution and LangGraph control flow                                 |
| FastAPI      | AI workflows, LangChain and LangGraph, checkpoint resume                                              | Public browser traffic and product records other than workflow checkpoints |
| MongoDB      | Durable application data and workflow checkpoints                                                     | Ephemeral presence and queue delivery                                      |
| Redis        | BullMQ, cache, and short-lived coordination                                                           | The only copy of a problem, decision, or outcome                           |

## Trust boundary

The browser is untrusted. It can reach Node.js and the Socket.IO endpoint. FastAPI has no browser CORS policy and rejects calls that do not present `X-Internal-Service-Token`. Node.js is the only component that knows that token.

The token is compared by SHA-256 digest so a length mismatch does not short-circuit the comparison. It is still a shared secret: keep it out of the client bundle, logs, and source control.

## Source of truth

MongoDB is the source of truth for anything a user must be able to reload. Socket.IO can tell a client that something changed. The client then reads the API. A missed socket event must not lose data.

Redis can drop or expire. Queues retry work; they do not replace the stored outcome of that work.

LangGraph state is stored by `MongoDBSaver` in the `collabora` database:

- `workflow_checkpoints`
- `workflow_checkpoint_writes`

A future graph is compiled with that saver and a stable `thread_id`. Process restarts resume from the checkpoint instead of from a socket transcript.

## API generations

Public routes live under `/api/v1`. A breaking public change gets `/api/v2` and keeps the previous generation until callers move.

Internal workflow routes live under `/internal/v1`. They version independently because FastAPI is not a public API.

`/health` and `/ready` are unversioned process probes for Docker and local scripts.

## Failure behavior

- The Node process stays up when MongoDB, Redis, or FastAPI is down, and reports that in `/api/v1/health`.
- `/ready` on Node returns 503 until MongoDB, Redis, and the BullMQ connection are usable. FastAPI is reported there but does not gate API readiness, so collaboration traffic can continue during an AI restart.
- FastAPI `/ready` returns 503 until the checkpoint store answers. Redis is reported and does not gate AI readiness, because checkpoints are the resume path.
- Connection strings are removed from error logs.

## Runtime layout

```text
collabora-ai/
├── frontend/          React, Vite, Tailwind, Socket.IO client, Yjs, React Flow, Recharts
├── backend/           Express, Mongoose, Socket.IO, BullMQ
├── ai-service/        FastAPI, LangChain, LangGraph, MongoDB checkpointer
├── infrastructure/    Local runtime notes
├── docs/              Architecture, API, and environment contracts
├── scripts/           Setup, development, and health commands
└── docker-compose.yml Local stack
```

The repository root is the monorepo. `collabora-ai` is the package name.

## Intentionally absent

Accounts, workspaces, uploads, problem statements, agent graphs, collaborative document editing, and outcome tracking are later phases. The queue has no worker. The socket server emits connection readiness and does not accept domain events.

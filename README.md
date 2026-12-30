# COLLABORA AI

Collective Intelligence for Real-World Problem Solving.

This repository is the foundation: a React client, a Node.js API and collaboration gateway, a FastAPI workflow service, MongoDB, and Redis. Product workflows are not implemented yet. The architecture is described in [docs/architecture.md](docs/architecture.md).

```mermaid
flowchart LR
  React["React client"] --> Node["Node.js API"]
  React -.->|"Socket.IO hints"| Node
  Node -->|"authenticated internal API"| AI["FastAPI"]
  Node --> Mongo["MongoDB"]
  Node --> Redis["Redis"]
  AI -->|"LangGraph checkpoints"| Mongo
```

## Prerequisites

- Node.js 22 or newer
- Python 3.12
- Docker with Compose

## Setup

From this directory:

```bash
npm run setup
npm run infra:up
npm run dev
```

`setup` creates `.env` from `.env.example` when needed, installs JavaScript dependencies, and creates `ai-service/.venv`.

`infra:up` starts MongoDB and Redis on `127.0.0.1`. `dev` starts the frontend, backend, and AI service on the host.

Open [http://localhost:5173](http://localhost:5173). The page shows the live status of each dependency.

## Checks

With the three processes and both data services running:

```bash
npm run health
```

That command calls the public health routes, confirms an unknown route returns `NOT_FOUND`, confirms the internal AI route rejects a missing token, and confirms Socket.IO and the Vite server answer.

Formatting and lint:

```bash
npm run lint
npm run format:check
npm run lint:py
npm run format:py:check
```

## Full container stack

```bash
npm run stack:up
```

This builds the frontend, backend, and AI images and starts them with MongoDB and Redis. Stop it with `npm run stack:down`. Use the host `npm run dev` loop when you want file reload.

## Layout

```text
frontend/            Vite, React JSX, Tailwind CSS
backend/             Express, ES modules
ai-service/          FastAPI, LangChain, LangGraph
infrastructure/      Compose notes
docs/                Architecture and API contracts
docker-compose.yml   Local stack
```

JavaScript is required for the frontend and the Node.js backend. There are no TypeScript sources.

## Contracts

- The browser talks to Node.js only.
- Node.js calls FastAPI with `X-Internal-Service-Token`.
- MongoDB stores durable data and LangGraph checkpoints.
- Redis stores queues, cache, and transient coordination.
- Realtime messages are hints. They are not the source of truth.

Details: [service communication](docs/service-communication.md), [API](docs/api.md), [environment](docs/environment.md), [infrastructure](infrastructure/README.md).

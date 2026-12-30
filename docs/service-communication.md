# Service communication

## Who may call whom

```mermaid
sequenceDiagram
  participant Browser
  participant Node as Node.js
  participant Mongo as MongoDB
  participant Redis as Redis
  participant AI as FastAPI

  Browser->>Node: GET /api/v1/health
  Node->>Mongo: ping
  Node->>Redis: ping and queue counts
  Node->>AI: GET /internal/v1/health
  Note over Node,AI: X-Internal-Service-Token
  AI->>Mongo: checkpoint store ping
  AI-->>Node: workflow runtime status
  Node-->>Browser: aggregated status

  Browser->>Node: Socket.IO connect
  Node-->>Browser: realtime:ready
  Note over Browser,Node: The event is a hint. Durable state is read from the API.
```

The browser never receives the internal token and never gets a FastAPI base URL from the foundation client.

## Public API

Base URL in local development: `http://127.0.0.1:4000`.

The Vite server proxies `/api` and `/socket.io` to that process, so the browser can use the page origin. `CLIENT_ORIGIN` must match the browser origin (`http://localhost:5173` by default).

| Header                           | Direction        | Meaning                                                            |
| -------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `Accept: application/json`       | Browser to Node  | JSON contract                                                      |
| `X-Request-Id`                   | Either direction | Correlation id. Node creates one when the caller does not send one |
| `Content-Type: application/json` | Caller to Node   | Required only when a body exists                                   |

## Internal API

Base URL for a host-run API: `http://127.0.0.1:8000`.

Base URL inside Compose: `http://ai-service:8000`.

| Header                     | Required | Meaning                                                 |
| -------------------------- | -------- | ------------------------------------------------------- |
| `X-Internal-Service-Token` | Yes      | Shared secret from `INTERNAL_SERVICE_TOKEN`             |
| `X-Request-Id`             | No       | Forwarded by Node so both logs describe one user action |
| `Accept: application/json` | Yes      | JSON contract                                           |

A missing or wrong token returns `401` and `UNAUTHORIZED`. FastAPI does not enable CORS for browser origins.

Current internal route:

| Method | Path                  | Purpose                                                          |
| ------ | --------------------- | ---------------------------------------------------------------- |
| `GET`  | `/internal/v1/health` | Checkpoint store, Redis probe, and installed AI library versions |

Later workflow commands belong under `/internal/v1` as well. Node persists the user-visible result in MongoDB and may publish a socket hint after that write succeeds.

## Realtime

Socket.IO is attached to the same HTTP server as Express and scales horizontally via `@socket.io/redis-adapter` backed by Redis (`SOCKET_REDIS_ADAPTER=true`).

Clients authenticate the handshake with their short-lived JWT (`auth: { token }`). Room access (`workspace:<id>`, `yjs:<workspaceId>:<problemId>:<docKey>`) is authorized against `WorkspaceMember` in MongoDB.

- **Presence** (`presence:update`, `problem:focus`, `problem:blur`, `typing:start`, `typing:stop`) is stored in Redis with TTL and multi-connection refcounting.
- **Discussions** (`comment:send`, `comment:react`) validate payloads with Zod, persist to MongoDB with `clientEventId` idempotency, emit live events, and create persistent `Notification` records pushed to `user:<id>`.
- **Collaborative Docs** (`yjs:join`, `yjs:update`, `yjs:awareness`) synchronize Yjs CRDT state (`notes` and `ideas`) with state-vector catch-up on reconnect and debounced durable snapshots in MongoDB (`CollaborativeDoc`).

MongoDB remains the authoritative source of truth for all durable data.

## Jobs

BullMQ is connected to Redis on the queue `collabora-jobs`. No worker is registered in this phase, so jobs are not part of the contract yet. When a worker is added, it must write its result through MongoDB. A queue entry alone is not a completed outcome.

## Checkpoints

FastAPI opens `MongoDBSaver` against `CHECKPOINT_DB_NAME` (default `collabora`). Collections:

- `workflow_checkpoints`
- `workflow_checkpoint_writes`

Resume identity is the LangGraph `thread_id` inside the checkpoint config. Node will own the mapping from a future workspace run to that thread id, and will store that mapping in MongoDB.

## Docker network names

| From                      | To                | Address                  |
| ------------------------- | ----------------- | ------------------------ |
| Browser on the host       | Node container    | `http://127.0.0.1:4000`  |
| Frontend container        | Node container    | `http://backend:4000`    |
| Node container            | FastAPI container | `http://ai-service:8000` |
| Node or FastAPI container | MongoDB           | `mongodb:27017`          |
| Node or FastAPI container | Redis             | `redis:6379`             |

Host processes keep using `127.0.0.1` in `.env`. Compose replaces those URLs for containers.

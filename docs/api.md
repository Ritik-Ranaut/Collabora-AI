# API

The public API is served by Node.js. FastAPI is an internal dependency. Both use the same JSON envelopes.

## Versioning

| Surface                | Prefix              | Audience                           |
| ---------------------- | ------------------- | ---------------------------------- |
| Public application API | `/api/v1`           | Browser and other external clients |
| Internal workflow API  | `/internal/v1`      | Node.js only                       |
| Process probes         | `/health`, `/ready` | Docker, scripts, and orchestrators |

Breaking changes add a new prefix. They do not change the meaning of an existing route.

## Success

```json
{
  "success": true,
  "data": {}
}
```

## Error

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "No route matches GET /api/v1/does-not-exist",
    "requestId": "3f1c0b5e-6d2a-4f4e-9c1a-0b7e6a5d4c3b",
    "details": null
  }
}
```

`requestId` is also returned as `X-Request-Id`.

| Code                  | HTTP status | When                                      |
| --------------------- | ----------- | ----------------------------------------- |
| `BAD_REQUEST`         | 400         | Malformed JSON                            |
| `UNAUTHORIZED`        | 401         | Missing or invalid internal token         |
| `FORBIDDEN`           | 403         | Authenticated caller lacks permission     |
| `NOT_FOUND`           | 404         | No matching route or record               |
| `CONFLICT`            | 409         | Conflicting write                         |
| `VALIDATION_ERROR`    | 422         | Request failed schema validation          |
| `SERVICE_UNAVAILABLE` | 503         | Dependency required for readiness is down |
| `INTERNAL_ERROR`      | 500         | Unexpected failure                        |

Unexpected failures do not return a stack trace. The server log records the sanitized message and the request id.

Health probes are the exception to the error envelope. `/ready` returns the success envelope with HTTP `503` when a required dependency is down, because the payload is a status report rather than a failed call.

## Node.js routes

| Method | Path             | Response                                                                                |
| ------ | ---------------- | --------------------------------------------------------------------------------------- |
| `GET`  | `/health`        | Process is up. Does not check dependencies.                                             |
| `GET`  | `/ready`         | `200` when MongoDB, Redis, and BullMQ are usable. Otherwise `503`.                      |
| `GET`  | `/api/v1/health` | Always `200` when the process can answer. `data.status` is `ok`, `degraded`, or `down`. |

`data.status` on the aggregated health route:

| Value      | Meaning                                                           |
| ---------- | ----------------------------------------------------------------- |
| `ok`       | MongoDB, Redis, the queue, and the AI service are up              |
| `degraded` | The data plane or the AI service is up, and the other side is not |
| `down`     | Neither the data plane nor the AI service is fully up             |

Example:

```json
{
  "success": true,
  "data": {
    "service": "backend",
    "status": "ok",
    "version": "0.1.0",
    "time": "2026-12-30T12:00:00.000Z",
    "checks": {
      "mongodb": { "status": "up", "latencyMs": 4 },
      "redis": { "status": "up", "latencyMs": 1 },
      "queue": { "status": "up", "name": "collabora-jobs", "worker": "not-registered" },
      "aiService": { "status": "up", "latencyMs": 18 }
    }
  }
}
```

`worker: "not-registered"` is expected in this phase.

## Authentication & user routes (`/api/v1`)

All responses use the standard `{ success, data }` and `{ success, error }` envelopes. Access tokens are short-lived JWTs (`Authorization: Bearer <token>`). Refresh tokens are stored in an `HttpOnly`, `SameSite=Lax` cookie (`collabora_refresh`) scoped to `/api/v1/auth` and rotated on every refresh. Only SHA-256 hashes of refresh tokens and single-use email/reset tokens are stored in MongoDB.

### `/api/v1/auth`

| Method | Path                               | Auth                          | Purpose                                                                        |
| ------ | ---------------------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| `POST` | `/api/v1/auth/register`            | Public (rate limited)         | Register a `workspace_member`, send verification link, start session           |
| `POST` | `/api/v1/auth/login`               | Public (rate limited)         | Authenticate with email/password, start session                                |
| `POST` | `/api/v1/auth/refresh`             | Refresh cookie (rate limited) | Rotate refresh token and issue new access token (reuse revokes session)        |
| `POST` | `/api/v1/auth/logout`              | Cookie or Bearer              | Revoke current session and clear cookie                                        |
| `POST` | `/api/v1/auth/logout-all`          | Bearer                        | Revoke all active sessions for the current user                                |
| `GET`  | `/api/v1/auth/me`                  | Bearer                        | Return current user and active `sessionId`                                     |
| `POST` | `/api/v1/auth/verify-email`        | Public (rate limited)         | Verify email with single-use token                                             |
| `POST` | `/api/v1/auth/resend-verification` | Bearer (rate limited)         | Send a fresh email verification link                                           |
| `POST` | `/api/v1/auth/forgot-password`     | Public (rate limited)         | Always returns a generic `200`; emails single-use reset link if account exists |
| `POST` | `/api/v1/auth/reset-password`      | Public (rate limited)         | Reset password with single-use token and revoke all sessions                   |

### `/api/v1/users`

| Method   | Path                                   | Auth / Role                         | Purpose                                                            |
| -------- | -------------------------------------- | ----------------------------------- | ------------------------------------------------------------------ |
| `GET`    | `/api/v1/users/me`                     | Authenticated                       | Get full sanitized profile                                         |
| `PATCH`  | `/api/v1/users/me`                     | Authenticated                       | Update name, avatar URL, bio, skills, interests, professional role |
| `PATCH`  | `/api/v1/users/me/preferences`         | Authenticated                       | Update theme, notifications, timezone, language                    |
| `PATCH`  | `/api/v1/users/me/password`            | Authenticated (rate limited)        | Change password, rotate current session, revoke all other sessions |
| `GET`    | `/api/v1/users/me/sessions`            | Authenticated                       | List active sessions (`isCurrent` flag)                            |
| `DELETE` | `/api/v1/users/me/sessions`            | Authenticated                       | Revoke all other active sessions                                   |
| `DELETE` | `/api/v1/users/me/sessions/:sessionId` | Authenticated                       | Revoke one owned active session                                    |
| `GET`    | `/api/v1/users`                        | `platform_admin`, `workspace_admin` | Paginated, searchable user directory                               |
| `PATCH`  | `/api/v1/users/:userId/role`           | `platform_admin`                    | Change a user's role (cannot demote self)                          |
| `PATCH`  | `/api/v1/users/:userId/status`         | `platform_admin`                    | Suspend or reactivate a user (suspension revokes sessions)         |

## Workspaces, problems, evidence & collaboration (`/api/v1`)

All endpoints require `Authorization: Bearer <accessToken>` and verify workspace membership in MongoDB. File uploads use free local disk storage (`UPLOAD_DIR`) and are served exclusively via authenticated download endpoints with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

| Method                     | Path                                                                                | Purpose                                                        |
| -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `GET` / `POST`             | `/api/v1/workspaces`                                                                | List accessible workspaces / create a workspace                |
| `GET` / `PATCH` / `DELETE` | `/api/v1/workspaces/:workspaceId`                                                   | Read, update, or archive a workspace                           |
| `GET`                      | `/api/v1/workspaces/:workspaceId/members`                                           | List workspace members                                         |
| `PATCH` / `DELETE`         | `/api/v1/workspaces/:workspaceId/members/:memberId`                                 | Update member role (`/role`) or remove/leave                   |
| `GET` / `POST` / `DELETE`  | `/api/v1/workspaces/:workspaceId/invitations`                                       | Manage single-use hashed email invitations                     |
| `POST`                     | `/api/v1/invitations/accept`                                                        | Accept an invitation token (email must match)                  |
| `GET`                      | `/api/v1/workspaces/:workspaceId/activity`                                          | Audited MongoDB activity feed                                  |
| `GET` / `POST`             | `/api/v1/workspaces/:workspaceId/problems`                                          | List/filter or submit structured problems                      |
| `GET` / `PATCH` / `DELETE` | `/api/v1/workspaces/:workspaceId/problems/:problemId`                               | Read, update, or delete problem (cascades evidence & comments) |
| `GET` / `POST`             | `/api/v1/workspaces/:workspaceId/problems/:problemId/evidence`                      | List or add URL/note/file (`multipart/form-data`) evidence     |
| `GET`                      | `/api/v1/workspaces/:workspaceId/problems/:problemId/evidence/:evidenceId/download` | Authenticated file download                                    |
| `PATCH` / `DELETE`         | `/api/v1/workspaces/:workspaceId/problems/:problemId/evidence/:evidenceId`          | Update credibility/notes or delete evidence + file             |
| `GET` / `POST`             | `/api/v1/workspaces/:workspaceId/problems/:problemId/comments`                      | Read or post discussion comments                               |
| `PATCH` / `DELETE`         | `/api/v1/workspaces/:workspaceId/problems/:problemId/comments/:commentId`           | Edit or delete comment                                         |
| `GET`                      | `/api/v1/dashboard/summary`                                                         | Real MongoDB aggregates for dashboard & analytics              |
| `GET`                      | `/api/v1/problems`                                                                  | Cross-workspace problem discovery & search                     |
| `GET`                      | `/api/v1/evidence`                                                                  | Cross-workspace Knowledge Center evidence library              |
| `GET`                      | `/api/v1/notifications`                                                             | Pending workspace invitations and recent activity              |
| `GET`                      | `/api/v1/workspaces/:workspaceId/workflows/topology`                                | Live compiled LangGraph nodes & edges for React Flow           |
| `GET`                      | `/api/v1/workspaces/:workspaceId/workflows`                                         | List workflow runs in workspace                                |
| `POST`                     | `/api/v1/workspaces/:workspaceId/workflows`                                         | Launch coordinated multi-agent workflow (`202`)                |
| `GET`                      | `/api/v1/workspaces/:workspaceId/workflows/:workflowId`                             | Persisted workflow state, agent outputs, evidence & history    |
| `GET`                      | `/api/v1/workspaces/:workspaceId/workflows/:workflowId/events?afterSeq=`            | Ordered persistent event replay log                            |
| `POST`                     | `/api/v1/workspaces/:workspaceId/workflows/:workflowId/{pause,resume,cancel,retry}` | Control workflow lifecycle & submit human approval decision    |

## FastAPI routes

| Method   | Path                                 | Auth           | Response                                                        |
| -------- | ------------------------------------ | -------------- | --------------------------------------------------------------- |
| `GET`    | `/health`                            | No             | Process is up                                                   |
| `GET`    | `/ready`                             | No             | `200` when the checkpoint store answers. Otherwise `503`        |
| `GET`    | `/internal/v1/health`                | Internal token | Same dependency report, plus library versions                   |
| `GET`    | `/api/v1/llm/status`                 | Internal token | Active LLM/embedding providers, config status, vector mode      |
| `GET`    | `/api/v1/tools`                      | Internal token | Registered LangChain tool definitions and schemas               |
| `POST`   | `/api/v1/llm/chat`                   | Internal token | Configurable LLM completion, prompt templates & structured JSON |
| `POST`   | `/api/v1/documents/process`          | Internal token | Extract, split, embed, and store base64 or raw text documents   |
| `POST`   | `/api/v1/documents/upload`           | Internal token | Extract, split, embed, and store multipart PDF/DOCX/TXT/CSV     |
| `DELETE` | `/api/v1/documents/:documentId`      | Internal token | Delete workspace-scoped document chunks                         |
| `POST`   | `/api/v1/knowledge/search`           | Internal token | Workspace-scoped semantic search with relevance scores          |
| `POST`   | `/api/v1/rag/query`                  | Internal token | Grounded RAG query with source verification & confidence        |
| `GET`    | `/api/v1/workflows/graph/diagram`    | Internal token | Live Mermaid diagram of the LangGraph multi-agent workflow      |
| `POST`   | `/api/v1/workflows/run`              | Internal token | Start multi-agent workflow (checkpoints & pauses for approval)  |
| `GET`    | `/api/v1/workflows/:threadId`        | Internal token | Read checkpointed workflow state, evidence, and execution log   |
| `POST`   | `/api/v1/workflows/:threadId/resume` | Internal token | Resume paused workflow with human approval decision             |

AI `data.status` is `ok` when both the checkpoint store and Redis answer, `degraded` when only the checkpoint store answers, and `down` when checkpoints are unavailable. Readiness follows the checkpoint store only.

Interactive API docs are available at `http://127.0.0.1:8000/docs` when `APP_ENV` is not `production` and `AI_EXPOSE_DOCS=true`.

# Infrastructure

Local infrastructure is defined in the repository root [`docker-compose.yml`](../docker-compose.yml). Compose uses that directory as the project directory, so build contexts, the `.env` file, and published ports stay in one place.

## Services

| Service      | Image / build           | Host port         | Role                                                  |
| ------------ | ----------------------- | ----------------- | ----------------------------------------------------- |
| `mongodb`    | `mongo:7`               | `127.0.0.1:27017` | Persistent application data and LangGraph checkpoints |
| `redis`      | `redis:7-alpine`        | `127.0.0.1:6379`  | Queues, cache, and transient coordination             |
| `ai-service` | `ai-service/Dockerfile` | `127.0.0.1:8000`  | Internal FastAPI workflow runtime                     |
| `backend`    | `backend/Dockerfile`    | `127.0.0.1:4000`  | Public API and Socket.IO gateway                      |
| `frontend`   | `frontend/Dockerfile`   | `127.0.0.1:5173`  | Vite development server                               |

Ports are bound to loopback. The local MongoDB password in `.env.example` is not a credential to reuse anywhere else.

## Volumes

- `collabora-mongo` keeps the MongoDB data directory.
- `collabora-redis` keeps the Redis AOF file.

`docker compose down` stops containers and keeps the volumes. `docker compose down -v` deletes local data.

## Everyday commands

From the repository root:

```bash
npm run infra:up
npm run dev
```

`infra:up` starts MongoDB and Redis. The frontend, backend, and AI service then run on the host, which is the normal development loop.

```bash
npm run stack:up
```

`stack:up` builds and starts every service in Docker. Inside that network the API uses `http://ai-service:8000`, `mongodb`, and `redis`. Those hostnames are set by Compose and override the localhost values in `.env`.

## Health checks

| Service    | Probe                        |
| ---------- | ---------------------------- |
| MongoDB    | Authenticated `mongosh` ping |
| Redis      | `redis-cli ping`             |
| AI service | `GET /ready`                 |
| Backend    | `GET /ready`                 |
| Frontend   | `GET /`                      |

`GET /health` on the API and AI service means the process is up. `GET /ready` means required dependencies answered.

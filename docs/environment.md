# Environment

Copy `.env.example` to `.env` at the repository root. `npm run setup` does that when `.env` is missing. Do not commit `.env`.

Service `.env` files are optional overrides:

- `backend/.env` is loaded after the root file and fills only variables that are still empty.
- `ai-service/.env` is loaded after the root file and overrides the same names for the AI process.
- Frontend variables are read from the root `.env`. Vite exposes only names that start with `VITE_`.

## Variables

| Name                         | Used by             | Purpose                                                                |
| ---------------------------- | ------------------- | ---------------------------------------------------------------------- |
| `APP_ENV`                    | FastAPI             | `development` keeps internal docs available when `AI_EXPOSE_DOCS=true` |
| `NODE_ENV`                   | Node.js             | Log format. `production` writes JSON logs                              |
| `CLIENT_ORIGIN`              | Node.js             | Browser origin allowed by CORS and Socket.IO                           |
| `HOST`                       | Node.js             | Bind address. Default `0.0.0.0`                                        |
| `PORT`                       | Node.js             | Public API port. Default `4000`                                        |
| `SERVICE_VERSION`            | Node.js             | Reported by health routes                                              |
| `AI_SERVICE_URL`             | Node.js             | FastAPI base URL with no trailing slash                                |
| `AI_SERVICE_HOST`            | Dev script          | Bind address for host-run Uvicorn                                      |
| `AI_SERVICE_PORT`            | Dev script          | Host-run Uvicorn port                                                  |
| `AI_EXPOSE_DOCS`             | FastAPI             | Enables `/docs` outside production                                     |
| `INTERNAL_SERVICE_TOKEN`     | Node.js and FastAPI | Shared secret, at least 24 characters                                  |
| `MONGO_INITDB_ROOT_USERNAME` | MongoDB container   | Root user created on first boot                                        |
| `MONGO_INITDB_ROOT_PASSWORD` | MongoDB container   | Local root password                                                    |
| `MONGO_INITDB_DATABASE`      | MongoDB container   | Initial database name                                                  |
| `MONGODB_URI`                | Node.js and FastAPI | Application and checkpoint connection                                  |
| `CHECKPOINT_DB_NAME`         | FastAPI             | Database that stores LangGraph checkpoints                             |
| `REDIS_URL`                  | Node.js and FastAPI | Queue, cache, and transient coordination                               |
| `VITE_API_BASE_URL`          | Browser bundle      | Empty uses the Vite proxy. A value calls Node directly                 |
| `VITE_SOCKET_URL`            | Browser bundle      | Empty uses the page origin                                             |
| `API_PROXY_TARGET`           | Vite                | Proxy destination. Compose sets `http://backend:4000`                  |

## Rules

- Keep secrets in `.env` or the process environment. The examples use obvious local placeholders.
- Do not prefix `INTERNAL_SERVICE_TOKEN`, `MONGODB_URI`, or `REDIS_URL` with `VITE_`.
- Changing the MongoDB user or password after the volume already exists does not change the user inside the existing volume. Reset it with `docker compose down -v` only when local data can be discarded.
- Compose rewrites `MONGODB_URI`, `REDIS_URL`, and `AI_SERVICE_URL` for containers. Host commands continue to use the values in `.env`.

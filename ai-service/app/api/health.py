from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.infrastructure.redis_probe import redis_status
from app.workflows.checkpointer import CheckpointStore

router = APIRouter()


def build_report(store: CheckpointStore) -> dict:
    checkpoint = store.status()
    redis_check = redis_status(settings.redis_url)
    checkpoint_up = checkpoint["status"] == "up"
    redis_up = redis_check["status"] == "up"

    if checkpoint_up and redis_up:
        status = "ok"
    elif checkpoint_up:
        status = "degraded"
    else:
        status = "down"

    return {
        "service": settings.service_name,
        "status": status,
        "version": settings.service_version,
        "checks": {
            "checkpointStore": checkpoint,
            "redis": redis_check,
        },
    }


@router.get("/health")
def liveness() -> dict:
    return {
        "success": True,
        "data": {
            "service": settings.service_name,
            "status": "ok",
            "version": settings.service_version,
        },
    }


@router.get("/ready")
def readiness(request: Request) -> JSONResponse:
    store: CheckpointStore = request.app.state.checkpoint_store
    report = build_report(store)
    ready = report["checks"]["checkpointStore"]["status"] == "up"
    return JSONResponse(
        status_code=200 if ready else 503,
        content={"success": True, "data": report},
    )

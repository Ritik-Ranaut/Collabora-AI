from fastapi import APIRouter, Depends, Request

from app.api.health import build_report
from app.runtime import library_status
from app.security import require_internal_token
from app.workflows.checkpointer import CheckpointStore

router = APIRouter(prefix="/internal/v1", dependencies=[Depends(require_internal_token)])


@router.get("/health")
def internal_health(request: Request) -> dict:
    store: CheckpointStore = request.app.state.checkpoint_store
    report = build_report(store)
    report["libraries"] = library_status()
    return {"success": True, "data": report}

from uuid import uuid4

from fastapi import Request

from app.config import settings


async def request_context(request: Request, call_next):
    incoming = request.headers.get("x-request-id", "")
    request_id = incoming if incoming and len(incoming) <= 128 else str(uuid4())
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-Id"] = request_id
    return response


def docs_enabled() -> bool:
    return settings.app_env != "production" and settings.ai_expose_docs

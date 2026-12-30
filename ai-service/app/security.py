import hashlib
import hmac

from fastapi import Header, HTTPException

from app.config import settings

INTERNAL_TOKEN_HEADER = "X-Internal-Service-Token"


def tokens_match(provided: str, expected: str) -> bool:
    provided_digest = hashlib.sha256(provided.encode("utf-8")).digest()
    expected_digest = hashlib.sha256(expected.encode("utf-8")).digest()
    return hmac.compare_digest(provided_digest, expected_digest)


def require_internal_token(
    x_internal_service_token: str = Header(default=""),
) -> None:
    if not tokens_match(x_internal_service_token, settings.internal_service_token):
        raise HTTPException(
            status_code=401,
            detail="Internal service token is missing or invalid",
        )

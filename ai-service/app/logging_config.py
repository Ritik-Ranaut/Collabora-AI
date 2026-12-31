import json
import logging
import re
from datetime import UTC, datetime

_SECRET_PATTERNS = [
    (re.compile(r"mongodb(\+srv)?://\S+", re.IGNORECASE), "mongodb://[redacted]"),
    (re.compile(r"rediss?://\S+", re.IGNORECASE), "redis://[redacted]"),
    (re.compile(r"AIza[0-9A-Za-z\-_]{20,}"), "[redacted-api-key]"),
    (
        re.compile(r"(api[_-]?key|token|secret|password)\s*[=:]\s*\S+", re.IGNORECASE),
        r"\1=[redacted]",
    ),
]


def redact_secrets(value: object) -> str:
    text = str(value if value is not None else "")
    for pattern, replacement in _SECRET_PATTERNS:
        text = pattern.sub(replacement, text)
    return text


class RedactingJsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "time": datetime.now(UTC).isoformat(),
            "level": record.levelname.lower(),
            "logger": record.name,
            "message": redact_secrets(record.getMessage()),
        }
        request_id = getattr(record, "request_id", None)
        if request_id:
            payload["requestId"] = request_id
        extra_fields = getattr(record, "fields", None)
        if isinstance(extra_fields, dict):
            for key, val in extra_fields.items():
                payload[key] = redact_secrets(val) if isinstance(val, str) else val
        return json.dumps(payload, ensure_ascii=True)


class RedactingTextFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        ts = datetime.now(UTC).isoformat()
        msg = redact_secrets(record.getMessage())
        extra_fields = getattr(record, "fields", None)
        suffix = f" {json.dumps(extra_fields, ensure_ascii=True)}" if extra_fields else ""
        return f"{ts} {record.levelname.lower()} {record.name} {msg}{suffix}"


def configure_logging(app_env: str, level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(
        RedactingJsonFormatter()
        if app_env == "production"
        else RedactingTextFormatter()
    )
    root.handlers.clear()
    root.addHandler(handler)

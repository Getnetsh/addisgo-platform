"""Structured JSON logging with sensitive-field redaction and request context middleware."""

from contextvars import ContextVar
from datetime import datetime, timezone
import json
import logging
import re
import time
from typing import Any
import uuid

request_id_ctx: ContextVar[str | None] = ContextVar("request_id", default=None)

SENSITIVE_KEYS = frozenset({
    "authorization",
    "x-operator-key",
    "token",
    "secret",
    "password",
    "otp",
    "service_role_key",
    "supabase_service_role_key",
    "access_token",
    "refresh_token",
    "api_key",
    "apikey",
    "app_key",
    "webhook_secret",
    "qr_signing_secret",
    "payment_webhook_secret",
})

PHONE_KEY_MARKERS = ("phone", "msisdn", "mobile")
_PHONE_DIGITS_RE = re.compile(r"[^\d+]")
_SAFE_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def mask_phone(value: str) -> str:
    """Mask phone numbers while preserving country prefix and last 2-4 digits."""
    cleaned = _PHONE_DIGITS_RE.sub("", value.strip())
    if len(cleaned) <= 4:
        return "****"
    visible_tail = 4 if len(cleaned) >= 8 else 2
    prefix_len = 4 if cleaned.startswith("+") and len(cleaned) > 8 else 0
    masked_len = max(2, len(cleaned) - prefix_len - visible_tail)
    return f"{cleaned[:prefix_len]}{'*' * masked_len}{cleaned[-visible_tail:]}"


def _is_sensitive_key(key: str) -> bool:
    normalized = key.strip().lower().replace("_", "-")
    if normalized in SENSITIVE_KEYS or key.strip().lower() in SENSITIVE_KEYS:
        return True
    return any(marker in normalized for marker in ("password", "secret", "token", "otp", "authorization", "x-operator-key"))


def _is_phone_key(key: str) -> bool:
    normalized = key.strip().lower()
    return any(marker in normalized for marker in PHONE_KEY_MARKERS)


def redact_value(key: str | None, value: Any) -> Any:
    """Recursively redact sensitive keys and mask phone numbers in structured data."""
    if isinstance(value, dict):
        return {str(k): redact_value(str(k), v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact_value(key, item) for item in value]
    if key is not None:
        if _is_sensitive_key(key):
            return "[REDACTED]"
        if _is_phone_key(key) and isinstance(value, str) and value.strip():
            return mask_phone(value)
    return value


def redact_dict(data: dict[str, Any]) -> dict[str, Any]:
    """Return a deep-redacted copy of a dictionary for safe structured logging."""
    return {str(k): redact_value(str(k), v) for k, v in data.items()}


class JsonFormatter(logging.Formatter):
    """Single-line JSON log formatter with automatic sensitive-field redaction."""

    _STANDARD_ATTRS = frozenset({
        "name", "msg", "args", "levelname", "levelno", "pathname", "filename",
        "module", "exc_info", "exc_text", "stack_info", "lineno", "funcName",
        "created", "msecs", "relativeCreated", "thread", "threadName",
        "processName", "process", "message", "asctime", "taskName",
    })

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        req_id = request_id_ctx.get()
        if req_id:
            payload["request_id"] = req_id

        extra = {
            key: value
            for key, value in record.__dict__.items()
            if key not in self._STANDARD_ATTRS and not key.startswith("_")
        }
        if extra:
            payload.update(redact_dict(extra))
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Configure root logging with the redacted JSON formatter."""
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]


def get_logger(name: str) -> logging.Logger:
    """Return a module logger."""
    return logging.getLogger(name)


def sanitize_request_id(raw_value: str | None) -> str:
    """Validate an incoming X-Request-ID or generate a fresh hex UUID."""
    if raw_value and _SAFE_REQUEST_ID_RE.match(raw_value.strip()):
        return raw_value.strip()
    return uuid.uuid4().hex


class RequestContextMiddleware:
    """Pure ASGI middleware that attaches X-Request-ID and emits structured access logs."""

    def __init__(self, app: Any) -> None:
        self.app = app
        self.logger = get_logger("sholgo.http")

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        headers = {
            k.decode("latin-1").lower(): v.decode("latin-1")
            for k, v in scope.get("headers", [])
        }
        request_id = sanitize_request_id(headers.get("x-request-id"))
        token = request_id_ctx.set(request_id)
        start = time.perf_counter()
        status_code = 500

        async def send_wrapper(message: dict[str, Any]) -> None:
            nonlocal status_code
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 500))
                raw_headers = list(message.get("headers", []))
                raw_headers.append((b"x-request-id", request_id.encode("latin-1")))
                message = {**message, "headers": raw_headers}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            self.logger.info(
                "http_request",
                extra={
                    "method": scope.get("method", ""),
                    "path": scope.get("path", ""),
                    "status": status_code,
                    "duration_ms": duration_ms,
                    "request_id": request_id,
                },
            )
            request_id_ctx.reset(token)

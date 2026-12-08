"""OTP authentication adapters, sliding-window rate limiter, and enumeration-safe endpoints."""

import hashlib
import hmac
import json
import re
import secrets
from threading import Lock
import time
from typing import Any, Protocol
from urllib.request import Request as UrlRequest, urlopen

from pydantic import BaseModel, Field

try:
    from fastapi import APIRouter, HTTPException, Request, status
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    APIRouter = None  # type: ignore[assignment]
    Request = Any  # type: ignore[misc,assignment]

    class status:  # type: ignore[no-redef]
        HTTP_400_BAD_REQUEST = 400
        HTTP_401_UNAUTHORIZED = 401
        HTTP_429_TOO_MANY_REQUESTS = 429

    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str) -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

from .observability import get_logger

logger = get_logger(__name__)

_PHONE_CLEAN_RE = re.compile(r"[\s\-()]+")
_PHONE_VALID_RE = re.compile(r"^\+?[1-9]\d{7,14}$")


class OtpRequestPayload(BaseModel):
    phone: str = Field(min_length=6, max_length=32)


class OtpVerifyPayload(BaseModel):
    phone: str = Field(min_length=6, max_length=32)
    code: str = Field(min_length=4, max_length=12)


def normalize_phone(phone: str) -> str:
    """Normalize local Ethiopian or E.164 phone numbers into a canonical string."""
    cleaned = _PHONE_CLEAN_RE.sub("", phone.strip())
    if cleaned.startswith("09") and len(cleaned) == 10 and cleaned.isdigit():
        cleaned = "+251" + cleaned[1:]
    elif cleaned.startswith("07") and len(cleaned) == 10 and cleaned.isdigit():
        cleaned = "+251" + cleaned[1:]
    if not _PHONE_VALID_RE.match(cleaned):
        raise ValueError("Invalid phone number format.")
    return cleaned if cleaned.startswith("+") else f"+{cleaned}"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._events: dict[str, list[float]] = {}
        self._lock = Lock()

    def allow(
        self,
        key: str,
        *,
        max_requests: int,
        window_seconds: int,
        now: float | None = None,
    ) -> bool:
        """Record an event if under the window limit; return False when throttled."""
        current = float(now if now is not None else time.time())
        cutoff = current - float(window_seconds)
        with self._lock:
            timestamps = [ts for ts in self._events.get(key, []) if ts > cutoff]
            if len(timestamps) >= max_requests:
                self._events[key] = timestamps
                return False
            timestamps.append(current)
            self._events[key] = timestamps
            return True


class OtpProviderAdapter(Protocol):
    """Protocol for OTP delivery backends."""

    provider_name: str

    def send_otp(self, *, phone: str, code: str) -> None:
        ...


class DevOtpAdapter:
    """Non-production OTP adapter; strictly disabled when APP_ENV == 'production'."""

    provider_name = "dev"

    def __init__(self, *, app_env: str) -> None:
        if app_env.strip().lower() == "production":
            raise RuntimeError("DevOtpAdapter is strictly disabled in production.")
        self.sent_codes: dict[str, str] = {}

    def send_otp(self, *, phone: str, code: str) -> None:
        self.sent_codes[phone] = code
        logger.info("Dev OTP issued", extra={"phone": phone})


class WebhookSmsOtpAdapter:
    """Production SMS OTP adapter dispatching signed JSON payloads to an SMS gateway webhook."""

    provider_name = "webhook_sms"

    def __init__(self, *, webhook_url: str, webhook_secret: str) -> None:
        if not webhook_url:
            raise RuntimeError("OTP_WEBHOOK_URL must be configured for webhook_sms provider.")
        self.webhook_url = webhook_url
        self.webhook_secret = webhook_secret

    def send_otp(self, *, phone: str, code: str) -> None:
        body = json.dumps({"phone": phone, "code": code}).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.webhook_secret:
            sig = hmac.new(self.webhook_secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
            headers["X-OTP-Signature"] = sig
        req = UrlRequest(self.webhook_url, data=body, headers=headers, method="POST")
        with urlopen(req, timeout=5) as resp:
            if getattr(resp, "status", 200) >= 400:
                raise RuntimeError("SMS OTP gateway rejected request.")


def get_otp_adapter(settings: Any) -> OtpProviderAdapter:
    """Resolve the configured OTP adapter, failing closed on dev adapter in production."""
    app_env = str(getattr(settings, "app_env", "production")).strip().lower()
    provider = str(getattr(settings, "otp_provider", "dev")).strip().lower()
    if provider == "dev":
        return DevOtpAdapter(app_env=app_env)
    if provider == "webhook_sms":
        return WebhookSmsOtpAdapter(
            webhook_url=str(getattr(settings, "otp_webhook_url", "") or ""),
            webhook_secret=str(getattr(settings, "otp_webhook_secret", "") or ""),
        )
    raise RuntimeError(f"Unsupported OTP provider: {provider}")


class OtpService:
    """In-memory OTP challenge manager with sliding-window rate limiting and constant-time checks."""

    def __init__(
        self,
        *,
        secret: str = "sholgo-otp-default",
        ttl_seconds: int = 300,
        max_request_per_window: int = 3,
        max_verify_per_window: int = 5,
        window_seconds: int = 300,
    ) -> None:
        self._secret = secret
        self._ttl_seconds = ttl_seconds
        self._max_request_per_window = max_request_per_window
        self._max_verify_per_window = max_verify_per_window
        self._window_seconds = window_seconds
        self._limiter = SlidingWindowRateLimiter()
        self._challenges: dict[str, dict[str, Any]] = {}
        self._lock = Lock()

    def _hash_code(self, phone: str, code: str) -> str:
        msg = f"{phone}:{code}".encode("utf-8")
        return hmac.new(self._secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()

    def request_otp(
        self,
        *,
        phone: str,
        client_ip: str,
        adapter: OtpProviderAdapter,
        now: float | None = None,
    ) -> dict[str, Any]:
        """Issue an OTP if within rate limits; always return an enumeration-safe response."""
        safe_response = {
            "accepted": True,
            "message": "If this phone number is eligible, a verification code has been sent.",
        }
        try:
            normalized = normalize_phone(phone)
        except ValueError:
            return safe_response

        current = float(now if now is not None else time.time())
        phone_allowed = self._limiter.allow(
            f"otp_req:phone:{normalized}",
            max_requests=self._max_request_per_window,
            window_seconds=self._window_seconds,
            now=current,
        )
        ip_allowed = self._limiter.allow(
            f"otp_req:ip:{client_ip}",
            max_requests=self._max_request_per_window * 3,
            window_seconds=self._window_seconds,
            now=current,
        )
        if not (phone_allowed and ip_allowed):
            return safe_response

        code = f"{secrets.randbelow(1_000_000):06d}"
        with self._lock:
            self._challenges[normalized] = {
                "code_hash": self._hash_code(normalized, code),
                "expires_at": current + self._ttl_seconds,
                "attempts": 0,
            }
        adapter.send_otp(phone=normalized, code=code)
        return safe_response

    def verify_otp(
        self,
        *,
        phone: str,
        code: str,
        client_ip: str,
        now: float | None = None,
    ) -> bool:
        """Verify an OTP code with rate limiting and constant-time digest comparison."""
        try:
            normalized = normalize_phone(phone)
        except ValueError:
            return False

        current = float(now if now is not None else time.time())
        allowed = self._limiter.allow(
            f"otp_ver:phone:{normalized}:{client_ip}",
            max_requests=self._max_verify_per_window,
            window_seconds=self._window_seconds,
            now=current,
        )
        if not allowed:
            return False

        with self._lock:
            challenge = self._challenges.get(normalized)
            if not challenge:
                return False
            if current > challenge["expires_at"] or challenge["attempts"] >= self._max_verify_per_window:
                self._challenges.pop(normalized, None)
                return False
            challenge["attempts"] += 1
            expected = challenge["code_hash"]
            provided = self._hash_code(normalized, code.strip())
            if hmac.compare_digest(expected, provided):
                self._challenges.pop(normalized, None)
                return True
            return False


_default_otp_service = OtpService()


def build_otp_router() -> Any:
    """Create FastAPI router for OTP authentication request and verification."""
    if APIRouter is None:
        return None
    from .config import get_settings

    router = APIRouter(tags=["otp-auth"])

    @router.post("/api/v1/auth/otp/request")
    def request_otp_endpoint(payload: OtpRequestPayload, request: Request) -> dict[str, Any]:
        settings = get_settings()
        adapter = get_otp_adapter(settings)
        client_ip = request.client.host if request.client else "unknown"
        return _default_otp_service.request_otp(
            phone=payload.phone,
            client_ip=client_ip,
            adapter=adapter,
        )

    @router.post("/api/v1/auth/otp/verify")
    def verify_otp_endpoint(payload: OtpVerifyPayload, request: Request) -> dict[str, Any]:
        client_ip = request.client.host if request.client else "unknown"
        if not _default_otp_service.verify_otp(
            phone=payload.phone,
            code=payload.code,
            client_ip=client_ip,
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired verification code.",
            )
        return {"verified": True, "phone": normalize_phone(payload.phone)}

    return router

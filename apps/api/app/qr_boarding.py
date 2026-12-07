"""Trip-bound HMAC-SHA256 QR ticket signing, replay-protected verification, and supervised boarding override."""

import base64
from datetime import datetime, timezone
import hashlib
import hmac
import json
import secrets
import time
from typing import Any, Literal

from pydantic import BaseModel, Field

try:
    from fastapi import APIRouter, Depends, HTTPException, status
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    APIRouter = None  # type: ignore[assignment]
    Depends = None  # type: ignore[assignment]

    class status:  # type: ignore[no-redef]
        HTTP_400_BAD_REQUEST = 400
        HTTP_401_UNAUTHORIZED = 401
        HTTP_403_FORBIDDEN = 403
        HTTP_404_NOT_FOUND = 404
        HTTP_409_CONFLICT = 409

    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str) -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

from .staff_auth import StaffContext, require_staff_permission

ALLOWED_QR_FIELDS = frozenset({"booking_id", "trip_id", "seat_number", "nonce", "exp"})


class QrVerificationError(ValueError):
    """Raised when a QR token fails structural, signature, expiry, or trip-binding checks."""


class QrVerifyRequest(BaseModel):
    token: str = Field(min_length=10, max_length=2048)
    trip_id: str = Field(min_length=1, max_length=128)


class BoardingOverrideRequest(BaseModel):
    boarding_status: Literal["not_checked_in", "checked_in", "boarded", "no_show"]
    reason: str = Field(min_length=3, max_length=500)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def sign_ticket_qr(
    *,
    booking_id: str,
    trip_id: str,
    seat_number: str,
    secret: str,
    ttl_seconds: int = 900,
    nonce: str | None = None,
    now: int | None = None,
) -> dict[str, Any]:
    """Generate a trip-bound HMAC-SHA256 QR token with no PII or bearer credentials."""
    if not secret:
        raise ValueError("QR signing secret must be configured.")
    if ttl_seconds <= 0:
        raise ValueError("ttl_seconds must be positive.")

    current_ts = int(now if now is not None else time.time())
    token_nonce = nonce or secrets.token_urlsafe(16)
    exp = current_ts + int(ttl_seconds)

    payload = {
        "booking_id": str(booking_id),
        "trip_id": str(trip_id),
        "seat_number": str(seat_number),
        "nonce": token_nonce,
        "exp": exp,
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(secret.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256).digest()
    token = f"{payload_b64}.{_b64url_encode(sig)}"

    return {
        "token": token,
        "nonce": token_nonce,
        "exp": exp,
        "expires_at": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
    }


def verify_ticket_qr(
    token: str,
    secret: str,
    *,
    expected_trip_id: str | None = None,
    now: int | None = None,
) -> dict[str, Any]:
    """Verify an HMAC-SHA256 QR token's signature, expiry, schema, and trip binding."""
    if not secret:
        raise QrVerificationError("QR signing secret is not configured.")
    if not token or "." not in token:
        raise QrVerificationError("Malformed QR token.")

    parts = token.strip().split(".")
    if len(parts) != 2:
        raise QrVerificationError("Malformed QR token.")
    payload_b64, sig_b64 = parts

    expected_sig = hmac.new(secret.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
    except Exception as exc:
        raise QrVerificationError("Invalid QR signature encoding.") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise QrVerificationError("Invalid QR signature.")

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception as exc:
        raise QrVerificationError("Invalid QR payload.") from exc

    if not isinstance(payload, dict) or set(payload.keys()) != ALLOWED_QR_FIELDS:
        raise QrVerificationError("Unexpected QR payload fields.")

    for req_key in ("booking_id", "trip_id", "seat_number", "nonce"):
        if not isinstance(payload.get(req_key), str) or not payload[req_key].strip():
            raise QrVerificationError(f"Missing QR field: {req_key}.")

    exp = payload.get("exp")
    if not isinstance(exp, int):
        raise QrVerificationError("Invalid QR expiry.")

    current_ts = int(now if now is not None else time.time())
    if exp <= current_ts:
        raise QrVerificationError("QR token has expired.")

    if expected_trip_id is not None and not hmac.compare_digest(payload["trip_id"], str(expected_trip_id)):
        raise QrVerificationError("QR token is not valid for this trip.")

    return payload


def build_qr_boarding_router() -> Any:
    """Create FastAPI router for rider QR generation and operator QR boarding verification."""
    if APIRouter is None:
        return None
    from .config import get_settings
    from .security import current_user_id
    from .supabase_client import get_supabase

    router = APIRouter(tags=["qr-boarding"])

    @router.get("/api/v1/bookings/{booking_id}/qr")
    def get_booking_qr(
        booking_id: str,
        user_id: str = Depends(current_user_id),
    ) -> dict[str, Any]:
        booking = (
            get_supabase()
            .table("bookings")
            .select("id,trip_id,seat_number,rider_id,status,payment_status")
            .eq("id", booking_id)
            .eq("rider_id", user_id)
            .maybe_single()
            .execute()
            .data
        )
        if booking is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
        if booking.get("status") != "confirmed" or booking.get("payment_status") != "succeeded":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="QR boarding pass is only available for confirmed and paid bookings.",
            )

        secret = get_settings().qr_signing_secret
        if not secret:
            raise HTTPException(status_code=503, detail="QR signing is not configured on this server.")

        signed = sign_ticket_qr(
            booking_id=booking["id"],
            trip_id=booking["trip_id"],
            seat_number=booking["seat_number"],
            secret=secret,
        )
        return {
            "booking_id": booking["id"],
            "trip_id": booking["trip_id"],
            "seat_number": booking["seat_number"],
            "qr_token": signed["token"],
            "expires_at": signed["expires_at"],
        }

    @router.post("/api/v1/operator/tickets/qr-verify")
    def verify_operator_qr_ticket(
        payload: QrVerifyRequest,
        staff: StaffContext = Depends(require_staff_permission("boarding:verify")),
    ) -> dict[str, Any]:
        secret = get_settings().qr_signing_secret
        try:
            claims = verify_ticket_qr(payload.token, secret, expected_trip_id=payload.trip_id)
        except QrVerificationError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

        supabase = get_supabase()
        booking = (
            supabase.table("bookings")
            .select("id,trip_id,seat_number,status,payment_status,boarding_status,passenger_name,booking_reference")
            .eq("id", claims["booking_id"])
            .eq("trip_id", claims["trip_id"])
            .maybe_single()
            .execute()
            .data
        )
        if booking is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found on this trip.")
        if booking.get("status") != "confirmed" or booking.get("payment_status") != "succeeded":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Payment is not verified. Ticket cannot be boarded.",
            )

        existing_nonce = (
            supabase.table("ticket_qr_nonces")
            .select("nonce")
            .eq("nonce", claims["nonce"])
            .maybe_single()
            .execute()
            .data
        )
        if existing_nonce is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="QR token has already been used.")

        supabase.table("ticket_qr_nonces").insert({
            "nonce": claims["nonce"],
            "booking_id": claims["booking_id"],
            "trip_id": claims["trip_id"],
            "verified_by": staff.user_id,
            "expires_at": datetime.fromtimestamp(claims["exp"], tz=timezone.utc).isoformat(),
            "used_at": datetime.now(timezone.utc).isoformat(),
        }).execute()

        transition_resp = supabase.rpc(
            "transition_boarding_state",
            {
                "p_booking_id": claims["booking_id"],
                "p_next_status": "boarded",
                "p_actor_id": staff.user_id,
            },
        ).execute()

        return {
            "verified": True,
            "booking_id": booking["id"],
            "booking_reference": booking.get("booking_reference"),
            "seat_number": booking["seat_number"],
            "boarding_status": "boarded",
            "transition": getattr(transition_resp, "data", None),
        }

    @router.post("/api/v1/operator/tickets/{booking_id}/boarding-override")
    def override_boarding_status(
        booking_id: str,
        payload: BoardingOverrideRequest,
        staff: StaffContext = Depends(require_staff_permission("boarding:override")),
    ) -> dict[str, Any]:
        reason = payload.reason.strip()
        if not reason:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Override reason is required.")

        supabase = get_supabase()
        booking = (
            supabase.table("bookings")
            .select("id,trip_id,status,payment_status,boarding_status")
            .eq("id", booking_id)
            .maybe_single()
            .execute()
            .data
        )
        if booking is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
        if booking.get("status") != "confirmed" or booking.get("payment_status") != "succeeded":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Payment must be verified before overriding boarding status.",
            )

        previous_status = booking.get("boarding_status")
        now_iso = datetime.now(timezone.utc).isoformat()
        updated = (
            supabase.table("bookings")
            .update({
                "boarding_status": payload.boarding_status,
                "updated_at": now_iso,
            })
            .eq("id", booking_id)
            .execute()
            .data
        )
        supabase.table("operator_audit_log").insert({
            "actor_type": "staff",
            "actor_id": staff.user_id,
            "action": "boarding.override",
            "resource_type": "booking",
            "resource_id": booking_id,
            "metadata": {
                "previous_status": previous_status,
                "new_status": payload.boarding_status,
                "reason": reason,
                "role": staff.role,
            },
        }).execute()

        return {
            "booking_id": booking_id,
            "previous_status": previous_status,
            "boarding_status": payload.boarding_status,
            "actor_id": staff.user_id,
            "updated": updated[0] if updated else None,
        }

    return router

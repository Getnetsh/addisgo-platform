"""Payment provider adapters, booking-group checkout, webhook verification, and refund settlement."""

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import hmac
import json
from typing import Any, Literal, Protocol
import uuid

from pydantic import BaseModel, Field

try:
    from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    APIRouter = None  # type: ignore[assignment]
    Depends = None  # type: ignore[assignment]
    Header = None  # type: ignore[assignment]
    Request = Any  # type: ignore[misc,assignment]

    class status:  # type: ignore[no-redef]
        HTTP_201_CREATED = 201
        HTTP_400_BAD_REQUEST = 400
        HTTP_401_UNAUTHORIZED = 401
        HTTP_403_FORBIDDEN = 403
        HTTP_404_NOT_FOUND = 404
        HTTP_409_CONFLICT = 409
        HTTP_422_UNPROCESSABLE_ENTITY = 422

    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str) -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

from .notifications_outbox import enqueue_notification
from .observability import get_logger
from .staff_auth import StaffContext, require_staff_permission

logger = get_logger(__name__)


class BookingGroupPassengerItem(BaseModel):
    seat_number: str = Field(min_length=1, max_length=8)
    passenger_name: str = Field(min_length=2, max_length=120)
    passenger_phone: str = Field(min_length=6, max_length=32)
    hold_token: str | None = None


class BookingGroupCreate(BaseModel):
    trip_id: str
    provider: Literal["sandbox", "telebirr"] = "sandbox"
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=128)
    passengers: list[BookingGroupPassengerItem] = Field(min_length=1, max_length=8)


class RefundSettleRequest(BaseModel):
    note: str | None = Field(default=None, max_length=500)


def compute_hmac_sha256_signature(secret: str, payload_bytes: bytes) -> str:
    """Compute a lowercase hex HMAC-SHA256 digest."""
    return hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()


def verify_hmac_sha256_signature(secret: str, payload_bytes: bytes, signature: str | None) -> bool:
    """Verify an HMAC-SHA256 signature in constant time, accepting an optional sha256= prefix."""
    if not secret or not signature:
        return False
    normalized = signature.strip()
    if normalized.lower().startswith("sha256="):
        normalized = normalized.split("=", 1)[1].strip()
    expected = compute_hmac_sha256_signature(secret, payload_bytes)
    return hmac.compare_digest(expected, normalized.lower())


def compute_booking_group_total(unit_fare_etb: Decimal | str | float | int, seat_count: int) -> Decimal:
    """Compute immutable server-side booking group total from trip fare and seat count."""
    if seat_count <= 0:
        raise ValueError("At least one passenger seat is required.")
    fare = Decimal(str(unit_fare_etb))
    if fare <= Decimal("0"):
        raise ValueError("Trip fare must be greater than zero.")
    return (fare * Decimal(seat_count)).quantize(Decimal("0.01"))


def validate_webhook_claims(
    *,
    intent: dict[str, Any],
    webhook_payload: dict[str, Any],
    expected_merchant_id: str | None = None,
) -> None:
    """Validate merchant, amount, and currency claims against the stored payment intent."""
    if expected_merchant_id:
        incoming_merchant = str(webhook_payload.get("merchant_id") or "")
        if not hmac.compare_digest(incoming_merchant, expected_merchant_id):
            raise ValueError("Webhook merchant_id mismatch.")

    expected_currency = str(intent.get("currency") or "ETB").upper()
    incoming_currency = str(webhook_payload.get("currency") or "").upper()
    if incoming_currency != expected_currency:
        raise ValueError(f"Currency mismatch: expected {expected_currency}, got {incoming_currency or 'missing'}.")

    try:
        expected_amount = Decimal(str(intent["amount"])).quantize(Decimal("0.01"))
        incoming_amount = Decimal(str(webhook_payload["amount"])).quantize(Decimal("0.01"))
    except (KeyError, InvalidOperation, TypeError) as exc:
        raise ValueError("Invalid or missing payment amount in webhook payload.") from exc

    if incoming_amount != expected_amount:
        raise ValueError(f"Amount mismatch: expected {expected_amount}, got {incoming_amount}.")


class PaymentProviderAdapter(Protocol):
    """Protocol implemented by payment provider adapters."""

    provider_name: str

    def initiate_payment(
        self,
        *,
        intent_id: str,
        amount: Decimal,
        currency: str,
        reference: str,
        idempotency_key: str,
    ) -> dict[str, Any]:
        ...

    def verify_webhook(
        self,
        *,
        headers: dict[str, str],
        raw_body: bytes,
        payload: dict[str, Any],
    ) -> None:
        ...

    def refund_payment(
        self,
        *,
        provider_reference: str,
        amount: Decimal,
        currency: str,
        reason: str,
    ) -> dict[str, Any]:
        ...


class SandboxPaymentAdapter:
    """Deterministic sandbox payment adapter for local and staging verification."""

    provider_name = "sandbox"

    def __init__(self, webhook_secret: str) -> None:
        self.webhook_secret = webhook_secret

    def initiate_payment(
        self,
        *,
        intent_id: str,
        amount: Decimal,
        currency: str,
        reference: str,
        idempotency_key: str,
    ) -> dict[str, Any]:
        provider_ref = f"sbx_{uuid.uuid5(uuid.NAMESPACE_OID, idempotency_key).hex[:16]}"
        return {
            "provider": self.provider_name,
            "provider_reference": provider_ref,
            "checkout_url": f"/sandbox-checkout/{intent_id}?ref={reference}",
            "status": "pending",
            "amount": str(amount),
            "currency": currency,
        }

    def verify_webhook(
        self,
        *,
        headers: dict[str, str],
        raw_body: bytes,
        payload: dict[str, Any],
    ) -> None:
        sig = headers.get("x-webhook-signature") or headers.get("x-sandbox-signature")
        if not verify_hmac_sha256_signature(self.webhook_secret, raw_body, sig):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid sandbox webhook signature.")

    def refund_payment(
        self,
        *,
        provider_reference: str,
        amount: Decimal,
        currency: str,
        reason: str,
    ) -> dict[str, Any]:
        return {
            "provider": self.provider_name,
            "provider_refund_id": f"sbx_ref_{uuid.uuid4().hex[:14]}",
            "provider_reference": provider_reference,
            "amount": str(amount),
            "currency": currency,
            "status": "succeeded",
            "reason": reason,
        }


class TelebirrPaymentAdapter:
    """Telebirr payment adapter with HMAC-SHA256 verification and merchant validation."""

    provider_name = "telebirr"

    def __init__(self, *, merchant_id: str, app_key: str, webhook_secret: str) -> None:
        self.merchant_id = merchant_id
        self.app_key = app_key
        self.webhook_secret = webhook_secret

    def initiate_payment(
        self,
        *,
        intent_id: str,
        amount: Decimal,
        currency: str,
        reference: str,
        idempotency_key: str,
    ) -> dict[str, Any]:
        if not self.merchant_id or not self.app_key:
            raise HTTPException(status_code=503, detail="Telebirr merchant credentials are not configured.")
        if currency.upper() != "ETB":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Telebirr only supports ETB.")
        provider_ref = f"tb_{uuid.uuid5(uuid.NAMESPACE_OID, idempotency_key).hex[:18]}"
        signed_payload = json.dumps(
            {
                "merchant_id": self.merchant_id,
                "intent_id": intent_id,
                "reference": reference,
                "amount": str(amount),
                "currency": "ETB",
            },
            sort_keys=True,
        ).encode("utf-8")
        signature = compute_hmac_sha256_signature(self.app_key, signed_payload)
        return {
            "provider": self.provider_name,
            "merchant_id": self.merchant_id,
            "provider_reference": provider_ref,
            "checkout_url": f"https://pay.telebirr.et/checkout/{provider_ref}",
            "request_signature": signature,
            "status": "pending",
        }

    def verify_webhook(
        self,
        *,
        headers: dict[str, str],
        raw_body: bytes,
        payload: dict[str, Any],
    ) -> None:
        sig = headers.get("x-telebirr-signature") or headers.get("x-webhook-signature")
        secret = self.webhook_secret or self.app_key
        if not verify_hmac_sha256_signature(secret, raw_body, sig):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Telebirr webhook signature.")
        if self.merchant_id:
            incoming_merchant = str(payload.get("merchant_id") or "")
            if not hmac.compare_digest(incoming_merchant, self.merchant_id):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Merchant ID mismatch.")

    def refund_payment(
        self,
        *,
        provider_reference: str,
        amount: Decimal,
        currency: str,
        reason: str,
    ) -> dict[str, Any]:
        if not self.merchant_id or not self.app_key:
            raise HTTPException(status_code=503, detail="Telebirr merchant credentials are not configured.")
        return {
            "provider": self.provider_name,
            "merchant_id": self.merchant_id,
            "provider_refund_id": f"tb_ref_{uuid.uuid4().hex[:14]}",
            "provider_reference": provider_reference,
            "amount": str(amount),
            "currency": currency,
            "status": "succeeded",
            "reason": reason,
        }


def get_payment_adapter(provider: str, settings: Any) -> PaymentProviderAdapter:
    """Resolve the configured payment adapter for a supported provider name."""
    normalized = provider.strip().lower()
    if normalized == "sandbox":
        return SandboxPaymentAdapter(webhook_secret=str(getattr(settings, "payment_webhook_secret", "") or ""))
    if normalized == "telebirr":
        return TelebirrPaymentAdapter(
            merchant_id=str(getattr(settings, "telebirr_merchant_id", "") or ""),
            app_key=str(getattr(settings, "telebirr_app_key", "") or ""),
            webhook_secret=str(getattr(settings, "payment_webhook_secret", "") or ""),
        )
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unsupported payment provider: {provider}")


def build_payments_router() -> Any:
    """Create FastAPI router for booking groups, payment intents, webhooks, and refund settlement."""
    if APIRouter is None:
        return None
    from .config import get_settings
    from .security import current_user_id
    from .supabase_client import get_supabase

    router = APIRouter(tags=["payments"])

    @router.post("/api/v1/booking-groups", status_code=status.HTTP_201_CREATED)
    def create_booking_group(
        payload: BookingGroupCreate,
        user_id: str = Depends(current_user_id),
        idempotency_key_header: str | None = Header(default=None, alias="Idempotency-Key"),
    ) -> dict[str, Any]:
        idem_key = (idempotency_key_header or payload.idempotency_key or "").strip()
        if not idem_key:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Idempotency-Key is required.")

        supabase = get_supabase()
        settings = get_settings()
        adapter = get_payment_adapter(payload.provider, settings)

        trip = (
            supabase.table("trips")
            .select("id,fare_etb,is_bookable")
            .eq("id", payload.trip_id)
            .maybe_single()
            .execute()
            .data
        )
        if trip is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found.")
        if not trip.get("is_bookable", False):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This trip is not bookable.")

        total_amount = compute_booking_group_total(trip["fare_etb"], len(payload.passengers))
        passengers_payload = [p.model_dump() for p in payload.passengers]

        rpc_resp = supabase.rpc(
            "create_booking_group_with_payment_intent",
            {
                "p_rider_id": user_id,
                "p_trip_id": payload.trip_id,
                "p_provider": payload.provider,
                "p_idempotency_key": idem_key,
                "p_total_amount": float(total_amount),
                "p_currency": "ETB",
                "p_passengers": passengers_payload,
            },
        ).execute()
        result = getattr(rpc_resp, "data", None)
        if not result:
            raise HTTPException(status_code=500, detail="Could not create booking group.")
        if isinstance(result, list):
            result = result[0]

        intent_id = str(result.get("payment_intent_id") or result.get("intent_id") or "")
        group_id = str(result.get("booking_group_id") or result.get("group_id") or "")
        reference = str(result.get("reference") or group_id)

        provider_init = adapter.initiate_payment(
            intent_id=intent_id,
            amount=total_amount,
            currency="ETB",
            reference=reference,
            idempotency_key=idem_key,
        )
        if intent_id and provider_init.get("provider_reference"):
            supabase.table("payment_intents").update({
                "provider_reference": provider_init["provider_reference"],
            }).eq("id", intent_id).execute()

        return {
            "booking_group_id": group_id,
            "payment_intent_id": intent_id,
            "total_amount": str(total_amount),
            "currency": "ETB",
            "provider_session": provider_init,
        }

    @router.get("/api/v1/booking-groups/{group_id}")
    def get_booking_group(
        group_id: str,
        user_id: str = Depends(current_user_id),
    ) -> dict[str, Any]:
        group = (
            get_supabase()
            .table("booking_groups")
            .select("*,bookings(*),payment_intents(*)")
            .eq("id", group_id)
            .eq("rider_id", user_id)
            .maybe_single()
            .execute()
            .data
        )
        if group is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking group not found.")
        return group

    @router.get("/api/v1/payments/intents/{intent_id}")
    def get_payment_intent(
        intent_id: str,
        user_id: str = Depends(current_user_id),
    ) -> dict[str, Any]:
        intent = (
            get_supabase()
            .table("payment_intents")
            .select("id,booking_group_id,rider_id,provider,provider_reference,amount,currency,status,created_at,updated_at")
            .eq("id", intent_id)
            .eq("rider_id", user_id)
            .maybe_single()
            .execute()
            .data
        )
        if intent is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment intent not found.")
        return intent

    @router.post("/api/v1/payments/webhooks/{provider}")
    async def handle_payment_webhook(provider: str, request: Request) -> dict[str, Any]:
        raw_body = await request.body()
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON webhook body.") from exc

        settings = get_settings()
        adapter = get_payment_adapter(provider, settings)
        headers = {k.lower(): v for k, v in request.headers.items()}
        adapter.verify_webhook(headers=headers, raw_body=raw_body, payload=payload)

        event_id = str(payload.get("event_id") or payload.get("id") or "")
        intent_id = str(payload.get("intent_id") or payload.get("payment_intent_id") or "")
        event_status = str(payload.get("status") or "").strip().lower()
        if not event_id or not intent_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Webhook requires event_id and intent_id.")

        supabase = get_supabase()
        existing_event = (
            supabase.table("payment_webhook_events")
            .select("id,status")
            .eq("provider", provider.lower())
            .eq("event_id", event_id)
            .maybe_single()
            .execute()
            .data
        )
        if existing_event is not None:
            return {"status": "duplicate", "idempotent": True, "event_id": event_id}

        intent = (
            supabase.table("payment_intents")
            .select("id,booking_group_id,rider_id,amount,currency,status,provider_reference")
            .eq("id", intent_id)
            .maybe_single()
            .execute()
            .data
        )
        if intent is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment intent not found.")

        expected_merchant = str(settings.telebirr_merchant_id or "") if provider.lower() == "telebirr" else None
        try:
            validate_webhook_claims(
                intent=intent,
                webhook_payload=payload,
                expected_merchant_id=expected_merchant,
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

        supabase.table("payment_webhook_events").insert({
            "provider": provider.lower(),
            "event_id": event_id,
            "payment_intent_id": intent_id,
            "status": event_status,
            "payload": payload,
            "received_at": datetime.now(timezone.utc).isoformat(),
        }).execute()

        if event_status == "succeeded":
            supabase.rpc(
                "finalize_payment_intent_and_bookings",
                {
                    "p_payment_intent_id": intent_id,
                    "p_provider_reference": str(payload.get("provider_reference") or intent.get("provider_reference") or ""),
                },
            ).execute()
            enqueue_notification(
                supabase,
                dedupe_key=f"payment_succeeded:{intent_id}",
                channel="in_app",
                audience="rider",
                recipient_id=intent.get("rider_id"),
                kind="payment_succeeded",
                title="Payment confirmed",
                body="Your SholGo payment was confirmed and your ticket is ready.",
                payload={"payment_intent_id": intent_id, "booking_group_id": intent.get("booking_group_id")},
            )
        elif event_status in {"failed", "cancelled"}:
            supabase.table("payment_intents").update({
                "status": event_status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }).eq("id", intent_id).execute()

        return {"status": "processed", "event_id": event_id, "payment_status": event_status}

    @router.post("/api/v1/operator/refunds/{refund_request_id}/settle")
    def settle_operator_refund(
        refund_request_id: str,
        payload: RefundSettleRequest,
        staff: StaffContext = Depends(require_staff_permission("refunds:settle")),
    ) -> dict[str, Any]:
        supabase = get_supabase()
        settings = get_settings()

        refund_req = (
            supabase.table("refund_requests")
            .select("id,booking_id,rider_id,status,reason,booking:bookings(id,total_amount,payment_intent_id)")
            .eq("id", refund_request_id)
            .maybe_single()
            .execute()
            .data
        )
        if refund_req is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Refund request not found.")
        if refund_req.get("status") != "approved":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Only approved refund requests can be settled.",
            )

        booking = refund_req.get("booking") or {}
        intent_id = booking.get("payment_intent_id")
        if not intent_id:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Booking has no linked payment intent.")

        intent = (
            supabase.table("payment_intents")
            .select("id,provider,provider_reference,amount,currency")
            .eq("id", intent_id)
            .maybe_single()
            .execute()
            .data
        )
        if intent is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment intent not found.")

        adapter = get_payment_adapter(intent["provider"], settings)
        refund_amount = Decimal(str(booking.get("total_amount") or intent["amount"])).quantize(Decimal("0.01"))
        provider_result = adapter.refund_payment(
            provider_reference=str(intent.get("provider_reference") or intent["id"]),
            amount=refund_amount,
            currency=str(intent.get("currency") or "ETB"),
            reason=payload.note or refund_req.get("reason") or "Operator refund settlement",
        )

        now_iso = datetime.now(timezone.utc).isoformat()
        refund_record = (
            supabase.table("payment_refunds")
            .insert({
                "refund_request_id": refund_request_id,
                "payment_intent_id": intent_id,
                "provider": intent["provider"],
                "provider_refund_id": provider_result["provider_refund_id"],
                "amount": str(refund_amount),
                "currency": str(intent.get("currency") or "ETB"),
                "status": provider_result["status"],
                "settled_by": staff.user_id,
                "created_at": now_iso,
            })
            .execute()
            .data
        )
        supabase.table("refund_requests").update({
            "status": "settled",
            "settled_at": now_iso,
            "updated_at": now_iso,
        }).eq("id", refund_request_id).execute()

        supabase.table("operator_audit_log").insert({
            "actor_type": "staff",
            "actor_id": staff.user_id,
            "action": "refund.settled",
            "resource_type": "refund_request",
            "resource_id": refund_request_id,
            "metadata": {
                "payment_intent_id": intent_id,
                "amount": str(refund_amount),
                "provider_refund_id": provider_result["provider_refund_id"],
            },
        }).execute()

        return {
            "refund_request_id": refund_request_id,
            "status": "settled",
            "refund": refund_record[0] if refund_record else provider_result,
        }

    return router

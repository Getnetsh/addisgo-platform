"""Transactional notification outbox enqueueing and retry/dead-letter worker."""

from datetime import datetime, timedelta, timezone
from typing import Any, Callable

try:
    from fastapi import APIRouter, Depends, Query
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    APIRouter = None  # type: ignore[assignment]
    Depends = None  # type: ignore[assignment]
    Query = None  # type: ignore[assignment]

from .observability import get_logger
from .staff_auth import StaffContext, require_staff_permission

logger = get_logger(__name__)


def compute_backoff_seconds(attempts: int, base_seconds: int = 30, max_seconds: int = 3600) -> int:
    """Compute exponential backoff delay in seconds for failed outbox deliveries."""
    exponent = max(0, attempts - 1)
    return min(base_seconds * (2 ** exponent), max_seconds)


def next_outbox_failure_state(
    *,
    current_attempts: int,
    max_attempts: int,
    error_message: str,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute the next outbox row state after a delivery failure."""
    ts = now or datetime.now(timezone.utc)
    new_attempts = max(0, int(current_attempts)) + 1
    bounded_max = max(1, int(max_attempts))
    truncated_error = (error_message or "delivery_failed")[:500]

    if new_attempts >= bounded_max:
        return {
            "status": "dead_letter",
            "attempts": new_attempts,
            "last_error": truncated_error,
            "dead_lettered_at": ts.isoformat(),
            "updated_at": ts.isoformat(),
        }

    delay = compute_backoff_seconds(new_attempts)
    return {
        "status": "pending",
        "attempts": new_attempts,
        "last_error": truncated_error,
        "next_attempt_at": (ts + timedelta(seconds=delay)).isoformat(),
        "updated_at": ts.isoformat(),
    }


def enqueue_notification(
    supabase: Any,
    *,
    dedupe_key: str,
    channel: str,
    audience: str,
    recipient_id: str | None,
    kind: str,
    title: str,
    body: str,
    payload: dict[str, Any] | None = None,
    booking_id: str | None = None,
    trip_id: str | None = None,
    max_attempts: int = 5,
) -> dict[str, Any] | None:
    """Idempotently enqueue a notification into notification_outbox using dedupe_key."""
    row = {
        "dedupe_key": dedupe_key,
        "channel": channel,
        "audience": audience,
        "recipient_id": recipient_id,
        "kind": kind,
        "title": title,
        "body": body,
        "payload": payload or {},
        "booking_id": booking_id,
        "trip_id": trip_id,
        "status": "pending",
        "attempts": 0,
        "max_attempts": max(1, max_attempts),
        "next_attempt_at": datetime.now(timezone.utc).isoformat(),
    }
    response = (
        supabase.table("notification_outbox")
        .upsert(row, on_conflict="dedupe_key", ignore_duplicates=True)
        .execute()
    )
    data = getattr(response, "data", None) or []
    return data[0] if data else None


def deliver_outbox_item(
    item: dict[str, Any],
    *,
    supabase: Any,
    sms_sender: Callable[[dict[str, Any]], None] | None = None,
    push_sender: Callable[[dict[str, Any]], None] | None = None,
) -> None:
    """Deliver a single outbox item over in_app, sms, or push."""
    channel = str(item.get("channel") or "in_app").strip().lower()
    if channel == "in_app":
        supabase.table("notifications").insert({
            "audience": item["audience"],
            "recipient_id": item.get("recipient_id"),
            "kind": item["kind"],
            "title": item["title"],
            "body": item["body"],
            "booking_id": item.get("booking_id"),
            "trip_id": item.get("trip_id"),
        }).execute()
        return

    if channel == "sms":
        if sms_sender is not None:
            sms_sender(item)
            return
        logger.info("SMS outbox item queued without external sender", extra={"outbox_id": item.get("id")})
        return

    if channel == "push":
        if push_sender is not None:
            push_sender(item)
            return
        logger.info("Push outbox item queued without external sender", extra={"outbox_id": item.get("id")})
        return

    raise ValueError(f"Unsupported notification channel: {channel}")


def process_notification_outbox(
    *,
    supabase: Any,
    limit: int = 50,
    now: datetime | None = None,
    sms_sender: Callable[[dict[str, Any]], None] | None = None,
    push_sender: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, int]:
    """Process due notification_outbox rows with exponential backoff and dead-lettering."""
    ts = now or datetime.now(timezone.utc)
    bounded_limit = max(1, min(int(limit), 200))
    pending_resp = (
        supabase.table("notification_outbox")
        .select("*")
        .eq("status", "pending")
        .lte("next_attempt_at", ts.isoformat())
        .order("created_at", desc=False)
        .limit(bounded_limit)
        .execute()
    )
    items = getattr(pending_resp, "data", None) or []

    sent = 0
    retried = 0
    dead_lettered = 0

    for item in items:
        item_id = item["id"]
        try:
            deliver_outbox_item(
                item,
                supabase=supabase,
                sms_sender=sms_sender,
                push_sender=push_sender,
            )
            supabase.table("notification_outbox").update({
                "status": "sent",
                "sent_at": ts.isoformat(),
                "updated_at": ts.isoformat(),
                "last_error": None,
            }).eq("id", item_id).execute()
            sent += 1
        except Exception as exc:
            next_state = next_outbox_failure_state(
                current_attempts=int(item.get("attempts") or 0),
                max_attempts=int(item.get("max_attempts") or 5),
                error_message=str(exc),
                now=ts,
            )
            supabase.table("notification_outbox").update(next_state).eq("id", item_id).execute()
            if next_state["status"] == "dead_letter":
                dead_lettered += 1
            else:
                retried += 1

    return {"processed": len(items), "sent": sent, "retried": retried, "dead_lettered": dead_lettered}


def build_outbox_router() -> Any:
    """Create FastAPI router for outbox processing."""
    if APIRouter is None:
        return None
    from .supabase_client import get_supabase

    router = APIRouter(tags=["notifications-outbox"])

    @router.post("/api/v1/operator/notifications/process-outbox")
    def trigger_outbox_processing(
        limit: int = Query(default=50, ge=1, le=200),
        staff: StaffContext = Depends(require_staff_permission("notifications:process_outbox")),
    ) -> dict[str, Any]:
        result = process_notification_outbox(supabase=get_supabase(), limit=limit)
        return {"actor_id": staff.user_id, **result}

    return router

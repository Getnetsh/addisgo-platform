from contextlib import asynccontextmanager
import base64
import binascii
from datetime import datetime, timedelta, timezone
import logging
from typing import Annotated
from urllib.parse import parse_qs, urlparse

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .schemas import (
    RefundRequestCreate,
    TripFeedbackCreate,
    RiderProfileUpdate,
    RiderAvatarUpload,
    SavedJourneyCreate,
    SavedJourneyUpdate,
    NotificationResponse,
    OperatorTripCreate,
    OperatorTripSeatLayoutUpdate,
    OperatorTripStatusUpdate,
    OperatorTripTrackingUpdate,
    OperatorBoardingUpdate,
    OperatorTicketValidationRequest,
    OperatorServiceAlertCreate,
    OperatorRefundReview,
    OperatorSupportRequestUpdate,
    SeatHoldCreate,
    SeatHoldResponse,
    SupportRequestCreate,
)
from .analytics_tenancy import build_analytics_tenancy_router
from .notifications_outbox import build_outbox_router
from .observability import RequestContextMiddleware, configure_logging
from .otp_auth import build_otp_router
from .payments import build_payments_router
from .qr_boarding import build_qr_boarding_router
from .security import current_user_id
from .staff_auth import resolve_staff_context
from .supabase_client import get_supabase

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.validate_runtime_configuration()
    yield


settings = get_settings()
interactive_docs_enabled = settings.app_env.strip().lower() != "production"
app = FastAPI(
    title="AddisGo API",
    version="0.1.0",
    description="Trusted booking API for AddisGo web and mobile clients.",
    docs_url="/docs" if interactive_docs_enabled else None,
    redoc_url="/redoc" if interactive_docs_enabled else None,
    openapi_url="/openapi.json" if interactive_docs_enabled else None,
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Operator-Key", "Idempotency-Key", "X-Request-ID"],
)
app.add_middleware(RequestContextMiddleware)

for _router in (
    build_payments_router(),
    build_qr_boarding_router(),
    build_outbox_router(),
    build_otp_router(),
    build_analytics_tenancy_router(),
):
    if _router is not None:
        app.include_router(_router)


def require_operator_key(
    authorization: Annotated[str | None, Header()] = None,
    x_operator_key: Annotated[str | None, Header()] = None,
) -> None:
    resolve_staff_context(
        authorization=authorization,
        x_operator_key=x_operator_key,
        settings=settings,
        supabase=get_supabase(),
    )


def record_operator_action(
    *,
    action: str,
    resource_type: str,
    resource_id: str | None,
    metadata: dict | None = None,
) -> None:
    """Append a minimal audit record after a successful operator mutation."""
    try:
        get_supabase().table("operator_audit_log").insert({
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "metadata": metadata or {},
        }).execute()
    except Exception:
        # Keep the primary operation available during rollout, while making a
        # missing audit write visible to API logs for operators to investigate.
        logger.exception("Could not record operator action %s on %s.", action, resource_type)


def maybe_data(response: object) -> dict | None:
    """Return an optional single-row result across supported Supabase client versions."""
    return getattr(response, "data", None) if response is not None else None


def normalize_route_stops(route: object) -> None:
    if not isinstance(route, dict):
        return
    for stop_name in ("origin", "destination"):
        stop = route.get(stop_name)
        if isinstance(stop, dict):
            route[stop_name] = stop.get("name") or ("Addis Ababa" if stop_name == "origin" else "Destination")


def ensure_stop_id(name: str, city: str) -> str:
    supabase = get_supabase()
    supabase.table("stops").upsert({"name": name, "city": city}, on_conflict="name,city").execute()
    stop = maybe_data(supabase.table("stops").select("id").eq("name", name).eq("city", city).maybe_single().execute())
    if stop is None:
        raise HTTPException(status_code=500, detail="Could not prepare the route stop.")
    return stop["id"]


def default_trip_seat_layout(capacity: int) -> list[dict]:
    """Build a conventional 2 + aisle + 2 layout for a new coach."""
    seats = []
    for index in range(capacity):
        position = index % 4
        seats.append({
            "seat_number": f"{index // 4 + 1}{chr(65 + position)}",
            "row_number": index // 4 + 1,
            "column_number": position + 1 if position < 2 else position + 2,
            "category": "standard",
            "is_blocked": False,
            "blocked_reason": None,
        })
    return seats


def create_booking_notifications(
    *,
    supabase: object,
    rider_id: str,
    booking_id: str,
    trip_id: str,
    booking_reference: str,
    seat_number: str,
) -> None:
    """Create rider and operator inbox records without blocking a valid booking."""
    try:
        supabase.table("notifications").insert([
            {
                "audience": "rider",
                "recipient_id": rider_id,
                "kind": "booking_confirmed",
                "title": "Booking confirmed",
                "body": f"Your AddisGo ticket {booking_reference} for seat {seat_number} is ready.",
                "booking_id": booking_id,
                "trip_id": trip_id,
            },
            {
                "audience": "operator",
                "kind": "new_booking",
                "title": "New confirmed booking",
                "body": f"Ticket {booking_reference} confirmed for seat {seat_number}.",
                "booking_id": booking_id,
                "trip_id": trip_id,
            },
        ]).execute()
    except Exception:
        # A booking remains valid if notifications have not been migrated yet.
        logger.warning("Booking %s was created but its notifications could not be saved.", booking_reference)


def rider_notifications(user_id: str) -> list[dict]:
    response = (
        get_supabase()
        .table("notifications")
        .select("id,audience,kind,title,body,booking_id,trip_id,read_at,created_at")
        .eq("audience", "rider")
        .eq("recipient_id", user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return response.data


def mark_rider_notification_read(notification_id: str, user_id: str) -> dict:
    supabase = get_supabase()
    notification = (
        supabase.table("notifications")
        .select("id,audience,kind,title,body,booking_id,trip_id,read_at,created_at")
        .eq("id", notification_id)
        .eq("audience", "rider")
        .eq("recipient_id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if notification is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if notification["read_at"] is not None:
        return notification
    updated = (
        supabase.table("notifications")
        .update({"read_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", notification_id)
        .eq("audience", "rider")
        .eq("recipient_id", user_id)
        .execute()
        .data
    )
    return updated[0]


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    """Liveness probe: the API process is running."""
    return {"status": "ok", "service": "addisgo-api"}


@app.get("/api/v1/ready")
def readiness() -> dict[str, str]:
    """Check database connectivity and schema required by the API and boarding guard."""
    try:
        supabase = get_supabase()
        supabase.table("trips").select("id").limit(1).execute()
        supabase.table("bookings").select("payment_status").limit(1).execute()
        supabase.table("trip_seats").select("seat_number").limit(1).execute()
    except Exception as exc:
        logger.warning("Readiness check failed for a required Supabase table or column.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A required service is not ready.",
        ) from exc
    return {"status": "ready"}


@app.get("/api/v1/trips")
def list_bookable_trips() -> list[dict]:
    """Public schedule endpoint with route and stop information for web and mobile."""
    supabase = get_supabase()
    response = (
        supabase
        .table("trips")
        .select(
            "id,departure_at,arrival_at,fare_etb,coach_name,capacity,is_bookable,"
            "route:routes(id,service_type,public_code,operator_name,"
            "origin:origin_stop_id(name,city),destination:destination_stop_id(name,city))"
        )
        .eq("is_bookable", True)
        .order("departure_at")
        .limit(200)
        .execute()
    )
    trips = response.data or []
    if not trips:
        return []
    trip_ids = [trip["id"] for trip in trips]
    try:
        inventory = supabase.table("trip_seats").select("trip_id,seat_number,is_blocked").in_("trip_id", trip_ids).execute().data or []
        booked = supabase.table("bookings").select("trip_id,seat_number").in_("trip_id", trip_ids).in_("status", ["pending", "confirmed"]).execute().data or []
        holds = supabase.table("seat_holds").select("trip_id,seat_number").in_("trip_id", trip_ids).gt("expires_at", datetime.now(timezone.utc).isoformat()).execute().data or []
    except Exception as exc:
        logger.warning("Public trip catalog could not load seat inventory.")
        raise HTTPException(status_code=503, detail="Trip availability is temporarily unavailable.") from exc
    unavailable = {(item["trip_id"], item["seat_number"]) for item in booked + holds}
    available_by_trip: dict[str, int] = {trip_id: 0 for trip_id in trip_ids}
    capacity_by_trip: dict[str, int] = {trip_id: 0 for trip_id in trip_ids}
    for seat in inventory:
        capacity_by_trip[seat["trip_id"]] += 1
        if not seat["is_blocked"] and (seat["trip_id"], seat["seat_number"]) not in unavailable:
            available_by_trip[seat["trip_id"]] += 1
    for trip in trips:
        trip["capacity"] = capacity_by_trip[trip["id"]]
        trip["available_seats"] = available_by_trip[trip["id"]]
    return trips


@app.get("/api/v1/service-alerts")
def list_service_alerts() -> list[dict]:
    """Public, active service notices for riders before they travel."""
    response = (
        get_supabase()
        .table("service_alerts")
        .select("id,service_type,severity,title,detail,updated_at,route:routes(public_code,operator_name)")
        .eq("is_active", True)
        .order("updated_at", desc=True)
        .limit(50)
        .execute()
    )
    return response.data


@app.get(
    "/api/v1/operator/notifications",
    response_model=list[NotificationResponse],
    dependencies=[Depends(require_operator_key)],
)
def list_operator_notifications() -> list[dict]:
    """Protected shared inbox for the operator portal."""
    response = (
        get_supabase()
        .table("notifications")
        .select("id,audience,kind,title,body,booking_id,trip_id,read_at,created_at")
        .eq("audience", "operator")
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return response.data


@app.post(
    "/api/v1/operator/notifications/{notification_id}/read",
    response_model=NotificationResponse,
    dependencies=[Depends(require_operator_key)],
)
def mark_operator_notification_read(notification_id: str) -> dict:
    supabase = get_supabase()
    notification = (
        supabase.table("notifications")
        .select("id,audience,kind,title,body,booking_id,trip_id,read_at,created_at")
        .eq("id", notification_id)
        .eq("audience", "operator")
        .maybe_single()
        .execute()
        .data
    )
    if notification is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if notification["read_at"] is not None:
        return notification
    updated = (
        supabase.table("notifications")
        .update({"read_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", notification_id)
        .eq("audience", "operator")
        .execute()
        .data
    )
    record_operator_action(
        action="notification.read",
        resource_type="notification",
        resource_id=notification_id,
    )
    return updated[0]


@app.get("/api/v1/operator/audit-log", dependencies=[Depends(require_operator_key)])
def list_operator_audit_log() -> list[dict]:
    """Return the latest operational changes for the protected operator portal."""
    return (
        get_supabase()
        .table("operator_audit_log")
        .select("id,actor_type,actor_id,action,resource_type,resource_id,metadata,created_at")
        .order("created_at", desc=True)
        .limit(100)
        .execute()
        .data
    )


@app.post("/api/v1/operator/trips", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_operator_key)])
def create_operator_trip(payload: OperatorTripCreate) -> dict:
    """Create a live trip after operator-key verification."""
    if payload.arrival_at <= payload.departure_at:
        raise HTTPException(status_code=422, detail="Arrival must be after departure.")
    if payload.origin.strip().casefold() == payload.destination.strip().casefold():
        raise HTTPException(status_code=422, detail="Origin and destination must be different.")
    supabase = get_supabase()
    origin_id = ensure_stop_id(payload.origin.strip(), payload.origin_city.strip())
    destination_id = ensure_stop_id(payload.destination.strip(), payload.destination_city.strip())
    route_code = payload.route_code.strip().upper()
    supabase.table("routes").upsert(
        {
            "service_type": payload.service_type,
            "public_code": route_code,
            "origin_stop_id": origin_id,
            "destination_stop_id": destination_id,
            "operator_name": payload.operator_name.strip(),
        },
        on_conflict="public_code",
    ).execute()
    route = maybe_data(supabase.table("routes").select("id").eq("public_code", route_code).maybe_single().execute())
    if route is None:
        raise HTTPException(status_code=500, detail="Could not create the route.")
    created = supabase.table("trips").insert(
        {
            "route_id": route["id"],
            "departure_at": payload.departure_at.isoformat(),
            "arrival_at": payload.arrival_at.isoformat(),
            "fare_etb": str(payload.fare_etb),
            "coach_name": payload.coach_name.strip(),
            "capacity": payload.capacity,
            "is_bookable": True,
        }
    ).execute().data[0]
    seat_layout = [seat.model_dump() for seat in payload.seats] if payload.seats else default_trip_seat_layout(payload.capacity)
    try:
        supabase.rpc("configure_trip_seat_layout", {
            "p_trip_id": created["id"],
            "p_seats": seat_layout,
        }).execute()
    except Exception as exc:
        # Do not publish a departure without a matching, bookable seat inventory.
        try:
            supabase.table("trips").delete().eq("id", created["id"]).execute()
        except Exception:
            logger.exception("Could not remove trip %s after seat-layout setup failed.", created["id"])
        logger.exception("Could not configure seats for new trip %s.", created["id"])
        raise HTTPException(status_code=503, detail="Seat inventory could not be configured. The departure was not published.") from exc
    record_operator_action(
        action="trip.created",
        resource_type="trip",
        resource_id=created["id"],
        metadata={"route_code": route_code, "service_type": payload.service_type},
    )
    return created


@app.get("/api/v1/trips/{trip_id}/seats")
def list_trip_seat_availability(trip_id: str) -> list[dict]:
    """Return safe seat positions and availability without rider information."""
    supabase = get_supabase()
    try:
        seats = supabase.table("trip_seats").select(
            "seat_number,row_number,column_number,category,is_blocked"
        ).eq("trip_id", trip_id).order("row_number").order("column_number").execute().data or []
        if not seats:
            exists = supabase.table("trips").select("id").eq("id", trip_id).maybe_single().execute().data
            if exists is None:
                raise HTTPException(status_code=404, detail="Departure not found.")
            raise HTTPException(status_code=503, detail="Seat inventory is not configured for this departure.")
        booked = supabase.table("bookings").select("seat_number").eq("trip_id", trip_id).in_("status", ["pending", "confirmed"]).execute().data or []
        active_holds = supabase.table("seat_holds").select("seat_number").eq("trip_id", trip_id).gt("expires_at", datetime.now(timezone.utc).isoformat()).execute().data or []
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Seat availability could not be loaded for departure %s.", trip_id)
        raise HTTPException(status_code=503, detail="Seat availability is temporarily unavailable.") from exc

    booked_numbers = {item["seat_number"] for item in booked}
    held_numbers = {item["seat_number"] for item in active_holds}
    return [
        {
            **seat,
            "status": "unavailable" if seat["is_blocked"] else "booked" if seat["seat_number"] in booked_numbers else "held" if seat["seat_number"] in held_numbers else "available",
        }
        for seat in seats
    ]


@app.patch("/api/v1/operator/trips/{trip_id}/seats", dependencies=[Depends(require_operator_key)])
def configure_operator_trip_seats(trip_id: str, payload: OperatorTripSeatLayoutUpdate) -> dict:
    """Save an operator-authored layout; the database guards occupied seats."""
    supabase = get_supabase()
    try:
        supabase.rpc("configure_trip_seat_layout", {
            "p_trip_id": trip_id,
            "p_seats": [seat.model_dump() for seat in payload.seats],
        }).execute()
    except Exception as exc:
        reason = str(exc).lower()
        if "trip not found" in reason:
            raise HTTPException(status_code=404, detail="Departure not found.") from exc
        if any(term in reason for term in ("cannot be removed", "cannot be moved", "cannot be blocked", "must be unique", "invalid seat details", "unique constraint", "duplicate key")):
            raise HTTPException(status_code=409, detail="The layout conflicts with an active booking or hold, or contains duplicate seat numbers or positions.") from exc
        logger.warning("Operator seat layout update failed for departure %s.", trip_id)
        raise HTTPException(status_code=503, detail="Seat inventory is temporarily unavailable.") from exc
    record_operator_action(
        action="trip.seat_layout_updated",
        resource_type="trip",
        resource_id=trip_id,
        metadata={
            "seat_count": len(payload.seats),
            "blocked_count": sum(seat.is_blocked for seat in payload.seats),
            "blocked_seats": ", ".join(f"{seat.seat_number}:{seat.blocked_reason}" for seat in payload.seats if seat.is_blocked),
            "accessible_seats": ", ".join(seat.seat_number for seat in payload.seats if seat.category == "accessible"),
        },
    )
    return {"trip_id": trip_id, "seat_count": len(payload.seats), "blocked_count": sum(seat.is_blocked for seat in payload.seats)}


@app.patch(
    "/api/v1/operator/trips/{trip_id}/status",
    dependencies=[Depends(require_operator_key)],
)
def update_operator_trip_status(trip_id: str, payload: OperatorTripStatusUpdate) -> dict:
    """Pause or reopen a departure without deleting operational history."""
    supabase = get_supabase()
    trip = (
        supabase.table("trips")
        .select("id,is_bookable")
        .eq("id", trip_id)
        .maybe_single()
        .execute()
        .data
    )
    if trip is None:
        raise HTTPException(status_code=404, detail="Trip not found.")
    updated = (
        supabase.table("trips")
        .update({"is_bookable": payload.is_bookable})
        .eq("id", trip_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=500, detail="Could not update the departure.")
    record_operator_action(
        action="trip.bookability_changed",
        resource_type="trip",
        resource_id=trip_id,
        metadata={"is_bookable": payload.is_bookable},
    )
    return updated[0]


@app.patch(
    "/api/v1/operator/trips/{trip_id}/tracking",
    dependencies=[Depends(require_operator_key)],
)
def update_operator_trip_tracking(trip_id: str, payload: OperatorTripTrackingUpdate) -> dict:
    """Publish current journey progress for riders with a ticket on this trip."""
    supabase = get_supabase()
    trip = (
        supabase.table("trips")
        .select("id,journey_status")
        .eq("id", trip_id)
        .maybe_single()
        .execute()
        .data
    )
    if trip is None:
        raise HTTPException(status_code=404, detail="Trip not found.")
    updates = payload.model_dump()
    updates["tracking_updated_at"] = datetime.now(timezone.utc).isoformat()
    updated = supabase.table("trips").update(updates).eq("id", trip_id).execute().data
    if not updated:
        raise HTTPException(status_code=500, detail="Could not publish the journey update.")
    if trip.get("journey_status") != payload.journey_status:
        record_operator_action(
            action="trip.journey_status_changed",
            resource_type="trip",
            resource_id=trip_id,
            metadata={
                "previous_status": trip.get("journey_status"),
                "journey_status": payload.journey_status,
            },
        )
    try:
        rider_ids = (
            supabase.table("bookings")
            .select("passenger_id")
            .eq("trip_id", trip_id)
            .neq("status", "cancelled")
            .execute()
            .data
        )
        recipients = list({row["passenger_id"] for row in rider_ids if row.get("passenger_id")})
        status_changed = trip.get("journey_status") != payload.journey_status
        important_statuses = {"boarding", "on_route", "delayed", "cancelled", "arrived"}
        if recipients and status_changed and payload.journey_status in important_statuses:
            location = payload.live_location_label or "the route"
            title, body = {
                "boarding": ("Boarding is open", f"Your bus is ready for boarding near {location}."),
                "on_route": ("Your journey has started", f"Your bus has departed and is now on route near {location}."),
                "delayed": ("Journey delayed", f"Your bus is delayed. The latest update is near {location}."),
                "cancelled": ("Journey cancelled", "This departure has been cancelled. Open My Trips for your ticket options."),
                "arrived": ("Journey arrived", "Your bus has arrived at its destination."),
            }[payload.journey_status]
            supabase.table("notifications").insert([
                {"audience": "rider", "recipient_id": rider_id, "kind": "trip_update", "title": title, "body": body, "trip_id": trip_id}
                for rider_id in recipients
            ]).execute()
    except Exception:
        logger.warning("Trip %s tracking was updated but rider notifications could not be saved.", trip_id)
    return updated[0]


@app.post(
    "/api/v1/operator/service-alerts",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_operator_key)],
)
def create_operator_service_alert(payload: OperatorServiceAlertCreate) -> dict:
    """Publish a rider-facing service notice from the operator portal."""
    supabase = get_supabase()
    created = (
        supabase
        .table("service_alerts")
        .insert({
            "route_id": payload.route_id,
            "service_type": payload.service_type,
            "severity": payload.severity,
            "title": payload.title.strip(),
            "detail": payload.detail.strip(),
        })
        .execute()
        .data
    )
    if not created:
        raise HTTPException(status_code=500, detail="Could not publish the service update.")
    record_operator_action(
        action="service_alert.created",
        resource_type="service_alert",
        resource_id=created[0]["id"],
        metadata={"severity": payload.severity, "service_type": payload.service_type},
    )
    if payload.route_id:
        try:
            saved = (
                supabase.table("saved_journeys")
                .select("rider_id")
                .eq("alerts_enabled", True)
                .contains("journey", {"routeId": payload.route_id})
                .execute()
                .data
            )
            recipients = list({item["rider_id"] for item in saved if item.get("rider_id")})
            if recipients:
                supabase.table("notifications").insert([
                    {
                        "audience": "rider",
                        "recipient_id": rider_id,
                        "kind": "trip_update",
                        "title": payload.title.strip(),
                        "body": payload.detail.strip(),
                        "trip_id": None,
                    }
                    for rider_id in recipients
                ]).execute()
        except Exception:
            logger.warning("Service alert was published but saved-route notifications could not be created.")
    return created[0]


@app.post(
    "/api/v1/operator/tickets/validate",
    dependencies=[Depends(require_operator_key)],
)
def validate_operator_ticket(payload: OperatorTicketValidationRequest) -> dict:
    """Validate a QR URL or ticket reference against the selected live departure."""
    raw_value = payload.ticket_reference.strip()
    parsed = urlparse(raw_value)
    reference = parse_qs(parsed.query).get("ref", [raw_value])[0].strip().upper()
    try:
        booking = (
            get_supabase()
            .table("bookings")
            .select("id,booking_reference,seat_number,passenger_name,passenger_phone,total_amount,status,payment_status,boarding_status,trip_id")
            .eq("booking_reference", reference)
            .eq("trip_id", payload.trip_id)
            .maybe_single()
            .execute()
            .data
        )
    except Exception as exc:
        logger.warning("Ticket validation is unavailable; payment verification schema may not be applied.")
        raise HTTPException(status_code=503, detail="Payment verification is unavailable. Boarding is disabled until database controls are applied.") from exc
    if booking is None:
        raise HTTPException(status_code=404, detail="This ticket is not in the selected departure manifest.")
    if booking["status"] == "cancelled":
        raise HTTPException(status_code=409, detail="This ticket has been cancelled and cannot be boarded.")
    if booking["status"] != "confirmed" or booking["payment_status"] != "succeeded":
        raise HTTPException(status_code=409, detail="Payment is not verified. This booking cannot be boarded.")
    if booking["boarding_status"] == "boarded":
        raise HTTPException(status_code=409, detail="This passenger has already boarded.")
    if booking["boarding_status"] == "no_show":
        raise HTTPException(status_code=409, detail="This booking is marked no-show and requires supervisor review.")
    return booking


@app.patch(
    "/api/v1/operator/bookings/{booking_id}/boarding",
    dependencies=[Depends(require_operator_key)],
)
def update_operator_boarding(booking_id: str, payload: OperatorBoardingUpdate) -> dict:
    """Apply a payment-gated, compare-and-set boarding transition."""
    supabase = get_supabase()
    try:
        booking = (
            supabase.table("bookings")
            .select("id,status,payment_status,boarding_status,trips(departure_at)")
            .eq("id", booking_id)
            .maybe_single()
            .execute()
            .data
        )
    except Exception as exc:
        logger.warning("Boarding update is unavailable; payment verification schema may not be applied.")
        raise HTTPException(status_code=503, detail="Payment verification is unavailable. Boarding is disabled until database controls are applied.") from exc
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    if booking["status"] != "confirmed" or booking["payment_status"] != "succeeded":
        raise HTTPException(status_code=409, detail="Payment is not verified. Boarding status cannot be changed.")
    current = booking.get("boarding_status")
    requested = payload.boarding_status
    now = datetime.now(timezone.utc)
    if current == "not_checked_in" and requested == "checked_in":
        pass
    elif current == "checked_in" and requested == "boarded":
        pass
    elif current in {"not_checked_in", "checked_in"} and requested == "no_show":
        trip = booking.get("trips") or {}
        if isinstance(trip, list):
            trip = trip[0] if trip else {}
        departure_at = trip.get("departure_at") if isinstance(trip, dict) else None
        if not departure_at:
            raise HTTPException(status_code=503, detail="The trip departure time is unavailable. No-show updates are disabled.")
        try:
            scheduled_departure = datetime.fromisoformat(str(departure_at).replace("Z", "+00:00"))
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=503, detail="The trip departure time is invalid. No-show updates are disabled.") from exc
        if scheduled_departure.tzinfo is None:
            scheduled_departure = scheduled_departure.replace(tzinfo=timezone.utc)
        if scheduled_departure > now:
            raise HTTPException(status_code=409, detail="A passenger can be marked no-show only at or after the scheduled departure.")
    else:
        raise HTTPException(status_code=409, detail="This boarding transition is not allowed. Refresh the manifest and continue from its current state.")

    updates: dict[str, str] = {"boarding_status": requested}
    if requested == "checked_in":
        updates["checked_in_at"] = now.isoformat()
    elif requested == "boarded":
        updates["boarded_at"] = now.isoformat()

    updated = supabase.table("bookings").update(updates).eq("id", booking_id).eq("status", "confirmed").eq("payment_status", "succeeded").eq("boarding_status", current).select("id,booking_reference,seat_number,status,payment_status,boarding_status,checked_in_at,boarded_at,trip_id").execute().data
    if not updated:
        raise HTTPException(status_code=409, detail="The booking changed while this update was being saved. Refresh the manifest.")
    record_operator_action(
        action="booking.boarding_status_changed",
        resource_type="booking",
        resource_id=booking_id,
        metadata={"boarding_status": requested},
    )
    return updated[0]


@app.get("/api/v1/rider/notifications", response_model=list[NotificationResponse])
def list_rider_notifications(user_id: Annotated[str, Depends(current_user_id)]) -> list[dict]:
    return rider_notifications(user_id)


@app.post("/api/v1/rider/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_rider_notification(notification_id: str, user_id: Annotated[str, Depends(current_user_id)]) -> dict:
    return mark_rider_notification_read(notification_id, user_id)


@app.get("/api/v1/support-requests/me")
def my_support_requests(user_id: Annotated[str, Depends(current_user_id)]) -> list[dict]:
    return (
        get_supabase()
        .table("support_requests")
        .select("id,category,message,status,operator_note,created_at,updated_at")
        .eq("rider_id", user_id)
        .order("created_at", desc=True)
        .execute()
        .data
    )


@app.post("/api/v1/support-requests", status_code=status.HTTP_201_CREATED)
def create_support_request(
    payload: SupportRequestCreate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    supabase = get_supabase()
    booking_id = str(payload.booking_id) if payload.booking_id else None
    if booking_id:
        owned_booking = (
            supabase.table("bookings")
            .select("id")
            .eq("id", booking_id)
            .eq("passenger_id", user_id)
            .maybe_single()
            .execute()
            .data
        )
        if owned_booking is None:
            raise HTTPException(status_code=404, detail="The linked booking was not found in your account.")
    created = (
        supabase.table("support_requests")
        .insert({
            "rider_id": user_id,
            "booking_id": booking_id,
            "category": payload.category,
            "message": payload.message.strip(),
        })
        .select("id,category,message,status,created_at,updated_at")
        .execute()
        .data
    )
    if not created:
        raise HTTPException(status_code=500, detail="Your support request could not be sent.")
    return created[0]


@app.get("/api/v1/operator/support-requests", dependencies=[Depends(require_operator_key)])
def list_operator_support_requests() -> list[dict]:
    return (
        get_supabase()
        .table("support_requests")
        .select("id,category,message,status,operator_note,created_at,booking:bookings(booking_reference,passenger_name)")
        .order("created_at", desc=True)
        .execute()
        .data
    )


@app.patch(
    "/api/v1/operator/support-requests/{support_request_id}",
    dependencies=[Depends(require_operator_key)],
)
def update_operator_support_request(
    support_request_id: str,
    payload: OperatorSupportRequestUpdate,
) -> dict:
    updated = (
        get_supabase()
        .table("support_requests")
        .update({"status": payload.status, "operator_note": payload.operator_note, "updated_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", support_request_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=404, detail="This support request was not found.")
    record_operator_action(
        action="support_request.updated",
        resource_type="support_request",
        resource_id=support_request_id,
        metadata={"status": payload.status},
    )
    return updated[0]


@app.post("/api/v1/bookings", status_code=status.HTTP_503_SERVICE_UNAVAILABLE)
def create_booking(user_id: Annotated[str, Depends(current_user_id)]) -> None:
    """Refuse ticket issuance until booking finalization has verified payment."""
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Online booking is unavailable until a payment provider verifies settlement.",
    )


@app.post("/api/v1/seat-holds", response_model=SeatHoldResponse, status_code=status.HTTP_201_CREATED)
def create_seat_hold(payload: SeatHoldCreate, user_id: Annotated[str, Depends(current_user_id)]) -> SeatHoldResponse:
    """Reserve a seat for five minutes while a rider completes payment."""
    supabase = get_supabase()
    try:
        result = supabase.rpc(
            "hold_seat",
            {
                "p_trip_id": payload.trip_id,
                "p_seat_number": payload.seat_number,
                "p_passenger_id": user_id,
            },
        ).execute().data
        hold = result[0] if isinstance(result, list) else result
        if not hold:
            raise ValueError("Seat hold was not created.")
        return SeatHoldResponse(**hold)
    except HTTPException:
        raise
    except Exception as exc:
        if "hold_seat" in str(exc):
            raise HTTPException(
                status_code=503,
                detail="Seat locking has not been activated yet. Apply the seat-holds migration first.",
            ) from exc
        raise HTTPException(status_code=409, detail="This seat is no longer available. Please choose another seat.") from exc


@app.delete("/api/v1/seat-holds/{hold_token}", status_code=status.HTTP_204_NO_CONTENT)
def release_seat_hold(hold_token: str, user_id: Annotated[str, Depends(current_user_id)]) -> None:
    get_supabase().table("seat_holds").delete().eq("hold_token", hold_token).eq("passenger_id", user_id).execute()


@app.get("/api/v1/bookings/me")
def my_bookings(user_id: Annotated[str, Depends(current_user_id)]) -> list[dict]:
    response = (
        get_supabase()
        .table("bookings")
        .select(
            "id,booking_reference,trip_id,seat_number,total_amount,status,boarding_status,checked_in_at,boarded_at,created_at,"
            "trips(departure_at,arrival_at,coach_name,journey_status,live_location_label,live_latitude,live_longitude,"
            "eta_minutes,progress_percent,tracking_updated_at,"
            "routes(origin:origin_stop_id(name,city),destination:destination_stop_id(name,city),operator_name))"
        )
        .eq("passenger_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    bookings = response.data
    for booking in bookings:
        trip = booking.get("trips")
        normalize_route_stops(trip.get("routes") if isinstance(trip, dict) else None)
    return bookings


@app.get("/api/v1/bookings/{booking_id}/tracking")
def my_booking_tracking(
    booking_id: str,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    booking = (
        get_supabase()
        .table("bookings")
        .select(
            "id,booking_reference,status,boarding_status,checked_in_at,boarded_at,"
            "trip:trips(id,journey_status,live_location_label,live_latitude,live_longitude,eta_minutes,progress_percent,"
            "tracking_updated_at,routes(origin:origin_stop_id(name,city),destination:destination_stop_id(name,city)))"
        )
        .eq("id", booking_id)
        .eq("passenger_id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="This booking was not found.")
    trip = booking.get("trip")
    normalize_route_stops(trip.get("routes") if isinstance(trip, dict) else None)
    return booking


@app.patch("/api/v1/bookings/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: str,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    booking = (
        get_supabase()
        .table("bookings")
        .select("id,status,trip:trips(departure_at)")
        .eq("id", booking_id)
        .eq("passenger_id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="This booking was not found.")
    if booking["status"] == "cancelled":
        return booking
    departure_at = (booking.get("trip") or {}).get("departure_at")
    if departure_at:
        departure = datetime.fromisoformat(departure_at.replace("Z", "+00:00"))
        cutoff = datetime.now(timezone.utc) + timedelta(hours=2)
        if departure <= cutoff:
            raise HTTPException(
                status_code=409,
                detail="Cancellations close 2 hours before departure.",
            )
    updated = (
        get_supabase()
        .table("bookings")
        .update({"status": "cancelled"})
        .eq("id", booking_id)
        .eq("passenger_id", user_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=500, detail="We could not cancel this booking. Try again.")
    return updated[0]


@app.post("/api/v1/bookings/{booking_id}/feedback", status_code=status.HTTP_201_CREATED)
def create_trip_feedback(
    booking_id: str,
    payload: TripFeedbackCreate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    """Save or replace the rider's feedback after an arrived journey."""
    supabase = get_supabase()
    booking = (
        supabase.table("bookings")
        .select("id,trip:trips(journey_status)")
        .eq("id", booking_id)
        .eq("passenger_id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="This booking was not found.")
    if (booking.get("trip") or {}).get("journey_status") != "arrived":
        raise HTTPException(status_code=409, detail="Feedback is available after the journey arrives.")
    saved = (
        supabase.table("trip_feedback")
        .upsert(
            {
                "booking_id": booking_id,
                "rider_id": user_id,
                "rating": payload.rating,
                "comment": payload.comment.strip() if payload.comment else None,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            on_conflict="booking_id",
        )
        .execute()
        .data
    )
    if not saved:
        raise HTTPException(status_code=500, detail="We could not save your feedback. Try again.")
    return saved[0]


@app.post("/api/v1/bookings/{booking_id}/refund-request")
def request_booking_refund(
    booking_id: str,
    payload: RefundRequestCreate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    """Create an auditable refund-review request; payment settlement stays provider-led."""
    supabase = get_supabase()
    booking = (
        supabase.table("bookings")
        .select("id,status,total_amount,booking_reference")
        .eq("id", booking_id)
        .eq("passenger_id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="This booking was not found.")
    if booking["status"] != "cancelled":
        raise HTTPException(status_code=409, detail="Cancel the booking before requesting a refund review.")
    request = (
        supabase.table("refund_requests")
        .upsert(
            {
                "booking_id": booking_id,
                "rider_id": user_id,
                "reason": payload.reason,
                "status": "requested",
            },
            on_conflict="booking_id",
        )
        .execute()
        .data
    )
    if not request:
        raise HTTPException(status_code=500, detail="Your refund request could not be submitted.")
    return request[0]


@app.get(
    "/api/v1/operator/refund-requests",
    dependencies=[Depends(require_operator_key)],
)
def list_operator_refund_requests() -> list[dict]:
    return (
        get_supabase()
        .table("refund_requests")
        .select(
            "id,status,reason,review_note,created_at,"
            "booking:bookings(booking_reference,seat_number,total_amount,passenger_name,"
            "trip:trips(departure_at,routes(public_code)))"
        )
        .order("created_at", desc=True)
        .execute()
        .data
    )


@app.patch(
    "/api/v1/operator/refund-requests/{refund_request_id}",
    dependencies=[Depends(require_operator_key)],
)
def review_operator_refund_request(
    refund_request_id: str,
    payload: OperatorRefundReview,
) -> dict:
    updated = (
        get_supabase()
        .table("refund_requests")
        .update(
            {
                "status": payload.status,
                "review_note": payload.review_note,
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .eq("id", refund_request_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=404, detail="This refund request was not found.")
    reviewed = updated[0]
    record_operator_action(
        action="refund_request.reviewed",
        resource_type="refund_request",
        resource_id=refund_request_id,
        metadata={"status": payload.status},
    )
    status_label = payload.status.replace("_", " ")
    try:
        get_supabase().table("notifications").insert(
            {
                "audience": "rider",
                "recipient_id": reviewed["rider_id"],
                "kind": f"refund_{payload.status}",
                "title": "Refund request update",
                "body": (
                    f"Your refund request is now {status_label}. "
                    f"{payload.review_note or 'You can view this update in your AddisGo account.'}"
                ),
                "booking_id": reviewed["booking_id"],
            }
        ).execute()
    except Exception:
        logger.warning("Refund request %s was reviewed but rider notification could not be saved.", refund_request_id)
    return reviewed


@app.get("/api/v1/profile")
def my_profile(user_id: Annotated[str, Depends(current_user_id)]) -> dict:
    profile = (
        get_supabase()
        .table("profiles")
        .select(
            "full_name,phone,emergency_name,emergency_phone,emergency_relationship,"
            "share_trip_status,preferred_language,trip_alerts,payment_alerts,service_alerts,"
            "default_passengers,seat_preference,avatar_path"
        )
        .eq("id", user_id)
        .maybe_single()
        .execute()
        .data
    )
    if profile is None:
        raise HTTPException(status_code=404, detail="Your rider profile is not ready yet.")
    return profile_with_avatar_url(profile)


@app.patch("/api/v1/profile")
def update_my_profile(
    payload: RiderProfileUpdate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="Choose at least one profile setting to update.")
    updated = (
        get_supabase()
        .table("profiles")
        .update(updates)
        .eq("id", user_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Your rider profile is not ready yet.")
    return profile_with_avatar_url(updated[0])


def profile_with_avatar_url(profile: dict) -> dict:
    """Attach a short-lived private URL without exposing a storage bucket publicly."""
    avatar_path = profile.get("avatar_path")
    profile["avatar_url"] = None
    if not avatar_path:
        return profile
    try:
        signed = get_supabase().storage.from_("rider-avatars").create_signed_url(avatar_path, 3600)
        signed_url = signed.get("signedURL") or signed.get("signedUrl")
        if signed_url and settings.public_supabase_url and settings.supabase_url:
            signed_url = signed_url.replace(settings.supabase_url.rstrip("/"), settings.public_supabase_url.rstrip("/"), 1)
        profile["avatar_url"] = signed_url
    except Exception:
        logger.warning("Could not create private avatar URL for rider profile.")
    return profile


@app.post("/api/v1/profile/avatar")
def upload_my_avatar(
    payload: RiderAvatarUpload,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    try:
        image_bytes = base64.b64decode(payload.image_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="The selected image is invalid.") from exc
    if len(image_bytes) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Choose a photo smaller than 5 MB.")
    extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[payload.content_type]
    avatar_path = f"{user_id}/avatar.{extension}"
    supabase = get_supabase()
    try:
        supabase.storage.from_("rider-avatars").upload(
            avatar_path,
            image_bytes,
            file_options={"content-type": payload.content_type, "upsert": "true"},
        )
        updated = (
            supabase.table("profiles")
            .update({"avatar_path": avatar_path})
            .eq("id", user_id)
            .execute()
            .data
        )
        if not updated:
            raise ValueError("Profile could not be updated.")
        return profile_with_avatar_url(updated[0])
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Profile photo upload is unavailable.") from exc


@app.get("/api/v1/saved-journeys")
def my_saved_journeys(user_id: Annotated[str, Depends(current_user_id)]) -> list[dict]:
    return (
        get_supabase()
        .table("saved_journeys")
        .select("id,journey_key,journey,alerts_enabled,created_at")
        .eq("rider_id", user_id)
        .order("created_at", desc=True)
        .execute()
        .data
    )


@app.post("/api/v1/saved-journeys", status_code=status.HTTP_201_CREATED)
def save_journey(
    payload: SavedJourneyCreate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    saved = (
        get_supabase()
        .table("saved_journeys")
        .upsert(
            {"rider_id": user_id, "journey_key": payload.journey_key, "journey": payload.journey},
            on_conflict="rider_id,journey_key",
        )
        .execute()
        .data
    )
    if not saved:
        raise HTTPException(status_code=500, detail="Could not save this journey.")
    return saved[0]


@app.patch("/api/v1/saved-journeys/{saved_journey_id}")
def update_saved_journey(
    saved_journey_id: str,
    payload: SavedJourneyUpdate,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    updated = (
        get_supabase()
        .table("saved_journeys")
        .update({"alerts_enabled": payload.alerts_enabled})
        .eq("id", saved_journey_id)
        .eq("rider_id", user_id)
        .execute()
        .data
    )
    if not updated:
        raise HTTPException(status_code=404, detail="This saved journey was not found.")
    return updated[0]


@app.delete("/api/v1/saved-journeys/{saved_journey_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_journey(saved_journey_id: str, user_id: Annotated[str, Depends(current_user_id)]) -> None:
    get_supabase().table("saved_journeys").delete().eq("id", saved_journey_id).eq("rider_id", user_id).execute()


@app.get("/api/v1/notifications", response_model=list[NotificationResponse])
def my_notifications(user_id: Annotated[str, Depends(current_user_id)]) -> list[dict]:
    return rider_notifications(user_id)


@app.post("/api/v1/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_my_notification_read(
    notification_id: str,
    user_id: Annotated[str, Depends(current_user_id)],
) -> dict:
    return mark_rider_notification_read(notification_id, user_id)


@app.delete("/api/v1/notifications/read", status_code=status.HTTP_204_NO_CONTENT)
def clear_my_read_notifications(user_id: Annotated[str, Depends(current_user_id)]) -> None:
    """Remove read inbox items for the signed-in rider across devices."""
    get_supabase().table("notifications").delete().eq("audience", "rider").eq("recipient_id", user_id).not_.is_("read_at", "null").execute()



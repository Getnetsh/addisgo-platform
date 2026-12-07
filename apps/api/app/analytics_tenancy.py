"""Operator schedule pagination, trip manifests, financial analytics, and schedule bulk import."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

try:
    from fastapi import APIRouter, Depends, HTTPException, Query, status
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    APIRouter = None  # type: ignore[assignment]
    Depends = None  # type: ignore[assignment]
    Query = None  # type: ignore[assignment]

    class status:  # type: ignore[no-redef]
        HTTP_201_CREATED = 201
        HTTP_400_BAD_REQUEST = 400
        HTTP_403_FORBIDDEN = 403
        HTTP_404_NOT_FOUND = 404
        HTTP_422_UNPROCESSABLE_ENTITY = 422

    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str) -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

from .staff_auth import StaffContext, check_operator_scope, check_route_scope, require_staff_permission


class ScheduleImportRow(BaseModel):
    route_id: str = Field(min_length=1, max_length=128)
    coach_name: str = Field(min_length=2, max_length=120)
    departure_at: datetime
    arrival_at: datetime
    fare_etb: Decimal
    capacity: int
    is_bookable: bool = True


class ScheduleImportRequest(BaseModel):
    schedules: list[ScheduleImportRow] = Field(min_length=1, max_length=200)


def compute_schedule_freshness_seconds(
    timestamps: list[str | None],
    *,
    now: datetime | None = None,
) -> int | None:
    """Return age in seconds of the most recent schedule/tracking timestamp."""
    current = now or datetime.now(timezone.utc)
    parsed: list[datetime] = []
    for raw in timestamps:
        if not raw:
            continue
        try:
            dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            parsed.append(dt)
        except ValueError:
            continue
    if not parsed:
        return None
    latest = max(parsed)
    return max(0, int((current - latest).total_seconds()))


def filter_and_paginate_trips(
    trips: list[dict[str, Any]],
    *,
    query: str | None = None,
    offset: int = 0,
    limit: int = 25,
) -> dict[str, Any]:
    """Filter trip records by search query and apply offset/limit pagination."""
    needle = (query or "").strip().lower()
    if needle:
        filtered = []
        for trip in trips:
            route = trip.get("route") or {}
            origin = route.get("origin") or {}
            dest = route.get("destination") or {}
            haystack = " ".join([
                str(trip.get("coach_name") or ""),
                str(route.get("public_code") or ""),
                str(route.get("operator_name") or ""),
                str(origin.get("name") or ""),
                str(origin.get("city") or ""),
                str(dest.get("name") or ""),
                str(dest.get("city") or ""),
            ]).lower()
            if needle in haystack:
                filtered.append(trip)
    else:
        filtered = list(trips)

    safe_offset = max(0, offset)
    safe_limit = max(1, min(limit, 100))
    return {
        "items": filtered[safe_offset:safe_offset + safe_limit],
        "total": len(filtered),
        "offset": safe_offset,
        "limit": safe_limit,
    }


def validate_schedule_import_rows(
    rows: list[ScheduleImportRow],
    *,
    owned_route_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Validate imported schedules for ownership, timezone awareness, bounds, and duplicates."""
    seen: set[tuple[str, str]] = set()
    validated: list[dict[str, Any]] = []

    for idx, row in enumerate(rows):
        if row.departure_at.tzinfo is None or row.arrival_at.tzinfo is None:
            raise ValueError(f"Row {idx + 1}: departure_at and arrival_at must include timezone info.")
        if row.arrival_at <= row.departure_at:
            raise ValueError(f"Row {idx + 1}: arrival_at must be after departure_at.")
        if row.fare_etb <= Decimal("0"):
            raise ValueError(f"Row {idx + 1}: fare_etb must be greater than 0.")
        if row.capacity <= 0 or row.capacity > 100:
            raise ValueError(f"Row {idx + 1}: capacity must be between 1 and 100.")
        if owned_route_ids is not None and row.route_id not in owned_route_ids:
            raise PermissionError(f"Row {idx + 1}: route_id '{row.route_id}' is not owned by this operator.")

        dedupe_tuple = (row.route_id, row.departure_at.astimezone(timezone.utc).isoformat())
        if dedupe_tuple in seen:
            raise ValueError(f"Row {idx + 1}: duplicate schedule for route {row.route_id} at {row.departure_at.isoformat()}.")
        seen.add(dedupe_tuple)

        validated.append({
            "route_id": row.route_id,
            "coach_name": row.coach_name.strip(),
            "departure_at": row.departure_at.astimezone(timezone.utc).isoformat(),
            "arrival_at": row.arrival_at.astimezone(timezone.utc).isoformat(),
            "fare_etb": float(row.fare_etb),
            "capacity": row.capacity,
            "is_bookable": row.is_bookable,
        })

    return validated


def build_analytics_tenancy_router() -> Any:
    """Create FastAPI router for operator trips, manifests, analytics summary, and schedule imports."""
    if APIRouter is None:
        return None
    from .supabase_client import get_supabase

    router = APIRouter(tags=["operator-analytics"])

    @router.get("/api/v1/operator/trips")
    def list_operator_trips_paginated(
        q: str | None = Query(default=None, max_length=120),
        offset: int = Query(default=0, ge=0),
        limit: int = Query(default=25, ge=1, le=100),
        staff: StaffContext = Depends(require_staff_permission("trips:read")),
    ) -> dict[str, Any]:
        supabase = get_supabase()
        base_select = (
            "id,route_id,departure_at,arrival_at,fare_etb,coach_name,capacity,is_bookable,journey_status,"
            "live_location_label,live_latitude,live_longitude,eta_minutes,progress_percent,tracking_updated_at,"
            "route:routes(id,operator_id,service_type,public_code,operator_name,"
            "origin:origin_stop_id(name,city),destination:destination_stop_id(name,city)),"
            "trip_seats(seat_number,row_number,column_number,category,is_blocked,blocked_reason)"
        )
        rows = (
            supabase.table("trips")
            .select(base_select)
            .order("departure_at", desc=True)
            .limit(250)
            .execute()
            .data
        ) or []

        scoped_rows = [
            row for row in rows
            if check_operator_scope(staff, (row.get("route") or {}).get("operator_id"))
            and check_route_scope(staff, row.get("route_id"))
        ]
        page = filter_and_paginate_trips(scoped_rows, query=q, offset=offset, limit=limit)
        freshness = compute_schedule_freshness_seconds(
            [item.get("tracking_updated_at") or item.get("departure_at") for item in page["items"]]
        )
        return {
            **page,
            "schedule_freshness_seconds": freshness,
        }

    @router.get("/api/v1/operator/trips/{trip_id}/manifest")
    def get_operator_trip_manifest(
        trip_id: str,
        q: str | None = Query(default=None, max_length=120),
        offset: int = Query(default=0, ge=0),
        limit: int = Query(default=50, ge=1, le=100),
        staff: StaffContext = Depends(require_staff_permission("trips:read")),
    ) -> dict[str, Any]:
        supabase = get_supabase()
        trip = (
            supabase.table("trips")
            .select(
                "id,route_id,departure_at,arrival_at,coach_name,capacity,journey_status,tracking_updated_at,"
                "route:routes(id,operator_id,public_code,operator_name),"
                "bookings(id,booking_reference,seat_number,passenger_name,passenger_phone,total_amount,status,payment_status,boarding_status,checked_in_at,boarded_at,created_at)"
            )
            .eq("id", trip_id)
            .maybe_single()
            .execute()
            .data
        )
        if trip is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found.")

        route = trip.get("route") or {}
        if not check_operator_scope(staff, route.get("operator_id")) or not check_route_scope(staff, trip.get("route_id")):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Trip is outside your operator/route scope.")

        bookings = trip.get("bookings") or []
        needle = (q or "").strip().lower()
        if needle:
            bookings = [
                b for b in bookings
                if needle in str(b.get("booking_reference") or "").lower()
                or needle in str(b.get("passenger_name") or "").lower()
                or needle in str(b.get("seat_number") or "").lower()
            ]

        freshness = compute_schedule_freshness_seconds([trip.get("tracking_updated_at") or trip.get("departure_at")])
        return {
            "trip_id": trip["id"],
            "coach_name": trip.get("coach_name"),
            "journey_status": trip.get("journey_status"),
            "capacity": trip.get("capacity"),
            "schedule_freshness_seconds": freshness,
            "total_bookings": len(bookings),
            "offset": offset,
            "limit": limit,
            "bookings": bookings[offset:offset + limit],
        }

    @router.get("/api/v1/operator/analytics/summary")
    def get_operator_analytics_summary(
        operator_id: str | None = Query(default=None),
        staff: StaffContext = Depends(require_staff_permission("analytics:read", operator_id_param="operator_id")),
    ) -> dict[str, Any]:
        target_operator_id = operator_id or staff.operator_id
        query = get_supabase().table("operator_financial_summary").select("*")
        if target_operator_id:
            query = query.eq("operator_id", target_operator_id)
        rows = query.execute().data or []
        return {
            "operator_id": target_operator_id,
            "summaries": rows,
        }

    @router.post("/api/v1/operator/schedules/import", status_code=status.HTTP_201_CREATED)
    def import_operator_schedules(
        payload: ScheduleImportRequest,
        staff: StaffContext = Depends(require_staff_permission("schedules:import")),
    ) -> dict[str, Any]:
        supabase = get_supabase()
        owned_route_ids: set[str] | None = None
        if staff.operator_id:
            route_rows = (
                supabase.table("routes")
                .select("id")
                .eq("operator_id", staff.operator_id)
                .execute()
                .data
            ) or []
            owned_route_ids = {str(r["id"]) for r in route_rows}

        try:
            validated_rows = validate_schedule_import_rows(
                payload.schedules,
                owned_route_ids=owned_route_ids,
            )
        except PermissionError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

        created = supabase.table("trips").insert(validated_rows).execute().data or []
        supabase.table("operator_audit_log").insert({
            "actor_type": "staff",
            "actor_id": staff.user_id,
            "action": "schedules.imported",
            "resource_type": "trip",
            "resource_id": None,
            "metadata": {"count": len(created), "operator_id": staff.operator_id},
        }).execute()
        return {"imported_count": len(created), "trips": created}

    return router

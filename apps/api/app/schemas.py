from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


class BookingCreate(BaseModel):
    trip_id: str
    seat_number: str = Field(min_length=1, max_length=8)
    passenger_name: str = Field(min_length=2, max_length=120)
    passenger_phone: str = Field(min_length=6, max_length=32)
    hold_token: str | None = None


class BookingResponse(BaseModel):
    id: str
    reference: str
    status: str
    total_amount: Decimal


class RefundRequestCreate(BaseModel):
    reason: str = Field(default="Changed travel plans", min_length=3, max_length=500)


class TripFeedbackCreate(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=600)


class OperatorRefundReview(BaseModel):
    status: Literal["reviewing", "approved", "rejected"]
    review_note: str | None = Field(default=None, max_length=500)


class SupportRequestCreate(BaseModel):
    category: Literal["booking", "bus_delay", "lost_item", "accessibility", "other"]
    message: str = Field(min_length=8, max_length=1200)
    booking_id: UUID | None = None


class OperatorSupportRequestUpdate(BaseModel):
    status: Literal["open", "in_progress", "resolved", "closed"]
    operator_note: str | None = Field(default=None, max_length=1200)


class NotificationResponse(BaseModel):
    id: str
    audience: Literal["rider", "operator"]
    kind: str
    title: str
    body: str
    booking_id: str | None = None
    trip_id: str | None = None
    read_at: datetime | None = None
    created_at: datetime


class RiderProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    emergency_name: str | None = Field(default=None, max_length=120)
    emergency_phone: str | None = Field(default=None, max_length=32)
    emergency_relationship: Literal["Family", "Friend", "Other"] | None = None
    share_trip_status: bool | None = None
    preferred_language: Literal["English", "Amharic"] | None = None
    trip_alerts: bool | None = None
    payment_alerts: bool | None = None
    service_alerts: bool | None = None
    default_passengers: int | None = Field(default=None, ge=1, le=4)
    seat_preference: Literal["Any", "Window", "Aisle"] | None = None


class RiderAvatarUpload(BaseModel):
    image_base64: str = Field(min_length=16, max_length=7_000_000)
    content_type: Literal["image/jpeg", "image/png", "image/webp"]


class SavedJourneyCreate(BaseModel):
    journey_key: str = Field(min_length=3, max_length=500)
    journey: dict


class SavedJourneyUpdate(BaseModel):
    alerts_enabled: bool


class SeatHoldCreate(BaseModel):
    trip_id: str
    seat_number: str = Field(min_length=1, max_length=8)


class SeatHoldResponse(BaseModel):
    hold_token: str
    expires_at: datetime


class TripSeatLayoutItem(BaseModel):
    seat_number: str = Field(min_length=1, max_length=8)
    row_number: int = Field(ge=1, le=100)
    column_number: int = Field(ge=1, le=8)
    category: Literal["standard", "accessible"] = "standard"
    is_blocked: bool = False
    blocked_reason: Literal["maintenance", "company", "accessibility", "other"] | None = None

    @model_validator(mode="after")
    def validate_block_reason(self) -> "TripSeatLayoutItem":
        if self.is_blocked != (self.blocked_reason is not None):
            raise ValueError("Blocked seats need a reason, and available seats must not have one.")
        return self


class OperatorTripSeatLayoutUpdate(BaseModel):
    seats: list[TripSeatLayoutItem] = Field(min_length=1, max_length=100)


class OperatorTripCreate(BaseModel):
    route_code: str = Field(min_length=2, max_length=32)
    service_type: Literal["city", "intercity"]
    origin: str = Field(min_length=2, max_length=120)
    origin_city: str = Field(min_length=2, max_length=120)
    destination: str = Field(min_length=2, max_length=120)
    destination_city: str = Field(min_length=2, max_length=120)
    operator_name: str = Field(min_length=2, max_length=120)
    coach_name: str = Field(min_length=2, max_length=120)
    departure_at: datetime
    arrival_at: datetime
    fare_etb: Decimal = Field(gt=0)
    capacity: int = Field(gt=0, le=100)
    seats: list[TripSeatLayoutItem] | None = Field(default=None, min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_capacity_matches_seat_layout(self) -> "OperatorTripCreate":
        if self.seats is not None and len(self.seats) != self.capacity:
            raise ValueError("Seat capacity must match the configured seat layout.")
        return self


class OperatorTripStatusUpdate(BaseModel):
    is_bookable: bool


class OperatorTripTrackingUpdate(BaseModel):
    journey_status: Literal["scheduled", "boarding", "on_route", "delayed", "arrived", "cancelled"]
    live_location_label: str | None = Field(default=None, max_length=120)
    eta_minutes: int | None = Field(default=None, ge=0, le=1440)
    progress_percent: int = Field(ge=0, le=100)
    live_latitude: float | None = Field(default=None, ge=-90, le=90)
    live_longitude: float | None = Field(default=None, ge=-180, le=180)


class OperatorBoardingUpdate(BaseModel):
    boarding_status: Literal["not_checked_in", "checked_in", "boarded", "no_show"]


class OperatorTicketValidationRequest(BaseModel):
    ticket_reference: str = Field(min_length=3, max_length=300)
    trip_id: str


class OperatorServiceAlertCreate(BaseModel):
    route_id: str | None = None
    service_type: Literal["city", "intercity"] | None = None
    severity: Literal["good", "minor", "major"]
    title: str = Field(min_length=3, max_length=120)
    detail: str = Field(min_length=3, max_length=800)


class TripResponse(BaseModel):
    id: str
    departure_at: datetime
    arrival_at: datetime
    fare_etb: Decimal
    coach_name: str
    capacity: int
    is_bookable: bool

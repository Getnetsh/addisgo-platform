const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

import type {
  AppNotification,
  BookingGroup,
  BookingGroupPassengerInput,
  LiveTripTracking,
  OtpRequestResponse,
  PaymentIntent,
  PaymentIntentStatus,
  SignedQrResponse,
  Ticket,
} from "./types";

type ApiTrip = {
  id: string;
  departure_at: string;
  arrival_at: string;
  fare_etb: number;
  coach_name: string;
  capacity: number;
  journey_status?: LiveTripTracking["journeyStatus"];
  eta_minutes?: number | null;
  live_location_label?: string | null;
  available_seats?: number;
  route?: {
    id?: string;
    service_type?: string;
    public_code?: string;
    operator_name?: string;
    origin?: { name?: string; city?: string };
    destination?: { name?: string; city?: string };
  };
};

export type TripSeatAvailability = {
  seat_number: string;
  row_number: number;
  column_number: number;
  category: "standard" | "accessible";
  status: "available" | "booked" | "held" | "unavailable";
};

export type RemoteTrip = {
  id: string;
  routeId?: string;
  route: string;
  operator: string;
  fare: string;
  departure: string;
  duration: string;
  seats: number;
  from: string;
  to: string;
  service: "city" | "long";
};

export type ServiceAlert = {
  id: string;
  serviceType: "city" | "long" | null;
  severity: "good" | "minor" | "major";
  title: string;
  detail: string;
  updatedAt: string;
  routeCode: string | null;
  operatorName: string | null;
};

export type SavedJourney = {
  id: string;
  journey_key: string;
  journey: { routeId?: string } & Record<string, unknown>;
  alerts_enabled: boolean;
};

export type SupportRequest = {
  id: string;
  category: "booking" | "bus_delay" | "lost_item" | "accessibility" | "other";
  message: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  operator_note?: string | null;
  created_at: string;
};

export type RiderProfile = {
  full_name: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  preferred_language: "English" | "Amharic";
  trip_alerts: boolean;
  payment_alerts: boolean;
  service_alerts: boolean;
  avatar_url?: string | null;
};

type ApiBooking = {
  id: string;
  booking_group_id?: string | null;
  payment_intent_id?: string | null;
  booking_reference: string;
  seat_number: string;
  total_amount: number;
  status: "pending" | "confirmed" | "cancelled";
  payment_status?: PaymentIntentStatus;
  qr_token?: string | null;
  boarding_status?: "not_checked_in" | "checked_in" | "boarded" | "no_show";
  checked_in_at?: string | null;
  boarded_at?: string | null;
  created_at: string;
  trips?: ApiTrip & { routes?: ApiTrip["route"] };
};

type ApiNotification = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  kind: string;
  booking_id?: string | null;
  trip_id?: string | null;
};

type ApiTracking = {
  boarding_status?: "not_checked_in" | "checked_in" | "boarded" | "no_show";
  checked_in_at?: string | null;
  boarded_at?: string | null;
  trip?: {
    journey_status?: LiveTripTracking["journeyStatus"];
    live_location_label?: string | null;
    live_latitude?: number | null;
    live_longitude?: number | null;
    eta_minutes?: number | null;
    progress_percent?: number | null;
    tracking_updated_at?: string | null;
    is_stale?: boolean;
  };
};

type ApiServiceAlert = {
  id: string;
  service_type: "city" | "intercity" | null;
  severity: ServiceAlert["severity"];
  title: string;
  detail: string;
  updated_at: string;
  route?: { public_code?: string; operator_name?: string } | null;
};

function requireApiUrl(): string {
  if (!apiUrl) {
    throw new Error("API URL is not configured.");
  }
  return apiUrl;
}

function requireSupabase(): { url: string; key: string } {
  if (!supabaseUrl || !supabasePublishableKey) throw new Error("Supabase sign-in is not configured.");
  return { url: supabaseUrl, key: supabasePublishableKey };
}

export class RateLimitError extends Error {
  status = 429;
  retryAfterSeconds?: number;

  constructor(message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function v1Url(path: string): string {
  const base = requireApiUrl().replace(/\/api\/v1$/, "");
  return `${base}/api/v1${path.startsWith("/") ? path : `/${path}`}`;
}

function parseRetryAfterSeconds(response: Response, body: Record<string, unknown>): number | undefined {
  const bodyRetry = body.retry_after_seconds ?? body.retry_after;
  if (typeof bodyRetry === "number" && Number.isFinite(bodyRetry) && bodyRetry > 0) {
    return Math.ceil(bodyRetry);
  }
  const header = response.headers.get("Retry-After");
  if (!header) return undefined;
  const numeric = Number(header);
  if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric);
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    const diffSeconds = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSeconds > 0 ? diffSeconds : undefined;
  }
  return undefined;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => ({}));
  return body.detail ?? body.msg ?? body.message ?? fallback;
}

function authorizedHeaders(accessToken: string): HeadersInit {
  return { Authorization: `Bearer ${accessToken}` };
}

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function duration(start: string, end: string): string {
  const minutes = Math.max(
    1,
    Math.round((Date.parse(end) - Date.parse(start)) / 60000),
  );
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

export async function loadTrips(): Promise<RemoteTrip[]> {
  const response = await fetch(`${requireApiUrl()}/trips`);
  if (!response.ok) throw new Error("Trips are unavailable.");
  const records = (await response.json()) as ApiTrip[];
  return records.map((trip) => {
    const route = trip.route ?? {};
    const usesStops = route.service_type === "city";
    const origin = usesStops
      ? (route.origin?.name ?? route.origin?.city ?? "Addis Ababa")
      : (route.origin?.city ?? route.origin?.name ?? "Addis Ababa");
    const destination =
      (usesStops ? route.destination?.name : route.destination?.city) ??
      route.destination?.name ??
      "Destination";
    return {
      id: trip.id,
      routeId: route.id,
      route: route.public_code ?? `${origin} → ${destination}`,
      operator: route.operator_name ?? trip.coach_name,
      fare: `ETB ${trip.fare_etb}`,
      departure: formatTime(trip.departure_at),
      departureAt: trip.departure_at,
      duration: duration(trip.departure_at, trip.arrival_at),
      arrivalAt: trip.arrival_at,
      seats: trip.available_seats ?? trip.capacity,
      from: origin,
      to: destination,
      service: route.service_type === "city" ? "city" : "long",
    };
  });
}

export async function loadTripSeatAvailability(tripId: string): Promise<TripSeatAvailability[]> {
  const response = await fetch(`${requireApiUrl()}/trips/${encodeURIComponent(tripId)}/seats`);
  if (!response.ok) throw new Error(await errorMessage(response, "Seat availability could not be loaded."));
  return response.json();
}

export async function loadServiceAlerts(): Promise<ServiceAlert[]> {
  const response = await fetch(`${requireApiUrl()}/service-alerts`);
  if (!response.ok) throw new Error("Service alerts are unavailable.");
  const records = (await response.json()) as ApiServiceAlert[];
  return records.map((alert) => ({
    id: alert.id,
    serviceType: alert.service_type === "intercity" ? "long" : alert.service_type,
    severity: alert.severity,
    title: alert.title,
    detail: alert.detail,
    updatedAt: alert.updated_at,
    routeCode: alert.route?.public_code ?? null,
    operatorName: alert.route?.operator_name ?? null,
  }));
}

export async function loadSavedJourneys(accessToken: string): Promise<SavedJourney[]> {
  const response = await fetch(`${requireApiUrl()}/saved-journeys`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Saved journeys are unavailable."));
  return response.json();
}

export async function loadSupportRequests(accessToken: string): Promise<SupportRequest[]> {
  const response = await fetch(`${requireApiUrl()}/support-requests/me`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Support requests are unavailable."));
  return response.json();
}

export async function createSupportRequest(
  accessToken: string,
  category: SupportRequest["category"],
  message: string,
): Promise<SupportRequest> {
  const response = await fetch(`${requireApiUrl()}/support-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authorizedHeaders(accessToken) },
    body: JSON.stringify({ category, message }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Your support request could not be sent."));
  return response.json();
}

export async function saveJourney(
  accessToken: string,
  trip: Pick<RemoteTrip, "id" | "routeId" | "route" | "from" | "to" | "service" | "operator">,
): Promise<SavedJourney> {
  const journeyKey = `route:${trip.routeId ?? trip.id}`;
  const response = await fetch(`${requireApiUrl()}/saved-journeys`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authorizedHeaders(accessToken) },
    body: JSON.stringify({
      journey_key: journeyKey,
      journey: {
        routeId: trip.routeId,
        route: trip.route,
        from: trip.from,
        to: trip.to,
        service: trip.service,
        operator: trip.operator,
      },
    }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "This journey could not be saved."));
  return response.json();
}

export async function removeSavedJourney(accessToken: string, savedJourneyId: string): Promise<void> {
  const response = await fetch(`${requireApiUrl()}/saved-journeys/${savedJourneyId}`, {
    method: "DELETE",
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "This saved journey could not be removed."));
}

export async function requestOtp(phone: string): Promise<OtpRequestResponse> {
  const response = await fetch(v1Url("/auth/otp/request"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(response, body);
    const msg =
      typeof body.message === "string"
        ? body.message
        : typeof body.detail === "string"
          ? body.detail
          : "Too many verification requests. Please wait before trying again.";
    throw new RateLimitError(msg, retryAfterSeconds);
  }
  if (!response.ok) {
    const msg =
      (typeof body.detail === "string" && body.detail) ||
      (typeof body.msg === "string" && body.msg) ||
      (typeof body.message === "string" && body.message) ||
      "Could not send the verification code.";
    throw new Error(msg);
  }
  return body as OtpRequestResponse;
}

export async function verifyOtp(phone: string, code: string): Promise<PhoneSession> {
  const response = await fetch(v1Url("/auth/otp/verify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(response, body);
    const msg =
      typeof body.message === "string"
        ? body.message
        : typeof body.detail === "string"
          ? body.detail
          : "Too many verification attempts. Please wait before trying again.";
    throw new RateLimitError(msg, retryAfterSeconds);
  }
  const userObj = (body.user as Record<string, unknown> | undefined) ?? undefined;
  const userId =
    (typeof userObj?.id === "string" && userObj.id) ||
    (typeof body.user_id === "string" && body.user_id) ||
    (typeof body.userId === "string" && body.userId) ||
    "";
  const accessToken =
    (typeof body.access_token === "string" && body.access_token) ||
    (typeof body.accessToken === "string" && body.accessToken) ||
    "";
  const refreshToken =
    (typeof body.refresh_token === "string" && body.refresh_token) ||
    (typeof body.refreshToken === "string" && body.refreshToken) ||
    "";

  if (!response.ok || !accessToken || !refreshToken || !userId) {
    const msg =
      (typeof body.detail === "string" && body.detail) ||
      (typeof body.msg === "string" && body.msg) ||
      (typeof body.message === "string" && body.message) ||
      "The verification code is not valid.";
    throw new Error(msg);
  }
  return { userId, accessToken, refreshToken };
}

export async function requestPhoneOtp(phone: string): Promise<void> {
  const { url, key } = requireSupabase();
  const response = await fetch(`${url}/auth/v1/otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: JSON.stringify({ phone, create_user: true }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not send the verification code."));
  }
}

export type PhoneSession = {
  userId: string;
  accessToken: string;
  refreshToken: string;
};

export async function verifyPhoneOtp(phone: string, code: string): Promise<PhoneSession> {
  const { url, key } = requireSupabase();
  const response = await fetch(`${url}/auth/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: JSON.stringify({ phone, token: code, type: "sms" }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token || !body.refresh_token || !body.user?.id) {
    throw new Error(body.msg ?? body.message ?? "The verification code is not valid.");
  }
  return { userId: body.user.id, accessToken: body.access_token, refreshToken: body.refresh_token };
}

export async function refreshPhoneSession(refreshToken: string): Promise<PhoneSession> {
  const { url, key } = requireSupabase();
  const response = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token || !body.refresh_token || !body.user?.id) {
    throw new Error(body.msg ?? body.message ?? "Your sign-in session has expired.");
  }
  return { userId: body.user.id, accessToken: body.access_token, refreshToken: body.refresh_token };
}

export async function loadBookings(accessToken: string): Promise<Ticket[]> {
  const response = await fetch(`${requireApiUrl()}/bookings/me`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your tickets are unavailable."));
  }
  const records = (await response.json()) as ApiBooking[];
  return records.map((booking) => {
    const trip = booking.trips;
    const route = trip?.routes ?? trip?.route ?? {};
    const origin = route.origin?.name ?? route.origin?.city ?? "Addis Ababa";
    const destination = route.destination?.name ?? route.destination?.city ?? "Destination";
    return {
      id: trip?.id ?? booking.id,
      bookingId: booking.id,
      bookingGroupId: booking.booking_group_id ?? undefined,
      paymentIntentId: booking.payment_intent_id ?? undefined,
      route: `${origin} → ${destination}`,
      operator: route.operator_name ?? trip?.coach_name ?? "SholGo operator",
      fare: `ETB ${booking.total_amount}`,
      departure: trip?.departure_at ? formatTime(trip.departure_at) : "Scheduled",
      departureAt: trip?.departure_at,
      duration: trip?.arrival_at && trip?.departure_at ? duration(trip.departure_at, trip.arrival_at) : "",
      arrivalAt: trip?.arrival_at,
      seats: trip?.capacity ?? 1,
      from: origin,
      to: destination,
      service: route.service_type === "city" ? "city" : "long",
      reference: booking.booking_reference,
      seat: booking.seat_number,
      paidAt: new Date(booking.created_at).toLocaleDateString(),
      status: booking.status === "cancelled" ? "cancelled" : "active",
      bookingStatus: booking.status,
      paymentStatus: booking.payment_status,
      paymentVerified: booking.status === "confirmed" && booking.payment_status === "succeeded",
      qrToken:
        booking.status === "confirmed" && booking.payment_status === "succeeded"
          ? (booking.qr_token ?? undefined)
          : undefined,
      boardingStatus: booking.boarding_status ?? "not_checked_in",
      checkedInAt: booking.checked_in_at ?? undefined,
      boardedAt: booking.boarded_at ?? undefined,
      journeyStatus: trip?.journey_status ?? "scheduled",
      etaMinutes: trip?.eta_minutes ?? null,
      liveLocationLabel: trip?.live_location_label ?? null,
    };
  });
}

export async function loadBookingTracking(
  accessToken: string,
  bookingId: string,
): Promise<LiveTripTracking> {
  const response = await fetch(`${requireApiUrl()}/bookings/${bookingId}/tracking`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Live tracking is unavailable."));
  }
  const record = (await response.json()) as ApiTracking;
  return {
    journeyStatus: record.trip?.journey_status ?? "scheduled",
    locationLabel: record.trip?.live_location_label ?? null,
    latitude: record.trip?.live_latitude ?? null,
    longitude: record.trip?.live_longitude ?? null,
    etaMinutes: record.trip?.eta_minutes ?? null,
    progressPercent: record.trip?.progress_percent ?? 0,
    updatedAt: record.trip?.tracking_updated_at ?? null,
    boardingStatus: record.boarding_status ?? "not_checked_in",
    checkedInAt: record.checked_in_at ?? null,
    boardedAt: record.boarded_at ?? null,
    isStale: record.trip?.is_stale,
  };
}

export async function createBookingGroup(input: {
  accessToken: string;
  tripId: string;
  passengers: BookingGroupPassengerInput[];
  paymentMethod?: string;
  idempotencyKey: string;
}): Promise<BookingGroup> {
  const response = await fetch(v1Url("/booking-groups"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
      ...authorizedHeaders(input.accessToken),
    },
    body: JSON.stringify({
      trip_id: input.tripId,
      passengers: input.passengers,
      payment_method: input.paymentMethod ?? "telebirr",
    }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not create your booking."));
  }
  return response.json();
}

export async function getPaymentIntentStatus(
  intentId: string,
  accessToken?: string,
): Promise<PaymentIntent> {
  const response = await fetch(v1Url(`/payments/intents/${encodeURIComponent(intentId)}`), {
    headers: accessToken ? authorizedHeaders(accessToken) : undefined,
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Payment status could not be verified."));
  }
  return response.json();
}

export async function getSignedTicketQr(
  bookingId: string,
  accessToken?: string,
): Promise<SignedQrResponse> {
  const response = await fetch(v1Url(`/bookings/${encodeURIComponent(bookingId)}/qr`), {
    headers: accessToken ? authorizedHeaders(accessToken) : undefined,
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Boarding pass QR could not be issued."));
  }
  return response.json();
}

export async function cancelBooking(
  accessToken: string,
  bookingId: string,
): Promise<void> {
  const response = await fetch(`${requireApiUrl()}/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "This booking could not be cancelled."));
  }
}

export async function requestRefundReview(
  accessToken: string,
  bookingId: string,
  reason: string,
): Promise<void> {
  const response = await fetch(
    `${requireApiUrl()}/bookings/${bookingId}/refund-request`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authorizedHeaders(accessToken),
      },
      body: JSON.stringify({ reason }),
    },
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your refund request could not be submitted."));
  }
}

export async function submitTripFeedback(
  accessToken: string,
  bookingId: string,
  rating: number,
  comment: string,
): Promise<void> {
  const response = await fetch(`${requireApiUrl()}/bookings/${bookingId}/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authorizedHeaders(accessToken),
    },
    body: JSON.stringify({ rating, comment: comment.trim() || null }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your feedback could not be saved."));
  }
}

export async function loadNotifications(accessToken: string): Promise<AppNotification[]> {
  const response = await fetch(`${requireApiUrl()}/notifications`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your notifications are unavailable."));
  }
  const records = (await response.json()) as ApiNotification[];
  return records.map((notification) => ({
    id: notification.id,
    title: notification.title,
    message: notification.body,
    createdAt: notification.created_at,
    tone: notification.kind.includes("delay") || notification.kind.includes("cancel") || notification.kind.includes("rejected")
      ? "warning"
      : notification.kind.includes("confirmed") || notification.kind.includes("approved")
        ? "success"
        : "info",
    read: Boolean(notification.read_at),
    bookingId: notification.booking_id ?? undefined,
    tripId: notification.trip_id ?? undefined,
  }));
}

export async function markNotificationRead(
  accessToken: string,
  notificationId: string,
): Promise<void> {
  const response = await fetch(`${requireApiUrl()}/notifications/${notificationId}/read`, {
    method: "POST",
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "This notification could not be marked as read."));
  }
}

export async function clearReadNotifications(accessToken: string): Promise<void> {
  const response = await fetch(`${requireApiUrl()}/notifications/read`, {
    method: "DELETE",
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Read notifications could not be cleared."));
  }
}

export async function loadRiderProfile(accessToken: string): Promise<RiderProfile> {
  const response = await fetch(`${requireApiUrl()}/profile`, {
    headers: authorizedHeaders(accessToken),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your profile is unavailable."));
  }
  return response.json();
}

export async function updateRiderProfile(
  accessToken: string,
  updates: Partial<RiderProfile>,
): Promise<RiderProfile> {
  const response = await fetch(`${requireApiUrl()}/profile`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...authorizedHeaders(accessToken),
    },
    body: JSON.stringify(updates),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your profile could not be saved."));
  }
  return response.json();
}

export async function uploadRiderAvatar(
  accessToken: string,
  imageBase64: string,
  contentType: "image/jpeg" | "image/png" | "image/webp",
): Promise<RiderProfile> {
  const response = await fetch(`${requireApiUrl()}/profile/avatar`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authorizedHeaders(accessToken),
    },
    body: JSON.stringify({ image_base64: imageBase64, content_type: contentType }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Your profile photo could not be uploaded."));
  }
  return response.json();
}

export async function createSeatHold(input: {
  accessToken: string;
  tripId: string;
  seatNumber: string;
}): Promise<{ hold_token: string; expires_at: string }> {
  const response = await fetch(`${requireApiUrl()}/seat-holds`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify({
      trip_id: input.tripId,
      seat_number: input.seatNumber,
    }),
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "The seat is unavailable."));
  }
  return response.json();
}

export async function releaseSeatHold(input: {
  accessToken: string;
  holdToken: string;
}): Promise<void> {
  await fetch(`${requireApiUrl()}/seat-holds/${input.holdToken}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });
}

export function isApiConfigured(): boolean {
  return Boolean(apiUrl);
}

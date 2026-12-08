"use client";

import type { OperatorAnalyticsSummary, PaginatedTripsResponse } from "@addisgo/types";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import styles from "./operator.module.css";

type Trip = {
  id: string;
  departure_at: string;
  fare_etb: number;
  coach_name: string;
  capacity: number;
  is_bookable: boolean;
  journey_status?: "scheduled" | "boarding" | "on_route" | "delayed" | "arrived" | "cancelled";
  live_location_label?: string | null;
  live_latitude?: number | null;
  live_longitude?: number | null;
  eta_minutes?: number | null;
  progress_percent?: number;
  tracking_updated_at?: string | null;
  route?: {
    id?: string;
    service_type?: "city" | "intercity";
    public_code?: string;
    operator_name?: string;
    origin?: { name?: string };
    destination?: { name?: string };
  };
  bookings?: {
    id?: string;
    booking_reference?: string;
    seat_number?: string;
    passenger_name?: string;
    passenger_phone?: string;
    total_amount?: number;
    status?: string;
    payment_status?: "unverified" | "pending" | "succeeded" | "failed" | "refunded";
    boarding_status?: "not_checked_in" | "checked_in" | "boarded" | "no_show";
    checked_in_at?: string;
    boarded_at?: string;
    created_at?: string;
  }[];
  trip_seats?: SeatLayoutEntry[];
};
type SeatLayoutEntry = {
  seat_number: string;
  row_number: number;
  column_number: number;
  category: "standard" | "accessible";
  is_blocked: boolean;
  blocked_reason: "maintenance" | "company" | "accessibility" | "other" | null;
};
type Form = {
  route_code: string;
  service_type: "city" | "intercity";
  origin: string;
  origin_city: string;
  destination: string;
  destination_city: string;
  operator_name: string;
  coach_name: string;
  departure_at: string;
  arrival_at: string;
  fare_etb: string;
};
type AlertForm = {
  route_id: string;
  severity: "good" | "minor" | "major";
  title: string;
  detail: string;
};
type TrackingForm = {
  journey_status: "scheduled" | "boarding" | "on_route" | "delayed" | "arrived" | "cancelled";
  live_location_label: string;
  eta_minutes: string;
  progress_percent: string;
  live_latitude: string;
  live_longitude: string;
};
type RefundRequest = {
  id: string;
  status: "requested" | "reviewing" | "approved" | "rejected";
  settlement_status?: "pending" | "settled" | "failed" | null;
  settlement_reference?: string | null;
  settled_at?: string | null;
  reason: string;
  review_note?: string | null;
  created_at: string;
  booking?: {
    booking_reference?: string;
    seat_number?: string;
    total_amount?: number;
    passenger_name?: string;
    trip?: { departure_at?: string; routes?: { public_code?: string } };
  };
};
type AuditEntry = {
  id: number;
  actor_type: string;
  actor_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, string | number | boolean | null>;
  created_at: string;
};

const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const initialForm: Form = {
  route_code: "",
  service_type: "city",
  origin: "",
  origin_city: "Addis Ababa",
  destination: "",
  destination_city: "Addis Ababa",
  operator_name: "",
  coach_name: "",
  departure_at: "",
  arrival_at: "",
  fare_etb: "",
};
const initialAlertForm: AlertForm = {
  route_id: "",
  severity: "minor",
  title: "",
  detail: "",
};
const initialTrackingForm: TrackingForm = {
  journey_status: "boarding",
  live_location_label: "",
  eta_minutes: "",
  progress_percent: "0",
  live_latitude: "",
  live_longitude: "",
};

export default function OperatorDashboard() {
  const [key, setKey] = useState("");
  const [staffToken, setStaffToken] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tripsPage, setTripsPage] = useState(1);
  const [tripsTotal, setTripsTotal] = useState(0);
  const [tripsTotalPages, setTripsTotalPages] = useState(1);
  const tripsPageSize = 10;
  const [form, setForm] = useState<Form>(initialForm);
  const [alertForm, setAlertForm] = useState<AlertForm>(initialAlertForm);
  const [adding, setAdding] = useState(false);
  const [alerting, setAlerting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSeatLayout, setSavingSeatLayout] = useState(false);
  const [publishingAlert, setPublishingAlert] = useState(false);
  const [publishingTracking, setPublishingTracking] = useState(false);
  const [sharingLiveLocation, setSharingLiveLocation] = useState(false);
  const [trackingForm, setTrackingForm] = useState<TrackingForm>(initialTrackingForm);
  const locationWatchId = useRef<number | null>(null);
  const lastLocationPublishAt = useRef(0);
  const [notice, setNotice] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [tripSearch, setTripSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "paused" | "attention">("all");
  const [updatingTrip, setUpdatingTrip] = useState<string | null>(null);
  const [manifestTripId, setManifestTripId] = useState("");
  const [manifestSearch, setManifestSearch] = useState("");
  const [seatLayoutText, setSeatLayoutText] = useState("");
  const [blockedSeatText, setBlockedSeatText] = useState("");
  const [accessibleSeatText, setAccessibleSeatText] = useState("");
  const [newTripSeatLayoutText, setNewTripSeatLayoutText] = useState(defaultSeatLayoutText(30));
  const [newTripBlockedSeatText, setNewTripBlockedSeatText] = useState("");
  const [newTripAccessibleSeatText, setNewTripAccessibleSeatText] = useState("");
  const [updatingBooking, setUpdatingBooking] = useState<string | null>(null);
  const [ticketReference, setTicketReference] = useState("");
  const [ticketCheck, setTicketCheck] = useState<{ tone: "valid" | "warning" | "error"; message: string; bookingId?: string } | null>(null);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});
  const [reviewingRefund, setReviewingRefund] = useState<string | null>(null);
  const [settlingRefund, setSettlingRefund] = useState<string | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<{
    bookingId: string;
    reference: string;
    passengerName: string;
    currentStatus: string;
  } | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<"not_checked_in" | "checked_in" | "boarded" | "no_show">("boarded");
  const [overrideReason, setOverrideReason] = useState("");
  const [submittingOverride, setSubmittingOverride] = useState(false);
  const [analyticsSummary, setAnalyticsSummary] = useState<OperatorAnalyticsSummary | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const hasAuth = Boolean(key || staffToken);
  const bookedSeats = trips.reduce(
    (total, trip) =>
      total +
      (trip.bookings?.filter((booking) => booking.status !== "cancelled")
        .length ?? 0),
    0,
  );
  const totalSeats = trips.reduce((total, trip) => total + trip.capacity, 0);
  const activeRoutes = new Set(
    trips.map((trip) => trip.route?.public_code).filter(Boolean),
  ).size;
  const occupancy = totalSeats
    ? Math.round((bookedSeats / totalSeats) * 100)
    : 0;
  const operatorAlerts = [
    bookedSeats
      ? `${bookedSeats} confirmed rider${bookedSeats === 1 ? "" : "s"} across your live trips.`
      : "No confirmed bookings yet today.",
    trips.length
      ? `${trips.length} live departure${trips.length === 1 ? "" : "s"} are being monitored.`
      : "Open your schedule to start monitoring departures.",
    occupancy >= 80
      ? "Capacity is above 80% — consider adding another departure."
      : "Capacity levels are healthy.",
  ];
  const filteredTrips = useMemo(() => {
    const needle = tripSearch.trim().toLowerCase();
    return trips.filter((trip) => {
      const booked = trip.bookings?.filter((booking) => booking.status !== "cancelled").length ?? 0;
      const occupancyRate = trip.capacity ? booked / trip.capacity : 0;
      const matchesStatus = statusFilter === "all"
        || (statusFilter === "open" && trip.is_bookable)
        || (statusFilter === "paused" && !trip.is_bookable)
        || (statusFilter === "attention" && (occupancyRate >= 0.8 || !trip.is_bookable));
      const haystack = [trip.route?.public_code, trip.route?.origin?.name, trip.route?.destination?.name, trip.route?.operator_name, trip.coach_name].join(" ").toLowerCase();
      return matchesStatus && (!needle || haystack.includes(needle));
    });
  }, [statusFilter, tripSearch, trips]);
  const fleetVehicles = useMemo(() => {
    const vehicles = new Map<string, {
      coach: string;
      capacity: number;
      booked: number;
      route: string;
      journey: string;
      departure: string;
      ready: boolean;
    }>();
    trips.forEach((trip) => {
      const booked = trip.bookings?.filter((booking) => booking.status !== "cancelled").length ?? 0;
      const current = vehicles.get(trip.coach_name);
      const departure = new Date(trip.departure_at);
      if (!current || departure.getTime() > new Date(current.departure).getTime()) {
        vehicles.set(trip.coach_name, {
          coach: trip.coach_name,
          capacity: trip.capacity,
          booked,
          route: trip.route?.public_code ?? "Unassigned",
          journey: `${trip.route?.origin?.name ?? "Origin"} → ${trip.route?.destination?.name ?? "Destination"}`,
          departure: trip.departure_at,
          ready: trip.is_bookable,
        });
      }
    });
    return Array.from(vehicles.values());
  }, [trips]);
  const routePerformance = useMemo(() => {
    const routes = new Map<string, {
      code: string;
      operator: string;
      service: string;
      journey: string;
      departures: number;
      capacity: number;
      bookings: number;
      verifiedPaymentTotal: number;
    }>();
    trips.forEach((trip) => {
      const code = trip.route?.public_code ?? "Unassigned";
      const booked = trip.bookings?.filter((booking) => booking.status !== "cancelled").length ?? 0;
      const verifiedPaymentTotal = trip.bookings?.filter((booking) => booking.status === "confirmed" && booking.payment_status === "succeeded").reduce((total, booking) => total + Number(booking.total_amount ?? 0), 0) ?? 0;
      const current = routes.get(code) ?? {
        code,
        operator: trip.route?.operator_name ?? "Operator",
        service: trip.route?.service_type === "intercity" ? "Long distance" : "City bus",
        journey: `${trip.route?.origin?.name ?? "Origin"} → ${trip.route?.destination?.name ?? "Destination"}`,
        departures: 0,
        capacity: 0,
        bookings: 0,
        verifiedPaymentTotal: 0,
      };
      current.departures += 1;
      current.capacity += trip.capacity;
      current.bookings += booked;
      current.verifiedPaymentTotal += verifiedPaymentTotal;
      routes.set(code, current);
    });
    return Array.from(routes.values()).sort((a, b) => b.bookings - a.bookings);
  }, [trips]);
  const verifiedPaymentsTotal = routePerformance.reduce((total, route) => total + route.verifiedPaymentTotal, 0);
  const manifestTrip = trips.find((trip) => trip.id === manifestTripId) ?? trips[0];
  const manifestSeats = manifestTrip?.trip_seats ?? [];
  const seatMapColumnCount = Math.max(5, ...manifestSeats.map((seat) => seat.column_number));
  const isAfterDeparture = Boolean(manifestTrip && Date.parse(manifestTrip.departure_at) <= Date.now());
  const manifestBookings = useMemo(() => {
    const needle = manifestSearch.trim().toLowerCase();
    return (manifestTrip?.bookings ?? [])
      .filter((booking) => booking.status !== "cancelled")
      .filter((booking) => !needle || [
        booking.booking_reference,
        booking.seat_number,
        booking.passenger_name,
        booking.passenger_phone,
      ].join(" ").toLowerCase().includes(needle))
      .sort((first, second) => (first.seat_number ?? "").localeCompare(second.seat_number ?? "", undefined, { numeric: true }));
  }, [manifestSearch, manifestTrip]);
  const activeManifestBookings = (manifestTrip?.bookings ?? []).filter((booking) => booking.status !== "cancelled");
  const checkedInCount = activeManifestBookings.filter((booking) => booking.boarding_status === "checked_in" || booking.boarding_status === "boarded").length;
  const boardedCount = activeManifestBookings.filter((booking) => booking.boarding_status === "boarded").length;
  const occupiedSeatNumbers = new Set((manifestTrip?.bookings ?? [])
    .filter((booking) => booking.status !== "cancelled")
    .map((booking) => booking.seat_number));

  useEffect(() => {
    setSeatLayoutText(manifestTrip ? serializeSeatLayout(manifestTrip.trip_seats ?? []) : "");
    setBlockedSeatText(manifestTrip ? serializeBlockedSeats(manifestTrip.trip_seats ?? []) : "");
    setAccessibleSeatText(manifestTrip ? serializeAccessibleSeats(manifestTrip.trip_seats ?? []) : "");
  }, [manifestTripId, trips]);

  function authHeaders(overrideKey = key, overrideToken = staffToken): Record<string, string> {
    const headers: Record<string, string> = {};
    if (overrideKey) headers["X-Operator-Key"] = overrideKey;
    if (overrideToken) headers.Authorization = `Bearer ${overrideToken}`;
    return headers;
  }

  async function loadTrips(
    operatorKey = key,
    token = staffToken,
    page = tripsPage,
  ) {
    if (!operatorKey && !token) return;
    setLoading(true);
    setNotice("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(tripsPageSize),
      });
      if (tripSearch.trim()) params.set("search", tripSearch.trim());
      if (statusFilter !== "all") params.set("status", statusFilter);
      const response = await fetch(`${apiUrl}/operator/trips?${params.toString()}`, {
        headers: authHeaders(operatorKey, token),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.detail ?? "Could not load live trips.");
      if (Array.isArray(body)) {
        setTrips(body as Trip[]);
        setTripsTotal(body.length);
        setTripsTotalPages(1);
        setTripsPage(1);
        setLastUpdated(new Date());
      } else {
        const paginated = body as PaginatedTripsResponse<Trip>;
        const items = Array.isArray(paginated.items) ? paginated.items : [];
        setTrips(items);
        setTripsTotal(Number(paginated.total ?? items.length));
        setTripsPage(Number(paginated.page ?? page));
        setTripsTotalPages(Math.max(1, Number(paginated.total_pages ?? 1)));
        setLastUpdated(paginated.synced_at ? new Date(paginated.synced_at) : new Date());
      }
      void loadRefundRequests(operatorKey, token);
      void loadAuditLog(operatorKey, token);
      void loadAnalyticsSummary(operatorKey, token);
      if (operatorKey) window.sessionStorage.setItem("addisgo-operator-key", operatorKey);
    } catch (error) {
      setTrips([]);
      setNotice(
        error instanceof Error ? error.message : "Could not load live trips.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadAnalyticsSummary(operatorKey = key, token = staffToken) {
    if (!operatorKey && !token) return;
    setAnalyticsLoading(true);
    try {
      const response = await fetch(`${apiUrl}/operator/analytics/summary`, {
        headers: authHeaders(operatorKey, token),
      });
      if (!response.ok) return;
      const body = (await response.json()) as OperatorAnalyticsSummary;
      setAnalyticsSummary(body);
    } catch {
      // Summary endpoint may not be available in all local environments
    } finally {
      setAnalyticsLoading(false);
    }
  }

  async function loadAuditLog(operatorKey = key, token = staffToken) {
    if (!operatorKey && !token) return;
    setAuditLoading(true);
    setAuditError("");
    try {
      const response = await fetch(`${apiUrl}/operator/audit-log`, {
        headers: authHeaders(operatorKey, token),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not load the audit log.");
      setAuditEntries(body as AuditEntry[]);
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : "Could not load the audit log.");
    } finally {
      setAuditLoading(false);
    }
  }

  async function loadRefundRequests(operatorKey = key, token = staffToken) {
    if (!operatorKey && !token) return;
    try {
      const response = await fetch(`${apiUrl}/operator/refund-requests`, {
        headers: authHeaders(operatorKey, token),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not load refund requests.");
      setRefundRequests(body as RefundRequest[]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load refund requests.");
    }
  }

  async function reviewRefund(request: RefundRequest, status: "reviewing" | "approved" | "rejected") {
    setReviewingRefund(request.id);
    try {
      const response = await fetch(`${apiUrl}/operator/refund-requests/${request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ status, review_note: refundNotes[request.id] ?? "" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not update refund request.");
      setRefundRequests((current) => current.map((item) => item.id === request.id ? body as RefundRequest : item));
      void loadAuditLog();
      setNotice(status === "approved" ? "Refund request approved for provider settlement." : status === "rejected" ? "Refund request rejected." : "Refund request is being reviewed.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update refund request.");
    } finally {
      setReviewingRefund(null);
    }
  }

  async function settleRefund(request: RefundRequest) {
    setSettlingRefund(request.id);
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/operator/refunds/${request.id}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ settlement_note: refundNotes[request.id] ?? "" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not settle this refund.");
      setRefundRequests((current) =>
        current.map((item) =>
          item.id === request.id
            ? {
                ...item,
                settlement_status: body.settlement_status ?? "settled",
                settlement_reference: body.settlement_reference ?? item.settlement_reference,
                settled_at: body.settled_at ?? new Date().toISOString(),
              }
            : item,
        ),
      );
      void loadAuditLog();
      void loadAnalyticsSummary();
      setNotice("Refund settlement recorded and queued with payment provider.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not settle this refund.");
    } finally {
      setSettlingRefund(null);
    }
  }

  async function submitBoardingOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!overrideTarget || !overrideReason.trim()) return;
    setSubmittingOverride(true);
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/operator/tickets/${overrideTarget.bookingId}/boarding-override`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          boarding_status: overrideStatus,
          reason: overrideReason.trim(),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not apply boarding override.");
      setTrips((current) =>
        current.map((trip) => ({
          ...trip,
          bookings: trip.bookings?.map((booking) =>
            booking.id === overrideTarget.bookingId ? { ...booking, ...body } : booking,
          ),
        })),
      );
      setNotice(`Supervised boarding override applied for ${overrideTarget.reference}.`);
      setOverrideTarget(null);
      setOverrideReason("");
      void loadAuditLog();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not apply boarding override.");
    } finally {
      setSubmittingOverride(false);
    }
  }

  function auditActionLabel(action: string) {
    return action.split(".").map((part) => part.replaceAll("_", " ")).join(" · ");
  }

  useEffect(() => {
    const savedKey = window.sessionStorage.getItem("addisgo-operator-key") ?? "";
    if (savedKey) setKey(savedKey);
    void createClient().auth.getSession().then(({ data }) => {
      const token = data.session?.access_token ?? "";
      const email = data.session?.user?.email ?? data.session?.user?.phone ?? "";
      if (token) {
        setStaffToken(token);
        setStaffEmail(email);
      }
      if (savedKey || token) {
        void loadTrips(savedKey, token, 1);
      }
    }).catch(() => {
      if (savedKey) void loadTrips(savedKey, "", 1);
    });
    // Restore the operator session once when the portal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (adding) {
      document.getElementById("trip-form")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [adding]);

  useEffect(() => () => {
    if (locationWatchId.current !== null) {
      navigator.geolocation.clearWatch(locationWatchId.current);
    }
  }, []);

  function update<K extends keyof Form>(field: K, value: Form[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function updateAlert<K extends keyof AlertForm>(field: K, value: AlertForm[K]) {
    setAlertForm((current) => ({ ...current, [field]: value }));
  }

  function goTo(sectionId: string) {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
  }

  async function addTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const seats = parseSeatLayout(newTripSeatLayoutText, newTripBlockedSeatText, newTripAccessibleSeatText);
      const response = await fetch(`${apiUrl}/operator/trips`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          ...form,
          fare_etb: Number(form.fare_etb),
          capacity: seats.length,
          seats,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.detail ?? "Could not create the trip.");
      setForm(initialForm);
      setNewTripSeatLayoutText(defaultSeatLayoutText(30));
      setNewTripBlockedSeatText("");
      setNewTripAccessibleSeatText("");
      setAdding(false);
      setNotice("Live trip created. It is now available in SholGo.");
      await loadTrips();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not create the trip.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveTripSeatLayout() {
    if (!manifestTrip) return;
    setSavingSeatLayout(true);
    setNotice("");
    try {
      const seats = parseSeatLayout(seatLayoutText, blockedSeatText, accessibleSeatText);
      const response = await fetch(`${apiUrl}/operator/trips/${manifestTrip.id}/seats`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ seats }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not save the seat layout.");
      setNotice("Seat layout and unavailable seats saved.");
      await loadTrips();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the seat layout.");
    } finally {
      setSavingSeatLayout(false);
    }
  }

  async function publishServiceAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPublishingAlert(true);
    setNotice("");
    try {
      const selectedTrip = trips.find((trip) => trip.id === alertForm.route_id);
      const response = await fetch(`${apiUrl}/operator/service-alerts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          route_id: selectedTrip?.route?.id,
          service_type: selectedTrip?.route?.service_type,
          severity: alertForm.severity,
          title: alertForm.title,
          detail: alertForm.detail,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not publish the service update.");
      setAlertForm(initialAlertForm);
      setAlerting(false);
      setNotice("Service update published. Riders can now see it on Service status.");
      void loadAuditLog();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not publish the service update.");
    } finally {
      setPublishingAlert(false);
    }
  }

  async function updateTripStatus(trip: Trip) {
    setUpdatingTrip(trip.id);
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/operator/trips/${trip.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ is_bookable: !trip.is_bookable }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not update this departure.");
      setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, is_bookable: body.is_bookable } : item));
      setNotice(body.is_bookable ? "Departure reopened for rider bookings." : "Departure paused. Existing bookings were preserved.");
      void loadAuditLog();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update this departure.");
    } finally {
      setUpdatingTrip(null);
    }
  }

  async function updateBoarding(bookingId: string, boardingStatus: "not_checked_in" | "checked_in" | "boarded" | "no_show") {
    setUpdatingBooking(bookingId);
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/operator/bookings/${bookingId}/boarding`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ boarding_status: boardingStatus }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not update this passenger.");
      setTrips((current) => current.map((trip) => ({
        ...trip,
        bookings: trip.bookings?.map((booking) => booking.id === bookingId ? { ...booking, ...body } : booking),
      })));
      if (boardingStatus === "boarded") {
        setTicketCheck({ tone: "valid", message: "Passenger boarded. This ticket is now marked as used.", bookingId });
      }
      setNotice(boardingStatus === "boarded" ? "Passenger boarded successfully." : boardingStatus === "checked_in" ? "Passenger checked in and ready to board." : boardingStatus === "no_show" ? "Passenger marked as a no-show." : "Passenger boarding status reset.");
      void loadAuditLog();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update this passenger.");
    } finally {
      setUpdatingBooking(null);
    }
  }

  async function publishTrackingUpdate() {
    if (!manifestTrip) return;
    setPublishingTracking(true);
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/operator/trips/${manifestTrip.id}/tracking`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          journey_status: trackingForm.journey_status,
          live_location_label: trackingForm.live_location_label.trim() || null,
          eta_minutes: trackingForm.eta_minutes === "" ? null : Number(trackingForm.eta_minutes),
          progress_percent: Number(trackingForm.progress_percent || 0),
          live_latitude: trackingForm.live_latitude === "" ? null : Number(trackingForm.live_latitude),
          live_longitude: trackingForm.live_longitude === "" ? null : Number(trackingForm.live_longitude),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not publish this journey update.");
      setTrips((current) => current.map((trip) => trip.id === manifestTrip.id ? { ...trip, ...body } : trip));
      if (trackingForm.journey_status !== "on_route" && locationWatchId.current !== null) {
        stopLiveLocationSharing("");
      }
      setNotice("Live journey update published. Ticket holders can now see it in My Trips.");
      void loadAuditLog();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not publish this journey update.");
    } finally {
      setPublishingTracking(false);
    }
  }

  async function publishAutomaticLocation(latitude: number, longitude: number) {
    if (!manifestTrip) return;
    const response = await fetch(`${apiUrl}/operator/trips/${manifestTrip.id}/tracking`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({
        journey_status: "on_route",
        live_location_label: trackingForm.live_location_label.trim() || null,
        eta_minutes: trackingForm.eta_minutes === "" ? null : Number(trackingForm.eta_minutes),
        progress_percent: Number(trackingForm.progress_percent || 0),
        live_latitude: latitude,
        live_longitude: longitude,
      }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.detail ?? "Could not share the live location.");
    setTrips((current) => current.map((trip) => trip.id === manifestTrip.id ? { ...trip, ...body } : trip));
  }

  function stopLiveLocationSharing(message = "Live location sharing stopped.") {
    if (locationWatchId.current !== null) {
      navigator.geolocation.clearWatch(locationWatchId.current);
      locationWatchId.current = null;
    }
    lastLocationPublishAt.current = 0;
    setSharingLiveLocation(false);
    setNotice(message);
  }

  function startLiveLocationSharing() {
    if (!manifestTrip) {
      setNotice("Choose a live departure before sharing its location.");
      return;
    }
    if (!navigator.geolocation) {
      setNotice("Device location is not available in this browser.");
      return;
    }
    if (locationWatchId.current !== null) stopLiveLocationSharing("");
    setNotice("Requesting device location permission…");
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        setTrackingForm((current) => ({
          ...current,
          journey_status: "on_route",
          live_latitude: latitude.toFixed(6),
          live_longitude: longitude.toFixed(6),
        }));
        setSharingLiveLocation(true);
        const now = Date.now();
        if (now - lastLocationPublishAt.current < 30_000) return;
        lastLocationPublishAt.current = now;
        void publishAutomaticLocation(latitude, longitude)
          .then(() => setNotice("Live location is sharing automatically every 30 seconds."))
          .catch((error) => {
            stopLiveLocationSharing(error instanceof Error ? error.message : "Could not share the live location.");
          });
      },
      () => stopLiveLocationSharing("Location permission was not granted. You can still publish a manual update."),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 15_000 },
    );
    locationWatchId.current = watchId;
  }

  function useCurrentOperatorLocation() {
    if (!navigator.geolocation) {
      setNotice("Device location is not available in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setTrackingForm((current) => ({
          ...current,
          live_latitude: position.coords.latitude.toFixed(6),
          live_longitude: position.coords.longitude.toFixed(6),
        }));
        setNotice("Current device location added. Publish the update to share it with ticket holders.");
      },
      () => setNotice("We could not read the device location. Enter a location label or coordinates manually."),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 },
    );
  }

  function downloadOperationsReport() {
    const rows = [
      ["Route", "Service", "Journey", "Operator", "Departures", "Bookings", "Capacity", "Occupancy %", "Verified payment total ETB"],
      ...routePerformance.map((route) => [
        route.code,
        route.service,
        route.journey,
        route.operator,
        String(route.departures),
        String(route.bookings),
        String(route.capacity),
        String(route.capacity ? Math.round((route.bookings / route.capacity) * 100) : 0),
        String(route.verifiedPaymentTotal),
      ]),
    ];
    const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `addisgo-operations-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function openManifest(trip: Trip) {
    if (locationWatchId.current !== null) stopLiveLocationSharing("");
    setManifestTripId(trip.id);
    setTrackingForm({
      journey_status: trip.journey_status ?? "boarding",
      live_location_label: trip.live_location_label ?? "",
      eta_minutes: trip.eta_minutes?.toString() ?? "",
      progress_percent: (trip.progress_percent ?? 0).toString(),
      live_latitude: trip.live_latitude?.toString() ?? "",
      live_longitude: trip.live_longitude?.toString() ?? "",
    });
    setManifestSearch("");
    setTicketReference("");
    setTicketCheck(null);
    requestAnimationFrame(() => goTo("manifest"));
  }

  function selectManifestTrip(tripId: string) {
    if (locationWatchId.current !== null) stopLiveLocationSharing("");
    const trip = trips.find((item) => item.id === tripId);
    setManifestTripId(tripId);
    if (!trip) return;
    setTrackingForm({
      journey_status: trip.journey_status ?? "boarding",
      live_location_label: trip.live_location_label ?? "",
      eta_minutes: trip.eta_minutes?.toString() ?? "",
      progress_percent: (trip.progress_percent ?? 0).toString(),
      live_latitude: trip.live_latitude?.toString() ?? "",
      live_longitude: trip.live_longitude?.toString() ?? "",
    });
  }

  async function checkTicketReference() {
    const entered = ticketReference.trim();
    if (!entered) {
      setTicketCheck({ tone: "error", message: "Enter or scan a ticket reference first." });
      return;
    }
    if (!manifestTrip) {
      setTicketCheck({ tone: "error", message: "Choose a departure before validating a ticket." });
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/operator/tickets/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ ticket_reference: entered, trip_id: manifestTrip.id }),
      });
      const booking = await response.json();
      if (!response.ok) throw new Error(booking.detail ?? "Could not validate this ticket.");
      setTrips((current) => current.map((trip) => trip.id === manifestTrip.id ? {
        ...trip,
        bookings: trip.bookings?.map((item) => item.id === booking.id ? { ...item, ...booking } : item),
      } : trip));
      if (booking.boarding_status === "boarded") {
        setTicketCheck({ tone: "warning", message: `${booking.passenger_name ?? "Passenger"} in seat ${booking.seat_number ?? "—"} has already boarded.`, bookingId: booking.id });
        return;
      }
      if (booking.payment_status !== "succeeded") {
        setTicketCheck({ tone: "error", message: "Payment is not verified. This booking is not valid for boarding." });
        return;
      }
      if (booking.boarding_status === "no_show") {
        setTicketCheck({ tone: "warning", message: `${booking.passenger_name ?? "Passenger"} is marked as a no-show. A supervisor must review this record.`, bookingId: booking.id });
        return;
      }
      setTicketCheck({ tone: "valid", message: `Valid ticket · ${booking.passenger_name ?? "Passenger"} · seat ${booking.seat_number ?? "—"}. Ready to board.`, bookingId: booking.id });
    } catch (error) {
      setTicketCheck({ tone: "error", message: error instanceof Error ? error.message : "Could not validate this ticket." });
    }
  }

  function downloadManifest() {
    if (!manifestTrip) return;
    const rows = [
      ["Seat", "Booking reference", "Passenger", "Phone", "Amount ETB", "Status", "Booked at"],
      ...manifestBookings.map((booking) => [
        booking.seat_number ?? "",
        booking.booking_reference ?? "",
        booking.passenger_name ?? "",
        booking.passenger_phone ?? "",
        String(booking.total_amount ?? ""),
        booking.status ?? "",
        booking.created_at ?? "",
      ]),
    ];
    const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `addisgo-manifest-${manifestTrip.route?.public_code ?? "trip"}-${new Date(manifestTrip.departure_at).toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className={styles.shell} id="main-content" tabIndex={-1}>
      <aside className={styles.sidebar}>
        <a className={styles.brand} href="/" aria-label="SholGo home">
          <span className={styles.brandMark} aria-hidden="true">
            <svg viewBox="0 0 40 32">
              <path d="M7 3h26a4 4 0 0 1 4 4v17h-3a5 5 0 0 1-10 0h-8a5 5 0 0 1-10 0H3V7a4 4 0 0 1 4-4Zm1 4v9h24V7H8Zm1 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm20 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />
            </svg>
          </span>
          <span>
            Addis<span>Go</span>
            <small>OPERATOR PORTAL</small>
          </span>
        </a>
        <nav className={styles.navigation} aria-label="Operator workspace">
          <button
            className={`${styles.navItem} ${styles.navItemActive}`}
            onClick={() => goTo("overview")}
            type="button"
          >
            <span aria-hidden="true">⌂</span> Overview
          </button>
          <button
            className={styles.navItem}
            onClick={() => goTo("departures")}
            type="button"
          >
            <span aria-hidden="true">▣</span> Live departures
          </button>
          <button className={styles.navItem} onClick={() => goTo("fleet")} type="button">
            <span aria-hidden="true">▰</span> Fleet overview
          </button>
          <button className={styles.navItem} onClick={() => goTo("manifest")} type="button">
            <span aria-hidden="true">☷</span> Passenger manifest
          </button>
          <button className={styles.navItem} onClick={() => goTo("refunds")} type="button">
            <span aria-hidden="true">↶</span> Refund reviews
          </button>
          <button className={styles.navItem} onClick={() => { goTo("audit-log"); void loadAuditLog(); }} type="button">
            <span aria-hidden="true">▤</span> Audit log
          </button>
          <button className={styles.navItem} onClick={() => goTo("reports")} type="button">
            <span aria-hidden="true">▥</span> Route reports
          </button>
          <button className={styles.navItem} onClick={() => setAlerting(true)} type="button">
            <span aria-hidden="true">!</span> Publish service update
          </button>
          <button
            className={styles.navItem}
            onClick={() => setAdding(true)}
            type="button"
          >
            <span aria-hidden="true">✚</span> Add live trip
          </button>
          <a className={styles.navItem} href="/">
            <span aria-hidden="true">↗</span> Rider website
          </a>
        </nav>
        <div className={styles.sidebarCard}>
          <p className={styles.sidebarCardTitle}><span>◉</span> LIVE MODE</p>
          <p>Monitor routes, seats, and bookings from one place.</p>
        </div>
        <div className={styles.sidebarSpacer} />
        <div className={styles.sidebarArt} aria-hidden="true" />
        <div className={styles.sidebarUser}>
          <span className={styles.avatar}>O</span>
          <span><strong>Operator</strong><small>Operations team</small></span>
          <span className={styles.userMenu} aria-hidden="true">···</span>
        </div>
      </aside>

      <section className={styles.workspace} id="overview">
        <header className={styles.topbar}>
          <div className={styles.topbarActions}>
            <div className={styles.notificationWrap}>
              <button
                aria-expanded={notificationsOpen}
                aria-label="Operator notifications"
                className={styles.iconButton}
                onClick={() => setNotificationsOpen((open) => !open)}
                type="button"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                </svg>
                <span className={styles.notificationDot} />
              </button>
              {notificationsOpen && (
                <section className={styles.notificationPanel}>
                  <div className={styles.panelHeading}>
                    <div><p className={styles.eyebrow}>INBOX</p><h2>Operator alerts</h2></div>
                    <span className={styles.liveTag}>LIVE</span>
                  </div>
                  <div className={styles.alertList}>
                    {operatorAlerts.map((alert, index) => (
                      <p key={alert}><span>{index === 2 ? "!" : "•"}</span>{alert}</p>
                    ))}
                  </div>
                  <button
                    className={styles.textButton}
                    onClick={() => {
                      setNotificationsOpen(false);
                      goTo("departures");
                    }}
                    type="button"
                  >
                    View live departures <span aria-hidden="true">→</span>
                  </button>
                </section>
              )}
            </div>
            <div className={styles.operatorProfile}>
              <span className={styles.topbarAvatar}>O</span>
              <span><strong>Operator Portal</strong><small>SholGo</small></span>
              <span className={styles.profileChevron} aria-hidden="true">⌄</span>
            </div>
          </div>
        </header>

        <div className={styles.content}>
          <section className={styles.hero}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>LIVE OPERATIONS <span className={styles.heroLiveDot} /></p>
              <h1>Operations Dashboard</h1>
              <p className={styles.heroDescription}>
                Create live routes and departures for SholGo riders.
              </p>
            </div>
          </section>

          <section className={styles.metrics} aria-label="Operations metrics">
            <Metric label="Active trips" value={loading ? "…" : String(trips.length)} icon="▣" tone="green" />
            <Metric label="Seats available" value={String(Math.max(0, totalSeats - bookedSeats))} icon="♧" tone="green" />
            <Metric label="Confirmed bookings" value={String(bookedSeats)} icon="♟" tone="violet" />
            <Metric label="Active routes" value={String(activeRoutes)} icon="⌁" tone="blue" />
          </section>

          {notice && <p className={styles.notice} role="status">{notice}</p>}

          {adding && (
            <form id="trip-form" className={styles.tripForm} onSubmit={addTrip}>
              <div className={styles.formHeading}>
                <div><p className={styles.eyebrow}>NEW DEPARTURE</p><h2>Create a live trip</h2><p>Add route and schedule details to publish a departure.</p></div>
                <button className={styles.closeButton} onClick={() => setAdding(false)} type="button" aria-label="Close trip form">×</button>
              </div>
              <div className={styles.formGrid}>
                <Field label="Route code" value={form.route_code} onChange={(value) => update("route_code", value)} placeholder="CITY-101" />
                <label className={styles.field}>
                  Service type
                  <select
                    value={form.service_type}
                    onChange={(event) => update("service_type", event.target.value as Form["service_type"])}
                  >
                    <option value="city">City bus</option>
                    <option value="intercity">Long distance</option>
                  </select>
                </label>
                <Field label="Departure stop" value={form.origin} onChange={(value) => update("origin", value)} placeholder="Megenagna" />
                <Field label="Departure city" value={form.origin_city} onChange={(value) => update("origin_city", value)} placeholder="Addis Ababa" />
                <Field label="Destination stop" value={form.destination} onChange={(value) => update("destination", value)} placeholder="Mexico Square" />
                <Field label="Destination city" value={form.destination_city} onChange={(value) => update("destination_city", value)} placeholder="Addis Ababa" />
                <Field label="Operator" value={form.operator_name} onChange={(value) => update("operator_name", value)} placeholder="Sheger City Bus" />
                <Field label="Coach name" value={form.coach_name} onChange={(value) => update("coach_name", value)} placeholder="Sheger 101" />
                <Field label="Departure time" value={form.departure_at} onChange={(value) => update("departure_at", value)} type="datetime-local" />
                <Field label="Arrival time" value={form.arrival_at} onChange={(value) => update("arrival_at", value)} type="datetime-local" />
                <Field label="Fare (ETB)" value={form.fare_etb} onChange={(value) => update("fare_etb", value)} type="number" placeholder="12" />
                <label className={styles.field}>Seat rows · one row per line
                  <textarea onChange={(event) => setNewTripSeatLayoutText(event.target.value)} placeholder="1A, 1B, -, 1C, 1D" rows={5} value={newTripSeatLayoutText} />
                  <small>Comma-separate seats in each row. Use “-” for an aisle or empty position. Capacity is counted from the seat labels.</small>
                </label>
                <label className={styles.field}>Seats unavailable to riders
                  <textarea onChange={(event) => setNewTripBlockedSeatText(event.target.value)} placeholder="1C:maintenance, 2D:company" rows={3} value={newTripBlockedSeatText} />
                  <small>Optional. Add seat:reason entries, using maintenance, company, accessibility, or other.</small>
                </label>
                <label className={styles.field}>Accessible seats (optional, comma separated)
                  <input onChange={(event) => setNewTripAccessibleSeatText(event.target.value)} placeholder="1A, 2A" value={newTripAccessibleSeatText} />
                </label>
              </div>
              <div className={styles.formActions}>
                <button className={styles.cancelButton} onClick={() => setAdding(false)} type="button">Cancel</button>
                <button className={styles.primaryButton} disabled={saving || !hasAuth} type="submit">
                  {saving ? "Publishing…" : "Publish departure"} <span aria-hidden="true">→</span>
                </button>
              </div>
            </form>
          )}

          {alerting && (
            <form className={styles.tripForm} onSubmit={publishServiceAlert}>
              <div className={styles.formHeading}>
                <div><p className={styles.eyebrow}>RIDER COMMUNICATION</p><h2>Publish a service update</h2><p>Share delays, boarding advice, or disruption notices with riders.</p></div>
                <button className={styles.closeButton} onClick={() => setAlerting(false)} type="button" aria-label="Close service update form">×</button>
              </div>
              <div className={styles.formGrid}>
                <label className={styles.field}>Departure or network
                  <select value={alertForm.route_id} onChange={(event) => updateAlert("route_id", event.target.value)}>
                    <option value="">Network-wide notice</option>
                    {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.route?.public_code ?? "Route"} · {trip.route?.origin?.name ?? "Origin"} → {trip.route?.destination?.name ?? "Destination"}</option>)}
                  </select>
                </label>
                <label className={styles.field}>Severity
                  <select value={alertForm.severity} onChange={(event) => updateAlert("severity", event.target.value as AlertForm["severity"])}>
                    <option value="good">Normal service</option><option value="minor">Minor delay or advice</option><option value="major">Major disruption</option>
                  </select>
                </label>
                <Field label="Update title" value={alertForm.title} onChange={(value) => updateAlert("title", value)} placeholder="Traffic delay near Meskel Square" />
                <label className={styles.field}>Rider message<textarea value={alertForm.detail} onChange={(event) => updateAlert("detail", event.target.value)} placeholder="Allow an extra 15 minutes before travelling." /></label>
              </div>
              <div className={styles.formActions}><button className={styles.cancelButton} onClick={() => setAlerting(false)} type="button">Cancel</button><button className={styles.primaryButton} disabled={publishingAlert || !hasAuth || !alertForm.title.trim() || !alertForm.detail.trim()} type="submit">{publishingAlert ? "Publishing…" : "Publish update"} <span aria-hidden="true">→</span></button></div>
            </form>
          )}

          <section className={styles.departuresCard} id="departures">
            <div className={styles.departuresHeader}>
              <div className={styles.departureTitle}>
                <span className={styles.departureIcon} aria-hidden="true">▣</span>
                <div>
                  <h2>Live Departures</h2>
                  <p>
                    {hasAuth
                      ? `${tripsTotal || trips.length} scheduled ${(tripsTotal || trips.length) === 1 ? "trip" : "trips"} · ${staffToken ? `Staff JWT (${staffEmail || "signed in"})` : "Local dev X-Operator-Key"}`
                      : "Sign in as staff or enter your local-dev key to load the schedule"}
                  </p>
                </div>
              </div>
              <div className={styles.departureActions}>
                <button className={styles.refreshButton} disabled={!hasAuth || loading} onClick={() => void loadTrips(key, staffToken, tripsPage)} type="button">
                  <span aria-hidden="true">↻</span> {loading ? "Refreshing…" : "Refresh"}
                </button>
                <span className={styles.liveTag}>
                  <span />{" "}
                  {lastUpdated
                    ? `Fresh · ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                    : "Live"}
                </span>
              </div>
            </div>
            {!hasAuth && (
              <form
                className={styles.scheduleConnect}
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadTrips(key, staffToken, 1);
                }}
              >
                <label className={styles.srOnly} htmlFor="operator-key">Private operator key</label>
                <div className={styles.keyInputWrap}>
                  <span aria-hidden="true">⌑</span>
                  <input
                    autoComplete="off"
                    id="operator-key"
                    onChange={(event) => setKey(event.target.value)}
                    placeholder="Paste local-dev X-Operator-Key (or sign in via Supabase staff JWT)"
                    type="password"
                    value={key}
                  />
                </div>
                <button className={styles.secondaryButton} disabled={!key || loading} type="submit">
                  {loading ? "Connecting…" : "Load schedule"}
                </button>
              </form>
            )}
            {trips.length > 0 && (
              <div className={styles.operationsToolbar}>
                <label className={styles.tripSearch}>
                  <span aria-hidden="true">⌕</span>
                  <input
                    aria-label="Search departures"
                    onChange={(event) => setTripSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void loadTrips(key, staffToken, 1);
                      }
                    }}
                    placeholder="Search route, stop, coach…"
                    value={tripSearch}
                  />
                </label>
                <div className={styles.statusFilters} role="tablist" aria-label="Departure status">
                  {(["all", "open", "paused", "attention"] as const).map((filter) => (
                    <button
                      aria-selected={statusFilter === filter}
                      className={statusFilter === filter ? styles.statusFilterActive : ""}
                      key={filter}
                      onClick={() => setStatusFilter(filter)}
                      role="tab"
                      type="button"
                    >
                      {filter === "all" ? "All" : filter === "open" ? "Open" : filter === "paused" ? "Paused" : "Needs attention"}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {trips.length ? (
              <div className={styles.tableWrap}>
                <table className={styles.departureTable}>
                  <thead><tr><th>ROUTE</th><th>JOURNEY</th><th>DEPARTURE</th><th>BOOKED</th><th>FARE</th><th>STATUS</th><th>ACTION</th></tr></thead>
                  <tbody>
                    {filteredTrips.map((trip) => {
                      const booked = trip.bookings?.filter((booking) => booking.status !== "cancelled").length ?? 0;
                      const occupancyRate = trip.capacity ? Math.round((booked / trip.capacity) * 100) : 0;
                      return (
                        <tr key={trip.id}>
                          <td><span className={styles.routeCode}>{trip.route?.public_code ?? "—"}</span></td>
                          <td><strong>{trip.route?.origin?.name ?? "Origin"} <span aria-hidden="true">→</span> {trip.route?.destination?.name ?? "Destination"}</strong><small>{trip.route?.operator_name ?? "Operator"} · {trip.coach_name}</small></td>
                          <td><strong>{new Date(trip.departure_at).toLocaleDateString([], { day: "2-digit", month: "short" })}</strong><small>{new Date(trip.departure_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></td>
                          <td><strong>{booked} <span className={styles.seatTotal}>/ {trip.capacity}</span></strong><small className={occupancyRate >= 80 ? styles.capacityWarning : ""}>{occupancyRate}% occupied</small></td>
                          <td><strong>ETB {trip.fare_etb}</strong></td>
                          <td><span className={`${styles.departureStatus} ${trip.is_bookable ? "" : styles.pausedStatus}`}><span /> {trip.is_bookable ? "Open" : "Paused"}</span></td>
                          <td><div className={styles.rowActions}><button className={styles.manifestAction} onClick={() => openManifest(trip)} type="button">Manifest</button><button className={styles.rowAction} disabled={updatingTrip === trip.id} onClick={() => void updateTripStatus(trip)} type="button">{updatingTrip === trip.id ? "Updating…" : trip.is_bookable ? "Pause" : "Reopen"}</button></div></td>
                        </tr>
                      );
                    })}
                    {!filteredTrips.length && <tr><td className={styles.noMatches} colSpan={7}>No departures match this search or status filter.</td></tr>}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className={styles.emptyState}>
                <span className={styles.emptyIcon}>◷</span>
                <h3>{loading ? "Loading your schedule…" : hasAuth ? "No departures yet" : "Your schedule is waiting"}</h3>
                <p>{loading ? "Fetching the latest operator data." : hasAuth ? "Create your first trip to start selling seats." : "Connect with your staff session or local-dev operator key above to see live departures and manage your fleet."}</p>
                {hasAuth && !loading && <button className={styles.textButton} onClick={() => setAdding(true)} type="button">Create your first trip <span aria-hidden="true">→</span></button>}
              </div>
            )}
            <div className={styles.tableFooter}>
              <span>{lastUpdated ? `${filteredTrips.length} of ${tripsTotal || trips.length} departures · Synced ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Waiting for schedule connection"}</span>
              {tripsTotalPages > 1 ? (
                <div className={styles.rowActions} role="navigation" aria-label="Departures pagination">
                  <button
                    className={styles.rowAction}
                    disabled={loading || tripsPage <= 1}
                    onClick={() => void loadTrips(key, staffToken, tripsPage - 1)}
                    type="button"
                  >
                    ← Prev
                  </button>
                  <span>Page {tripsPage} of {tripsTotalPages}</span>
                  <button
                    className={styles.rowAction}
                    disabled={loading || tripsPage >= tripsTotalPages}
                    onClick={() => void loadTrips(key, staffToken, tripsPage + 1)}
                    type="button"
                  >
                    Next →
                  </button>
                </div>
              ) : (
                <a href="/bookings">View all bookings <span aria-hidden="true">→</span></a>
              )}
            </div>
          </section>

          <section className={styles.manifestSection} id="manifest">
            <div className={styles.manifestHeader}>
              <div>
                <p className={styles.eyebrow}>BOARDING CONTROL</p>
                <h2>Passenger manifest</h2>
                <p>Review booked seats and prepare an accurate boarding list for the crew.</p>
              </div>
              <div className={styles.manifestControls}>
                <select aria-label="Choose departure" onChange={(event) => selectManifestTrip(event.target.value)} value={manifestTrip?.id ?? ""}>
                  {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.route?.public_code ?? "Route"} · {trip.route?.origin?.name ?? "Origin"} → {trip.route?.destination?.name ?? "Destination"} · {new Date(trip.departure_at).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</option>)}
                </select>
                <button disabled={!manifestBookings.length} onClick={downloadManifest} type="button">⇩ Export manifest</button>
              </div>
            </div>
            {manifestTrip ? <>
              <div className={styles.manifestMetrics}>
                <ManifestMetric label="Passengers" value={String(activeManifestBookings.length)} />
                <ManifestMetric label="Capacity" value={String(manifestTrip.capacity)} />
                <ManifestMetric label="Checked in" value={String(checkedInCount)} />
                <ManifestMetric label="Boarded" value={String(boardedCount)} />
                <ManifestMetric label="Seats available" value={String(Math.max(0, manifestTrip.capacity - activeManifestBookings.length))} />
                <ManifestMetric label="Boarding progress" value={`${activeManifestBookings.length ? Math.round((boardedCount / activeManifestBookings.length) * 100) : 0}%`} />
              </div>
              <section className={styles.trackingControl} aria-label="Live journey update">
                <div className={styles.trackingCopy}><span aria-hidden="true">◉</span><div><b>Live journey update</b><small>Publish the current bus status for riders holding a ticket.</small></div></div>
                <select aria-label="Journey status" onChange={(event) => setTrackingForm((current) => ({ ...current, journey_status: event.target.value as TrackingForm["journey_status"] }))} value={trackingForm.journey_status}>
                  <option value="scheduled">Scheduled</option><option value="boarding">Boarding</option><option value="on_route">On route</option><option value="delayed">Delayed</option><option value="arrived">Arrived</option><option value="cancelled">Cancelled</option>
                </select>
                <input aria-label="Current location" onChange={(event) => setTrackingForm((current) => ({ ...current, live_location_label: event.target.value }))} placeholder="Current stop or landmark" value={trackingForm.live_location_label} />
                <input aria-label="ETA in minutes" inputMode="numeric" min="0" max="1440" onChange={(event) => setTrackingForm((current) => ({ ...current, eta_minutes: event.target.value }))} placeholder="ETA min" type="number" value={trackingForm.eta_minutes} />
                <input aria-label="Latitude" inputMode="decimal" max="90" min="-90" onChange={(event) => setTrackingForm((current) => ({ ...current, live_latitude: event.target.value }))} placeholder="Latitude" step="any" type="number" value={trackingForm.live_latitude} />
                <input aria-label="Longitude" inputMode="decimal" max="180" min="-180" onChange={(event) => setTrackingForm((current) => ({ ...current, live_longitude: event.target.value }))} placeholder="Longitude" step="any" type="number" value={trackingForm.live_longitude} />
                <button onClick={useCurrentOperatorLocation} type="button">Use device GPS</button>
                <button className={sharingLiveLocation ? styles.stopLocationShare : styles.startLocationShare} onClick={sharingLiveLocation ? () => stopLiveLocationSharing() : startLiveLocationSharing} type="button">{sharingLiveLocation ? "Stop GPS" : "Auto-share GPS"}</button>
                <label className={styles.progressInput}>Progress <input aria-label="Journey progress percentage" min="0" max="100" onChange={(event) => setTrackingForm((current) => ({ ...current, progress_percent: event.target.value }))} type="number" value={trackingForm.progress_percent} />%</label>
                <button disabled={publishingTracking} onClick={() => void publishTrackingUpdate()} type="button">{publishingTracking ? "Publishing…" : "Publish update"}</button>
              </section>
              <div className={styles.ticketValidator}>
                <div className={styles.validatorCopy}>
                  <span className={styles.validatorIcon} aria-hidden="true">⌁</span>
                  <div><b>Validate a ticket</b><small>Paste a ticket reference or scan the SholGo QR code with your device scanner.</small></div>
                </div>
                <div className={styles.validatorForm}>
                  <input aria-label="Ticket reference" onChange={(event) => { setTicketReference(event.target.value); setTicketCheck(null); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void checkTicketReference(); } }} placeholder="Scan QR or enter ticket reference" value={ticketReference} />
                  <button onClick={() => void checkTicketReference()} type="button">Validate</button>
                </div>
                {ticketCheck && <div className={`${styles.ticketCheck} ${styles[`ticket_${ticketCheck.tone}`]}`} role="status">
                  <span>{ticketCheck.message}</span>
                  {ticketCheck.tone === "valid" && ticketCheck.bookingId && <button disabled={updatingBooking === ticketCheck.bookingId || activeManifestBookings.find((booking) => booking.id === ticketCheck.bookingId)?.boarding_status === "boarded"} onClick={() => void updateBoarding(ticketCheck.bookingId!, "boarded")} type="button">{updatingBooking === ticketCheck.bookingId ? "Boarding…" : "Confirm boarding"}</button>}
                </div>}
              </div>
              <div className={styles.manifestBody}>
                <div className={styles.seatControl}>
                  <div className={styles.seatControlTitle}><span><b>Seat control</b><small>{manifestTrip.coach_name}</small></span><span className={styles.driverBadge}>DRIVER</span></div>
                  <div className={styles.seatMap} style={{ gridTemplateColumns: `repeat(${seatMapColumnCount}, 32px)` }} aria-label="Departure seat map">
                    {manifestSeats.map((seat) => <span className={occupiedSeatNumbers.has(seat.seat_number) ? styles.seatOccupied : seat.is_blocked ? styles.seatBlocked : ""} key={seat.seat_number} style={{ gridColumnStart: seat.column_number, gridRowStart: seat.row_number }} title={`${seat.seat_number}: ${occupiedSeatNumbers.has(seat.seat_number) ? "booked" : seat.is_blocked ? `unavailable (${seat.blocked_reason})` : "available"}`}>{seat.seat_number}</span>)}
                  </div>
                  <div className={styles.seatLegend}><span><i /> Available</span><span><i className={styles.occupiedLegend} /> Booked</span><span><i className={styles.blockedLegend} /> Unavailable</span></div>
                  <label className={styles.field}>Seat rows
                    <textarea onChange={(event) => setSeatLayoutText(event.target.value)} rows={5} value={seatLayoutText} />
                    <small>One row per line. Separate seat labels with commas; use “-” for an aisle or empty position.</small>
                  </label>
                  <label className={styles.field}>Withheld seats
                    <textarea onChange={(event) => setBlockedSeatText(event.target.value)} placeholder="1C:maintenance, 2D:company" rows={2} value={blockedSeatText} />
                    <small>Reasons: maintenance, company, accessibility, or other. Riders only see “Unavailable.”</small>
                  </label>
                  <label className={styles.field}>Accessible seats
                    <input onChange={(event) => setAccessibleSeatText(event.target.value)} placeholder="1A, 2A" value={accessibleSeatText} />
                  </label>
                  <button className={styles.secondaryButton} disabled={savingSeatLayout || !hasAuth} onClick={() => void saveTripSeatLayout()} type="button">{savingSeatLayout ? "Saving seats…" : "Save seat layout"}</button>
                </div>
                <div className={styles.manifestList}>
                  <label className={styles.manifestSearch}><span aria-hidden="true">⌕</span><input aria-label="Search manifest" onChange={(event) => setManifestSearch(event.target.value)} placeholder="Search passenger, seat or reference…" value={manifestSearch} /></label>
                  <div className={styles.manifestTableWrap}><table className={styles.manifestTable}>
                    <thead><tr><th>SEAT</th><th>REFERENCE</th><th>PASSENGER</th><th>PHONE</th><th>BOARDING</th><th>ACTION</th></tr></thead>
                    <tbody>{manifestBookings.map((booking) => {
                      const terminal = booking.boarding_status === "boarded" || booking.boarding_status === "no_show";
                      const canUpdateBoarding = Boolean(booking.id) && booking.status === "confirmed" && booking.payment_status === "succeeded" && !terminal;
                      const canMarkNoShow = canUpdateBoarding && isAfterDeparture;
                      return <tr key={booking.id ?? booking.booking_reference}>
                        <td><b>{booking.seat_number ?? "—"}</b></td>
                        <td>{booking.booking_reference ?? "—"}</td>
                        <td>
                          <strong>{booking.passenger_name ?? "Passenger"}</strong>
                          <small className={styles.paymentNote}>{paymentLabel(booking.payment_status)} · ETB {Number(booking.total_amount ?? 0).toLocaleString()}</small>
                        </td>
                        <td>{maskPhone(booking.passenger_phone)}</td>
                        <td><span className={`${styles.boardingStatus} ${styles[`boarding_${booking.boarding_status ?? "not_checked_in"}`]}`}>{boardingLabel(booking.boarding_status)}</span></td>
                        <td>
                          <div className={styles.boardingActions}>
                            <button disabled={!canUpdateBoarding || updatingBooking === booking.id} onClick={() => booking.id && void updateBoarding(booking.id, nextBoardingStatus(booking.boarding_status))} type="button">
                              {updatingBooking === booking.id ? "Saving…" : boardingActionLabel(booking.boarding_status)}
                            </button>
                            {!terminal && <button className={styles.noShowAction} disabled={!canMarkNoShow || updatingBooking === booking.id} onClick={() => booking.id && void updateBoarding(booking.id, "no_show")} title="Mark passenger as no-show at or after departure" type="button">No-show</button>}
                            {booking.id && (
                              <button
                                className={styles.noShowAction}
                                onClick={() => {
                                  setOverrideStatus((booking.boarding_status as "not_checked_in" | "checked_in" | "boarded" | "no_show") ?? "boarded");
                                  setOverrideReason("");
                                  setOverrideTarget({
                                    bookingId: booking.id!,
                                    reference: booking.booking_reference ?? "Ticket",
                                    passengerName: booking.passenger_name ?? "Passenger",
                                    currentStatus: boardingLabel(booking.boarding_status),
                                  });
                                }}
                                title="Supervised boarding correction (reason required)"
                                type="button"
                              >
                                Override
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>;
                    })}{!manifestBookings.length && <tr><td className={styles.manifestEmpty} colSpan={6}>No passengers match this manifest.</td></tr>}</tbody>
                  </table></div>
                </div>
              </div>
            </> : <div className={styles.manifestBlank}>Connect your schedule to prepare a passenger manifest.</div>}
          </section>

          <section className={styles.refundSection} id="refunds">
            <div className={styles.refundHeader}>
              <div><p className={styles.eyebrow}>PAYMENT OPERATIONS</p><h2>Refund reviews</h2><p>Review rider cancellation requests before your payment provider settles any funds.</p></div>
              <button onClick={() => void loadRefundRequests()} type="button">↻ Refresh</button>
            </div>
            {refundRequests.length ? <div className={styles.refundGrid}>{refundRequests.map((request) => (
              <article className={styles.refundCard} key={request.id}>
                <div className={styles.refundCardTop}>
                  <span className={`${styles.refundStatus} ${styles[`refund_${request.status}`]}`}>Review: {request.status}</span>
                  {request.settlement_status && (
                    <span className={styles.refundStatus}>Settlement: {request.settlement_status}</span>
                  )}
                  <small>{new Date(request.created_at).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</small>
                </div>
                <h3>{request.booking?.booking_reference ?? "Ticket"} · ETB {Number(request.booking?.total_amount ?? 0).toLocaleString()}</h3>
                <p><b>{request.booking?.passenger_name ?? "Rider"}</b> · Seat {request.booking?.seat_number ?? "—"} · {request.booking?.trip?.routes?.public_code ?? "Route"}</p>
                <div className={styles.refundReason}><small>RIDER REASON</small><span>{request.reason}</span></div>
                {request.status === "requested" || request.status === "reviewing" ? <>
                  <textarea aria-label={`Review note for ${request.booking?.booking_reference ?? "ticket"}`} onChange={(event) => setRefundNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Optional note for the rider" value={refundNotes[request.id] ?? request.review_note ?? ""} />
                  <div className={styles.refundActions}><button disabled={reviewingRefund === request.id} onClick={() => void reviewRefund(request, "reviewing")} type="button">Review</button><button disabled={reviewingRefund === request.id} onClick={() => void reviewRefund(request, "approved")} type="button">Approve</button><button className={styles.rejectRefund} disabled={reviewingRefund === request.id} onClick={() => void reviewRefund(request, "rejected")} type="button">Reject</button></div>
                </> : (
                  <>
                    <p className={styles.refundReviewNote}>{request.review_note || "No review note added."}</p>
                    {request.status === "approved" && request.settlement_status !== "settled" && (
                      <div className={styles.refundActions}>
                        <button disabled={settlingRefund === request.id} onClick={() => void settleRefund(request)} type="button">
                          {settlingRefund === request.id ? "Settling…" : "Settle refund"}
                        </button>
                      </div>
                    )}
                    {request.settlement_reference && (
                      <p className={styles.refundReviewNote}>Settlement ref: {request.settlement_reference}</p>
                    )}
                  </>
                )}
              </article>
            ))}</div> : <div className={styles.refundEmpty}><span>↶</span><h3>No refund requests</h3><p>New rider cancellation requests will appear here.</p></div>}
          </section>

          <section className={styles.auditSection} id="audit-log" aria-labelledby="audit-title">
            <div className={styles.auditHeader}>
              <div><p className={styles.eyebrow}>OPERATIONS HISTORY</p><h2 id="audit-title">Audit log</h2><p>Recent changes to trips, service updates, boarding, support, refunds, and the operator inbox.</p></div>
              <button className={styles.auditRefresh} disabled={auditLoading} onClick={() => void loadAuditLog()} type="button">{auditLoading ? "Loading…" : "↻ Refresh"}</button>
            </div>
            {auditError ? <div className={styles.auditState} role="alert"><strong>Audit log unavailable</strong><span>{auditError}</span><small>Check the operator key and confirm the audit-log migration has been applied.</small></div>
              : auditLoading && !auditEntries.length ? <div className={styles.auditState} role="status">Loading recent activity…</div>
                : auditEntries.length ? <div className={styles.auditTableWrap}><table className={styles.auditTable}>
                  <thead><tr><th>WHEN</th><th>CHANGE</th><th>RECORD</th><th>DETAILS</th><th>ACTOR</th></tr></thead>
                  <tbody>{auditEntries.map((entry) => <tr key={entry.id}>
                    <td><time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString([], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time></td>
                    <td><strong>{auditActionLabel(entry.action)}</strong></td>
                    <td><span className={styles.auditResource}>{entry.resource_type.replaceAll("_", " ")}</span><code>{entry.resource_id ? `${entry.resource_id.slice(0, 8)}…` : "—"}</code></td>
                    <td>{Object.entries(entry.metadata ?? {}).length ? Object.entries(entry.metadata).map(([name, value]) => <span className={styles.auditDetail} key={name}><b>{name.replaceAll("_", " ")}</b> {String(value ?? "—").replaceAll("_", " ")}</span>) : <span className={styles.auditMuted}>No extra details</span>}</td>
                    <td>{entry.actor_id ?? entry.actor_type}</td>
                  </tr>)}</tbody>
                </table></div>
                : <div className={styles.auditState}><strong>No operator changes yet</strong><span>Changes will appear here after an operator updates the system.</span></div>}
          </section>

          <section className={styles.fleetSection} id="fleet">
            <div className={styles.fleetHeader}>
              <div><p className={styles.eyebrow}>FLEET READINESS</p><h2>Coach overview</h2><p>Live coach assignments derived from the operator schedule.</p></div>
              <div className={styles.fleetSummary}><span><b>{fleetVehicles.length}</b> coaches</span><span><b>{fleetVehicles.filter((vehicle) => vehicle.ready).length}</b> ready</span><span><b>{fleetVehicles.filter((vehicle) => !vehicle.ready).length}</b> paused</span></div>
            </div>
            {fleetVehicles.length ? (
              <div className={styles.fleetGrid}>
                {fleetVehicles.map((vehicle) => {
                  const occupancyRate = vehicle.capacity ? Math.round((vehicle.booked / vehicle.capacity) * 100) : 0;
                  return <article className={styles.vehicleCard} key={vehicle.coach}>
                    <div className={styles.vehicleTop}><span className={styles.vehicleIcon}>▰</span><span className={`${styles.vehicleReadiness} ${vehicle.ready ? styles.vehicleReady : styles.vehiclePaused}`}><i />{vehicle.ready ? "Ready" : "Paused"}</span></div>
                    <h3>{vehicle.coach}</h3><p>{vehicle.route} · {vehicle.journey}</p>
                    <div className={styles.vehicleFacts}><span><small>NEXT DEPARTURE</small><b>{new Date(vehicle.departure).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</b></span><span><small>CAPACITY</small><b>{vehicle.capacity} seats</b></span></div>
                    <div className={styles.occupancyLine}><span><b>{vehicle.booked}</b> booked</span><span>{occupancyRate}% occupied</span></div>
                    <div className={styles.occupancyTrack}><i style={{ width: `${Math.min(100, occupancyRate)}%` }} /></div>
                  </article>;
                })}
              </div>
            ) : <div className={styles.fleetEmpty}><span>▰</span><h3>No coaches assigned yet</h3><p>Connect your schedule or create a departure to populate the fleet overview.</p></div>}
          </section>

          <section className={styles.reportsSection} id="reports">
            <div className={styles.reportsHeader}>
              <div><p className={styles.eyebrow}>ANALYTICS & FINANCIAL SUMMARY</p><h2>Performance & settlement overview</h2><p>Gross merchandise value (GMV), refunded totals, and net settled revenue from your operator ledger.</p></div>
              <button className={styles.exportButton} disabled={!routePerformance.length} onClick={downloadOperationsReport} type="button"><span aria-hidden="true">⇩</span> Export CSV</button>
            </div>
            <div className={styles.reportMetrics}>
              <ReportMetric
                label="Gross Merchandise Value (GMV)"
                value={analyticsLoading && !analyticsSummary ? "…" : `ETB ${(analyticsSummary?.gross_merchandise_value_etb ?? verifiedPaymentsTotal).toLocaleString()}`}
                note="Total confirmed ticket sales before refunds"
              />
              <ReportMetric
                label="Refunded"
                value={analyticsLoading && !analyticsSummary ? "…" : `ETB ${(analyticsSummary?.refunded_etb ?? 0).toLocaleString()}`}
                note="Settled provider refunds"
              />
              <ReportMetric
                label="Net Settled"
                value={analyticsLoading && !analyticsSummary ? "…" : `ETB ${(analyticsSummary?.net_settled_etb ?? verifiedPaymentsTotal).toLocaleString()}`}
                note="GMV minus settled refunds"
              />
              <ReportMetric
                label="Network occupancy"
                value={`${occupancy}%`}
                note={`${bookedSeats} of ${totalSeats} seats`}
              />
            </div>
            {routePerformance.length ? <div className={styles.routeReportList}>{routePerformance.map((route, index) => {
              const routeOccupancy = route.capacity ? Math.round((route.bookings / route.capacity) * 100) : 0;
              return <article className={styles.routeReportRow} key={route.code}>
                <span className={styles.routeRank}>{index + 1}</span>
                <div className={styles.routeIdentity}><strong>{route.code}</strong><span>{route.journey}</span><small>{route.operator} · {route.service}</small></div>
                <ReportValue label="Departures" value={String(route.departures)} />
                <ReportValue label="Bookings" value={String(route.bookings)} />
                <ReportValue label="Occupancy" value={`${routeOccupancy}%`} warning={routeOccupancy < 20} />
                <ReportValue label="Verified payments" value={`ETB ${route.verifiedPaymentTotal.toLocaleString()}`} />
                <div className={styles.routePerformanceBar}><i style={{ width: `${Math.min(100, routeOccupancy)}%` }} /></div>
              </article>;
            })}</div> : <div className={styles.reportEmpty}>Connect your schedule to generate route performance.</div>}
          </section>

          <section className={styles.createStrip}>
            <div className={styles.createIntro}>
              <span className={styles.createIcon} aria-hidden="true">▦<b>＋</b></span>
              <div>
                <p className={styles.createEyebrow}>NEW DEPARTURE</p>
                <h2>Add a live trip</h2>
                <p>Create a new route or departure to go live immediately.</p>
              </div>
            </div>
            <div className={styles.createPreview}>
              <label>
                <small>ROUTE CODE</small>
                <input
                  onChange={(event) => update("route_code", event.target.value)}
                  placeholder="e.g. R1"
                  value={form.route_code}
                />
              </label>
              <label>
                <small>DEPARTURE TIME</small>
                <input
                  onChange={(event) => update("departure_at", event.target.value)}
                  type="datetime-local"
                  value={form.departure_at}
                />
              </label>
              <label>
                <small>SEATS IN LAYOUT</small>
                <input readOnly value={countSeatLayout(newTripSeatLayoutText)} />
              </label>
            </div>
            <button className={styles.stripButton} onClick={() => setAdding(true)} type="button">
              <span aria-hidden="true">＋</span> Continue trip setup
            </button>
          </section>

          <footer className={styles.footer}>
            <span>SHOLGO <i /> OPERATOR CONSOLE</span>
            <span>Every journey starts here.</span>
          </footer>
        </div>
      </section>

      {overrideTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#05271f]/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Supervised boarding correction">
          <form className={styles.tripForm} onSubmit={submitBoardingOverride}>
            <div className={styles.formHeading}>
              <div>
                <p className={styles.eyebrow}>SUPERVISED CORRECTION</p>
                <h2>Override boarding status</h2>
                <p>{overrideTarget.passengerName} · {overrideTarget.reference} (currently {overrideTarget.currentStatus})</p>
              </div>
              <button className={styles.closeButton} onClick={() => setOverrideTarget(null)} type="button" aria-label="Close override dialog">×</button>
            </div>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                New boarding status
                <select value={overrideStatus} onChange={(event) => setOverrideStatus(event.target.value as typeof overrideStatus)}>
                  <option value="not_checked_in">Not checked in</option>
                  <option value="checked_in">Checked in</option>
                  <option value="boarded">Boarded</option>
                  <option value="no_show">No-show</option>
                </select>
              </label>
              <label className={styles.field}>
                Supervisor reason (required)
                <textarea
                  minLength={5}
                  onChange={(event) => setOverrideReason(event.target.value)}
                  placeholder="Explain why this boarding record is being corrected (recorded in the audit log)."
                  required
                  rows={3}
                  value={overrideReason}
                />
              </label>
            </div>
            <div className={styles.formActions}>
              <button className={styles.cancelButton} onClick={() => setOverrideTarget(null)} type="button">Cancel</button>
              <button className={styles.primaryButton} disabled={submittingOverride || overrideReason.trim().length < 5} type="submit">
                {submittingOverride ? "Applying…" : "Apply override"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function ManifestMetric({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function defaultSeatLayoutText(capacity: number) {
  const rows: string[] = [];
  for (let start = 0; start < capacity; start += 4) {
    const row = Math.floor(start / 4) + 1;
    const count = Math.min(4, capacity - start);
    const labels = Array.from({ length: count }, (_, index) => `${row}${String.fromCharCode(65 + index)}`);
    rows.push(count > 2 ? [...labels.slice(0, 2), "-", ...labels.slice(2)].join(", ") : labels.join(", "));
  }
  return rows.join("\n");
}

function countSeatLayout(layout: string) {
  return layout.split(/\r?\n/).flatMap((row) => row.split(",")).filter((seat) => seat.trim() && !["-", "_"].includes(seat.trim())).length;
}

function parseSeatLayout(layoutText: string, blockedText: string, accessibleText = ""): SeatLayoutEntry[] {
  const seats: SeatLayoutEntry[] = [];
  const labels = new Set<string>();
  const rows = layoutText.split(/\r?\n/).map((line) => line.split(",").map((cell) => cell.trim())).filter((row) => row.some((cell) => cell && cell !== "-" && cell !== "_"));
  if (!rows.length || rows.length > 100) throw new Error("Add at least one seat row and no more than 100 rows.");
  rows.forEach((row, rowIndex) => {
    if (row.length > 8) throw new Error(`Row ${rowIndex + 1} has more than eight positions.`);
    row.forEach((seatNumber, index) => {
      if (!seatNumber || seatNumber === "-" || seatNumber === "_") return;
      const normalized = seatNumber.toUpperCase();
      if (normalized.length > 8) throw new Error(`Seat label ${normalized} is too long.`);
      if (labels.has(normalized)) throw new Error(`Seat label ${normalized} appears more than once.`);
      labels.add(normalized);
      seats.push({
        seat_number: normalized,
        row_number: rowIndex + 1,
        column_number: index + 1,
        category: "standard",
        is_blocked: false,
        blocked_reason: null,
      });
    });
  });
  if (!seats.length || seats.length > 100) throw new Error("A seat layout must have between 1 and 100 seats.");

  const reasons = new Map<string, SeatLayoutEntry["blocked_reason"]>();
  for (const entry of blockedText.split(/[,;\n]/).map((part) => part.trim()).filter(Boolean)) {
    const [rawSeat, rawReason, ...extra] = entry.split(":").map((part) => part.trim());
    const seatNumber = rawSeat?.toUpperCase();
    const reason = rawReason?.toLowerCase();
    if (extra.length || !seatNumber || !reason || !["maintenance", "company", "accessibility", "other"].includes(reason)) {
      throw new Error(`Use SEAT:REASON for unavailable seats, such as 1C:maintenance or 2D:company.`);
    }
    if (!labels.has(seatNumber)) throw new Error(`Unavailable seat ${seatNumber} is not in the layout.`);
    if (reasons.has(seatNumber)) throw new Error(`Seat ${seatNumber} has more than one unavailable reason.`);
    reasons.set(seatNumber, reason as SeatLayoutEntry["blocked_reason"]);
  }
  const accessible = new Set(accessibleText.split(/[,;\n]/).map((seat) => seat.trim().toUpperCase()).filter(Boolean));
  for (const seatNumber of accessible) {
    if (!labels.has(seatNumber)) throw new Error(`Accessible seat ${seatNumber} is not in the layout.`);
  }
  return seats.map((seat) => {
    const reason = reasons.get(seat.seat_number) ?? null;
    return { ...seat, category: accessible.has(seat.seat_number) ? "accessible" : "standard", is_blocked: reason !== null, blocked_reason: reason };
  });
}

function serializeSeatLayout(seats: SeatLayoutEntry[]) {
  const rowNumbers = Array.from(new Set(seats.map((seat) => seat.row_number))).sort((first, second) => first - second);
  return rowNumbers.map((rowNumber) => {
    const rowSeats = seats.filter((seat) => seat.row_number === rowNumber);
    const maxColumn = Math.max(...rowSeats.map((seat) => seat.column_number));
    const cells = Array.from({ length: maxColumn }, (_, index) => rowSeats.find((seat) => seat.column_number === index + 1)?.seat_number ?? "-");
    return cells.join(", ");
  }).join("\n");
}

function serializeBlockedSeats(seats: SeatLayoutEntry[]) {
  return seats.filter((seat) => seat.is_blocked).map((seat) => `${seat.seat_number}:${seat.blocked_reason ?? "other"}`).join(", ");
}

function serializeAccessibleSeats(seats: SeatLayoutEntry[]) {
  return seats.filter((seat) => seat.category === "accessible").map((seat) => seat.seat_number).join(", ");
}

function maskPhone(phone?: string) {
  if (!phone) return "—";
  if (phone.length <= 5) return phone;
  return `${phone.slice(0, 5)}${"•".repeat(Math.max(3, phone.length - 8))}${phone.slice(-3)}`;
}

function boardingLabel(status?: string) {
  if (status === "checked_in") return "Checked in";
  if (status === "boarded") return "Boarded";
  if (status === "no_show") return "No-show";
  return "Not checked in";
}

function boardingActionLabel(status?: string) {
  if (status === "checked_in") return "Board passenger";
  if (status === "boarded") return "Boarded";
  if (status === "no_show") return "No-show · review";
  return "Check in";
}

function paymentLabel(status?: string) {
  if (status === "succeeded") return "Payment verified";
  if (status === "pending") return "Payment pending";
  if (status === "failed") return "Payment failed";
  if (status === "refunded") return "Refunded";
  return "Payment unverified";
}

function nextBoardingStatus(status?: string): "not_checked_in" | "checked_in" | "boarded" {
  if (status === "checked_in") return "boarded";
  return "checked_in";
}

function Field({
  label,
  onChange,
  placeholder,
  type = "text",
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  value: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required
        type={type}
        value={value}
      />
    </label>
  );
}

function Metric({
  icon,
  label,
  tone,
  value,
}: {
  icon: string;
  label: string;
  tone: "green" | "gold" | "blue" | "violet";
  value: string;
}) {
  return (
    <article className={styles.metricCard}>
      <div className={`${styles.metricIcon} ${styles[tone]}`} aria-hidden="true">{icon}</div>
      <div className={styles.metricInfo}>
        <p>{label}</p>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function ReportMetric({ label, note, value }: { label: string; note: string; value: string }) {
  return <article><small>{label}</small><strong>{value}</strong><span>{note}</span></article>;
}

function ReportValue({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return <div className={styles.reportValue}><small>{label}</small><strong className={warning ? styles.reportWarning : ""}>{value}</strong></div>;
}

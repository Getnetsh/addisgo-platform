"use client";

import type { PaymentStatus } from "@addisgo/types";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type BookingStatus = "Confirmed" | "Cancelled" | string;

type Booking = {
  id: string;
  reference: string;
  route: string;
  departure: string;
  seat: string;
  fare: number;
  status: BookingStatus;
  rawStatus: string;
  paymentStatus: PaymentStatus;
  paymentVerified: boolean;
  passengers?: number;
  createdAt?: string;
  travelDate?: string;
  departureAt?: string;
  isDemo?: boolean;
  operator?: string;
  coach?: string;
  journeyStatus?: string;
};

type TripTab = "upcoming" | "completed" | "cancelled";
type TripRating = { score: number; feedback?: string };

const STORAGE_KEY = "addisgo-bookings";
const DEMO_TRIPS_KEY = "addisgo-demo-trips";
const RATINGS_KEY = "addisgo-trip-ratings";
const TRIP_ALERTS_KEY = "addisgo-trip-alerts";

function toBooking(item: Record<string, unknown>): Booking | null {
  const trip = item.trips as Record<string, unknown> | null;
  const route = trip?.routes as Record<string, unknown> | null;
  const departureAt = typeof trip?.departure_at === "string" ? trip.departure_at : "";
  const reference = typeof item.booking_reference === "string" ? item.booking_reference : "";
  const id = typeof item.id === "string" ? item.id : "";
  if (!reference || !id) return null;
  const rawStatus = typeof item.status === "string" ? item.status.toLowerCase() : "pending";
  const paymentStatus = (typeof item.payment_status === "string" ? item.payment_status.toLowerCase() : "unverified") as PaymentStatus;
  const paymentVerified = rawStatus === "confirmed" && paymentStatus === "succeeded";
  return {
    id,
    reference,
    route: `${route?.origin ?? "Addis Ababa"} → ${route?.destination ?? "Destination"}`,
    departure: departureAt ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(departureAt)) : "To be confirmed",
    seat: typeof item.seat_number === "string" ? item.seat_number : "—",
    fare: Number(item.total_amount ?? 0),
    status: `${rawStatus.slice(0, 1).toUpperCase()}${rawStatus.slice(1)}`,
    rawStatus,
    paymentStatus,
    paymentVerified,
    passengers: 1,
    createdAt: typeof item.created_at === "string" ? item.created_at : undefined,
    travelDate: departureAt ? departureAt.slice(0, 10) : undefined,
    departureAt: departureAt || undefined,
    operator: typeof route?.operator_name === "string" ? route.operator_name : undefined,
    coach: typeof trip?.coach_name === "string" ? trip.coach_name : undefined,
    journeyStatus: typeof trip?.journey_status === "string" ? trip.journey_status : undefined,
  };
}

function loadDemoTrips(): Booking[] {
  const raw = localStorage.getItem(DEMO_TRIPS_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Saved demo trips have an invalid format.");

  return parsed.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Saved demo trip ${index + 1} is invalid.`);
    }
    const value = item as Record<string, unknown>;
    if (
      value.isDemo !== true
      || typeof value.id !== "string"
      || typeof value.reference !== "string"
      || typeof value.route !== "string"
      || typeof value.departure !== "string"
      || typeof value.seat !== "string"
      || typeof value.status !== "string"
      || typeof value.travelDate !== "string"
      || typeof value.operator !== "string"
      || typeof value.coach !== "string"
      || typeof value.fare !== "number"
      || typeof value.passengers !== "number"
    ) {
      throw new Error(`Saved demo trip ${index + 1} is missing required details.`);
    }
    return {
      id: value.id,
      reference: value.reference,
      route: value.route,
      departure: value.departure,
      seat: value.seat,
      fare: value.fare,
      status: value.status,
      // Demo trips are previews: never paid, so never treated as a verified ticket.
      rawStatus: value.status.toLowerCase(),
      paymentStatus: "unverified",
      paymentVerified: false,
      travelDate: value.travelDate,
      passengers: value.passengers,
      operator: value.operator,
      coach: value.coach,
      isDemo: true,
    };
  });
}

export default function BookingsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [today, setToday] = useState("");
  const [tab, setTab] = useState<TripTab>("upcoming");
  const [tracking, setTracking] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [notice, setNotice] = useState("");
  const [ratings, setRatings] = useState<Record<string, TripRating>>({});
  const [ratingTarget, setRatingTarget] = useState<Booking | null>(null);
  const [tripAlerts, setTripAlerts] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setToday(new Date().toISOString().slice(0, 10));
    let demoTrips: Booking[] = [];
    try {
      demoTrips = loadDemoTrips();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Saved demo trips could not be loaded.");
    }
    void (async () => {
      const { data: sessionData } = await createClient().auth.getSession();
      if (!sessionData.session) { setBookings(demoTrips); setLoaded(true); return; }
      try {
        const response = await fetch("/api/v1/bookings/me", { headers: { Authorization: `Bearer ${sessionData.session.access_token}` }, cache: "no-store" });
        const body = await response.json().catch(() => []);
        if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Your trips could not be loaded.");
        setBookings((Array.isArray(body) ? body : []).map((item) => toBooking(item as Record<string, unknown>)).filter((item): item is Booking => item !== null));
      } catch (error) {
        setBookings([]);
        const message = error instanceof Error && !/failed to fetch|networkerror/i.test(error.message)
          ? error.message
          : "The live booking service could not be reached.";
        setNotice(error instanceof Error
          ? `Live trips could not be loaded: ${message}`
          : "Your trips could not be loaded.");
      } finally { setLoaded(true); }
    })();
    try {
      const stored = JSON.parse(localStorage.getItem(RATINGS_KEY) ?? "{}") as Record<string, TripRating | number>;
      setRatings(Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, typeof value === "number" ? { score: value } : value])));
    } catch {
      setRatings({});
    }
    try {
      setTripAlerts(JSON.parse(localStorage.getItem(TRIP_ALERTS_KEY) ?? "{}") as Record<string, boolean>);
    } catch {
      setTripAlerts({});
    }
  }, []);

  const { upcoming, completed, cancelled } = useMemo(() => {
    const active = bookings.filter((booking) => booking.status !== "Cancelled");
    const cancelledTrips = bookings.filter((booking) => booking.status === "Cancelled");
    const completedTrips = active.filter((booking) =>
      booking.journeyStatus === "arrived"
      || (!booking.journeyStatus && Boolean(booking.travelDate && booking.travelDate < today)),
    );
    const completedIds = new Set(completedTrips.map((booking) => booking.id));
    const upcomingTrips = active.filter((booking) => !completedIds.has(booking.id));

    return {
      upcoming: upcomingTrips,
      completed: completedTrips,
      cancelled: cancelledTrips,
    };
  }, [bookings, today]);

  const visibleBookings = tab === "upcoming" ? upcoming : tab === "completed" ? completed : cancelled;

  function openTicket(reference: string) {
    localStorage.setItem("addisgo-last-ticket", reference);
  }

  async function cancelBooking(reason: string) {
    if (!cancelTarget) return;
    const { data: sessionData } = await createClient().auth.getSession();
    if (!sessionData.session) { setNotice("Please sign in again to cancel a trip."); return; }
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/bookings/${cancelTarget.id}/cancel`, { method: "PATCH", headers: { Authorization: `Bearer ${sessionData.session.access_token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "We could not cancel this trip.");
      setBookings((current) => current.map((booking) => booking.id === cancelTarget.id ? { ...booking, status: "Cancelled" } : booking));
      setCancelTarget(null);
      setTab("cancelled");
      setNotice(`Trip cancelled. Refund handling follows the operator's payment policy. Reason: ${reason}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "We could not cancel this trip.");
    }
  }

  function saveRating(reference: string, rating: number, feedback: string) {
    const next = { ...ratings, [reference]: { score: rating, feedback: feedback.trim() || undefined } };
    setRatings(next);
    localStorage.setItem(RATINGS_KEY, JSON.stringify(next));
    setRatingTarget(null);
    setNotice("Thank you. Your journey feedback was saved.");
  }

  function toggleTripAlerts(reference: string) {
    const next = { ...tripAlerts, [reference]: !tripAlerts[reference] };
    setTripAlerts(next);
    localStorage.setItem(TRIP_ALERTS_KEY, JSON.stringify(next));
    setNotice(next[reference] ? "Trip alerts are on. You will receive boarding and service updates." : "Trip alerts are off for this journey.");
  }

  return (
    <main className="rider-page min-h-screen bg-[#f4f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="rider-header sticky top-0 z-40 border-b border-white/10 bg-[#073f33]/95 text-white backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-5 px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span>
            <span className="text-xl font-black">SholGo</span>
          </a>
          <nav aria-label="Main navigation" className="hidden items-center gap-5 text-sm font-bold text-emerald-50 md:flex">
            <a className="transition hover:text-[#f7c844]" href="/#routes">Find a bus</a>
            <span aria-current="page" className="rounded-full bg-white/10 px-3 py-2">My trips</span>
            <a className="transition hover:text-[#f7c844]" href="/saved">Saved</a>
            <a className="transition hover:text-[#f7c844]" href="/ticket">Find ticket</a>
            <a className="transition hover:text-[#f7c844]" href="/support">Help</a>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <div className="overflow-hidden rounded-[28px] bg-gradient-to-br from-[#075c47] to-[#0b8060] p-6 text-white shadow-xl sm:p-8">
          <p className="text-xs font-black tracking-[0.22em] text-[#f7c844]">YOUR JOURNEYS</p>
          <div className="mt-3 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <h1 className="text-3xl font-black sm:text-4xl">My trips</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-emerald-50/80 sm:text-base">
                Upcoming journeys, trip history, receipts, and bus tracking in one place.
              </p>
            </div>
            <a className="inline-flex w-fit shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#f7c844] px-5 py-3 text-sm font-black !text-[#17352d] !no-underline shadow-sm transition hover:-translate-y-0.5 hover:!text-[#17352d]" href="/#routes">
              + Book another trip
            </a>
          </div>
        </div>

        {notice && (
          <div className="mt-5 flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900" role="status">
            <span>{notice}</span>
            <button aria-label="Dismiss message" className="text-lg leading-none" onClick={() => setNotice("")} type="button">×</button>
          </div>
        )}

        <div className="mt-7 grid w-full grid-cols-3 rounded-2xl border border-emerald-950/10 bg-white p-1.5 shadow-sm sm:inline-flex sm:w-fit">
          <TabButton active={tab === "upcoming"} count={upcoming.length} label="Upcoming" onClick={() => setTab("upcoming")} />
          <TabButton active={tab === "completed"} count={completed.length} label="History" onClick={() => setTab("completed")} />
          <TabButton active={tab === "cancelled"} count={cancelled.length} label="Cancelled" onClick={() => setTab("cancelled")} />
        </div>

        {!loaded ? (
          <LoadingCards />
        ) : visibleBookings.length ? (
          <div className="mt-6 grid gap-0">
            {visibleBookings.map((booking) => (
              booking.isDemo ? <DemoTripCard booking={booking} key={booking.reference} /> : <TripCard
                booking={booking}
                rating={ratings[booking.reference]?.score}
                state={tab}
                key={booking.reference}
                onCancel={() => setCancelTarget(booking)}
                onTicket={() => openTicket(booking.reference)}
                onTrack={() => setTracking(booking)}
                onRate={() => setRatingTarget(booking)}
                alertsEnabled={Boolean(tripAlerts[booking.reference])}
                onToggleAlerts={() => toggleTripAlerts(booking.reference)}
              />
            ))}
          </div>
        ) : (
          <EmptyState tab={tab} />
        )}
      </section>

      {tracking && <TrackingPanel booking={tracking} onClose={() => setTracking(null)} />}
      {cancelTarget && (
        <CancelDialog
          booking={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onConfirm={cancelBooking}
        />
      )}
      {ratingTarget && <RatingDialog booking={ratingTarget} onClose={() => setRatingTarget(null)} onSave={(rating, feedback) => saveRating(ratingTarget.reference, rating, feedback)} />}
    </main>
  );
}

function TabButton({ active, count, label, onClick }: { active: boolean; count: number; label: string; onClick: () => void }) {
  return (
    <button
      className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-black transition sm:flex-1 sm:px-5 sm:text-sm ${active ? "bg-[#0b674f] text-white shadow" : "text-slate-500 hover:bg-slate-50"}`}
      onClick={onClick}
      type="button"
    >
      {label}
      <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-white/15" : "bg-slate-100"}`}>{count}</span>
    </button>
  );
}

function TripCard({ alertsEnabled, booking, rating, state, onCancel, onRate, onTicket, onTrack, onToggleAlerts }: { alertsEnabled: boolean; booking: Booking; rating?: number; state: TripTab; onCancel: () => void; onRate: () => void; onTicket: () => void; onTrack: () => void; onToggleAlerts: () => void }) {
  if (state === "upcoming") {
    return <MobileUpcomingCard alertsEnabled={alertsEnabled} booking={booking} onCancel={onCancel} onTicket={onTicket} onTrack={onTrack} onToggleAlerts={onToggleAlerts} />;
  }
  return <MobileReceiptCard alertsEnabled={alertsEnabled} booking={booking} onCancel={onCancel} onRate={onRate} onTicket={onTicket} onTrack={onTrack} onToggleAlerts={onToggleAlerts} rating={rating} state={state} />;
}

function DemoTripCard({ booking }: { booking: Booking }) {
  return <MobileReceiptCard booking={booking} isDemo />;
}

function bookingPaymentLabel(booking: Booking) {
  if (booking.paymentVerified) return "Paid";
  if (booking.paymentStatus === "pending") return "Payment pending";
  if (booking.paymentStatus === "failed") return "Payment failed";
  return "Payment unverified";
}

function MobileUpcomingCard({ alertsEnabled, booking, onCancel, onTicket, onTrack, onToggleAlerts }: { alertsEnabled: boolean; booking: Booking; onCancel: () => void; onTicket: () => void; onTrack: () => void; onToggleAlerts: () => void }) {
  const countdown = departureCountdown(booking.departureAt);

  return (
    <article aria-label="Upcoming journey" className="mobile-upcoming-card">
      <div className="mobile-upcoming-topline">
        <span className="mobile-upcoming-badge"><i /> {booking.paymentVerified && <ReceiptIcon className="h-[13px] w-[13px]" name="qr" />} {booking.paymentVerified ? "TICKET READY" : bookingPaymentLabel(booking)}</span>
        <ReceiptIcon className="h-[23px] w-[23px] text-[#0b674f]" name="bus" />
      </div>
      <h2 className="mobile-upcoming-route">{booking.route}</h2>
      <p className="mobile-upcoming-operator">{booking.operator ?? "Partner operator"}</p>
      {countdown && <div className={`mobile-upcoming-countdown${countdown.urgent ? " is-urgent" : ""}`}>
        <ReceiptIcon className="h-[15px] w-[15px]" name="clock" />
        {countdown.label}
      </div>}
      <div className="mobile-upcoming-details">
        <div><span>DEPARTURE</span><strong>{booking.departure}</strong></div>
        <i />
        <div><span>YOUR SEAT</span><strong>{booking.seat}</strong></div>
        <i />
        <div className="mobile-upcoming-reference"><span>REFERENCE</span><strong>{booking.reference}</strong></div>
      </div>
      <div className="mobile-upcoming-actions">
        <button className="mobile-upcoming-track" onClick={onTrack} type="button"><ReceiptIcon className="h-[19px] w-[19px]" name="gps" />Track bus</button>
        <a className="mobile-upcoming-ticket" href={`/ticket?ref=${encodeURIComponent(booking.reference)}`} onClick={onTicket}>{booking.paymentVerified && <ReceiptIcon className="h-[19px] w-[19px]" name="qr" />}{booking.paymentVerified ? "Ticket" : "Booking details"}</a>
      </div>
      <div className="mobile-upcoming-secondary">
        <button className="mobile-upcoming-alerts" onClick={onToggleAlerts} type="button"><ReceiptIcon className="h-[17px] w-[17px]" name="bell" />{alertsEnabled ? "Alerts on" : "Get alerts"}</button>
        <a className="mobile-upcoming-rebook" href="/#routes"><ReceiptIcon className="h-[17px] w-[17px]" name="repeat" />Rebook</a>
        <button className="mobile-upcoming-cancel" onClick={onCancel} type="button"><ReceiptIcon className="h-[17px] w-[17px]" name="close" />Cancel trip</button>
      </div>
    </article>
  );
}

function MobileReceiptCard({
  alertsEnabled = false,
  booking,
  isDemo = false,
  onCancel,
  onRate,
  onTicket,
  onTrack,
  onToggleAlerts,
  rating,
  state = "upcoming",
}: {
  alertsEnabled?: boolean;
  booking: Booking;
  isDemo?: boolean;
  onCancel?: () => void;
  onRate?: () => void;
  onTicket?: () => void;
  onTrack?: () => void;
  onToggleAlerts?: () => void;
  rating?: number;
  state?: TripTab;
}) {
  const cancelled = state === "cancelled" || booking.status === "Cancelled";
  const completed = state === "completed";
  const statusText = isDemo ? "Preview · no charge" : cancelled ? "Cancelled" : completed ? "Completed" : bookingPaymentLabel(booking);
  const railLabel = isDemo ? "PREVIEW" : cancelled ? "CANCELLED" : completed ? "COMPLETED" : "TRIP";
  const routeDate = formatReceiptDate(booking);

  return (
    <article aria-label={isDemo ? "Demo trip receipt" : "Trip receipt"} className="mobile-receipt-card mx-auto mt-3 w-full max-w-3xl overflow-hidden rounded-[19px] border border-[#dde7e0] bg-white p-3 shadow-sm">
      <div className="flex items-stretch gap-3">
        <div className={`flex w-16 shrink-0 flex-col items-center justify-center rounded-[13px] px-[9px] py-3 text-center ${cancelled ? "bg-[#a85c53]" : "bg-[#0b674f]"}`}>
          <ReceiptIcon className="h-6 w-6 text-white" name={cancelled ? "close" : "ticket"} />
          <span className="mt-[7px] text-[8px] font-black tracking-[0.07em] text-[#d7f9e3]">{railLabel}</span>
          <span className="mt-1 text-[9px] font-extrabold text-white">{routeDate}</span>
        </div>

        <div className="min-w-0 flex-1 py-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="mobile-receipt-label text-[8px] font-black tracking-[0.1em] text-[#6f8479]">SHOLGO RECEIPT</p>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-[10px] px-[7px] py-1 text-[8px] font-black ${cancelled ? "bg-[#fbe9e7] text-[#985047]" : isDemo ? "bg-amber-50 text-amber-900" : "bg-[#e8f8ed] text-[#287551]"}`}>
              <i className={`h-1.5 w-1.5 rounded-full ${cancelled ? "bg-[#b6584f]" : isDemo ? "bg-amber-700" : "bg-[#16a467]"}`} />
              {statusText}
            </span>
          </div>
          <h2 className="mobile-receipt-route mt-[7px] truncate text-sm font-black text-[#102a24]">{booking.route}</h2>
          <p className="mobile-receipt-detail mt-1 truncate text-[10px] text-[#597066]">{booking.operator ?? "Partner operator"} · Seat {booking.seat}</p>
          <div className="mt-2 flex flex-wrap items-center gap-[5px] text-[10px] font-extrabold text-[#536d61]">
            <ReceiptIcon className="h-[13px] w-[13px] text-[#6f857a]" name="clock" />
            <span>{booking.departure}</span>
            <i className="mx-0.5 h-[11px] border-l border-[#d5e2d9]" />
            <span>{isDemo ? "Preview fare" : `ETB ${formatFareForReceipt(booking.fare)}`}</span>
          </div>
          <p className="mobile-receipt-reference mt-[7px] truncate text-[10px] font-black text-[#0b674f]">{isDemo ? "Demo preview · no booking reference" : `Ref · ${booking.reference}`}</p>
        </div>
      </div>

      <div className="mobile-receipt-actions mt-[11px] flex flex-wrap items-center gap-2">
        {isDemo ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-amber-200 bg-amber-50 px-[11px] py-[9px] text-[10px] font-black text-amber-900">Preview only · no ticket</span>
            <a className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#cbe4d3] bg-[#f1faf4] px-[11px] py-[9px] text-[11px] font-black !text-[#0b674f] !no-underline" href="/#routes"><ReceiptIcon className="h-[18px] w-[18px] text-[#0b674f]" name="repeat" />Book live trip</a>
          </>
        ) : (
          <>
            <a className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#0b674f] px-[11px] py-[9px] text-[11px] font-black !text-white !no-underline" href={`/ticket?ref=${encodeURIComponent(booking.reference)}`} onClick={onTicket}><ReceiptIcon className="h-[18px] w-[18px] text-white" name="qr" />{completed ? "Receipt" : cancelled || !booking.paymentVerified ? "Booking details" : "Ticket"}</a>
            <a className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#cbe4d3] bg-[#f1faf4] px-[11px] py-[9px] text-[11px] font-black !text-[#0b674f] !no-underline" href="/#routes"><ReceiptIcon className="h-[18px] w-[18px] text-[#0b674f]" name="repeat" />Rebook</a>
            {completed && <button className="inline-flex items-center justify-center gap-[5px] rounded-[10px] border border-[#f2d57c] bg-[#fff8e5] px-[11px] py-[9px] text-[10px] font-black text-[#9a6700]" onClick={onRate} type="button"><ReceiptIcon className="h-[18px] w-[18px] text-[#9a6700]" name="star" />{rating ? "Update rating" : "Rate trip"}</button>}
            {!completed && !cancelled && <button className="rounded-[10px] border border-[#cbe4d3] bg-white px-3 py-2 text-[10px] font-black text-[#0b674f]" onClick={onTrack} type="button">Track bus</button>}
            {!completed && !cancelled && <button className={`rounded-[10px] border px-3 py-2 text-[10px] font-black ${alertsEnabled ? "border-amber-200 bg-amber-50 text-amber-800" : "border-[#cbe4d3] bg-white text-[#0b674f]"}`} onClick={onToggleAlerts} type="button">{alertsEnabled ? "Alerts on" : "Get alerts"}</button>}
            {!completed && !cancelled && <button className="ml-auto px-2 py-2 text-[10px] font-bold text-rose-600" onClick={onCancel} type="button">Cancel trip</button>}
          </>
        )}
      </div>
    </article>
  );
}

function ReceiptIcon({ className, name }: { className: string; name: "ticket" | "close" | "clock" | "qr" | "repeat" | "star" | "bus" | "gps" | "bell" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      {name === "ticket" && <><path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V10a2.5 2.5 0 0 0 0 5v2.5A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5V15a2.5 2.5 0 0 0 0-5V7.5Z" /><path d="M13 6v2m0 2v2m0 2v2m0 2v2" /><path d="m7 12 1.8 1.8L12 10.5" /></>}
      {name === "close" && <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>}
      {name === "clock" && <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
      {name === "qr" && <><path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4" /><path d="M7 7h3v3H7zm7 0h3v3h-3zm-7 7h3v3H7zm7 0h1m2 0h1v3h-3v-1" /></>}
      {name === "repeat" && <><path d="m17 2 4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>}
      {name === "star" && <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />}
      {name === "bus" && <><path d="M5 16V7a2 2 0 0 1 1.6-2l3.8-.8a8 8 0 0 1 3.2 0l3.8.8A2 2 0 0 1 19 7v9" /><path d="M5 11h14M7 16h10l2 2v1h-2m-10 0H5v-1l2-2Zm1 3v1m8-1v1" /><circle cx="8" cy="14" r=".7" /><circle cx="16" cy="14" r=".7" /></>}
      {name === "gps" && <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v3m10 7h-3M12 22v-3M2 12h3" /></>}
      {name === "bell" && <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>}
    </svg>
  );
}

function departureCountdown(departureAt?: string): { label: string; urgent: boolean } | null {
  if (!departureAt || Number.isNaN(Date.parse(departureAt))) return null;
  const minutes = Math.ceil((Date.parse(departureAt) - Date.now()) / 60_000);
  if (minutes <= 0) return { label: "Departure time has passed", urgent: true };
  if (minutes <= 20) return { label: `Boarding soon · ${minutes} min`, urgent: true };
  if (minutes < 60) return { label: `Departs in ${minutes} min`, urgent: false };
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    return { label: `Departs in ${hours}h ${minutes % 60}m`, urgent: false };
  }
  return {
    label: `Departs ${new Date(departureAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`,
    urgent: false,
  };
}

function formatReceiptDate(booking: Booking) {
  if (booking.createdAt) {
    const paidAt = new Date(booking.createdAt);
    if (!Number.isNaN(paidAt.getTime())) return paidAt.toLocaleDateString();
  }
  return formatBookingDate(booking.travelDate);
}

function formatBookingDate(value?: string) {
  if (!value) return "Today";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  const labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${labels[month - 1]}`;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 text-sm font-black text-slate-800">{value}</p></div>;
}

function formatFareForReceipt(fare: number) {
  return new Intl.NumberFormat("en-US").format(fare);
}

function TrackingPanel({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [origin, destination] = booking.route.split(/\s*(?:→|to|-)\s*/).filter(Boolean);
  const [tracking, setTracking] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [trackingError, setTrackingError] = useState("");

  async function loadTracking() {
    setLoading(true);
    setTrackingError("");
    try {
      const { data: sessionData } = await createClient().auth.getSession();
      if (!sessionData.session) throw new Error("Please sign in again to view journey tracking.");
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/bookings/${booking.id}/tracking`, { headers: { Authorization: `Bearer ${sessionData.session.access_token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Journey tracking is unavailable.");
      setTracking(body.trip && typeof body.trip === "object" ? body.trip as Record<string, unknown> : null);
    } catch (error) {
      setTrackingError(error instanceof Error ? error.message : "Journey tracking is unavailable.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadTracking(); }, []);
  const progress = typeof tracking?.progress_percent === "number" ? tracking.progress_percent : 0;
  const eta = typeof tracking?.eta_minutes === "number" ? tracking.eta_minutes : null;
  const currentStop = typeof tracking?.live_location_label === "string" && tracking.live_location_label ? tracking.live_location_label : "Awaiting operator update";
  const journeyStatus = typeof tracking?.journey_status === "string" ? tracking.journey_status.replace("_", " ") : "Scheduled";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#05271f]/55 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label="Bus tracking">
      <section className="w-full max-w-2xl overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:rounded-[28px]">
        <div className="flex items-start justify-between bg-[#083f33] p-5 text-white sm:p-6">
          <div><p className="text-xs font-black tracking-widest text-[#f7c844]">JOURNEY TRACKING</p><h2 className="mt-1 text-2xl font-black">Your bus is on the way</h2></div>
          <button aria-label="Close tracking" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-xl" onClick={onClose} type="button">×</button>
        </div>
        <div className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-xs font-black text-[#0b674f]">LIVE JOURNEY STATUS</p><p className="mt-1 text-sm font-bold capitalize text-slate-500">{loading ? "Loading operator update…" : `${journeyStatus} · ${currentStop}`}</p></div>
            <button className="rounded-lg border border-emerald-900/15 bg-white px-3 py-2 text-xs font-black text-[#0b674f] transition hover:bg-emerald-50" onClick={() => void loadTracking()} type="button">↻ Refresh</button>
          </div>
          <div className="relative mt-4 h-56 overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#e6f4eb,#f9f5df)]">
            <div className="absolute inset-0 opacity-40" style={{ backgroundImage: "linear-gradient(25deg,transparent 46%,#9dc7af 47%,#9dc7af 50%,transparent 51%),linear-gradient(115deg,transparent 46%,#c8d8cf 47%,#c8d8cf 50%,transparent 51%)", backgroundSize: "72px 72px" }} />
            <div className="absolute left-[12%] right-[12%] top-1/2 h-1 -translate-y-1/2 rounded-full bg-emerald-700" />
            <span className="absolute left-[10%] top-[44%] grid h-8 w-8 place-items-center rounded-full bg-white text-emerald-800 shadow">●</span>
            <span className="absolute top-[38%] grid h-12 w-12 place-items-center rounded-full bg-[#0b674f] text-xl shadow-lg transition-all duration-700" style={{ left: `${Math.min(76, Math.max(18, progress))}%` }}>🚌</span>
            <span className="absolute right-[9%] top-[44%] grid h-8 w-8 place-items-center rounded-full bg-white text-[#e7a91b] shadow">◆</span>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-3 rounded-2xl bg-slate-50 p-4 text-center">
            <Detail label="From" value={origin || "Origin"} />
            <Detail label="ETA" value={eta === null ? "—" : `${eta} min`} />
            <Detail label="To" value={destination || "Destination"} />
          </div>
          <div className="mt-4 rounded-xl border border-emerald-900/10 bg-[#f8fbf8] p-3">
            <div className="flex items-center justify-between text-xs font-black text-[#17352d]"><span>Journey progress</span><span>{progress}%</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-950/10"><div className="h-full rounded-full bg-[#0b674f]" style={{ width: `${progress}%` }} /></div>
            <div className="mt-2 flex justify-between text-[11px] font-semibold text-slate-500"><span>{journeyStatus}</span><span>{currentStop}</span></div>
          </div>
          {trackingError ? <p className="mt-4 text-xs font-bold text-rose-700" role="alert">{trackingError}</p> : <p className="mt-4 text-xs leading-5 text-slate-500">Journey status is published by the assigned operator. Refresh for the latest update.</p>}
        </div>
      </section>
    </div>
  );
}

function CancelDialog({ booking, onClose, onConfirm }: { booking: Booking; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("Plans changed");
  const refund = refundEstimate(booking.fare);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#05271f]/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Cancel trip">
      <section className="w-full max-w-md rounded-[26px] bg-white p-6 shadow-2xl">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-xl">!</span>
        <h2 className="mt-4 text-2xl font-black">Cancel this trip?</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">Review the trip before cancellation. Ticket {booking.reference} will remain in your travel history.</p>
        <div className="mt-5 rounded-2xl bg-[#f6f9f6] p-4">
          <div className="flex items-center justify-between text-sm"><span className="font-bold text-slate-500">Paid fare</span><strong>ETB {booking.fare.toLocaleString()}</strong></div>
          <div className="mt-3 flex items-center justify-between border-t border-emerald-950/10 pt-3 text-sm"><span className="font-bold text-slate-500">Estimated refund</span><strong className="text-[#08713f]">ETB {refund.toLocaleString()}</strong></div>
          <p className="mt-3 text-xs leading-5 text-slate-500">Current policy: 80% refund before departure. Refunds are issued through the connected payment provider.</p>
        </div>
        <label className="mt-5 block text-sm font-black text-slate-800">Why are you cancelling?
          <select className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-semibold outline-none focus:border-[#0b674f]" onChange={(event) => setReason(event.target.value)} value={reason}>
            <option>Plans changed</option><option>Booked the wrong route</option><option>Found another trip</option><option>Service issue</option><option>Other</option>
          </select>
        </label>
        <div className="mt-6 flex gap-3">
          <button className="flex-1 rounded-xl border border-slate-200 px-4 py-3 font-black text-slate-700" onClick={onClose} type="button">Keep trip</button>
          <button className="flex-1 rounded-xl bg-rose-600 px-4 py-3 font-black text-white" onClick={() => onConfirm(reason)} type="button">Confirm cancel</button>
        </div>
      </section>
    </div>
  );
}

function refundEstimate(fare: number) {
  return Math.round(fare * 0.8);
}

function RatingDialog({ booking, onClose, onSave }: { booking: Booking; onClose: () => void; onSave: (rating: number, feedback: string) => void }) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState("");
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#05271f]/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Rate your journey"><section className="w-full max-w-md rounded-[24px] bg-white p-6 shadow-2xl"><span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-50 text-xl">★</span><h2 className="mt-4 text-2xl font-black">Rate your journey</h2><p className="mt-2 text-sm leading-6 text-slate-500">How was {booking.route}? Your feedback helps operators improve service.</p><div className="mt-5 flex gap-2" aria-label="Choose a rating">{[1, 2, 3, 4, 5].map((value) => <button aria-label={`${value} out of 5 stars`} aria-pressed={rating === value} className={`grid h-11 w-11 place-items-center rounded-xl text-2xl transition ${value <= rating ? "bg-amber-50 text-amber-500" : "bg-slate-50 text-slate-300"}`} key={value} onClick={() => setRating(value)} type="button">★</button>)}</div><label className="mt-5 block text-sm font-black">Optional feedback<textarea className="mt-2 min-h-24 w-full resize-none rounded-xl border border-slate-200 bg-[#fafbf9] px-3 py-3 text-sm font-medium outline-none focus:border-[#0b674f]" onChange={(event) => setFeedback(event.target.value)} placeholder="What worked well or could improve?" value={feedback} /></label><div className="mt-5 flex gap-3"><button className="flex-1 rounded-xl border border-slate-200 px-4 py-3 font-black text-slate-700" onClick={onClose} type="button">Not now</button><button className="flex-1 rounded-xl bg-[#0b674f] px-4 py-3 font-black text-white disabled:opacity-50" disabled={!rating} onClick={() => onSave(rating, feedback)} type="button">Save rating</button></div></section></div>;
}

function EmptyState({ tab }: { tab: TripTab }) {
  const history = tab !== "upcoming";
  const title = tab === "completed" ? "No trip history yet" : tab === "cancelled" ? "No cancelled trips" : "No upcoming trip";
  const description = tab === "completed"
    ? "Completed journeys and receipts will appear here."
    : tab === "cancelled"
      ? "Cancelled tickets remain here for your records."
      : "Choose a route and reserve your seat to start your next journey.";
  return (
    <div className="mt-6 rounded-[26px] border border-dashed border-emerald-900/20 bg-white p-10 text-center shadow-sm">
      <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-3xl">{history ? "✓" : "🚌"}</span>
      <h2 className="mt-4 text-xl font-black">{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">{description}</p>
      {!history && <a className="mt-5 inline-block rounded-xl bg-[#0b674f] px-5 py-3 text-sm font-black text-white" href="/#routes">Find a bus</a>}
    </div>
  );
}

function LoadingCards() {
  return <div className="mt-6 grid gap-4"><div className="h-72 animate-pulse rounded-[26px] bg-emerald-900/10" /><div className="h-28 animate-pulse rounded-[26px] bg-emerald-900/5" /></div>;
}

"use client";

import type { PaymentStatus } from "@addisgo/types";
import { useEffect, useMemo, useState } from "react";
import { TicketQrCode } from "@/components/ticket-qr";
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
};

type TripTab = "upcoming" | "completed" | "cancelled";
type TripRating = { score: number; feedback?: string };

const STORAGE_KEY = "addisgo-bookings";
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
  };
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
    void (async () => {
      const { data: sessionData } = await createClient().auth.getSession();
      if (!sessionData.session) { setBookings([]); setLoaded(true); return; }
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/bookings/me`, { headers: { Authorization: `Bearer ${sessionData.session.access_token}` } });
        const body = await response.json().catch(() => []);
        if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Your trips could not be loaded.");
        setBookings((Array.isArray(body) ? body : []).map((item) => toBooking(item as Record<string, unknown>)).filter((item): item is Booking => item !== null));
      } catch (error) {
        setBookings([]);
        setNotice(error instanceof Error ? error.message : "Your trips could not be loaded.");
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
    const completedTrips = active.filter((booking) => Boolean(booking.travelDate && booking.travelDate < today));
    const upcomingTrips = active.filter((booking) => !booking.travelDate || booking.travelDate >= today);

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
    <main className="min-h-screen bg-[#f4f7f3] text-[#102a24]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">A</span>
            <span className="text-xl font-black">AddisGo</span>
          </a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5">
            <a className="hidden text-emerald-100 transition hover:text-white sm:inline" href="/">Home</a>
            <span className="rounded-full bg-white/15 px-3 py-2">My trips</span>
            <a className="rounded-full border border-white/20 px-3 py-2 transition hover:bg-white/10" href="/ticket">Find ticket</a>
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
                Your tickets, trip status, and bus tracking are together in one place.
              </p>
            </div>
            <a className="w-fit rounded-xl bg-[#f7c844] px-5 py-3 text-sm font-black text-[#17352d] shadow-sm transition hover:-translate-y-0.5" href="/#routes">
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
          <TabButton active={tab === "completed"} count={completed.length} label="Completed" onClick={() => setTab("completed")} />
          <TabButton active={tab === "cancelled"} count={cancelled.length} label="Cancelled" onClick={() => setTab("cancelled")} />
        </div>

        {!loaded ? (
          <LoadingCards />
        ) : visibleBookings.length ? (
          <div className="mt-6 grid gap-5">
            {visibleBookings.map((booking) => (
              <TripCard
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
  const passengerCount = booking.passengers ?? Math.max(1, booking.seat.split(",").length);
  const [origin, destination] = booking.route.split(/\s*(?:→|to|-)\s*/).filter(Boolean);
  const cancelled = state === "cancelled" || booking.status === "Cancelled";
  const completed = state === "completed";

  return (
    <article className="adaptive-card group rounded-[20px] border border-emerald-950/10 bg-white shadow-[0_8px_24px_rgba(14,63,49,0.07)] transition duration-200 hover:-translate-y-0.5 hover:border-emerald-700/20 hover:shadow-[0_14px_30px_rgba(14,63,49,0.12)]">
      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_auto]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${cancelled ? "bg-rose-50 text-rose-700" : completed ? "bg-slate-100 text-slate-600" : booking.paymentVerified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
              {cancelled ? "Cancelled" : completed ? "Completed" : booking.paymentVerified ? "Confirmed" : booking.paymentStatus === "pending" ? "Payment pending" : booking.paymentStatus === "failed" ? "Payment failed" : "Payment unverified"}
            </span>
            <span className="text-xs font-bold tracking-wide text-slate-400">{booking.reference}</span>
          </div>

          <div className="mt-4 flex items-center gap-2.5 sm:gap-4">
            <RouteStop label={origin || "Addis Ababa"} marker="●" />
            <div className="min-w-10 flex-1 border-t-2 border-dashed border-emerald-300" />
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-emerald-50 text-base text-[#0b674f]">🚌</span>
            <div className="min-w-10 flex-1 border-t-2 border-dashed border-emerald-300" />
            <RouteStop align="right" label={destination || "Destination"} marker="◆" />
          </div>

          <div className="mt-4 grid gap-2 rounded-xl bg-[#f5f8f5] p-3 text-sm sm:grid-cols-4">
            <Detail label="Departure" value={`${formatBookingDate(booking.travelDate)} · ${booking.departure}`} />
            <Detail label="Seat" value={booking.seat} />
            <Detail label="Passengers" value={String(passengerCount)} />
            <Detail label="Total" value={`ETB ${booking.fare}`} />
          </div>
          {!completed && !cancelled && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">
              {booking.paymentVerified ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-1.5 text-emerald-800">Verified boarding pass issued</span>
              ) : (
                <span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-amber-800">
                  {booking.paymentStatus === "pending" ? "No boarding pass issued · payment verification pending" : "No boarding pass issued · payment unverified"}
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-1.5">Arrive 15 min early</span>
            </div>
          )}
          {!completed && !cancelled && alertsEnabled && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-800">● Travel alerts on · boarding, delay and service updates</p>}
          {completed && <p className="mt-3 text-xs font-bold text-slate-500">{rating ? `Your rating: ${"★".repeat(rating)}${"☆".repeat(5 - rating)}` : "How was your journey?"}</p>}
        </div>

        {!cancelled && !completed && !booking.paymentVerified && (
          <div className="flex items-center border-t border-slate-100 pt-4 text-sm font-semibold text-amber-800 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
            {booking.paymentStatus === "pending"
              ? "Payment verification pending. Boarding QR will unlock once payment succeeds."
              : "Payment unverified. No boarding QR is issued until payment is confirmed."}
          </div>
        )}
        {!cancelled && !completed && booking.paymentVerified && (
          <div className="flex items-center gap-3 border-t border-slate-100 pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
            <TicketQr bookingId={booking.id} paymentStatus={booking.paymentStatus} reference={booking.reference} status={booking.rawStatus} />
            <div className="hidden text-xs text-slate-400 sm:block lg:hidden xl:block">Scan at<br />boarding</div>
          </div>
        )}
      </div>

      <div className="adaptive-card-actions border-t border-slate-100 bg-[#fbfcfa] px-4 py-3 sm:px-5">
        {!completed && !cancelled && (
          <button className="rounded-lg bg-[#0b674f] px-3.5 py-2 text-xs font-black text-white transition hover:bg-[#074d3c]" onClick={onTrack} type="button">Track bus</button>
        )}
        <a className="rounded-lg border border-emerald-900/15 bg-white px-3.5 py-2 text-xs font-black text-[#0b674f] transition hover:bg-emerald-50" href={`/ticket?ref=${encodeURIComponent(booking.reference)}`} onClick={onTicket}>View ticket</a>
        <a className="rounded-lg border border-emerald-900/15 bg-white px-3.5 py-2 text-xs font-black text-[#0b674f] transition hover:bg-emerald-50" href="/#routes">Rebook</a>
        {!completed && !cancelled && <button className={`rounded-lg border px-3.5 py-2 text-xs font-black transition ${alertsEnabled ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-900/15 bg-white text-[#0b674f] hover:bg-emerald-50"}`} onClick={onToggleAlerts} type="button">{alertsEnabled ? "Alerts on" : "Get alerts"}</button>}
        {completed && <button className="rounded-lg border border-emerald-900/15 bg-white px-3.5 py-2 text-xs font-black text-[#0b674f] transition hover:bg-emerald-50" onClick={onRate} type="button">{rating ? "Update rating" : "Rate trip"}</button>}
        {!completed && !cancelled && (
          <button className="ml-auto px-2 py-2 text-xs font-bold text-rose-600 hover:text-rose-800" onClick={onCancel} type="button">Cancel trip</button>
        )}
      </div>
    </article>
  );
}

function RouteStop({ align = "left", label, marker }: { align?: "left" | "right"; label: string; marker: string }) {
  return (
    <div className={align === "right" ? "text-right" : "text-left"}>
      <span className="text-xs font-black text-[#0b674f]">{marker}</span>
      <p className="mt-1 text-sm font-black sm:text-base">{label}</p>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 text-sm font-black text-slate-800">{value}</p></div>;
}

function formatBookingDate(value?: string) {
  if (!value) return "Today";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  const labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${labels[month - 1]}`;
}

function TicketQr({ bookingId, paymentStatus, reference, status }: { bookingId: string; paymentStatus: PaymentStatus; reference: string; status: string }) {
  return <TicketQrCode bookingId={bookingId} paymentStatus={paymentStatus} reference={reference} size={80} status={status} />;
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
  const title = tab === "completed" ? "No completed journeys yet" : tab === "cancelled" ? "No cancelled trips" : "No upcoming trip";
  const description = tab === "completed"
    ? "Trips you have taken will appear here."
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

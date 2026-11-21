"use client";

import { FormEvent, useEffect, useState } from "react";
import { TicketQrCode } from "@/components/ticket-qr";
import { createClient } from "@/lib/supabase/client";

type Ticket = {
  reference: string;
  route: string;
  departure: string;
  seat: string;
  fare: number;
  coach?: string;
  status: string;
  passengers?: number;
  paymentMethod?: string;
};

export default function TicketPage() {
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [searched, setSearched] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("ref") ?? localStorage.getItem("addisgo-last-ticket") ?? "";
    setCode(reference);
    if (reference) void findTicket(reference);
  }, []);

  async function findTicket(reference: string) {
    const { data: sessionData } = await createClient().auth.getSession();
    if (!sessionData.session) { setTicket(null); setSearched(true); return; }
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/bookings/me`, { headers: { Authorization: `Bearer ${sessionData.session.access_token}` } });
      const data = await response.json().catch(() => []);
      if (!response.ok) throw new Error();
      const match = (Array.isArray(data) ? data : []).find((item) => String(item.booking_reference ?? "").toUpperCase() === reference.trim().toUpperCase()) as Record<string, unknown> | undefined;
      const trip = match?.trips as Record<string, unknown> | null;
      const route = trip?.routes as Record<string, unknown> | null;
      const departureAt = typeof trip?.departure_at === "string" ? trip.departure_at : "";
      setTicket(match ? {
        reference: String(match.booking_reference),
        route: `${route?.origin ?? "Addis Ababa"} → ${route?.destination ?? "Destination"}`,
        departure: departureAt ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(departureAt)) : "To be confirmed",
        seat: typeof match.seat_number === "string" ? match.seat_number : "—",
        fare: Number(match.total_amount ?? 0),
        coach: typeof trip?.coach_name === "string" ? trip.coach_name : undefined,
        status: typeof match.status === "string" ? `${match.status.slice(0, 1).toUpperCase()}${match.status.slice(1)}` : "Confirmed",
        passengers: 1,
      } : null);
    } catch {
      setTicket(null);
    } finally {
      setSearched(true);
    }
  }

  async function handleFind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCopied(false);
    await findTicket(code);
    localStorage.setItem("addisgo-last-ticket", code.trim().toUpperCase());
  }

  async function copyReference() {
    if (!ticket) return;
    await navigator.clipboard.writeText(ticket.reference);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  function downloadReceipt() {
    if (!ticket) return;

    const receipt = [
      "ADDISGO DIGITAL RECEIPT",
      "-----------------------",
      `Reference: ${ticket.reference}`,
      `Route: ${ticket.route}`,
      `Departure: ${ticket.departure}`,
      `Seat(s): ${ticket.seat}`,
      `Passengers: ${getPassengerCount(ticket)}`,
      `Coach: ${ticket.coach ?? "Assigned before departure"}`,
      `Amount: ETB ${ticket.fare}`,
      `Payment: ${ticket.paymentMethod ?? "Telebirr"}`,
      `Status: ${ticket.status}`,
      "-----------------------",
      "Thank you for travelling with AddisGo.",
    ].join("\n");

    const url = URL.createObjectURL(new Blob([receipt], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `AddisGo-${ticket.reference}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function addToCalendar() {
    if (!ticket) return;
    const travelDate = new Date().toISOString().slice(0, 10);
    const start = `${travelDate.replaceAll("-", "")}T${ticket.departure.replace(":", "")}00`;
    const end = `${travelDate.replaceAll("-", "")}T235900`;
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//AddisGo//Ticket//EN",
      "BEGIN:VEVENT",
      `UID:${ticket.reference}@addisgo`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:AddisGo · ${ticket.route}`,
      `DESCRIPTION:Booking ${ticket.reference}. Seat ${ticket.seat}. Keep your QR ticket ready for boarding.`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `AddisGo-${ticket.reference}.ics`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function shareTicket() {
    if (!ticket) return;
    const url = `${window.location.origin}/ticket?ref=${encodeURIComponent(ticket.reference)}`;
    try {
      if (navigator.share) await navigator.share({ title: "AddisGo ticket", text: `${ticket.route} · ${ticket.reference}`, url });
      else await navigator.clipboard.writeText(url);
      setShared(true);
      window.setTimeout(() => setShared(false), 1800);
    } catch {
      // Sharing can be dismissed by the rider without treating it as an error.
    }
  }

  return (
    <main className="min-h-screen bg-[#f2f6f2] text-[#102a24] print:bg-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">A</span>
            <span className="text-xl font-black">AddisGo</span>
          </a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5">
            <a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a>
            <a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/bookings">My trips</a>
            <span className="rounded-full bg-white/15 px-3 py-2">Ticket centre</span>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12 print:max-w-none print:p-0">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] print:block">
          <div>
            <div className="print:hidden">
              <p className="text-xs font-black tracking-[0.22em] text-[#df6b35]">TICKET CENTRE</p>
              <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Your digital boarding pass</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">Find your booking, show the QR-style pass at boarding, or save a receipt for your records.</p>

              <form className="mt-6 flex max-w-2xl gap-2 rounded-2xl border border-emerald-950/10 bg-white p-2 shadow-sm" onSubmit={handleFind}>
                <input
                  aria-label="Ticket reference"
                  className="min-w-0 flex-1 rounded-xl px-3 py-3 font-bold uppercase outline-none placeholder:normal-case placeholder:font-medium focus:bg-emerald-50/60"
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="Enter ticket reference"
                  value={code}
                />
                <button className="rounded-xl bg-[#0b674f] px-5 font-black text-white transition hover:bg-[#074d3c]" type="submit">Find ticket</button>
              </form>
            </div>

            {ticket ? (
              <TicketCard
                copied={copied}
                onCopy={copyReference}
                onCalendar={addToCalendar}
                onDownload={downloadReceipt}
                onPrint={() => window.print()}
                onShare={shareTicket}
                shared={shared}
                ticket={ticket}
              />
            ) : searched ? (
              <TicketNotFound reference={code} />
            ) : (
              <TicketStart />
            )}
          </div>

          <aside className="space-y-4 print:hidden">
            <div className="rounded-[24px] bg-[#083f33] p-6 text-white shadow-xl">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/10 text-xl">✓</span>
              <h2 className="mt-5 text-xl font-black">Ready for boarding</h2>
              <ol className="mt-4 space-y-4 text-sm text-emerald-50/80">
                <Step number="1" text="Keep this pass available on your phone." />
                <Step number="2" text="Arrive at least 15 minutes before departure." />
                <Step number="3" text="Show the ticket reference to the conductor." />
              </ol>
            </div>
            <a className="flex items-center justify-between rounded-[24px] border border-emerald-950/10 bg-white p-5 font-black text-[#0b674f] shadow-sm transition hover:-translate-y-0.5" href="/bookings">
              <span><small className="block text-xs font-bold text-slate-400">NEED MORE DETAILS?</small>Open My Trips</span>
              <span className="text-xl">→</span>
            </a>
          </aside>
        </div>
      </section>
    </main>
  );
}

function TicketCard({ copied, onCalendar, onCopy, onDownload, onPrint, onShare, shared, ticket }: { copied: boolean; onCalendar: () => void; onCopy: () => void; onDownload: () => void; onPrint: () => void; onShare: () => void; shared: boolean; ticket: Ticket }) {
  const [origin, destination] = ticket.route.split(/\s*(?:→|to|-)\s*/).filter(Boolean);
  const cancelled = ticket.status === "Cancelled";

  return (
    <section className="adaptive-card mt-7 rounded-[30px] border border-emerald-950/10 bg-white shadow-[0_22px_60px_rgba(8,63,51,0.14)] print:mt-0 print:border print:shadow-none">
      <div className="relative overflow-hidden bg-gradient-to-br from-[#063d31] via-[#08624b] to-[#0a8160] px-5 pb-7 pt-6 text-white sm:px-8 sm:pt-8">
        <div className="absolute -right-16 -top-24 h-60 w-60 rounded-full border-[34px] border-white/5" />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-black tracking-[0.22em] text-[#f7c844]">ADDISGO · DIGITAL TICKET</p>
            <h2 className="mt-3 text-2xl font-black">Boarding pass</h2>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-black ${cancelled ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"}`}>{ticket.status}</span>
        </div>

        <div className="relative mt-8 flex items-center gap-3 sm:gap-5">
          <TicketStop label={origin || "Addis Ababa"} marker="●" />
          <div className="min-w-8 flex-1 border-t-2 border-dashed border-white/40" />
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/15 text-xl">🚌</span>
          <div className="min-w-8 flex-1 border-t-2 border-dashed border-white/40" />
          <TicketStop align="right" label={destination || "Destination"} marker="◆" />
        </div>
      </div>

      <div className="relative px-5 py-7 sm:px-8">
        <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-[#f2f6f2] print:bg-white" />
        <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-[#f2f6f2] print:bg-white" />
        <div className="absolute left-5 right-5 top-0 border-t-2 border-dashed border-slate-200 sm:left-8 sm:right-8" />

        <div className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-4">
          <TicketInfo label="Departure" value={ticket.departure} />
          <TicketInfo label="Seat(s)" value={ticket.seat} />
          <TicketInfo label="Passengers" value={String(getPassengerCount(ticket))} />
          <TicketInfo label="Total paid" value={`ETB ${ticket.fare}`} />
          <TicketInfo label="Coach" value={ticket.coach ?? "To be assigned"} />
          <TicketInfo label="Payment" value={ticket.paymentMethod ?? "Telebirr"} />
          <TicketInfo label="Payment status" value={cancelled ? "Review required" : "Paid"} />
          <TicketInfo label="Ticket type" value="Mobile e-ticket" />
        </div>

        <div className="mt-7 flex flex-col items-center justify-between gap-5 rounded-2xl bg-[#eef6f0] p-5 sm:flex-row">
          <div className="text-center sm:text-left">
            <p className="text-[10px] font-black tracking-[0.16em] text-slate-500">BOOKING REFERENCE</p>
            <p className="mt-1.5 font-mono text-xl font-black tracking-wider">{ticket.reference}</p>
            <button className="mt-2 text-xs font-black text-[#0b674f] underline decoration-emerald-300 underline-offset-4 print:hidden" onClick={onCopy} type="button">{copied ? "Copied!" : "Copy reference"}</button>
          </div>
          <TicketCode reference={ticket.reference} />
        </div>
      </div>

      <div className="adaptive-card-actions border-t border-slate-100 bg-[#fbfcfa] px-5 py-4 sm:px-8 print:hidden">
        <button className="rounded-xl bg-[#0b674f] px-4 py-2.5 text-sm font-black text-white hover:bg-[#074d3c]" onClick={onDownload} type="button">Download receipt</button>
        <button className="rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] hover:bg-emerald-50" onClick={onPrint} type="button">Print ticket</button>
        <button className="rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] hover:bg-emerald-50" onClick={onCalendar} type="button">Add to calendar</button>
        <button className="rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] hover:bg-emerald-50" onClick={onShare} type="button">{shared ? "Link copied" : "Share ticket"}</button>
        <a className="rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] hover:bg-emerald-50" href="/bookings">Back to My Trips</a>
      </div>
    </section>
  );
}

function TicketStop({ align = "left", label, marker }: { align?: "left" | "right"; label: string; marker: string }) {
  return <div className={align === "right" ? "text-right" : "text-left"}><span className="text-xs font-black text-[#f7c844]">{marker}</span><p className="mt-1 text-sm font-black sm:text-lg">{label}</p></div>;
}

function TicketInfo({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[10px] font-black tracking-[0.14em] text-slate-400">{label.toUpperCase()}</p><p className="mt-1.5 text-sm font-black text-slate-800 sm:text-base">{value}</p></div>;
}

function TicketCode({ reference }: { reference: string }) {
  return <TicketQrCode reference={reference} size={96} />;
}

function Step({ number, text }: { number: string; text: string }) {
  return <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 font-black text-[#f7c844]">{number}</span><span className="pt-1">{text}</span></li>;
}

function TicketNotFound({ reference }: { reference: string }) {
  return (
    <div className="mt-7 rounded-[26px] border border-amber-200 bg-amber-50 p-8 text-center text-amber-950">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-2xl shadow-sm">?</span>
      <h2 className="mt-4 text-xl font-black">Ticket not found</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-amber-900/70">We could not find “{reference || "that reference"}”. Check the code from your confirmation card or open My Trips.</p>
      <a className="mt-5 inline-block rounded-xl bg-amber-900 px-5 py-3 text-sm font-black text-white" href="/bookings">Open My Trips</a>
    </div>
  );
}

function TicketStart() {
  return (
    <div className="mt-7 rounded-[30px] border border-dashed border-emerald-900/20 bg-white p-10 text-center shadow-sm">
      <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-3xl">⌖</span>
      <h2 className="mt-4 text-xl font-black">Find your ticket</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">Enter your booking reference, or open a confirmed trip from My Trips.</p>
      <a className="mt-5 inline-block rounded-xl bg-[#0b674f] px-5 py-3 text-sm font-black text-white" href="/bookings">Open My Trips</a>
    </div>
  );
}

function getPassengerCount(ticket: Ticket) {
  return ticket.passengers ?? Math.max(1, ticket.seat.split(",").length);
}

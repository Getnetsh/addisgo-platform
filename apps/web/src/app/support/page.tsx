"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type HelpCategory = "All" | "Booking" | "Payment" | "Journey" | "Accessibility";
type RequestType = "General help" | "Lost property" | "Payment issue" | "Accessibility support";

type SupportRequestRecord = {
  id: string;
  reference?: string;
  request_type?: string;
  booking_reference?: string | null;
  message: string;
  status: string;
  refund_request_status?: string | null;
  payment_refund_status?: string | null;
  created_at: string;
};

const helpTopics = [
  { category: "Booking", icon: "🎫", title: "Change or cancel a booking", text: "Manage an upcoming journey from My Trips. Cancelled tickets remain visible in your history." },
  { category: "Payment", icon: "◈", title: "Payment, refunds, and settlement", text: "Refund review (refund_requests) is separate from payment provider settlement (payment_refunds). Approval happens before funds are settled." },
  { category: "Journey", icon: "🚌", title: "Track a bus", text: "Open an upcoming trip and select Track bus to see route progress and estimated arrival." },
  { category: "Journey", icon: "▣", title: "Boarding and luggage", text: "Arrive early, keep your ticket ready, and follow the operator's boarding instructions." },
  { category: "Accessibility", icon: "♿", title: "Accessible travel", text: "Request boarding assistance before travel and review accessibility information on journey details." },
  { category: "Booking", icon: "↻", title: "Missing ticket", text: "Use the Ticket Centre with the reference shown in your booking confirmation." },
] as const;

const faqs = [
  ["Where can I find my ticket?", "Open My Trips, select the journey, then choose View ticket. You can also search by booking reference in the Ticket Centre."],
  ["How early should I arrive?", "For city buses, be at the stop before the scheduled time. For long-distance coaches, arrive at least 30 minutes early."],
  ["What happens if service is delayed?", "Service updates appear with the journey. Keep notifications enabled in your profile for future real-time alerts."],
  ["What is the difference between refund request status and payment settlement?", "A refund request (refund_requests) tracks operator review: requested, reviewing, approved, or rejected. Payment settlement (payment_refunds) tracks the actual provider transfer: pending, settled, or failed after approval."],
] as const;

export default function SupportPage() {
  const [category, setCategory] = useState<HelpCategory>("All");
  const [query, setQuery] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestType, setRequestType] = useState<RequestType>("General help");
  const [submittedReference, setSubmittedReference] = useState("");
  const [myRequests, setMyRequests] = useState<SupportRequestRecord[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const { data: sessionData } = await createClient().auth.getSession();
        if (!sessionData.session) return;
        const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/api\/v1\/?$/, "");
        const response = await fetch(`${apiBase}/api/v1/support-requests/me`, {
          headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
        });
        if (!response.ok) return;
        const body = await response.json().catch(() => []);
        if (Array.isArray(body)) setMyRequests(body as SupportRequestRecord[]);
      } catch {
        // Ignore when offline or unauthenticated
      }
    })();
  }, [submittedReference]);

  const visibleTopics = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return helpTopics.filter((topic) =>
      (category === "All" || topic.category === category) &&
      (!needle || `${topic.title} ${topic.text}`.toLowerCase().includes(needle)),
    );
  }, [category, query]);

  return (
    <main className="rider-page support-page min-h-screen bg-[#f3f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span><span className="text-xl font-black">SholGo</span></a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5"><a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a><a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/bookings">My trips</a><span className="rounded-full bg-white/15 px-3 py-2">Help</span></nav>
        </div>
      </header>

      <section className="bg-gradient-to-br from-[#064334] via-[#087056] to-[#0a8964] px-4 py-8 text-white sm:px-6 sm:py-10">
        <div className="mx-auto max-w-4xl text-center">
          <p className="text-xs font-black tracking-[0.22em] text-[#f7c844]">SHOLGO SUPPORT</p>
          <h1 className="mt-3 text-3xl font-black sm:text-5xl">How can we help your journey?</h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-6 text-emerald-50/80 sm:text-base">Find quick answers, manage common travel issues, or send a support request to the SholGo team.</p>
          <label className="mx-auto mt-7 flex max-w-2xl items-center gap-3 rounded-2xl bg-white p-2 pl-4 text-left shadow-2xl">
            <span className="text-xl text-[#0b674f]">⌕</span>
            <input aria-label="Search help" className="min-w-0 flex-1 py-3 font-semibold text-slate-800 outline-none placeholder:font-medium" onChange={(event) => setQuery(event.target.value)} placeholder="Search bookings, payments, tracking…" value={query} />
            {query && <button className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-black text-slate-500" onClick={() => setQuery("")} type="button">Clear</button>}
          </label>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6">
        {submittedReference && <div className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status"><span><strong>Support request created.</strong> Your demo reference is {submittedReference}.</span><button className="text-lg" onClick={() => setSubmittedReference("")} type="button">×</button></div>}

        <div className="grid gap-5 md:grid-cols-3">
          <SupportAction icon="⚡" title="Quick support request" text="Describe a booking, payment, or journey issue." action="Start request" onClick={() => { setRequestType("General help"); setRequestOpen(true); }} />
          <SupportLink href="/bookings" icon="🎫" title="Manage my trip" text="View tickets, track a bus, rebook, or cancel." action="Open My Trips" />
          <SupportAction icon="♿" title="Travel assistance" text="Request boarding or accessibility support before your journey." action="Request assistance" onClick={() => { setRequestType("Accessibility support"); setRequestOpen(true); }} />
        </div>

        <div className="mt-10 rounded-[24px] border border-emerald-950/10 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-xs font-black tracking-[0.18em] text-[#df6b35]">REFUND & SETTLEMENT TRANSPARENCY</p>
          <h2 className="mt-1 text-xl font-black">Request review vs. payment settlement</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-[#fafbf9] p-4">
              <p className="text-xs font-black tracking-wider text-[#0b674f]">1. SUPPORT / REFUND REQUEST (refund_requests)</p>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">Tracks support and operator review: <strong>requested</strong> → <strong>reviewing</strong> → <strong>approved</strong> or <strong>rejected</strong>. Approval does not mean funds have transferred yet.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-[#fafbf9] p-4">
              <p className="text-xs font-black tracking-wider text-[#df6b35]">2. PAYMENT SETTLEMENT (payment_refunds)</p>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">Tracks actual money movement with the payment provider after approval: <strong>pending</strong> → <strong>settled</strong> or <strong>failed</strong>.</p>
            </div>
          </div>
          {myRequests.length > 0 && (
            <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
              <p className="text-xs font-black tracking-wider text-slate-500">YOUR RECENT REQUESTS</p>
              {myRequests.slice(0, 5).map((item) => (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm" key={item.id}>
                  <div>
                    <p className="font-black">{item.reference ?? item.request_type ?? "Support request"} {item.booking_reference ? `· ${item.booking_reference}` : ""}</p>
                    <p className="text-xs text-slate-500">{item.message}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs font-black">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">
                      Request: {item.refund_request_status ?? item.status}
                    </span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-900">
                      Settlement: {item.payment_refund_status ?? "not initiated"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-10 flex flex-wrap gap-2" role="tablist" aria-label="Help categories">
          {(["All", "Booking", "Payment", "Journey", "Accessibility"] as HelpCategory[]).map((item) => <button aria-selected={category === item} className={`rounded-full px-4 py-2 text-sm font-black transition ${category === item ? "bg-[#0b674f] text-white shadow" : "border border-emerald-950/10 bg-white text-slate-600 hover:border-emerald-300"}`} key={item} onClick={() => setCategory(item)} role="tab" type="button">{item}</button>)}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleTopics.map((topic) => <article className="group relative min-h-[150px] overflow-hidden rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-sm transition hover:-translate-y-1 hover:border-emerald-700/20 hover:shadow-lg" key={topic.title}><div className="absolute right-0 top-0 h-16 w-16 rounded-bl-full bg-emerald-50/50" /><span className="relative grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-base text-[#0b674f]">{topic.icon}</span><p className="mt-3 text-[10px] font-black tracking-wider text-[#df6b35]">{topic.category.toUpperCase()}</p><h2 className="mt-1 text-[15px] font-black leading-tight">{topic.title}</h2><p className="mt-1.5 text-xs leading-5 text-slate-500">{topic.text}</p></article>)}
        </div>
        {!visibleTopics.length && <div className="mt-6 rounded-[22px] border border-dashed border-emerald-900/20 bg-white p-9 text-center"><h2 className="text-xl font-black">No help topic matched</h2><p className="mt-2 text-sm text-slate-500">Try a different phrase or send a support request.</p><button className="mt-5 rounded-xl bg-[#0b674f] px-5 py-3 text-sm font-black text-white" onClick={() => { setRequestType("General help"); setRequestOpen(true); }} type="button">Contact support</button></div>}

        <div className="mt-12 grid gap-6 lg:grid-cols-[1fr_360px]">
          <section className="rounded-[26px] border border-emerald-950/10 bg-white p-5 shadow-sm sm:p-7">
            <p className="text-xs font-black tracking-[0.18em] text-[#df6b35]">COMMON QUESTIONS</p><h2 className="mt-2 text-2xl font-black">Answers before you travel</h2>
            <div className="mt-5 divide-y divide-slate-100">{faqs.map(([question, answer], index) => <div key={question}><button aria-expanded={openFaq === index} className="flex w-full items-center justify-between gap-4 py-4 text-left font-black" onClick={() => setOpenFaq(openFaq === index ? null : index)} type="button"><span>{question}</span><span className="text-xl text-[#0b674f]">{openFaq === index ? "−" : "+"}</span></button>{openFaq === index && <p className="pb-5 pr-8 text-sm leading-6 text-slate-500">{answer}</p>}</div>)}</div>
          </section>
          <aside className="h-fit rounded-[26px] bg-[#102f28] p-6 text-white shadow-xl"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-2xl">!</span><p className="mt-5 text-xs font-black tracking-[0.17em] text-[#f7c844]">URGENT SAFETY</p><h2 className="mt-2 text-2xl font-black">Need immediate help?</h2><p className="mt-3 text-sm leading-6 text-emerald-50/75">If there is immediate danger or a medical emergency, contact local emergency services or ask station staff for help. SholGo support requests are not monitored as an emergency channel.</p></aside>
        </div>
      </section>

      {requestOpen && <SupportRequestDialog initialType={requestType} onClose={() => setRequestOpen(false)} onSubmitted={(reference) => { setRequestOpen(false); setSubmittedReference(reference); }} />}
    </main>
  );
}

function SupportAction({ action, icon, onClick, text, title }: { action: string; icon: string; onClick: () => void; text: string; title: string }) { return <article className="relative min-h-[158px] rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-sm"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-base text-[#0b674f]">{icon}</span><h2 className="mt-3 text-[15px] font-black leading-tight">{title}</h2><p className="mt-1.5 text-xs leading-5 text-slate-500">{text}</p><button className="mt-3 min-h-8 text-xs font-black text-[#0b674f]" onClick={onClick} type="button">{action} →</button></article>; }
function SupportLink({ action, href, icon, text, title }: { action: string; href: string; icon: string; text: string; title: string }) { return <article className="relative min-h-[158px] rounded-2xl border border-emerald-950/10 bg-white p-4 shadow-sm"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-base text-[#0b674f]">{icon}</span><h2 className="mt-3 text-[15px] font-black leading-tight">{title}</h2><p className="mt-1.5 text-xs leading-5 text-slate-500">{text}</p><a className="mt-3 inline-block min-h-8 text-xs font-black text-[#0b674f]" href={href}>{action} →</a></article>; }

function SupportRequestDialog({ initialType, onClose, onSubmitted }: { initialType: RequestType; onClose: () => void; onSubmitted: (reference: string) => void }) {
  const [type, setType] = useState<RequestType>(initialType);
  const [bookingReference, setBookingReference] = useState("");
  const [message, setMessage] = useState("");
  const [assistance, setAssistance] = useState("Boarding assistance");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (message.trim().length < 10) return;
    const reference = `SUP-${Date.now().toString().slice(-6)}`;
    const current = JSON.parse(localStorage.getItem("addisgo-support-requests") ?? "[]") as unknown[];
    localStorage.setItem("addisgo-support-requests", JSON.stringify([{ reference, type, bookingReference, message, assistance: type === "Accessibility support" ? assistance : undefined, status: "Received", createdAt: new Date().toISOString() }, ...current]));
    onSubmitted(reference);
  }

  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#05271f]/55 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label="Support request"><form className="w-full max-w-xl rounded-t-[28px] bg-white p-6 shadow-2xl sm:rounded-[28px] sm:p-7" onSubmit={submit}><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black tracking-widest text-[#df6b35]">CUSTOMER SUPPORT</p><h2 className="mt-2 text-2xl font-black">How can we help?</h2><p className="mt-2 text-sm text-slate-500">Support/refund requests (refund_requests) are reviewed separately from payment provider settlement (payment_refunds).</p></div><button aria-label="Close support request" className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-lg" onClick={onClose} type="button">×</button></div><label className="mt-6 block text-sm font-black">Request type<select className="mt-2 w-full rounded-xl border border-slate-200 bg-[#fafbf9] px-4 py-3 outline-none focus:border-[#0b674f]" onChange={(event) => setType(event.target.value as RequestType)} value={type}>{(["General help", "Lost property", "Payment issue", "Accessibility support"] as RequestType[]).map((item) => <option key={item}>{item}</option>)}</select></label>{type === "Accessibility support" && <label className="mt-4 block text-sm font-black">Assistance needed<select className="mt-2 w-full rounded-xl border border-slate-200 bg-[#fafbf9] px-4 py-3 outline-none focus:border-[#0b674f]" onChange={(event) => setAssistance(event.target.value)} value={assistance}>{["Boarding assistance", "Mobility support", "Visual or hearing support", "Luggage assistance", "Other travel support"].map((item) => <option key={item}>{item}</option>)}</select><span className="mt-2 block text-xs font-medium leading-5 text-slate-500">For a real service, requests should be made before travel. This demo keeps your request on this device only.</span></label>}<label className="mt-4 block text-sm font-black">Booking reference <span className="font-medium text-slate-400">(optional)</span><input className="mt-2 w-full rounded-xl border border-slate-200 bg-[#fafbf9] px-4 py-3 font-semibold uppercase outline-none focus:border-[#0b674f]" onChange={(event) => setBookingReference(event.target.value)} placeholder="AG-..." value={bookingReference} /></label><label className="mt-4 block text-sm font-black">Tell us what happened<textarea className="mt-2 min-h-28 w-full resize-none rounded-xl border border-slate-200 bg-[#fafbf9] px-4 py-3 leading-6 outline-none focus:border-[#0b674f]" minLength={10} onChange={(event) => setMessage(event.target.value)} placeholder="Include the journey, time, and what help you need." required value={message} /></label><button className="mt-5 w-full rounded-xl bg-[#0b674f] py-3.5 font-black text-white disabled:opacity-50" disabled={message.trim().length < 10} type="submit">Create support request</button></form></div>;
}

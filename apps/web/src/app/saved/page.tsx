"use client";

import { useEffect, useMemo, useState } from "react";
import type { ServiceType, Trip } from "@addisgo/types";
import { createClient } from "@/lib/supabase/client";

type SavedJourney = { id: string; journey: Trip; alerts_enabled: boolean };

export default function SavedJourneysPage() {
  const [savedJourneys, setSavedJourneys] = useState<SavedJourney[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<"all" | ServiceType>("all");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void (async () => {
      const { data } = await createClient().auth.getSession();
      if (!data.session) { setLoaded(true); return; }
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/saved-journeys`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
        const body = await response.json().catch(() => []);
        if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Saved journeys could not be loaded.");
        setSavedJourneys((Array.isArray(body) ? body : []).filter((item): item is SavedJourney => typeof item.id === "string" && item.journey && typeof item.journey === "object"));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Saved journeys could not be loaded.");
      } finally { setLoaded(true); }
    })();
  }, []);

  const visible = useMemo(
    () => savedJourneys.filter((item) => filter === "all" || item.journey.service === filter),
    [filter, savedJourneys],
  );

  async function removeTrip(savedId: string) {
    const { data } = await createClient().auth.getSession();
    if (!data.session) return;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/saved-journeys/${savedId}`, { method: "DELETE", headers: { Authorization: `Bearer ${data.session.access_token}` } });
      if (!response.ok) throw new Error("Could not remove this saved journey.");
      setSavedJourneys((current) => current.filter((item) => item.id !== savedId));
      setNotice("Saved journey removed.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not remove this saved journey."); }
  }

  function searchTrip(trip: Trip) {
    localStorage.setItem("addisgo-saved-search", JSON.stringify({ service: trip.service, origin: trip.origin, destination: trip.destination }));
    window.location.href = "/#routes";
  }

  async function toggleAlerts(saved: SavedJourney) {
    const { data } = await createClient().auth.getSession();
    if (!data.session) return;
    const enabled = !saved.alerts_enabled;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/saved-journeys/${saved.id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ alerts_enabled: enabled }) });
      if (!response.ok) throw new Error("Could not update route alerts.");
      setSavedJourneys((current) => current.map((item) => item.id === saved.id ? { ...item, alerts_enabled: enabled } : item));
      setNotice(enabled ? `Route alerts turned on for ${saved.journey.label}.` : `Route alerts turned off for ${saved.journey.label}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not update route alerts."); }
  }

  return (
    <main className="rider-page min-h-screen bg-[#f3f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"><a className="flex items-center gap-2.5" href="/"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span><span className="text-xl font-black">SholGo</span></a><nav className="flex items-center gap-2 text-sm font-bold sm:gap-5"><a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a><a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/bookings">My trips</a><span className="rounded-full bg-white/15 px-3 py-2">Saved</span></nav></div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
        <div className="overflow-hidden rounded-[28px] bg-gradient-to-br from-[#063d31] to-[#0a8060] p-6 text-white shadow-xl sm:p-8"><p className="text-xs font-black tracking-[0.2em] text-[#f7c844]">QUICK ACCESS</p><div className="mt-2 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><h1 className="text-3xl font-black sm:text-4xl">Saved journeys</h1><p className="mt-2 max-w-xl text-sm leading-6 text-emerald-50/80">Keep frequent city routes and long-distance journeys ready for faster planning.</p></div><a className="w-fit rounded-xl bg-white px-5 py-3 text-sm font-black text-[#0b674f]" href="/#routes">+ Find a journey</a></div></div>

        {notice && <div className="mt-5 flex justify-between rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800" role="status"><span>✓ {notice}</span><button onClick={() => setNotice("")} type="button">×</button></div>}

        <div className="mt-5 flex flex-wrap items-center gap-3"><div className="flex w-fit rounded-2xl border border-emerald-950/10 bg-white p-1.5 shadow-sm" role="tablist" aria-label="Saved journey type">{(["all", "city", "intercity"] as const).map((item) => <button aria-selected={filter === item} className={`rounded-xl px-4 py-2 text-sm font-black ${filter === item ? "bg-[#0b674f] text-white" : "text-slate-500"}`} key={item} onClick={() => setFilter(item)} role="tab" type="button">{item === "all" ? "All" : item === "city" ? "City bus" : "Long distance"}</button>)}</div><span className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-black text-[#0b674f]">🔔 {savedJourneys.filter((item) => item.alerts_enabled).length} route alerts on</span></div>

        {!loaded ? <div className="mt-6 h-56 animate-pulse rounded-[24px] bg-emerald-900/10" /> : visible.length ? <div className="mt-5 grid gap-3 lg:grid-cols-2">{visible.map((saved) => <SavedCard alertEnabled={saved.alerts_enabled} key={saved.id} onAlertToggle={() => toggleAlerts(saved)} onRemove={() => removeTrip(saved.id)} onSearch={() => searchTrip(saved.journey)} trip={saved.journey} />)}</div> : <EmptySaved filtered={filter !== "all"} />}
      </section>
    </main>
  );
}

function SavedCard({ alertEnabled, onAlertToggle, onRemove, onSearch, trip }: { alertEnabled: boolean; onAlertToggle: () => void; onRemove: () => void; onSearch: () => void; trip: Trip }) {
  return <article className="rounded-2xl border border-emerald-950/10 bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-700/20 hover:shadow-md"><div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap gap-1.5"><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-black text-[#0b674f]">{trip.service === "city" ? "CITY BUS" : "LONG DISTANCE"}</span><span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-800">{trip.tag}</span></div><h2 className="mt-2 text-base font-black">{trip.origin} <span className="text-[#0b674f]">→</span> {trip.destination}</h2><p className="mt-0.5 text-[11px] text-slate-500">{trip.operator} · {trip.label}</p></div><button aria-label="Remove saved journey" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-50 text-sm text-amber-500" onClick={onRemove} type="button">★</button></div><div className="mt-3 grid grid-cols-4 gap-2 rounded-xl bg-[#f5f8f5] p-2.5"><Fact label="Departs" value={trip.departure} /><Fact label="Arrives" value={trip.arrival} /><Fact label="Duration" value={trip.duration} /><Fact label="Fare" value={`ETB ${trip.fare}`} /></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><button aria-pressed={alertEnabled} className={`rounded-lg px-3 py-1.5 text-[11px] font-black ${alertEnabled ? "bg-amber-50 text-amber-800" : "border border-emerald-900/15 text-[#0b674f]"}`} onClick={onAlertToggle} type="button">{alertEnabled ? "🔔 Alerts on" : "🔕 Get alerts"}</button><button className="rounded-lg bg-[#0b674f] px-3 py-1.5 text-[11px] font-black text-white" onClick={onSearch} type="button">Search route →</button></div></article>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><p className="text-[10px] font-black tracking-wide text-slate-400">{label.toUpperCase()}</p><p className="mt-1 text-sm font-black">{value}</p></div>; }
function EmptySaved({ filtered }: { filtered: boolean }) { return <div className="mt-6 rounded-[26px] border border-dashed border-emerald-900/20 bg-white p-10 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-50 text-3xl text-amber-500">☆</span><h2 className="mt-4 text-xl font-black">{filtered ? "No saved journeys in this category" : "Save journeys for faster travel"}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">Use the star on any search result to keep your frequent routes here.</p><a className="mt-5 inline-block rounded-xl bg-[#0b674f] px-5 py-3 text-sm font-black text-white" href="/#routes">Explore routes</a></div>; }

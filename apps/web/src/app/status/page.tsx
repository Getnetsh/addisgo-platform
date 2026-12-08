"use client";

import { useEffect, useMemo, useState } from "react";

type ServiceFilter = "All services" | "City bus" | "Long distance";
type Severity = "good" | "minor" | "major";

type ServiceUpdate = {
  id: string;
  service: Exclude<ServiceFilter, "All services">;
  route: string;
  operator: string;
  severity: Severity;
  title: string;
  detail: string;
  updated: string;
  affectedStops?: string[];
};
type ApiServiceAlert = {
  id: string;
  service_type?: "city" | "intercity" | null;
  severity: Severity;
  title: string;
  detail: string;
  updated_at: string;
  route?: { public_code?: string; operator_name?: string } | null;
};
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export default function StatusPage() {
  const [filter, setFilter] = useState<ServiceFilter>("All services");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastChecked, setLastChecked] = useState("Checking…");
  const [serviceUpdates, setServiceUpdates] = useState<ServiceUpdate[]>([]);

  useEffect(() => {
    void loadAlerts();
  }, []);

  async function loadAlerts() {
    try {
      const response = await fetch(`${apiUrl}/service-alerts`);
      if (!response.ok) throw new Error("Service updates are unavailable.");
      const items = await response.json() as ApiServiceAlert[];
      setServiceUpdates(items.map((item) => ({
        id: item.id,
        service: item.service_type === "intercity" ? "Long distance" : "City bus",
        route: item.route?.public_code ?? "Network notice",
        operator: item.route?.operator_name ?? "AddisGo operations",
        severity: item.severity,
        title: item.title,
        detail: item.detail,
        updated: relativeTime(item.updated_at),
      })));
    } catch {
      setServiceUpdates([]);
    } finally {
      setLastChecked(formatTime(new Date()));
    }
  }

  const visibleUpdates = useMemo(
    () => serviceUpdates
      .filter((update) => (filter === "All services" || update.service === filter) && (!issuesOnly || update.severity !== "good"))
      .sort((first, second) => ({ major: 0, minor: 1, good: 2 }[first.severity] - { major: 0, minor: 1, good: 2 }[second.severity])),
    [filter, issuesOnly],
  );

  const summary = useMemo(() => ({
    good: visibleUpdates.filter((update) => update.severity === "good").length,
    minor: visibleUpdates.filter((update) => update.severity === "minor").length,
    major: visibleUpdates.filter((update) => update.severity === "major").length,
  }), [visibleUpdates]);

  async function refreshStatus() {
    setRefreshing(true);
    await loadAlerts();
    setRefreshing(false);
  }

  return (
    <main className="rider-page min-h-screen bg-[#f3f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span><span className="text-xl font-black">SholGo</span></a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5"><a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a><a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/support">Help</a><span className="rounded-full bg-white/15 px-3 py-2">Service status</span></nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
        <div className="overflow-hidden rounded-[28px] bg-gradient-to-br from-[#063d31] via-[#07624b] to-[#0a8060] p-6 text-white shadow-xl sm:p-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
            <div><div className="flex items-center gap-2 text-xs font-black tracking-[0.2em] text-[#f7c844]"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-300" /> LIVE NETWORK</div><h1 className="mt-3 text-3xl font-black sm:text-4xl">Service status</h1><p className="mt-2 max-w-xl text-sm leading-6 text-emerald-50/80">See route disruptions, boarding advice, and accessibility information before you travel.</p></div>
            <div className="flex items-center gap-3"><span className="text-xs text-emerald-100/70">Checked {lastChecked}</span><button className="rounded-xl bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] disabled:opacity-60" disabled={refreshing} onClick={refreshStatus} type="button">{refreshing ? "Refreshing…" : "↻ Refresh"}</button></div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <SummaryCard count={summary.good} label="Normal service" tone="good" />
          <SummaryCard count={summary.minor} label="Minor updates" tone="minor" />
          <SummaryCard count={summary.major} label="Major notices" tone="major" />
        </div>

        <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div><p className="text-xs font-black tracking-[0.16em] text-[#df6b35]">LATEST UPDATES</p><h2 className="mt-1 text-2xl font-black">Plan with confidence</h2></div>
          <div className="flex flex-wrap items-center gap-2"><div className="flex rounded-2xl border border-emerald-950/10 bg-white p-1.5 shadow-sm" role="tablist" aria-label="Service type">{(["All services", "City bus", "Long distance"] as ServiceFilter[]).map((item) => <button aria-selected={filter === item} className={`flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-black transition sm:px-4 sm:text-sm ${filter === item ? "bg-[#0b674f] text-white shadow" : "text-slate-500 hover:bg-slate-50"}`} key={item} onClick={() => setFilter(item)} role="tab" type="button">{item}</button>)}</div><button aria-pressed={issuesOnly} className={`rounded-full px-3 py-2 text-xs font-black transition ${issuesOnly ? "bg-[#f7c844] text-[#17352d]" : "border border-emerald-950/10 bg-white text-slate-500 hover:border-emerald-300"}`} onClick={() => setIssuesOnly((value) => !value)} type="button">{issuesOnly ? "✓ Disruptions" : "Disruptions only"}</button></div>
        </div>

        <div className="mt-5 grid gap-4">
          {visibleUpdates.map((update) => (
            <article className="overflow-hidden rounded-[20px] border border-emerald-950/10 bg-white shadow-sm transition hover:border-emerald-700/20 hover:shadow-md" key={update.id}>
              <button aria-expanded={expanded === update.id} className="grid w-full gap-3 p-4 text-left sm:grid-cols-[auto_1fr_auto] sm:items-center sm:p-5" onClick={() => setExpanded(expanded === update.id ? null : update.id)} type="button">
                <StatusIcon severity={update.severity} />
                <span><span className="flex flex-wrap items-center gap-2"><strong className="text-lg">{update.route}</strong><small className="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-500">{update.service}</small></span><span className="mt-1 block text-sm font-bold text-slate-600">{update.title}</span><span className="mt-1 block text-sm leading-6 text-slate-500">{update.detail}</span></span>
                <span className="flex items-center justify-between gap-4 sm:block sm:text-right"><small className="block text-slate-400">{update.updated}</small><span className="mt-2 inline-block text-xl text-[#0b674f]">{expanded === update.id ? "−" : "+"}</span></span>
              </button>
              {expanded === update.id && <div className="border-t border-slate-100 bg-[#fafcf9] px-4 py-4 sm:px-5"><div className="grid gap-4 sm:grid-cols-3"><StatusDetail label="Operator" value={update.operator} /><StatusDetail label="What to do" value={update.severity === "good" ? "Travel as planned" : update.severity === "minor" ? "Allow extra time" : "Ask station staff for support"} /><StatusDetail label="Affected locations" value={update.affectedStops?.join(", ") ?? "No specific stops"} /></div><div className="mt-4 flex flex-wrap gap-2"><a className="rounded-lg bg-[#0b674f] px-3 py-2 text-xs font-black text-white" href={update.severity === "major" ? "/support" : "/#routes"}>{update.severity === "major" ? "Get travel support" : "Find an alternative"}</a><a className="rounded-lg border border-emerald-900/15 bg-white px-3 py-2 text-xs font-black text-[#0b674f]" href="/notifications">Get route alerts</a></div></div>}
            </article>
          ))}
          {!visibleUpdates.length && <div className="rounded-[20px] border border-dashed border-emerald-900/20 bg-white p-10 text-center shadow-sm"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-2xl text-[#0b674f]">✓</span><h3 className="mt-4 text-lg font-black">No active service notices</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">There are no operator-published disruptions or boarding notices right now. Check again before you travel.</p></div>}
        </div>

        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <a className="flex items-center gap-4 rounded-[22px] bg-[#0b674f] p-6 text-white shadow-lg transition hover:-translate-y-0.5" href="/#routes"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10 text-2xl">⌕</span><span><strong className="block text-lg">Find another journey</strong><small className="mt-1 block text-emerald-100/75">Compare available departures and operators.</small></span><span className="ml-auto text-xl">→</span></a>
          <a className="flex items-center gap-4 rounded-[22px] border border-emerald-950/10 bg-white p-6 shadow-sm transition hover:-translate-y-0.5" href="/profile"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-2xl">🔔</span><span><strong className="block text-lg">Manage service alerts</strong><small className="mt-1 block text-slate-500">Choose which travel notifications you receive.</small></span><span className="ml-auto text-xl text-[#0b674f]">→</span></a>
        </div>
      </section>
    </main>
  );
}

function SummaryCard({ count, label, tone }: { count: number; label: string; tone: Severity }) {
  const styles = tone === "good" ? "bg-emerald-50 text-emerald-800" : tone === "minor" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700";
  const symbol = tone === "good" ? "✓" : tone === "minor" ? "!" : "×";
  return <article className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-emerald-950/10 bg-white p-3.5 shadow-sm"><span className={`grid h-10 w-10 place-items-center rounded-xl text-lg font-black ${styles}`}>{symbol}</span><div><strong className="text-xl font-black">{count}</strong><p className="mt-0.5 text-xs font-bold text-slate-500">{label}</p></div></article>;
}

function StatusIcon({ severity }: { severity: Severity }) {
  const styles = severity === "good" ? "bg-emerald-100 text-emerald-800" : severity === "minor" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-700";
  return <span className={`grid h-12 w-12 place-items-center rounded-2xl text-xl font-black ${styles}`}>{severity === "good" ? "✓" : "!"}</span>;
}

function StatusDetail({ label, value }: { label: string; value: string }) { return <div><p className="text-xs font-black tracking-wide text-slate-400">{label.toUpperCase()}</p><p className="mt-1 text-sm font-bold text-slate-700">{value}</p></div>; }
function formatTime(date: Date) { return new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(date); }
function relativeTime(value: string) {
  const timestamp = new Date(value).getTime();
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  return minutes < 1 ? "Just now" : minutes === 1 ? "1 min ago" : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)}h ago`;
}

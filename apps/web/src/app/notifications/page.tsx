"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type NotificationType = "Trip" | "Service" | "Payment" | "Account";

type RiderNotification = {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  time: string;
  read: boolean;
  actionLabel?: string;
  actionHref?: string;
};

function toRiderNotification(item: Record<string, unknown>): RiderNotification | null {
  const id = typeof item.id === "string" ? item.id : "";
  const kind = typeof item.kind === "string" ? item.kind : "";
  if (!id) return null;
  const type: NotificationType = kind === "booking_confirmed" ? "Payment" : kind === "trip_update" || kind === "departure_reminder" ? "Trip" : "Service";
  const createdAt = typeof item.created_at === "string" ? new Date(item.created_at) : null;
  return {
    id,
    type,
    title: typeof item.title === "string" ? item.title : "Travel update",
    message: typeof item.body === "string" ? item.body : "There is an update for your journey.",
    time: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "Recently",
    read: Boolean(item.read_at),
    actionLabel: item.booking_id ? "Open My Trips" : item.trip_id ? "View journey" : undefined,
    actionHref: item.booking_id || item.trip_id ? "/bookings" : undefined,
  };
}

export default function NotificationsPage() {
  const [items, setItems] = useState<RiderNotification[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<"All" | NotificationType>("All");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const { data } = await createClient().auth.getSession();
      if (!data.session) { setItems([]); setLoaded(true); return; }
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/notifications`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
        const body = await response.json().catch(() => []);
        if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Notifications could not be loaded.");
        setItems((Array.isArray(body) ? body : []).map((item) => toRiderNotification(item as Record<string, unknown>)).filter((item): item is RiderNotification => item !== null));
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Notifications could not be loaded.");
      } finally { setLoaded(true); }
    })();
  }, []);

  const visible = useMemo(
    () => items.filter((item) => (filter === "All" || item.type === filter) && (!unreadOnly || !item.read)),
    [filter, items, unreadOnly],
  );
  const unread = items.filter((item) => !item.read).length;

  async function markRead(id: string) {
    const { data } = await createClient().auth.getSession();
    if (!data.session) return;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/notifications/${id}/read`, { method: "POST", headers: { Authorization: `Bearer ${data.session.access_token}` } });
      if (!response.ok) throw new Error("Could not mark this notification as read.");
      setItems((current) => current.map((item) => item.id === id ? { ...item, read: true } : item));
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Could not update this notification."); }
  }

  async function markAllRead() {
    await Promise.all(items.filter((item) => !item.read).map((item) => markRead(item.id)));
  }

  return (
    <main className="rider-page min-h-screen bg-[#f3f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span><span className="text-xl font-black">SholGo</span></a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5"><a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a><a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/status">Service status</a><span className="rounded-full bg-white/15 px-3 py-2">Notifications</span></nav>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><p className="text-xs font-black tracking-[0.2em] text-[#df6b35]">TRAVEL UPDATES</p><h1 className="mt-2 text-3xl font-black sm:text-4xl">Notifications</h1><p className="mt-2 text-sm text-slate-500">Private booking, boarding, and journey updates from your SholGo account.</p></div>
          <button className="w-fit rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-black text-[#0b674f] shadow-sm disabled:cursor-default disabled:opacity-50" disabled={!unread} onClick={markAllRead} type="button">✓ Mark all as read</button>
        </div>

        {error && <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800" role="alert">{error}</div>}

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <Summary count={unread} label="Unread updates" icon="🔔" />
          <Summary count={items.filter((item) => item.type === "Trip").length} label="Trip messages" icon="🚌" />
          <Summary count={items.filter((item) => item.type === "Service").length} label="Service alerts" icon="!" />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Notification categories">
          {(["All", "Trip", "Service", "Payment", "Account"] as const).map((item) => <button aria-selected={filter === item} className={`whitespace-nowrap rounded-full px-3 py-2 text-xs font-black transition ${filter === item ? "bg-[#0b674f] text-white shadow" : "border border-emerald-950/10 bg-white text-slate-500 hover:border-emerald-300"}`} key={item} onClick={() => setFilter(item)} role="tab" type="button">{item}</button>)}
          <button aria-pressed={unreadOnly} className={`ml-auto rounded-full px-3 py-2 text-xs font-black transition ${unreadOnly ? "bg-[#f7c844] text-[#17352d]" : "border border-emerald-950/10 bg-white text-slate-500 hover:border-emerald-300"}`} onClick={() => setUnreadOnly((value) => !value)} type="button">{unreadOnly ? "✓ Unread only" : "Unread only"}</button>
        </div>

        {!loaded ? <div className="mt-5 h-72 animate-pulse rounded-[24px] bg-emerald-900/10" /> : visible.length ? (
          <div className="mt-5 overflow-hidden rounded-[24px] border border-emerald-950/10 bg-white shadow-sm">
            {visible.map((item) => <NotificationItem item={item} key={item.id} onRead={() => markRead(item.id)} />)}
          </div>
        ) : <div className="mt-5 rounded-[24px] border border-dashed border-emerald-900/20 bg-white p-10 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-2xl">✓</span><h2 className="mt-4 text-xl font-black">No notifications here</h2><p className="mt-2 text-sm text-slate-500">Your booking, boarding, and journey updates will appear here.</p>{unreadOnly && <button className="mt-4 text-sm font-black text-[#0b674f]" onClick={() => setUnreadOnly(false)} type="button">Show all notifications →</button>}</div>}

        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          <a className="flex items-center gap-4 rounded-[22px] bg-[#0b674f] p-5 text-white shadow-lg transition hover:-translate-y-0.5" href="/bookings"><span className="grid h-11 w-11 place-items-center rounded-xl bg-white/10 text-xl">🎫</span><span><strong className="block">Open My Trips</strong><small className="mt-1 block text-emerald-100/75">Review your upcoming journey.</small></span><span className="ml-auto text-xl">→</span></a>
          <a className="flex items-center gap-4 rounded-[22px] border border-emerald-950/10 bg-white p-5 shadow-sm transition hover:-translate-y-0.5" href="/profile"><span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-xl">⚙</span><span><strong className="block">Notification preferences</strong><small className="mt-1 block text-slate-500">Choose the alerts you want.</small></span><span className="ml-auto text-xl text-[#0b674f]">→</span></a>
        </div>
      </section>
    </main>
  );
}

function NotificationItem({ item, onRead }: { item: RiderNotification; onRead: () => void }) {
  const tone = item.type === "Service" ? "bg-amber-50 text-amber-800" : item.type === "Payment" ? "bg-blue-50 text-blue-700" : item.type === "Account" ? "bg-violet-50 text-violet-700" : "bg-emerald-50 text-emerald-800";
  const icon = item.type === "Service" ? "!" : item.type === "Payment" ? "✓" : item.type === "Account" ? "👤" : "🚌";

  return <article className={`relative grid gap-3 border-b border-slate-100 p-4 last:border-b-0 sm:grid-cols-[auto_1fr_auto] sm:items-start sm:p-5 ${item.read ? "bg-white" : "bg-emerald-50/25"}`}>
    {!item.read && <span className="absolute right-4 top-4 h-2.5 w-2.5 rounded-full bg-[#df6b35]" />}
    <span className={`grid h-10 w-10 place-items-center rounded-xl text-base font-black ${tone}`}>{icon}</span>
    <div><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-black">{item.title}</p><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-black text-slate-500">{item.type.toUpperCase()}</span></div><p className="mt-1 max-w-2xl text-sm leading-5 text-slate-500">{item.message}</p><p className="mt-1.5 text-[11px] font-bold text-slate-400">{item.time}</p></div>
    <div className="flex items-center gap-3 sm:flex-col sm:items-end">{item.actionHref && <a className="whitespace-nowrap text-xs font-black text-[#0b674f]" href={item.actionHref}>{item.actionLabel} →</a>}{!item.read && <button className="whitespace-nowrap text-xs font-bold text-slate-500 underline underline-offset-4" onClick={onRead} type="button">Mark as read</button>}</div>
  </article>;
}

function Summary({ count, icon, label }: { count: number; icon: string; label: string }) { return <article className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-emerald-950/10 bg-white p-3 shadow-sm"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-sm">{icon}</span><div><strong className="text-lg font-black">{count}</strong><p className="mt-0.5 text-xs text-slate-500">{label}</p></div></article>; }


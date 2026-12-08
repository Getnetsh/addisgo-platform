"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type RiderProfile = {
  name: string;
  phone: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelationship: "Family" | "Friend" | "Other";
  shareTripStatus: boolean;
  language: "English" | "Amharic";
  tripAlerts: boolean;
  paymentAlerts: boolean;
  serviceAlerts: boolean;
  defaultPassengers: number;
  seatPreference: "Any" | "Window" | "Aisle";
  avatar?: string;
};

type PanelProps = {
  profile: RiderProfile;
  setProfile: (profile: RiderProfile) => void;
  onSave: (event?: FormEvent) => void;
};

const PROFILE_KEY = "addisgo-rider-profile";
const defaultProfile: RiderProfile = {
  name: "AddisGo Rider",
  phone: "",
  emergencyName: "",
  emergencyPhone: "",
  emergencyRelationship: "Family",
  shareTripStatus: false,
  language: "English",
  tripAlerts: true,
  paymentAlerts: true,
  serviceAlerts: true,
  defaultPassengers: 1,
  seatPreference: "Any",
};

export default function ProfilePage() {
  const [profile, setProfile] = useState<RiderProfile>(defaultProfile);
  const [signedIn, setSignedIn] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [activePanel, setActivePanel] = useState("personal");
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [showSignOut, setShowSignOut] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const completedItems = [profile.name.trim(), profile.phone.trim(), profile.emergencyName.trim() && profile.emergencyPhone.trim(), profile.language].filter(Boolean).length;

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const { data } = await createClient().auth.getSession();
      const session = data.session;
      if (!session?.user) {
        if (mounted) { setSignedIn(false); setLoaded(true); }
        return;
      }
      const phone = session.user.phone ?? "";
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/profile`, { headers: { Authorization: `Bearer ${session.access_token}` } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Profile service is unavailable.");
        const next = {
          ...defaultProfile,
          name: data.full_name ?? defaultProfile.name,
          phone: data.phone ?? phone,
          emergencyName: data.emergency_name ?? "",
          emergencyPhone: data.emergency_phone ?? "",
          emergencyRelationship: data.emergency_relationship ?? "Family",
          shareTripStatus: Boolean(data.share_trip_status),
          language: data.preferred_language ?? "English",
          tripAlerts: data.trip_alerts ?? true,
          paymentAlerts: data.payment_alerts ?? true,
          serviceAlerts: data.service_alerts ?? true,
          defaultPassengers: data.default_passengers ?? 1,
          seatPreference: data.seat_preference ?? "Any",
        } satisfies RiderProfile;
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
        if (mounted) setProfile(next);
      } catch (error) {
        const stored = localStorage.getItem(PROFILE_KEY);
        try {
          if (mounted) setProfile(stored ? { ...defaultProfile, ...JSON.parse(stored), phone } : { ...defaultProfile, phone });
        } catch {
          if (mounted) setProfile({ ...defaultProfile, phone });
        }
        if (mounted) setSaveError(error instanceof Error ? error.message : "Your profile could not be loaded.");
      }
      if (mounted) { setSignedIn(true); setLoaded(true); }
    })();
    return () => { mounted = false; };
  }, []);

  async function saveProfile(event?: FormEvent) {
    event?.preventDefault();
    const { data: sessionData } = await createClient().auth.getSession();
    if (!sessionData.session) { setSaveError("Please sign in again before saving your profile."); return; }
    setSaveError("");
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
      const response = await fetch(`${apiUrl}/api/v1/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData.session.access_token}` },
        body: JSON.stringify({
          full_name: profile.name,
          emergency_name: profile.emergencyName || null,
          emergency_phone: profile.emergencyPhone || null,
          emergency_relationship: profile.emergencyName || profile.emergencyPhone ? profile.emergencyRelationship : null,
          share_trip_status: profile.shareTripStatus,
          preferred_language: profile.language,
          trip_alerts: profile.tripAlerts,
          payment_alerts: profile.paymentAlerts,
          service_alerts: profile.serviceAlerts,
          default_passengers: profile.defaultPassengers,
          seat_preference: profile.seatPreference,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Your profile could not be saved.");
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      localStorage.setItem("addisgo-preferred-language", profile.language);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2200);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Your profile could not be saved.");
    }
  }

  async function signOut() {
    await createClient().auth.signOut();
    localStorage.removeItem("addisgo-signed-in");
    localStorage.removeItem("addisgo-rider-id");
    localStorage.removeItem("addisgo-rider-phone");
    window.location.href = "/";
  }

  function uploadPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPhotoError("Choose a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > 1_500_000) {
      setPhotoError("Choose an image smaller than 1.5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const avatar = typeof reader.result === "string" ? reader.result : "";
      const next = { ...profile, avatar };
      setProfile(next);
      setPhotoError("");
      localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2200);
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  function removePhoto() {
    const next = { ...profile, avatar: "" };
    setProfile(next);
    setPhotoError("");
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2200);
  }

  if (!loaded) return <div className="min-h-screen animate-pulse bg-[#f3f7f3]" />;
  if (!signedIn) return <SignedOutProfile />;

  return (
    <main className="rider-page min-h-screen bg-[#f3f7f3] text-[#102a24]" id="main-content" tabIndex={-1}>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#073f33]/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a className="flex items-center gap-2.5" href="/"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f7c844] font-black text-[#073f33]">S</span><span className="text-xl font-black">SholGo</span></a>
          <nav className="flex items-center gap-2 text-sm font-bold sm:gap-5"><a className="hidden text-emerald-100 hover:text-white sm:inline" href="/">Home</a><a className="rounded-full border border-white/20 px-3 py-2 hover:bg-white/10" href="/bookings">My trips</a><span className="rounded-full bg-white/15 px-3 py-2">Profile</span></nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
        <div className="grid gap-5 lg:grid-cols-[255px_minmax(0,1fr)]">
          <aside>
            <div className="rounded-[22px] bg-gradient-to-br from-[#075642] to-[#0b7a5c] p-5 text-white shadow-lg">
              <div className="flex items-center gap-3"><div className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#f7c844] text-lg font-black text-[#073f33]">{profile.avatar ? <img alt="Profile" className="h-full w-full object-cover" src={profile.avatar} /> : initials(profile.name)}</div><div className="min-w-0"><h1 className="truncate text-lg font-black">{profile.name || "AddisGo Rider"}</h1><p className="truncate text-xs text-emerald-100/80">{profile.phone || "Rider account"}</p></div></div>
              <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-black"><i className="h-1.5 w-1.5 rounded-full bg-[#f7c844]" /> Rider account active</span>
              <div className="mt-3 flex items-center gap-3"><button className="text-xs font-black text-[#f7c844] hover:text-white" onClick={() => photoInput.current?.click()} type="button">{profile.avatar ? "Change photo" : "Add photo"}</button>{profile.avatar && <button className="text-xs font-bold text-emerald-100/80 hover:text-white" onClick={removePhoto} type="button">Remove</button>}<input accept="image/png,image/jpeg,image/webp" aria-label="Upload profile photo" className="sr-only" onChange={uploadPhoto} ref={photoInput} type="file" /></div>
              {photoError && <p className="mt-2 text-[10px] font-bold text-amber-200" role="alert">{photoError}</p>}
            </div>
            <div className="mt-3 rounded-[18px] border border-emerald-950/10 bg-white p-1.5 shadow-sm">
              <ProfileNav active={activePanel === "personal"} icon="👤" label="Personal details" onClick={() => setActivePanel("personal")} />
              <ProfileNav active={activePanel === "notifications"} icon="🔔" label="Notifications" onClick={() => setActivePanel("notifications")} />
              <ProfileNav active={activePanel === "emergency"} icon="✚" label="Emergency contact" onClick={() => setActivePanel("emergency")} />
              <ProfileNav active={activePanel === "language"} icon="文" label="Language" onClick={() => setActivePanel("language")} />
              <ProfileNav active={activePanel === "travel"} icon="🚌" label="Travel preferences" onClick={() => setActivePanel("travel")} />
            </div>
            <ProfileReadiness complete={completedItems} onContinue={() => setActivePanel(completedItems < 2 ? "personal" : completedItems < 3 ? "emergency" : "notifications")} />
          </aside>

          <div>
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div><p className="text-[10px] font-black tracking-[0.2em] text-[#df6b35]">RIDER ACCOUNT</p><h2 className="mt-1 text-2xl font-black sm:text-3xl">Profile & preferences</h2><p className="mt-1 text-sm text-slate-500">Travel settings, kept clear and ready.</p></div>
              <button className="w-fit text-sm font-bold text-rose-600 hover:text-rose-800" onClick={() => setShowSignOut(true)} type="button">Sign out</button>
            </div>
            {saved && <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800" role="status">✓ Your account preferences were saved.</div>}
            {saveError && <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800" role="alert">{saveError}</div>}

            <div className="mt-5 rounded-[20px] border border-emerald-950/10 bg-white p-5 shadow-[0_10px_28px_rgba(8,63,51,0.07)] sm:p-6">
              {activePanel === "personal" && <PersonalPanel profile={profile} setProfile={setProfile} onSave={saveProfile} />}
              {activePanel === "notifications" && <NotificationsPanel profile={profile} setProfile={setProfile} onSave={saveProfile} />}
              {activePanel === "emergency" && <EmergencyPanel profile={profile} setProfile={setProfile} onSave={saveProfile} />}
              {activePanel === "language" && <LanguagePanel profile={profile} setProfile={setProfile} onSave={saveProfile} />}
              {activePanel === "travel" && <TravelPreferencesPanel profile={profile} setProfile={setProfile} onSave={saveProfile} />}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><QuickLink href="/bookings" label="My trips" note="Tickets and tracking" symbol="🎫" /><QuickLink href="/saved" label="Saved journeys" note="Frequent routes" symbol="★" /><QuickLink href="/ticket" label="Ticket centre" note="Boarding pass" symbol="▦" /><QuickLink href="/notifications" label="Notifications" note="Travel updates" symbol="🔔" /><QuickLink href="/support" label="Help centre" note="Travel assistance" symbol="?" /></div>
          </div>
        </div>
      </section>
      {showSignOut && <SignOutDialog onClose={() => setShowSignOut(false)} onConfirm={signOut} />}
    </main>
  );
}

function PersonalPanel({ profile, setProfile, onSave }: PanelProps) {
  return <form onSubmit={onSave}><PanelTitle icon="👤" title="Personal details" note="Used automatically when you reserve a seat." /><div className="mt-6 grid gap-5 sm:grid-cols-2"><TextField label="Full name" value={profile.name} onChange={(name) => setProfile({ ...profile, name })} placeholder="Your full name" /><TextField label="Mobile number" value={profile.phone} onChange={(phone) => setProfile({ ...profile, phone })} placeholder="+2519XXXXXXXX" /></div><SaveButton /></form>;
}

function NotificationsPanel({ profile, setProfile, onSave }: PanelProps) {
  return <form onSubmit={onSave}><PanelTitle icon="🔔" title="Notification preferences" note="Choose which useful travel updates you want to receive." /><div className="mt-6 divide-y divide-slate-100"><Toggle label="Trip reminders" note="Departure reminders and boarding updates" value={profile.tripAlerts} onChange={(tripAlerts) => setProfile({ ...profile, tripAlerts })} /><Toggle label="Payment confirmations" note="Receipt and payment-status updates" value={profile.paymentAlerts} onChange={(paymentAlerts) => setProfile({ ...profile, paymentAlerts })} /><Toggle label="Service alerts" note="Delays, route changes, and operator notices" value={profile.serviceAlerts} onChange={(serviceAlerts) => setProfile({ ...profile, serviceAlerts })} /></div><SaveButton /></form>;
}

function EmergencyPanel({ profile, setProfile, onSave }: PanelProps) {
  return <form onSubmit={onSave}><PanelTitle icon="✚" title="Emergency contact" note="A trusted person we can display during urgent travel situations." /><div className="mt-6 grid gap-5 sm:grid-cols-2"><TextField label="Contact name" value={profile.emergencyName} onChange={(emergencyName) => setProfile({ ...profile, emergencyName })} placeholder="Family or trusted contact" /><TextField label="Contact phone" value={profile.emergencyPhone} onChange={(emergencyPhone) => setProfile({ ...profile, emergencyPhone })} placeholder="+2519XXXXXXXX" /></div><label className="mt-5 block text-sm font-black text-slate-700">Relationship<select className="mt-2 w-full rounded-lg border border-slate-200 bg-[#fafbf9] px-3 py-2.5 font-semibold outline-none transition focus:border-[#0b674f] focus:bg-white focus:ring-2 focus:ring-emerald-100" onChange={(event) => setProfile({ ...profile, emergencyRelationship: event.target.value as RiderProfile["emergencyRelationship"] })} value={profile.emergencyRelationship}><option>Family</option><option>Friend</option><option>Other</option></select></label><div className="mt-5 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4"><Toggle label="Share live trip status" note="Allow this contact to receive a demo trip-status link after you board." value={profile.shareTripStatus} onChange={(shareTripStatus) => setProfile({ ...profile, shareTripStatus })} /></div><div className="mt-5 rounded-2xl bg-amber-50 p-4 text-xs leading-5 text-amber-900">This demo stores the contact only in this browser. It is not sent to an external service.</div><SaveButton /></form>;
}

function LanguagePanel({ profile, setProfile, onSave }: PanelProps) {
  return <form onSubmit={onSave}><PanelTitle icon="文" title="Language" note="Choose your preferred language for account and travel updates." /><div className="mt-6 grid gap-3 sm:grid-cols-2">{(["English", "Amharic"] as const).map((language) => <button className={`rounded-2xl border p-5 text-left transition ${profile.language === language ? "border-[#0b674f] bg-emerald-50 ring-2 ring-emerald-100" : "border-slate-200 hover:border-emerald-300"}`} key={language} onClick={() => setProfile({ ...profile, language })} type="button"><span className="text-lg font-black">{language === "English" ? "English" : "አማርኛ"}</span><span className="mt-1 block text-sm text-slate-500">{language === "English" ? "Use AddisGo in English" : "AddisGoን በአማርኛ ይጠቀሙ"}</span></button>)}</div><SaveButton /></form>;
}

function TravelPreferencesPanel({ profile, setProfile, onSave }: PanelProps) {
  return <form onSubmit={onSave}><PanelTitle icon="🚌" title="Travel preferences" note="Use these defaults to make booking frequent journeys faster." /><div className="mt-6 grid gap-5 sm:grid-cols-2"><label className="text-sm font-black text-slate-700">Default passengers<select className="mt-2 w-full rounded-lg border border-slate-200 bg-[#fafbf9] px-3 py-2.5 font-semibold outline-none transition focus:border-[#0b674f] focus:bg-white focus:ring-2 focus:ring-emerald-100" onChange={(event) => setProfile({ ...profile, defaultPassengers: Number(event.target.value) })} value={profile.defaultPassengers}>{[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count} passenger{count === 1 ? "" : "s"}</option>)}</select></label><div><p className="text-sm font-black text-slate-700">Preferred seat</p><div className="mt-2 grid grid-cols-3 gap-2">{(["Any", "Window", "Aisle"] as const).map((seatPreference) => <button aria-pressed={profile.seatPreference === seatPreference} className={`rounded-lg border px-3 py-2.5 text-xs font-black transition ${profile.seatPreference === seatPreference ? "border-[#0b674f] bg-emerald-50 text-[#0b674f]" : "border-slate-200 bg-[#fafbf9] text-slate-500 hover:border-emerald-300"}`} key={seatPreference} onClick={() => setProfile({ ...profile, seatPreference })} type="button">{seatPreference}</button>)}</div></div></div><div className="mt-5 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 text-sm leading-6 text-emerald-900">AddisGo will start your next seat selection with {profile.defaultPassengers} passenger{profile.defaultPassengers === 1 ? "" : "s"} and highlight {profile.seatPreference === "Any" ? "available seats" : `${profile.seatPreference.toLowerCase()} seats`} when possible.</div><SaveButton /></form>;
}

function PanelTitle({ icon, title, note }: { icon: string; title: string; note: string }) { return <div className="flex gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-lg">{icon}</span><div><h3 className="text-lg font-black">{title}</h3><p className="mt-0.5 text-sm leading-5 text-slate-500">{note}</p></div></div>; }
function TextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder: string }) { return <label className="text-sm font-black text-slate-700">{label}<input className="mt-2 w-full rounded-lg border border-slate-200 bg-[#fafbf9] px-3 py-2.5 font-semibold outline-none transition focus:border-[#0b674f] focus:bg-white focus:ring-2 focus:ring-emerald-100" onChange={(event) => onChange(event.target.value)} placeholder={placeholder} value={value} /></label>; }
function Toggle({ label, note, value, onChange }: { label: string; note: string; value: boolean; onChange: (value: boolean) => void }) { return <label className="flex cursor-pointer items-center justify-between gap-4 py-4"><span><strong className="block text-sm">{label}</strong><small className="mt-1 block text-slate-500">{note}</small></span><input checked={value} className="peer sr-only" onChange={(event) => onChange(event.target.checked)} type="checkbox" /><span className="relative h-7 w-12 shrink-0 rounded-full bg-slate-200 transition peer-checked:bg-[#0b674f] after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" /></label>; }
function SaveButton() { return <button className="mt-6 rounded-lg bg-[#0b674f] px-5 py-2.5 text-sm font-black text-white transition hover:bg-[#074d3c]" type="submit">Save changes</button>; }
function ProfileNav({ active, icon, label, onClick }: { active: boolean; icon: string; label: string; onClick: () => void }) { return <button className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-black transition ${active ? "bg-emerald-50 text-[#0b674f]" : "text-slate-500 hover:bg-slate-50"}`} onClick={onClick} type="button"><span>{icon}</span><span>{label}</span><span className="ml-auto">›</span></button>; }
function QuickLink({ href, label, note, symbol }: { href: string; label: string; note: string; symbol: string }) { return <a className="adaptive-card flex items-center gap-4 rounded-[18px] border border-emerald-950/10 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-700/20 hover:shadow-md" href={href}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-lg">{symbol}</span><span className="min-w-0 flex-1"><strong className="block text-sm">{label}</strong><small className="mt-1 block text-xs text-slate-500">{note}</small></span><span className="ml-auto text-lg text-[#0b674f]">→</span></a>; }

function ProfileReadiness({ complete, onContinue }: { complete: number; onContinue: () => void }) {
  const progress = Math.round((complete / 4) * 100);
  return <section className="mt-3 rounded-[18px] border border-emerald-900/10 bg-white p-3.5 shadow-sm"><div className="flex items-center justify-between gap-3"><div><p className="text-[9px] font-black tracking-[.14em] text-[#df6b35]">TRAVEL READY</p><h2 className="mt-0.5 text-sm font-black">Profile completion</h2></div><strong className="text-base text-[#0b674f]">{progress}%</strong></div><div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-emerald-50"><i className="block h-full rounded-full bg-[#0b674f] transition-all" style={{ width: `${progress}%` }} /></div><button className="mt-2.5 text-xs font-black text-[#0b674f] hover:text-[#074d3c]" onClick={onContinue} type="button">Complete profile →</button></section>;
}

function SignOutDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#05271f]/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Sign out"><section className="w-full max-w-md rounded-[26px] bg-white p-6 shadow-2xl"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-xl">↗</span><h2 className="mt-4 text-2xl font-black">Sign out of AddisGo?</h2><p className="mt-2 text-sm leading-6 text-slate-500">Your saved demo bookings will remain on this device, but booking will require sign-in again.</p><div className="mt-6 flex gap-3"><button className="flex-1 rounded-xl border border-slate-200 px-4 py-3 font-black" onClick={onClose} type="button">Stay signed in</button><button className="flex-1 rounded-xl bg-rose-600 px-4 py-3 font-black text-white" onClick={onConfirm} type="button">Sign out</button></div></section></div>;
}

function SignedOutProfile() {
  return <main className="rider-page grid min-h-screen place-items-center bg-[#f3f7f3] p-5 text-[#102a24]" id="main-content" tabIndex={-1}><section className="w-full max-w-lg rounded-[30px] bg-white p-8 text-center shadow-xl"><span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-3xl">👤</span><h1 className="mt-5 text-3xl font-black">Sign in to view your profile</h1><p className="mt-3 text-sm leading-6 text-slate-500">Use phone sign-in on the homepage, then return here to manage your account.</p><a className="mt-6 inline-block rounded-xl bg-[#0b674f] px-6 py-3 font-black text-white" href="/">Go to sign in</a></section></main>;
}
function initials(name: string) { return name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "AR"; }

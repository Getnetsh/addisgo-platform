"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TicketQrCode } from "@/components/ticket-qr";
import { createClient } from "@/lib/supabase/client";
import type { BookingGroup, BookingGroupRequest, PaymentIntent, ServiceType, Trip } from "@addisgo/types";

const previewTrips: Trip[] = [
  { id: "demo-city-101", service: "city", label: "Route 101", operator: "Sheger City Bus", departure: "08:10", arrival: "08:42", duration: "32 min", origin: "Megenagna", destination: "Mexico Square", fare: 12, seats: 9, tag: "Frequent service", coach: "Standard city bus" },
  { id: "demo-city-074", service: "city", label: "Route 74", operator: "Anbessa City Bus", departure: "08:25", arrival: "09:02", duration: "37 min", origin: "Megenagna", destination: "Mexico Square", fare: 10, seats: 14, tag: "Low crowding", coach: "Standard city bus" },
  { id: "demo-city-033", service: "city", label: "Route 33", operator: "Sheger City Bus", departure: "08:40", arrival: "09:15", duration: "35 min", origin: "Megenagna", destination: "Mexico Square", fare: 12, seats: 6, tag: "Limited seats", coach: "Standard city bus" },
  { id: "demo-intercity-001", service: "intercity", label: "Addis → Bahir Dar", operator: "Selam Bus", departure: "06:30", arrival: "15:10", duration: "8h 40m", origin: "Addis Ababa Bus Terminal", destination: "Bahir Dar Bus Station", fare: 980, seats: 11, tag: "Wi-Fi on board", coach: "Executive coach" },
  { id: "demo-intercity-002", service: "intercity", label: "Addis → Bahir Dar", operator: "Sky Bus Ethiopia", departure: "07:15", arrival: "16:05", duration: "8h 50m", origin: "Addis Ababa Bus Terminal", destination: "Bahir Dar Bus Station", fare: 895, seats: 18, tag: "Best value", coach: "Comfort coach" },
  { id: "demo-intercity-003", service: "intercity", label: "Addis → Bahir Dar", operator: "Abay Bus", departure: "08:00", arrival: "16:55", duration: "8h 55m", origin: "Addis Ababa Bus Terminal", destination: "Bahir Dar Bus Station", fare: 850, seats: 7, tag: "7 seats left", coach: "Standard coach" },
];
type SeatAvailability = {
  seat_number: string;
  row_number: number;
  column_number: number;
  category: "standard" | "accessible";
  status: "available" | "booked" | "held" | "unavailable";
};
const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const routeOptions = {
  city: {
    origins: ["Megenagna", "Mexico Square", "Piassa", "Bole", "Lideta"],
    destinations: ["Mexico Square", "Megenagna", "Piassa", "Bole", "Lideta"],
  },
  intercity: {
    origins: ["Addis Ababa Bus Terminal", "Bahir Dar Bus Station", "Hawassa Bus Station", "Dire Dawa Terminal"],
    destinations: ["Bahir Dar Bus Station", "Addis Ababa Bus Terminal", "Hawassa Bus Station", "Dire Dawa Terminal"],
  },
} as const;
const formatFare = (fare: number) => new Intl.NumberFormat("en-US").format(fare);
const demoTripsStorageKey = "addisgo-demo-trips";
type RecentSearch = {
  service: ServiceType;
  origin: string;
  destination: string;
};
type SeatHold = {
  token: string;
  expiresAt: string;
};
const readableError = (value: unknown, fallback: string) => {
  if (typeof value === "string" && value.trim()) return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["message", "detail", "error", "msg"]) {
      const candidate = record[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate;
    }
  }
  return fallback;
};
const copy = {
  EN: { find: "Find a bus", how: "How it works", help: "Help", signIn: "Sign in", city: "City bus", long: "Long distance", heroTag: "ETHIOPIA'S BUS TRAVEL COMPANION", heroTitle: "Your journey starts in Addis.", heroText: "Find reliable city buses and reserve long-distance coach travel in one calm, simple place.", fares: "Clear ETB fares", seats: "Easy seat choice", operators: "Local operators", search: "Search routes", preview: "Preview schedule · connect operators for live times", featured: "FEATURED ROUTES", found: "ROUTES FOUND", cityHeading: "Get around Addis Ababa", longHeading: "Travel beyond Addis Ababa", refresh: "Refresh search", simple: "SIMPLE FROM SEARCH TO SEAT", uncertainty: "Travel with less uncertainty.", operatorTitle: "Built for every kind of journey.", operatorText: "SholGo gives riders, bus operators and terminals a shared view of travel.", operatorButton: "I'm a bus operator" },
  "አማ": { find: "አውቶቡስ ይፈልጉ", how: "እንዴት እንደሚሠራ", help: "እርዳታ", signIn: "ግባ", city: "የከተማ አውቶቡስ", long: "ረጅም ርቀት", heroTag: "የኢትዮጵያ የአውቶቡስ ጉዞ መተግበሪያ", heroTitle: "ጉዞዎ ከአዲስ አበባ ይጀምራል።", heroText: "የከተማ አውቶቡሶችን ያግኙ እና የረጅም ርቀት ጉዞዎን በቀላሉ ያስይዙ።", fares: "ግልጽ የብር ዋጋ", seats: "ቀላል መቀመጫ ምርጫ", operators: "የአካባቢ ኦፕሬተሮች", search: "መስመሮችን ፈልግ", preview: "የሙከራ መርሐ ግብር · ለቀጥታ ሰዓት ኦፕሬተሮችን ያገናኙ", featured: "ተመራጭ መስመሮች", found: "የተገኙ መስመሮች", cityHeading: "በአዲስ አበባ ይጓዙ", longHeading: "ከአዲስ አበባ ውጭ ይጓዙ", refresh: "ፍለጋን አድስ", simple: "ከፍለጋ እስከ መቀመጫ ቀላል", uncertainty: "በልበ ሙሉነት ይጓዙ።", operatorTitle: "ለእያንዳንዱ ጉዞ የተሠራ።", operatorText: "SholGo መንገደኞችን፣ ኦፕሬተሮችን እና ተርሚናሎችን በአንድ ቦታ ያገናኛል።", operatorButton: "እኔ የአውቶቡስ ኦፕሬተር ነኝ" },
} as const;

export default function BookingExperience() {
  const [service, setService] = useState<ServiceType>("city");
  const [searched, setSearched] = useState(false);
  const [journeyDetails, setJourneyDetails] = useState<Trip | null>(null);
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [seatPreference, setSeatPreference] = useState<"Any" | "Window" | "Aisle">("Any");
  const [seatHolds, setSeatHolds] = useState<Record<string, SeatHold>>({});
  const [seatAvailability, setSeatAvailability] = useState<SeatAvailability[]>([]);
  const [seatMapLoading, setSeatMapLoading] = useState(false);
  const [seatMapError, setSeatMapError] = useState("");
  const [passengers, setPassengers] = useState(1);
  const [isBooking, setIsBooking] = useState(false);
  const [notice, setNotice] = useState("");
  const [seatSelectionError, setSeatSelectionError] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [confirmation, setConfirmation] = useState<{ title: string; detail: string; ticket?: string } | null>(null);
  const [language, setLanguage] = useState<"EN" | "አማ">("EN");
  const [liveTrips, setLiveTrips] = useState<Trip[]>([]);
  const [scheduleState, setScheduleState] = useState<"loading" | "live" | "preview">("loading");
  const [authOpen, setAuthOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [authStatus, setAuthStatus] = useState("");
  const [demoSignedIn, setDemoSignedIn] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentState, setPaymentState] = useState<"ready" | "processing" | "pending" | "success" | "failed">("ready");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntent | null>(null);
  const [bookingGroup, setBookingGroup] = useState<BookingGroup | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const paymentPollCancelled = useRef(false);
  const [continueAfterSignIn, setContinueAfterSignIn] = useState(false);
  const [origin, setOrigin] = useState("Megenagna");
  const [destination, setDestination] = useState("Mexico Square");
  const [travelDate, setTravelDate] = useState("");
  const [minimumTravelDate, setMinimumTravelDate] = useState("");
  const [searching, setSearching] = useState(false);
  const [savedTripIds, setSavedTripIds] = useState<string[]>([]);
  const [savedJourneyRecords, setSavedJourneyRecords] = useState<Record<string, string>>({});
  const [resultSort, setResultSort] = useState<"soonest" | "fare" | "seats">("soonest");
  const [timeFilter, setTimeFilter] = useState<"all" | "morning" | "afternoon" | "evening">("all");
  const [seatFilter, setSeatFilter] = useState<"all" | "available" | "plenty">("all");
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  const [resultsExpanded, setResultsExpanded] = useState(false);
  const [homeInfoTab, setHomeInfoTab] = useState<"alerts" | "guide">("alerts");
  const t = copy[language];
  const allTrips = liveTrips.length ? liveTrips : previewTrips;
  const activeTrips = useMemo(() => {
    const uniqueTrips = new Map<string, Trip>();
    allTrips
      .filter((trip) => trip.service === service)
      .forEach((trip) => {
        const key = [trip.service, trip.label, trip.operator, trip.origin, trip.destination, trip.departure].join("|");
        if (!uniqueTrips.has(key)) uniqueTrips.set(key, trip);
      });
    return Array.from(uniqueTrips.values());
  }, [allTrips, service]);
  const originOptions = useMemo(() => {
    const liveLocations = activeTrips.flatMap((trip) => [trip.origin, trip.destination]);
    return Array.from(new Set([
      ...routeOptions[service].origins,
      ...routeOptions[service].destinations,
      ...liveLocations,
    ]));
  }, [activeTrips, service]);
  const destinationOptions = useMemo(() => {
    const matchingDestinations = activeTrips
      .filter((trip) => trip.origin === origin)
      .map((trip) => trip.destination);
    const liveDestinations = activeTrips.map((trip) => trip.destination);
    return Array.from(new Set([
      ...matchingDestinations,
      ...routeOptions[service].destinations,
      ...liveDestinations,
    ]));
  }, [activeTrips, origin, service]);
  const quickJourneys = useMemo(() => {
    const pairs = new Map<string, [string, string]>();
    activeTrips.forEach((trip) => {
      const key = `${trip.origin}|${trip.destination}`;
      if (!pairs.has(key)) pairs.set(key, [trip.origin, trip.destination]);
    });
    return Array.from(pairs.values()).slice(0, 3);
  }, [activeTrips]);
  const recentLocations = useMemo(() => {
    const locations = recentSearches
      .filter((item) => item.service === service)
      .flatMap((item) => [item.origin, item.destination]);
    return Array.from(new Set(locations));
  }, [recentSearches, service]);
  const routeError = origin === destination
    ? (language === "EN" ? "Choose two different locations." : "ሁለት የተለያዩ ቦታዎችን ይምረጡ።")
    : "";
  const dateError = !travelDate
    ? (language === "EN" ? "Select a travel date to continue." : "ለመቀጠል የጉዞ ቀን ይምረጡ።")
    : "";
  const visibleTrips = useMemo(() => {
    const routeMatches = searched ? activeTrips.filter(
      (trip) => trip.origin === origin
        && trip.destination === destination
        && (!trip.departureIso || !travelDate || trip.departureIso.slice(0, 10) === travelDate),
    ) : activeTrips;
    const matches = routeMatches.filter((trip) => {
      const hour = Number(trip.departure.split(":")[0]);
      const matchesTime = timeFilter === "all"
        || (timeFilter === "morning" && hour < 12)
        || (timeFilter === "afternoon" && hour >= 12 && hour < 17)
        || (timeFilter === "evening" && hour >= 17);
      const matchesSeats = seatFilter === "all"
        || (seatFilter === "available" && trip.seats > 0)
        || (seatFilter === "plenty" && trip.seats >= 10);
      return matchesTime && matchesSeats;
    });
    return [...matches].sort((first, second) => {
      if (resultSort === "fare") return first.fare - second.fare;
      if (resultSort === "seats") return second.seats - first.seats;
      return first.departure.localeCompare(second.departure);
    });
  }, [activeTrips, destination, origin, resultSort, searched, seatFilter, timeFilter, travelDate]);
  const selectedTripIsPreview = Boolean(selectedTrip && !liveTrips.some((trip) => trip.id === selectedTrip.id));
  const selectedTotal = selectedTrip ? selectedTrip.fare * passengers : 0;
  const displayedTrips = searched || resultsExpanded ? visibleTrips : visibleTrips.slice(0, 2);
  const lowestVisibleFare = visibleTrips.length ? Math.min(...visibleTrips.map((trip) => trip.fare)) : 0;

  async function refreshLiveSchedules() {
    setScheduleState("loading");
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
    try {
      const response = await fetch(`${apiUrl}/api/v1/trips`);
      if (!response.ok) throw new Error("Schedule unavailable");
      const items = await response.json() as unknown[];
      const mapped = items.map(toTrip).filter((trip): trip is Trip => trip !== null);
      if (mapped.length) {
        setLiveTrips(mapped);
        setScheduleState("live");
        return;
      }
      setScheduleState("preview");
    } catch {
      setScheduleState("preview");
    }
  }

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    setTravelDate(today);
    setMinimumTravelDate(today);
    if (window.localStorage.getItem("addisgo-preferred-language") === "Amharic") setLanguage("አማ");
    void createClient().auth.getSession().then(({ data }) => {
      if (!data.session?.user) return;
      window.localStorage.setItem("addisgo-rider-id", data.session.user.id);
      window.localStorage.setItem("addisgo-signed-in", "true");
      setDemoSignedIn(true);
    }).catch(() => {
      setDemoSignedIn(window.localStorage.getItem("addisgo-signed-in") === "true");
    });
    try {
      setRecentSearches(JSON.parse(window.localStorage.getItem("addisgo-recent-searches") ?? "[]") as RecentSearch[]);
    } catch {
      setRecentSearches([]);
    }
    try {
      const savedSearch = JSON.parse(window.localStorage.getItem("addisgo-saved-search") ?? "null") as { service: ServiceType; origin: string; destination: string } | null;
      if (savedSearch) {
        setService(savedSearch.service);
        setOrigin(savedSearch.origin);
        setDestination(savedSearch.destination);
        setSearched(true);
        window.localStorage.removeItem("addisgo-saved-search");
      }
    } catch {
      window.localStorage.removeItem("addisgo-saved-search");
    }
    void refreshLiveSchedules();
  }, []);

  useEffect(() => {
    if (!selectedTrip) {
      setSeatAvailability([]);
      setSeatMapError("");
      return;
    }
    const controller = new AbortController();
    setSeatMapLoading(true);
    setSeatMapError("");
    setSeatAvailability([]);
    fetch(`${apiBase}/api/v1/trips/${encodeURIComponent(selectedTrip.id)}/seats`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(payload)) throw new Error(readableError(payload.detail ?? payload, "Seat availability is not available for this departure."));
        setSeatAvailability(payload as SeatAvailability[]);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSeatMapError(error instanceof Error ? error.message : "Seat availability is not available for this departure.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setSeatMapLoading(false);
      });
    return () => controller.abort();
  }, [selectedTrip]);

  useEffect(() => {
    void (async () => {
      const { data } = await createClient().auth.getSession();
      if (!data.session) { setUnreadNotifications(0); return; }
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/notifications`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
        const notifications = await response.json().catch(() => []);
        if (response.ok && Array.isArray(notifications)) setUnreadNotifications(notifications.filter((notification) => !notification.read_at).length);
      } catch {
        setUnreadNotifications(0);
      }
    })();
  }, [demoSignedIn]);

  useEffect(() => {
    void (async () => {
      const { data } = await createClient().auth.getSession();
      if (!data.session) { setSavedTripIds([]); setSavedJourneyRecords({}); return; }
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
        const response = await fetch(`${apiUrl}/api/v1/saved-journeys`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
        const saved = await response.json().catch(() => []);
        if (!response.ok || !Array.isArray(saved)) return;
        const records = Object.fromEntries(saved.flatMap((item) => {
          const journey = item.journey as Record<string, unknown> | null;
          return typeof item.id === "string" && typeof journey?.id === "string" ? [[journey.id, item.id]] : [];
        }));
        setSavedJourneyRecords(records);
        setSavedTripIds(Object.keys(records));
      } catch {
        setSavedTripIds([]);
      }
    })();
  }, [demoSignedIn]);

  useEffect(() => {
    if (!originOptions.includes(origin)) {
      setOrigin(originOptions[0] ?? "");
      setSearched(false);
      return;
    }
    if (!destinationOptions.includes(destination) || destination === origin) {
      setDestination(destinationOptions.find((option) => option !== origin) ?? destinationOptions[0] ?? "");
      setSearched(false);
    }
  }, [destination, destinationOptions, origin, originOptions]);

  function selectService(nextService: ServiceType) {
    const options = routeOptions[nextService];
    setService(nextService);
    setOrigin(options.origins[0]);
    setDestination(options.destinations[0]);
    setSearched(false);
    setResultsExpanded(false);
    setJourneyDetails(null);
    setSelectedTrip(null);
    setSelectedSeats([]);
    setNotice("");
  }
  function swapRoute() {
    const currentOrigin = origin;
    setOrigin(destination);
    setDestination(currentOrigin);
    setSearched(false);
  }
  async function searchRoutes() {
    if (routeError || dateError) return;
    setSearching(true);
    setSelectedTrip(null);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 450));
    setSearched(true);
    setSearching(false);
    const latest = { service, origin, destination };
    const nextRecent = [
      latest,
      ...recentSearches.filter((item) => !(item.service === service && item.origin === origin && item.destination === destination)),
    ].slice(0, 8);
    setRecentSearches(nextRecent);
    window.localStorage.setItem("addisgo-recent-searches", JSON.stringify(nextRecent));
    window.location.hash = "routes";
  }
  function usePopularJourney(nextOrigin: string, nextDestination: string) {
    setOrigin(nextOrigin);
    setDestination(nextDestination);
    setSearched(true);
    requestAnimationFrame(() => {
      document.getElementById("routes")?.scrollIntoView({ behavior: "smooth" });
    });
  }
  function showConfirmation(title: string, detail: string, ticket?: string) {
    setNotice(detail);
    setConfirmation({ title, detail, ticket });
  }
  function chooseTrip(trip: Trip) {
    void releaseSeatHolds();
    let defaultPassengers = 1;
    try {
      const savedProfile = JSON.parse(window.localStorage.getItem("addisgo-rider-profile") ?? "{}") as { defaultPassengers?: number; seatPreference?: "Any" | "Window" | "Aisle" };
      defaultPassengers = Math.min(4, Math.max(1, Number(savedProfile.defaultPassengers) || 1));
      setSeatPreference(savedProfile.seatPreference ?? "Any");
    } catch {
      defaultPassengers = 1;
      setSeatPreference("Any");
    }
    setSelectedTrip(trip);
    setSelectedSeats([]);
    setPassengers(defaultPassengers);
    setNotice("");
  }
  function openJourneyDetails(trip: Trip) {
    // A journey preview and the seat picker are separate dialogs. Closing any
    // previous picker first prevents two overlays from competing for clicks.
    setSelectedTrip(null);
    setSelectedSeats([]);
    void releaseSeatHolds();
    setJourneyDetails(trip);
  }
  async function toggleSavedTrip(trip: Trip) {
    const { data } = await createClient().auth.getSession();
    if (!data.session) { setAuthOpen(true); setAuthStatus("Sign in to save a journey."); return; }
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
    const savedId = savedJourneyRecords[trip.id];
    try {
      if (savedId) {
        const response = await fetch(`${apiUrl}/api/v1/saved-journeys/${savedId}`, { method: "DELETE", headers: { Authorization: `Bearer ${data.session.access_token}` } });
        if (!response.ok) throw new Error("Could not remove this saved journey.");
        setSavedJourneyRecords((current) => { const next = { ...current }; delete next[trip.id]; return next; });
        setSavedTripIds((current) => current.filter((id) => id !== trip.id));
        setNotice("Journey removed from saved routes.");
        return;
      }
      const response = await fetch(`${apiUrl}/api/v1/saved-journeys`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ journey_key: trip.id, journey: trip }) });
      const saved = await response.json().catch(() => ({}));
      if (!response.ok || typeof saved.id !== "string") throw new Error(typeof saved.detail === "string" ? saved.detail : "Could not save this journey.");
      setSavedJourneyRecords((current) => ({ ...current, [trip.id]: saved.id }));
      setSavedTripIds((current) => [...new Set([...current, trip.id])]);
      setNotice("Journey saved to your SholGo account.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this journey.");
    }
  }
  function updatePassengerCount(next: number) {
    const safeCount = Math.min(4, Math.max(1, next));
    setPassengers(safeCount);
    setSelectedSeats((current) => current.slice(0, safeCount));
    setSeatSelectionError("");
  }
  function toggleSeat(seat: string) {
    if (seatAvailability.find((item) => item.seat_number === seat)?.status !== "available") return;
    setSelectedSeats((current) => {
      if (current.includes(seat)) {
        setSeatSelectionError("");
        return current.filter((item) => item !== seat);
      }
      if (current.length >= passengers) {
        setSeatSelectionError(`You selected ${passengers} passenger${passengers === 1 ? "" : "s"}. Remove a seat or increase passengers first.`);
        return current;
      }
      setSeatSelectionError("");
      return [...current, seat];
    });
  }
  async function getAccessToken() {
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  }
  async function releaseSeatHolds(holds = seatHolds) {
    const tokens = Object.values(holds).map((hold) => hold.token);
    setSeatHolds({});
    if (!tokens.length || typeof window === "undefined") return;
    const accessToken = await getAccessToken();
    if (!accessToken) return;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
    await Promise.all(tokens.map((token) => fetch(`${apiUrl}/api/v1/seat-holds/${token}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => undefined)));
  }
  async function reserveSelectedSeats() {
    if (!selectedTrip) return false;
    const accessToken = await getAccessToken();
    if (!accessToken) {
      setDemoSignedIn(false);
      setContinueAfterSignIn(true);
      setAuthOpen(true);
      setAuthStatus("Your sign-in session has expired. Sign in again to continue.");
      return false;
    }
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
    const acquired: Record<string, SeatHold> = {};
    setIsBooking(true);
    try {
      for (const seat of selectedSeats) {
        const response = await fetch(`${apiUrl}/api/v1/seat-holds`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ trip_id: selectedTrip.id, seat_number: seat }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(readableError(data.detail ?? data, "That seat is no longer available."));
        acquired[seat] = { token: data.hold_token, expiresAt: data.expires_at };
      }
      setSeatHolds(acquired);
      return true;
    } catch (error) {
      await releaseSeatHolds(acquired);
      setSelectedSeats([]);
      setSelectedTrip((current) => current ? { ...current } : current);
      setNotice(error instanceof Error ? error.message : "Unable to protect your selected seats. Please try again.");
      return false;
    } finally {
      setIsBooking(false);
    }
  }
  function saveBookingSnapshot(trip: Trip, referenceOverride?: string) {
    const reference = referenceOverride ?? `AG-${trip.id.slice(-5).toUpperCase()}-${selectedSeats[0]}`;
    window.localStorage.setItem("addisgo-last-ticket", reference);
    setUnreadNotifications((current) => current + passengers);
    return reference;
  }
  function generateIdempotencyKey() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `sg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async function confirmBooking() {
    if (!selectedTrip) return;
    if (selectedSeats.length !== passengers) {
      setNotice(`Select ${passengers - selectedSeats.length} more seat${passengers - selectedSeats.length === 1 ? "" : "s"} to continue.`);
      return;
    }
    if (selectedTripIsPreview) {
      setNotice("");
      setPaymentReference("");
      setPaymentState("ready");
      setPaymentOpen(true);
      return;
    }
    setNotice("");
    if (!demoSignedIn) {
      setContinueAfterSignIn(true);
      setAuthOpen(true);
      setAuthStatus("Sign in to securely continue to payment.");
      return;
    }
    const protectedSeats = await reserveSelectedSeats();
    if (!protectedSeats) return;
    setPaymentReference("");
    paymentPollCancelled.current = false;
    setBookingGroup(null);
    setPaymentIntent(null);
    setPaymentError("");
    setIdempotencyKey(generateIdempotencyKey());
    setPaymentState("ready");
    setPaymentOpen(true);
  }

  function handleBookingGroupResult(group: BookingGroup) {
    if (!selectedTrip) return false;
    setBookingGroup(group);
    setPaymentIntent(group.payment_intent);
    const intentStatus = group.payment_intent?.status;
    if (intentStatus === "succeeded" && group.status === "confirmed") {
      const reference = group.bookings[0]?.booking_reference ?? group.group_reference;
      setPaymentReference(reference);
      saveBookingSnapshot(selectedTrip, reference);
      showConfirmation("Booking confirmed", `Payment verified and ${passengers} seat${passengers === 1 ? " is" : "s are"} reserved in SholGo.`, reference);
      setSeatHolds({});
      setPaymentError("");
      setPaymentState("success");
      return true;
    }
    if (intentStatus === "failed") {
      setPaymentError(group.payment_intent?.failure_reason ?? "Payment failed. Please retry or choose another method.");
      setPaymentState("failed");
      return false;
    }
    setPaymentError("");
    setPaymentState("pending");
    return null;
  }

  async function verifyBookingGroupPayment(groupId: string) {
    const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/api\/v1\/?$/, "");
    const accessToken = await getAccessToken();
    if (!accessToken) return null;
    try {
      const response = await fetch(`${apiUrl}/api/v1/booking-groups/${encodeURIComponent(groupId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return null;
      return handleBookingGroupResult(data as BookingGroup);
    } catch {
      return null;
    }
  }

  async function pollPaymentStatus(groupId: string) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
      if (paymentPollCancelled.current) return;
      const settled = await verifyBookingGroupPayment(groupId);
      if (settled !== null) return;
    }
  }

  async function issueBooking() {
    if (!selectedTrip) return false;
    const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/api\/v1\/?$/, "");
    const accessToken = await getAccessToken();
    if (!accessToken) { setAuthOpen(true); setAuthStatus("Sign in before booking."); return false; }
    const activeKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(activeKey);
    const passengerPhone = phone || window.localStorage.getItem("addisgo-rider-phone") || "";
    const payload: BookingGroupRequest = {
      trip_id: selectedTrip.id,
      payment_provider: "telebirr",
      seats: selectedSeats.map((seat) => ({
        seat_number: seat,
        passenger_name: "SholGo Rider",
        passenger_phone: passengerPhone,
        hold_token: seatHolds[seat]?.token,
      })),
    };
    setIsBooking(true); setNotice(""); setPaymentError("");
    try {
      const response = await fetch(`${apiUrl}/api/v1/booking-groups`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "Idempotency-Key": activeKey,
        },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(readableError(data.detail ?? data, "Booking service is temporarily unavailable."));
      const group = data as BookingGroup;
      const outcome = handleBookingGroupResult(group);
      if (outcome === null) {
        void pollPaymentStatus(group.id);
      }
      return outcome === true;
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Booking service is temporarily unavailable.");
      setPaymentState("failed");
      return false;
    } finally { setIsBooking(false); }
  }

  async function completePayment() {
    paymentPollCancelled.current = false;
    setPaymentState("processing");
    if (selectedTripIsPreview) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 350));
      if (!selectedTrip) {
        setPaymentState("ready");
        return;
      }
      try {
        const savedTrips = JSON.parse(window.localStorage.getItem(demoTripsStorageKey) ?? "[]") as unknown;
        if (!Array.isArray(savedTrips)) throw new Error("Saved preview trips have an invalid format.");
        const reference = `DEMO-${Date.now().toString(36).toUpperCase()}`;
        setPaymentReference(reference);
        const demoTrip = {
          id: reference,
          reference,
          route: `${selectedTrip.origin} → ${selectedTrip.destination}`,
          departure: selectedTrip.departure,
          seat: selectedSeats.join(", "),
          fare: selectedTotal,
          status: "Demo preview · no charge",
          passengers,
          travelDate,
          operator: selectedTrip.operator,
          coach: selectedTrip.coach,
          isDemo: true,
        };
        window.localStorage.setItem(demoTripsStorageKey, JSON.stringify([demoTrip, ...savedTrips]));
      } catch (error) {
        setNotice(error instanceof Error ? `Could not save your demo trip: ${error.message}` : "Could not save your demo trip.");
        setPaymentState("ready");
        return;
      }
      setPaymentState("success");
      return;
    }
    await issueBooking();
  }
  async function signOutFromHome() {
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      window.localStorage.removeItem("addisgo-signed-in");
      window.localStorage.removeItem("addisgo-rider-id");
      window.localStorage.removeItem("addisgo-rider-phone");
      setDemoSignedIn(false);
    } catch (error) {
      setNotice(error instanceof Error ? `Could not sign out: ${error.message}` : "Could not sign out.");
    }
  }
  async function requestOtp() {
    const normalizedPhone = phone.trim();
    if (!/^\+\d{8,15}$/.test(normalizedPhone)) {
      setAuthStatus("Enter a valid mobile number with its country code, for example +2519XXXXXXXX.");
      return;
    }
    setAuthStatus("Sending your verification code…");
    const { error } = await createClient().auth.signInWithOtp({ phone: normalizedPhone });
    if (error) {
      setAuthStatus(error.message);
      return;
    }
    setPhone(normalizedPhone);
    setOtp("");
    setOtpRequested(true);
    setAuthStatus("Code sent. Enter it below to finish signing in.");
  }
  async function verifyOtp() {
    if (!otp.trim()) { setAuthStatus("Enter the verification code."); return; }
    const { data, error } = await createClient().auth.verifyOtp({ phone, token: otp.trim(), type: "sms" });
    if (error || !data.user) {
      setAuthStatus(error?.message ?? "We could not verify that code. Try again.");
      return;
    }
    window.localStorage.setItem("addisgo-rider-id", data.user.id);
    window.localStorage.setItem("addisgo-signed-in", "true");
    window.localStorage.setItem("addisgo-rider-phone", phone);
    setDemoSignedIn(true);
    setAuthStatus("");
    setAuthOpen(false);
    if (continueAfterSignIn && selectedTrip && selectedSeats.length === passengers) {
      setContinueAfterSignIn(false);
      const protectedSeats = await reserveSelectedSeats();
      if (protectedSeats) {
        setPaymentState("ready");
        setPaymentOpen(true);
      }
    } else window.location.hash = "routes";
  }

  return <main className="page-shell rider-page home-page min-h-screen bg-[var(--paper)]" id="main-content" tabIndex={-1}>
    <a className="skip-link" href="#routes">Skip to journey search</a>
    <header className="rider-header sticky top-0 z-40 border-b border-white/10 bg-[var(--green-dark)]/95 text-white backdrop-blur">
      <div className="content-width flex h-18 items-center justify-between gap-5 py-3">
        <a className="flex items-center gap-2.5" href="#top" aria-label="SholGo home"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--gold)] text-lg font-black text-[var(--green-dark)]">S</span><span className="text-xl font-bold tracking-tight">SholGo</span></a>
        <nav className="hidden items-center gap-5 text-sm text-emerald-50 md:flex"><a className="transition hover:text-[var(--gold)]" href="#routes">{t.find}</a><a className="transition hover:text-[var(--gold)]" href="/bookings">{language === "EN" ? "My trips" : "ጉዞዎቼ"}</a><a className="transition hover:text-[var(--gold)]" href="/saved">{language === "EN" ? "Saved" : "የተቀመጡ"}</a><a className="transition hover:text-[var(--gold)]" href="/ticket">{language === "EN" ? "Find ticket" : "ቲኬት ፈልግ"}</a><a className="transition hover:text-[var(--gold)]" href="/support">{language === "EN" ? "Help" : "እርዳታ"}</a></nav>
        <div className="flex items-center gap-2"><a aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : "Notifications"} className="relative grid h-9 w-9 place-items-center rounded-lg border border-white/20 text-sm transition hover:bg-white/10" href="/notifications">🔔{unreadNotifications > 0 && <span className="absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-[var(--orange)] px-1 text-[9px] font-black text-white">{unreadNotifications > 9 ? "9+" : unreadNotifications}</span>}</a><button aria-label="Switch language" className="rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-bold transition hover:bg-white/10" onClick={() => setLanguage(language === "EN" ? "አማ" : "EN")} type="button">{language === "EN" ? "አማ" : "EN"}</button>{demoSignedIn ? <button className="rounded-lg bg-[#f7c844] px-2.5 py-2 text-xs font-black text-[#17352d] shadow-sm transition hover:bg-[#ffdc70] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-3.5 sm:text-sm" onClick={() => void signOutFromHome()} type="button">{language === "EN" ? "Sign out" : "ውጣ"}</button> : <button className="rounded-lg bg-[#f7c844] px-2.5 py-2 text-xs font-black text-[#17352d] shadow-sm transition hover:bg-[#ffdc70] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-3.5 sm:text-sm" onClick={() => { setAuthOpen(true); setAuthStatus(""); setOtp(""); setOtpRequested(false); }} type="button">{t.signIn}</button>}</div>
      </div>
    </header>

    <section id="top" className="hero-glow rider-hero relative text-white">
      <div className="content-width new-hero-layout">
        <div className="new-hero-copy">
          <div className="hero-live-pill"><i />{language === "EN" ? "LIVE JOURNEYS ACROSS ETHIOPIA" : "በመላው ኢትዮጵያ የቀጥታ ጉዞዎች"}</div>
          {language === "EN" ? (
            <h1>Move through Addis. <span>Travel beyond.</span></h1>
          ) : (
            <h1>{t.heroTitle}</h1>
          )}
          <p>{language === "EN" ? "City buses and long-distance coaches in one simple, reliable travel experience." : t.heroText}</p>
          <div className="hero-actions">
            <a href="#routes">{language === "EN" ? "Find your journey" : "ጉዞዎን ያግኙ"} <span>→</span></a>
            <a href="/bookings">{language === "EN" ? "View my trips" : "ጉዞዎቼን ይመልከቱ"}</a>
          </div>
          <div className="hero-trust" aria-label={language === "EN" ? "Travel benefits" : "የጉዞ ጥቅሞች"}>
            <span><i aria-hidden="true">✓</i>{language === "EN" ? "Clear ETB fares" : "ግልጽ የብር ዋጋ"}</span>
            <span><i aria-hidden="true">✓</i>{language === "EN" ? "Choose your seat" : "መቀመጫ ይምረጡ"}</span>
            <span><i aria-hidden="true">✓</i>{language === "EN" ? "Digital ticket" : "ዲጂታል ቲኬት"}</span>
          </div>
        </div>
        <aside className="hero-route-preview">
          <div className="hero-preview-top">
            <div><small>LIVE CITY SERVICE</small><strong>{language === "EN" ? "Next bus near you" : "በአቅራቢያዎ ያለው ቀጣይ አውቶቡስ"}</strong></div>
            <span><i /> LIVE</span>
          </div>
          <div className="hero-preview-route">
            <div><i /><span><small>FROM</small><strong>Megenagna</strong></span></div>
            <em />
            <div><i /><span><small>TO</small><strong>Mexico Square</strong></span></div>
          </div>
          <div className="hero-preview-bus">
            <span aria-hidden="true">🚌</span>
            <div><small>ROUTE 101 · SHEGER CITY BUS</small><strong>Arriving in <b>3 min</b></strong></div>
            <a href="#routes" aria-label="View Route 101">→</a>
          </div>
          <div className="hero-preview-stats">
            <span><small>DEPARTURES TODAY</small><strong>24</strong></span>
            <span><small>FARE FROM</small><strong>ETB 12</strong></span>
            <span><small>STATUS</small><strong>On time</strong></span>
          </div>
        </aside>
      </div>
    </section>

    <section className="content-width relative z-10 -mt-8" aria-label="Trip search">
      <div className="journey-search-card soft-shadow rounded-3xl border border-white/70 bg-white p-4 sm:p-6">
        <div className="journey-search-top flex flex-wrap items-center justify-between gap-3">
          <div className="journey-search-title"><small>{language === "EN" ? "PLAN YOUR TRIP" : "ጉዞዎን ያቅዱ"}</small><strong>{language === "EN" ? "Where would you like to go?" : "ወዴት መሄድ ይፈልጋሉ?"}</strong></div>
          <div className="flex items-center gap-2">
            <span aria-live="polite" className={`rounded-full px-3 py-1.5 text-xs font-semibold ${scheduleState === "live" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              {scheduleState === "loading" ? "Checking live schedules…" : scheduleState === "live" ? "● Live operator schedules" : t.preview}
            </span>
            {scheduleState === "preview" && <button className="schedule-retry" onClick={() => void refreshLiveSchedules()} type="button">{language === "EN" ? "Retry live schedules" : "ቀጥታ መርሐ ግብርን እንደገና ሞክር"}</button>}
          </div>
        </div>
        <div className="journey-search-body">
          <div className="flex rounded-xl bg-emerald-50 p-1" role="tablist" aria-label="Bus service">
            <button
              aria-selected={service === "city"}
              className={`search-service-tab rounded-lg transition ${service === "city" ? "active bg-[var(--green)] text-white shadow-sm" : "text-[var(--green-dark)] hover:bg-white"}`}
              onClick={() => selectService("city")}
              role="tab"
              type="button"
            >
              <span aria-hidden="true">▰</span><i><strong>{t.city}</strong></i>
            </button>
            <button
              aria-selected={service === "intercity"}
              className={`search-service-tab rounded-lg transition ${service === "intercity" ? "active bg-[var(--green)] text-white shadow-sm" : "text-[var(--green-dark)] hover:bg-white"}`}
              onClick={() => selectService("intercity")}
              role="tab"
              type="button"
            >
              <span aria-hidden="true">⌁</span><i><strong>{t.long}</strong></i>
            </button>
          </div>
          <div className="journey-fields grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr_.78fr_auto]">
          <SearchSelect
            error={routeError}
            label={language === "EN" ? "From" : "መነሻ"}
            marker="from"
            onChange={setOrigin}
            options={originOptions}
            recentOptions={recentLocations}
            value={origin}
          />
          <button
            aria-label="Swap origin and destination"
            className="route-swap-button"
            onClick={swapRoute}
            type="button"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 8h14m-3-3 3 3-3 3M19 16H5m3-3-3 3 3 3" />
            </svg>
          </button>
          <SearchSelect
            error={routeError}
            label={language === "EN" ? "To" : "መድረሻ"}
            marker="to"
            onChange={setDestination}
            options={destinationOptions}
            recentOptions={recentLocations}
            value={destination}
          />
          <DateField
            error={dateError}
            label={language === "EN" ? "Travel date" : "የጉዞ ቀን"}
            minimum={minimumTravelDate}
            onChange={setTravelDate}
            value={travelDate}
          />
          <button
            className="journey-search-submit rounded-xl px-6 py-4 font-bold text-white transition disabled:cursor-wait disabled:opacity-70"
            disabled={searching || !travelDate || origin === destination}
            onClick={searchRoutes}
            type="button"
          >
            {searching
              ? (language === "EN" ? "Searching…" : "በመፈለግ ላይ…")
              : service === "city"
                ? (language === "EN" ? "Search city buses" : "የከተማ አውቶቡስ ፈልግ")
                : (language === "EN" ? "Search long-distance coaches" : "የረጅም ርቀት አውቶቡስ ፈልግ")}
          </button>
          </div>
        </div>
      </div>
      <div className="popular-journeys">
        <span>{language === "EN" ? "Popular now" : "አሁን ታዋቂ"}</span>
        {quickJourneys.map(([from, to]) => (
          <button key={`${from}-${to}`} onClick={() => usePopularJourney(from, to)} type="button">
            {from.replace(" Bus Terminal", "").replace(" Bus Station", "")} <b>→</b> {to.replace(" Bus Terminal", "").replace(" Bus Station", "")}
          </button>
        ))}
      </div>
      {recentSearches.some((item) => item.service === service) && (
        <div className="recent-searches">
          <span>{language === "EN" ? "Recent" : "የቅርብ ጊዜ"}</span>
          {recentSearches.filter((item) => item.service === service).slice(0, 3).map((item) => (
            <button key={`${item.service}-${item.origin}-${item.destination}`} onClick={() => usePopularJourney(item.origin, item.destination)} type="button">
              <i aria-hidden="true">↻</i> {item.origin.replace(" Bus Terminal", "").replace(" Bus Station", "")} → {item.destination.replace(" Bus Terminal", "").replace(" Bus Station", "")}
            </button>
          ))}
        </div>
      )}
      <div className={`service-departures service-departures-${service}`} id="routes">
        <div className="service-departures-head">
          <div><span><i />{scheduleState === "live" ? "LIVE" : "PREVIEW"}</span><strong>{searched ? `${origin} → ${destination}` : service === "city" ? (language === "EN" ? "Featured city departures" : "ተመራጭ የከተማ መነሻዎች") : (language === "EN" ? "Featured long-distance departures" : "ተመራጭ የረጅም ርቀት መነሻዎች")}</strong><small>{visibleTrips.length} {language === "EN" ? "departures" : "መነሻዎች"} · {language === "EN" ? "from" : "ከ"} ETB {formatFare(lowestVisibleFare)}</small></div>
          <div className="result-controls" aria-label="Departure filters">
            <label><span className="sr-only">Sort departures</span><select onChange={(event) => setResultSort(event.target.value as typeof resultSort)} value={resultSort}><option value="soonest">{language === "EN" ? "Departing soonest" : "በቅርቡ የሚነሳ"}</option><option value="fare">{language === "EN" ? "Lowest fare" : "ዝቅተኛ ዋጋ"}</option><option value="seats">{language === "EN" ? "Most seats" : "ብዙ መቀመጫዎች"}</option></select></label>
            <label><span className="sr-only">Filter by departure time</span><select onChange={(event) => setTimeFilter(event.target.value as typeof timeFilter)} value={timeFilter}><option value="all">{language === "EN" ? "Any time" : "ማንኛውም ሰዓት"}</option><option value="morning">{language === "EN" ? "Morning" : "ጠዋት"}</option><option value="afternoon">{language === "EN" ? "Afternoon" : "ከሰዓት"}</option><option value="evening">{language === "EN" ? "Evening" : "ምሽት"}</option></select></label>
            <label><span className="sr-only">Filter by seat availability</span><select onChange={(event) => setSeatFilter(event.target.value as typeof seatFilter)} value={seatFilter}><option value="all">{language === "EN" ? "All seats" : "ሁሉም መቀመጫዎች"}</option><option value="available">{language === "EN" ? "Seats available" : "ክፍት መቀመጫ"}</option><option value="plenty">{language === "EN" ? "10+ seats" : "10+ መቀመጫ"}</option></select></label>
            {(timeFilter !== "all" || seatFilter !== "all") && <button className="clear-result-filters" onClick={() => { setTimeFilter("all"); setSeatFilter("all"); }} type="button">{language === "EN" ? "Clear" : "አጽዳ"}</button>}
          </div>
        </div>
        {scheduleState === "loading" ? <RouteSkeletons /> : visibleTrips.length ? <div className="grid gap-3">
          {displayedTrips.map((trip, index) => <TripCard featured={index === 0} isSaved={savedTripIds.includes(trip.id)} key={trip.id} onSave={() => toggleSavedTrip(trip)} trip={trip} selected={selectedTrip?.id === trip.id} onSelect={() => openJourneyDetails(trip)} />)}
          {!searched && visibleTrips.length > 2 && <button className="show-more-trips" onClick={() => setResultsExpanded((expanded) => !expanded)} type="button">{resultsExpanded ? (language === "EN" ? "Show fewer departures" : "ጥቂት መነሻዎችን አሳይ") : (language === "EN" ? `See ${visibleTrips.length - 2} more departures` : `ተጨማሪ ${visibleTrips.length - 2} መነሻዎችን ይመልከቱ`)}<span aria-hidden="true">{resultsExpanded ? "↑" : "↓"}</span></button>}
        </div> : <div className="service-departures-empty"><span>▰</span><strong>{language === "EN" ? "No departures match this journey" : "ለዚህ ጉዞ የሚመሳሰል መነሻ የለም"}</strong><p>{language === "EN" ? "Try a different time, reset the filters, or browse the next available departures." : "ሌላ ሰዓት ይሞክሩ፣ ማጣሪያዎችን ያጽዱ ወይም ቀጣዮቹን መነሻዎች ይመልከቱ።"}</p><div className="empty-route-actions">{(timeFilter !== "all" || seatFilter !== "all") && <button className="empty-clear-filters" onClick={() => { setTimeFilter("all"); setSeatFilter("all"); }} type="button">{language === "EN" ? "Clear filters" : "ማጣሪያዎችን አጽዳ"}</button>}<button className="empty-browse-routes" onClick={() => { setSearched(false); setTimeFilter("all"); setSeatFilter("all"); setResultsExpanded(true); }} type="button">{language === "EN" ? `Browse ${service === "city" ? "city" : "coach"} departures` : "መነሻዎችን ይመልከቱ"} <span aria-hidden="true">→</span></button></div></div>}
      </div>
    </section>

    <section className="content-width home-info-section" id="how-it-works">
      <div className="home-info-card">
        <div className="home-info-tabs" role="tablist" aria-label="Travel information">
          <button aria-selected={homeInfoTab === "alerts"} className={homeInfoTab === "alerts" ? "active" : ""} onClick={() => setHomeInfoTab("alerts")} role="tab" type="button">
            <span aria-hidden="true">◉</span> {language === "EN" ? "Live travel updates" : "የቀጥታ ጉዞ መረጃ"}
          </button>
          <button aria-selected={homeInfoTab === "guide"} className={homeInfoTab === "guide" ? "active" : ""} onClick={() => setHomeInfoTab("guide")} role="tab" type="button">
            <span aria-hidden="true">✓</span> {language === "EN" ? "How SholGo works" : "SholGo እንዴት ይሰራል"}
          </button>
        </div>
        {homeInfoTab === "alerts" ? (
          <div className="home-info-panel" role="tabpanel">
            <div className="home-info-heading">
              <div><small>LIVE NETWORK</small><h2>{language === "EN" ? "Know before you go" : "ከመጓዝዎ በፊት ይወቁ"}</h2></div>
              <a href="/status">{language === "EN" ? "All service updates" : "ሁሉም የአገልግሎት መረጃ"} <span>→</span></a>
            </div>
            <div className="compact-alerts">
              <CompactInfo icon="101" title={language === "EN" ? "City Route 101" : "የከተማ መስመር 101"} text={language === "EN" ? "Normal service · next bus in 3 min" : "መደበኛ አገልግሎት · ቀጣይ አውቶቡስ በ3 ደቂቃ"} />
              <CompactInfo icon="30" title={language === "EN" ? "Long-distance boarding" : "የረጅም ርቀት መሳፈሪያ"} text={language === "EN" ? "Arrive 30 minutes before departure" : "ከመነሳቱ 30 ደቂቃ በፊት ይድረሱ"} />
              <CompactInfo icon="♿" title={language === "EN" ? "Accessible assistance" : "የተደራሽነት እርዳታ"} text={language === "EN" ? "Support available at Megenagna" : "በመገናኛ እርዳታ ይገኛል"} />
            </div>
          </div>
        ) : (
          <div className="home-info-panel" role="tabpanel">
            <div className="home-info-heading"><div><small>EASY BOOKING</small><h2>{t.uncertainty}</h2></div><a href="#routes">{language === "EN" ? "Start searching" : "ፍለጋ ይጀምሩ"} <span>→</span></a></div>
            <div className="compact-steps">
              <CompactInfo icon="01" title={language === "EN" ? "Find your route" : "መስመርዎን ያግኙ"} text={language === "EN" ? "Compare times, stops and ETB fares." : "ሰዓት፣ ማቆሚያ እና ዋጋ ያነጻጽሩ።"} />
              <CompactInfo icon="02" title={language === "EN" ? "Choose your seat" : "መቀመጫ ይምረጡ"} text={language === "EN" ? "Select seats for every passenger." : "ለእያንዳንዱ ተሳፋሪ መቀመጫ ይምረጡ።"} />
              <CompactInfo icon="03" title={language === "EN" ? "Keep your ticket" : "ቲኬትዎን ያስቀምጡ"} text={language === "EN" ? "Your QR ticket stays in My Trips." : "የQR ቲኬትዎ በጉዞዎቼ ውስጥ ይቀመጣል።"} />
            </div>
          </div>
        )}
      </div>
    </section>
    <footer className="rider-footer" id="support">
      <div className="content-width footer-support-strip">
        <div><span aria-hidden="true">?</span><p><strong>{language === "EN" ? "Need help with your journey?" : "ለጉዞዎ እርዳታ ይፈልጋሉ?"}</strong><small>{language === "EN" ? "Find booking, boarding and accessibility support." : "የቦታ ማስያዝ፣ የመሳፈሪያ እና የተደራሽነት እርዳታ ያግኙ።"}</small></p></div>
        <a href="/support">{language === "EN" ? "Open help centre" : "የእርዳታ ማዕከል"} <b>→</b></a>
      </div>
      <div className="content-width footer-main">
        <div className="footer-brand">
          <a href="#top" aria-label="SholGo home"><span>S</span><strong>SholGo</strong></a>
          <p>{language === "EN" ? "One trusted place for city buses and long-distance journeys across Ethiopia." : "ለከተማ አውቶቡሶች እና ለኢትዮጵያ የረጅም ርቀት ጉዞዎች አንድ የታመነ ቦታ።"}</p>
          <div className="footer-trust"><span>✓ ETB fares</span><span>✓ Digital tickets</span><span>✓ Local support</span></div>
        </div>
        <FooterLinks title={language === "EN" ? "Travel" : "ጉዞ"} links={[
          [language === "EN" ? "Find a bus" : "አውቶቡስ ይፈልጉ", "#routes"],
          [language === "EN" ? "My trips" : "ጉዞዎቼ", "/bookings"],
          [language === "EN" ? "Find ticket" : "ቲኬት ፈልግ", "/ticket"],
          [language === "EN" ? "Saved routes" : "የተቀመጡ መስመሮች", "/saved"],
        ]} />
        <FooterLinks title={language === "EN" ? "Travel information" : "የጉዞ መረጃ"} links={[
          [language === "EN" ? "Service status" : "የአገልግሎት ሁኔታ", "/status"],
          [language === "EN" ? "Notifications" : "ማሳወቂያዎች", "/notifications"],
          [language === "EN" ? "Accessibility support" : "የተደራሽነት ድጋፍ", "/support"],
          [language === "EN" ? "Help centre" : "የእርዳታ ማዕከል", "/support"],
        ]} />
        <FooterLinks title={language === "EN" ? "Partners" : "አጋሮች"} links={[
          [language === "EN" ? "Operator portal" : "የኦፕሬተር መግቢያ", "/operator"],
          [language === "EN" ? "Profile and settings" : "መለያ እና ቅንብሮች", "/profile"],
        ]} />
      </div>
      <div className="content-width footer-bottom">
        <span>© 2026 SholGo · Addis Ababa, Ethiopia</span>
        <span>{language === "EN" ? "English · አማርኛ" : "አማርኛ · English"}</span>
      </div>
    </footer>

    <nav className="mobile-rider-nav" aria-label="Mobile navigation">
      <a href="#top"><span aria-hidden="true">⌂</span>{language === "EN" ? "Home" : "መነሻ"}</a>
      <a href="/bookings"><span aria-hidden="true">▣</span>{language === "EN" ? "My trips" : "ጉዞዎቼ"}</a>
      <a href="/ticket"><span aria-hidden="true">⌖</span>{language === "EN" ? "Ticket" : "ቲኬት"}</a>
      <a href="/support"><span aria-hidden="true">◉</span>{language === "EN" ? "Support" : "እርዳታ"}</a>
      <a href="/profile"><span aria-hidden="true">○</span>{language === "EN" ? "Profile" : "መለያ"}</a>
    </nav>

    {journeyDetails && (
      <JourneyDetails
        onChooseSeats={() => {
          chooseTrip(journeyDetails);
          setJourneyDetails(null);
        }}
        onClose={() => setJourneyDetails(null)}
        trip={journeyDetails}
      />
    )}
    {selectedTrip && (
      <BookingPanel
        date={travelDate}
        isDemo={selectedTripIsPreview}
        isBooking={isBooking}
        seatAvailability={seatAvailability}
        seatMapError={seatMapError}
        seatMapLoading={seatMapLoading}
        onCancel={() => { void releaseSeatHolds(); setSelectedTrip(null); setSelectedSeats([]); setContinueAfterSignIn(false); }}
        onContinue={confirmBooking}
        onPassengerChange={updatePassengerCount}
        onSeatToggle={toggleSeat}
        passengers={passengers}
        seatSelectionError={seatSelectionError}
        seatPreference={seatPreference}
        selectedSeats={selectedSeats}
        total={selectedTotal}
        trip={selectedTrip}
      />
    )}
    {confirmation && <ConfirmationCard confirmation={confirmation} onClose={() => setConfirmation(null)} />}
    {notice && !confirmation && <div className="fixed bottom-24 left-1/2 z-[70] w-[min(420px,calc(100%-32px))] -translate-x-1/2 rounded-xl bg-[#102a24] px-4 py-3 text-center text-sm font-medium text-white shadow-xl" role="status">{notice}</div>}
    {paymentOpen && selectedTrip && (
      <PaymentModal
        date={travelDate}
        bookingGroup={bookingGroup}
        holdExpiresAt={Object.values(seatHolds)[0]?.expiresAt}
        isDemo={selectedTripIsPreview}
        onClose={() => {
          paymentPollCancelled.current = true;
          void releaseSeatHolds();
          setPaymentOpen(false);
          setPaymentState("ready");
          setPaymentReference("");
          setPaymentIntent(null);
          setBookingGroup(null);
          setPaymentError("");
        }}
        onComplete={completePayment}
        onDone={() => {
          paymentPollCancelled.current = true;
          if (selectedTripIsPreview) {
            window.location.assign("/bookings");
            return;
          }
          setPaymentOpen(false);
          setSelectedTrip(null);
          setSelectedSeats([]);
          setPaymentState("ready");
          setPaymentReference("");
          setPaymentIntent(null);
          setBookingGroup(null);
          setPaymentError("");
        }}
        onVerify={() => {
          if (bookingGroup?.id) void verifyBookingGroupPayment(bookingGroup.id);
        }}
        passengers={passengers}
        reference={paymentReference}
        paymentError={paymentError}
        paymentIntent={paymentIntent}
        selectedSeats={selectedSeats}
        state={paymentState}
        total={selectedTotal}
        trip={selectedTrip}
      />
    )}
    {authOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-emerald-950/55 p-4" role="dialog" aria-modal="true" aria-label="Phone sign in">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-bold tracking-[.16em] text-[var(--orange)]">SHOLGO ACCOUNT</p><h2 className="mt-2 text-2xl font-bold text-[var(--ink)]">{language === "EN" ? "Sign in with your phone" : "በስልክ ቁጥርዎ ይግቡ"}</h2></div>
          <button className="text-lg text-slate-500" onClick={() => setAuthOpen(false)} type="button" aria-label="Close">×</button>
        </div>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{language === "EN" ? "Use your phone number to securely access bookings, tickets, and payment." : "በስልክ ቁጥርዎ በደህንነት ይግቡ።"}</p>
        <label className="mt-5 block text-sm font-bold text-[var(--ink)]">{language === "EN" ? "Mobile number" : "የሞባይል ቁጥር"}
          <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+2519XXXXXXXX" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--cream)] px-4 py-3 outline-none focus:border-[var(--green)]" />
        </label>
        {otpRequested && <label className="mt-4 block text-sm font-bold text-[var(--ink)]">{language === "EN" ? "Verification code" : "የማረጋገጫ ኮድ"}
          <input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\s/g, ""))} placeholder="Enter code" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--cream)] px-4 py-3 tracking-[.25em] outline-none focus:border-[var(--green)]" />
        </label>}
        <button className="mt-4 w-full rounded-xl bg-[var(--green)] px-5 py-3 font-bold text-white hover:bg-[var(--green-dark)]" onClick={otpRequested ? verifyOtp : requestOtp} type="button">{otpRequested ? (language === "EN" ? "Verify and sign in" : "አረጋግጥ እና ግባ") : (language === "EN" ? "Send secure code" : "የደህንነት ኮድ ላክ")}</button>
        {otpRequested && <button className="mt-3 w-full text-sm font-bold text-[var(--green)] underline" onClick={requestOtp} type="button">{language === "EN" ? "Send a new code" : "አዲስ ኮድ ላክ"}</button>}
        {authStatus && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-[var(--green-dark)]" role="status">{authStatus}</p>}
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>{language === "EN" ? "Payments:" : "ክፍያ:"}</strong> {language === "EN" ? "Telebirr checkout will appear here after merchant API credentials are connected." : "የቴሌብር ክፍያ የንግድ API መረጃ ከተገናኘ በኋላ እዚህ ይታያል።"}</div>
      </div>
    </div>}
  </main>;
}

function JourneyDetails({ onChooseSeats, onClose, trip }: { onChooseSeats: () => void; onClose: () => void; trip: Trip }) {
  const intercity = trip.service === "intercity";

  return (
    <div className="journey-details-overlay fixed inset-0 z-50 flex items-end bg-emerald-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label="Journey details">
      <section className="journey-details-dialog adaptive-card mx-auto w-full max-w-5xl rounded-t-[24px] bg-[#f4f7f3] shadow-2xl sm:rounded-[24px]">
        <div className="journey-detail-hero relative overflow-hidden bg-gradient-to-br from-[#063d31] via-[#087057] to-[#0a8964] px-3 py-4 text-white sm:px-4">
          <div className="journey-detail-hero-top relative flex items-center justify-between gap-3">
            <div className="journey-detail-badges flex flex-wrap items-center gap-2">
              <span className="journey-detail-pill journey-detail-pill--status rounded-full bg-[#f7c844] px-2.5 py-1.5 text-[9px] font-black leading-none text-[#17352d]">ON TIME</span>
              <span className="journey-detail-pill journey-detail-pill--service rounded-full bg-white/15 px-2.5 py-1.5 text-[9px] font-black leading-none">{intercity ? "LONG DISTANCE" : "CITY BUS"}</span>
              <span className="journey-detail-pill rounded-full bg-white/10 px-2.5 py-1.5 text-[9px] font-bold leading-none">{trip.tag}</span>
            </div>
            <button aria-label="Close journey details" className="journey-detail-close grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-xl text-white transition hover:bg-white/20" onClick={onClose} type="button">×</button>
          </div>
          <p className="journey-detail-operator mt-4 text-[10px] font-black uppercase tracking-[.16em] text-emerald-100/80">{trip.operator}</p>
          <h2 className="journey-detail-title mt-2 flex flex-wrap items-center gap-2 text-xl font-black leading-tight tracking-tight sm:text-2xl">{trip.origin}<span aria-hidden="true" className="text-[#f7c844]">→</span>{trip.destination}</h2>
          <p className="journey-detail-subtitle mt-2 flex flex-wrap items-center gap-2 text-sm text-emerald-50/80">{trip.label}<span aria-hidden="true">·</span>{trip.coach}</p>

          <div className="journey-detail-route-preview mt-5 grid grid-cols-3 items-center gap-4 rounded-[18px] border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm sm:gap-7 sm:p-4">
            <div className="journey-detail-timepoint min-w-0">
              <span className="block text-[9px] font-black tracking-[.12em] text-emerald-100/70">DEPARTURE</span>
              <strong className="mt-1 block text-2xl font-black leading-none tracking-tight">{trip.departure}</strong>
              <small className="mt-1 block truncate text-[10px] text-emerald-50/80">{trip.origin}</small>
            </div>
            <div className="journey-detail-route-middle flex flex-col items-center text-center">
              <span className="text-[10px] font-bold">{trip.duration} · Direct</span>
              <div aria-hidden="true" className="relative mt-3 w-full border-t-2 border-dashed border-white/35"><i className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#f7c844]" /></div>
            </div>
            <div className="journey-detail-timepoint journey-detail-timepoint--arrival min-w-0 text-right">
              <span className="block text-[9px] font-black tracking-[.12em] text-emerald-100/70">ARRIVAL</span>
              <strong className="mt-1 block text-2xl font-black leading-none tracking-tight">{trip.arrival}</strong>
              <small className="mt-1 block truncate text-[10px] text-emerald-50/80">{trip.destination}</small>
            </div>
          </div>
        </div>

        <div className="journey-next-step sm:hidden">
          <div><span>READY TO CONTINUE</span><strong>Choose your seat</strong></div>
          <button onClick={onChooseSeats} type="button">Next <span aria-hidden="true">→</span></button>
        </div>

        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1.25fr_.75fr]">
          <div className="space-y-4">
            <article className="adaptive-card rounded-[18px] border border-emerald-950/10 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between"><div><p className="text-xs font-black tracking-[0.14em] text-[#df6b35]">JOURNEY TIMELINE</p><h3 className="mt-1 text-xl font-black">Stops and boarding</h3></div><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-black text-emerald-800">Live status</span></div>
              <div className="relative mt-4 ml-2 space-y-5 rounded-2xl bg-[#f7faf7] p-3 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:border-l-2 before:border-dashed before:border-emerald-300">
                <TimelineStop active label={trip.origin} note={intercity ? "Main terminal · Gate information shown 30 min before departure" : "Board at the marked SholGo stop"} time={trip.departure} />
                <TimelineStop label={intercity ? "Comfort stop" : "Mid-route stops"} note={intercity ? "One scheduled rest stop" : "Vehicle stops on request along the route"} time={intercity ? "Midway" : "Local"} />
                <TimelineStop label={trip.destination} note="Expected arrival · traffic conditions may affect this time" time={trip.arrival} />
              </div>
            </article>

            <article className="adaptive-card rounded-[18px] border border-emerald-950/10 bg-white p-4 shadow-sm sm:p-5">
              <p className="text-xs font-black tracking-[0.14em] text-[#df6b35]">TRAVEL COMFORT</p>
              <h3 className="mt-1 text-xl font-black">What is included</h3>
              <div className="adaptive-card-grid mt-4">
                <Amenity icon="♿" label="Accessible support" />
                <Amenity icon="▣" label="Digital ticket" />
                <Amenity icon="◷" label="Live updates" />
                <Amenity icon={intercity ? "⌁" : "●"} label={intercity ? "Luggage space" : "Frequent stops"} />
              </div>
            </article>
          </div>

          <aside className="adaptive-card h-fit overflow-hidden rounded-[20px] bg-white shadow-[0_14px_40px_rgba(8,63,51,0.1)] sm:sticky sm:top-5">
            <div className="border-b border-emerald-950/10 bg-gradient-to-r from-emerald-50 to-[#fff8df] p-4 sm:p-5">
            <p className="text-xs font-black tracking-[0.14em] text-slate-400">FARE SUMMARY</p>
            <div className="mt-4 flex items-end justify-between"><span className="text-sm text-slate-500">One passenger</span><strong className="text-3xl text-[#0b674f]">ETB {formatFare(trip.fare)}</strong></div>
            </div>
            <div className="p-4 sm:p-5">
            <div className="mt-5 space-y-3 border-y border-slate-100 py-5 text-sm">
              <JourneyFact label="Seats available" value={`${trip.seats} seats`} />
              <JourneyFact label="Service" value={intercity ? "Long distance" : "City bus"} />
              <JourneyFact label="Changes" value="Direct route" />
              <JourneyFact label="Booking" value="Instant confirmation" />
            </div>
            <button className="mt-5 w-full rounded-xl bg-[#0b674f] py-3.5 font-black text-white shadow-lg shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:bg-[#074d3c]" onClick={onChooseSeats} type="button">Choose seats</button>
            <button className="mt-2 w-full py-2 text-sm font-bold text-slate-500 hover:text-slate-700" onClick={onClose} type="button">Back to results</button>
            <p className="mt-3 text-center text-[11px] leading-4 text-slate-400">No payment is taken until you review and confirm your seats.</p>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

function TimelineStop({ active = false, label, note, time }: { active?: boolean; label: string; note: string; time: string }) {
  return <div className="relative grid grid-cols-[18px_1fr_auto] gap-3"><span className={`relative z-10 mt-1 h-4 w-4 rounded-full border-4 border-white shadow ${active ? "bg-[#0b674f] ring-4 ring-emerald-100" : "bg-[#f7c844]"}`} /><div><p className="font-black">{label}</p><p className="mt-1 text-xs leading-5 text-slate-500">{note}</p></div><strong className="text-sm text-[#0b674f]">{time}</strong></div>;
}

function Amenity({ icon, label }: { icon: string; label: string }) {
  return <div className="rounded-xl bg-[#f4f8f4] p-3"><span className="text-lg text-[#0b674f]">{icon}</span><p className="mt-2 text-xs font-black leading-4 text-slate-700">{label}</p></div>;
}

function JourneyFact({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-4"><span className="text-slate-500">{label}</span><strong className="text-right">{value}</strong></div>;
}

function BookingPanel({
  date,
  isDemo,
  isBooking,
  onCancel,
  onContinue,
  onPassengerChange,
  onSeatToggle,
  passengers,
  seatAvailability,
  seatMapError,
  seatMapLoading,
  seatPreference,
  seatSelectionError,
  selectedSeats,
  total,
  trip,
}: {
  date: string;
  isDemo: boolean;
  isBooking: boolean;
  onCancel: () => void;
  onContinue: () => void;
  onPassengerChange: (value: number) => void;
  onSeatToggle: (seat: string) => void;
  passengers: number;
  seatAvailability: SeatAvailability[];
  seatMapError: string;
  seatMapLoading: boolean;
  seatPreference: "Any" | "Window" | "Aisle";
  seatSelectionError: string;
  selectedSeats: string[];
  total: number;
  trip: Trip;
}) {
  const seatsRemaining = passengers - selectedSeats.length;
  const seatRows = new Map<number, SeatAvailability[]>();
  for (const seat of seatAvailability) seatRows.set(seat.row_number, [...(seatRows.get(seat.row_number) ?? []), seat]);
  const columnCount = Math.max(5, ...seatAvailability.map((seat) => seat.column_number));

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-emerald-950/45 p-0 backdrop-blur-[2px] sm:p-4" role="dialog" aria-modal="true" aria-label="Choose passengers and seats">
      <section className="seat-picker-dialog adaptive-card mx-auto w-full overflow-y-auto rounded-t-[1.5rem] bg-white shadow-2xl sm:rounded-[1.5rem]">
        <div className="seat-picker-head flex items-start justify-between border-b border-[var(--line)] px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <p className="text-xs font-black tracking-[.16em] text-[var(--orange)]">CHOOSE YOUR SEATS</p>
            <h2 className="mt-1 text-xl font-black text-[var(--ink)] sm:text-2xl">{trip.origin} <span className="text-[var(--green)]">→</span> {trip.destination}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{trip.operator} · {trip.departure} · {trip.duration}</p>
            <BookingSteps active="seats" />
          </div>
          <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-100 text-xl text-slate-600 transition hover:bg-slate-200" onClick={onCancel} type="button" aria-label="Close seat selection">×</button>
        </div>

        <div className="seat-picker-content grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_.82fr]">
          <div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-black">Passengers</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">Choose up to four riders per booking.</p>
              </div>
              <div className="flex items-center rounded-xl border border-[var(--line)] bg-[var(--cream)] p-1">
                <button className="grid h-9 w-9 place-items-center rounded-lg text-lg font-bold text-[var(--green)] hover:bg-white disabled:opacity-30" disabled={passengers === 1} onClick={() => onPassengerChange(passengers - 1)} type="button">−</button>
                <span className="min-w-10 text-center text-lg font-black">{passengers}</span>
                <button className="grid h-9 w-9 place-items-center rounded-lg text-lg font-bold text-[var(--green)] hover:bg-white disabled:opacity-30" disabled={passengers === 4} onClick={() => onPassengerChange(passengers + 1)} type="button">+</button>
              </div>
            </div>

            <div className="adaptive-card mt-4 rounded-[20px] border border-emerald-100 bg-[#f4f9f5] p-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div><p className="text-xs font-bold text-[var(--muted)]">FRONT OF BUS</p><p className="mt-1 text-sm font-black text-[var(--green-dark)]">Driver ◉</p></div>
                <div className="flex flex-wrap gap-3 text-[10px] font-bold text-[var(--muted)]"><span>□ Available</span>{seatPreference !== "Any" && <span className="text-amber-700">□ Preferred</span>}<span className="text-[var(--orange)]">■ Selected</span><span className="text-slate-500">■ Booked or held</span><span className="text-slate-400">■ Reserved</span></div>
              </div>
              {seatMapLoading ? <p className="py-8 text-center text-sm text-[var(--muted)]" role="status">Loading live seat availability…</p> : seatMapError ? <p className="py-8 text-center text-sm font-bold text-rose-700" role="alert">{seatMapError}</p> : !seatAvailability.length ? <p className="py-8 text-center text-sm text-[var(--muted)]">No seat layout has been published for this departure.</p> : <div className="mx-auto max-w-sm space-y-2" aria-label="Seat map" role="group">
                {[...seatRows.entries()].sort(([first], [second]) => first - second).map(([rowNumber, rowSeats]) => (
                  <div className="grid gap-2" key={rowNumber} style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}>
                    {rowSeats.map((seat) => {
                      const unavailable = seat.status !== "available";
                      const selected = selectedSeats.includes(seat.seat_number);
                      const statusLabel = seat.status === "booked" ? "booked" : seat.status === "held" ? "temporarily held" : seat.status === "unavailable" ? "reserved" : selected ? "selected" : "available";
                      return <button
                        aria-label={`Seat ${seat.seat_number}, ${statusLabel}${seat.category === "accessible" ? ", accessible seat" : ""}`}
                        aria-pressed={selected}
                        className={`grid h-10 place-items-center rounded-lg text-sm font-black transition ${unavailable ? "cursor-not-allowed bg-slate-200 text-slate-400" : selected ? "bg-[var(--orange)] text-white shadow-lg shadow-orange-200" : isPreferredSeat(seat, seatAvailability, seatPreference) ? "border-2 border-amber-300 bg-amber-50 text-[var(--green-dark)] shadow-sm hover:-translate-y-0.5" : "border border-emerald-200 bg-white text-[var(--green-dark)] hover:-translate-y-0.5 hover:border-[var(--green)]"}`}
                        disabled={unavailable}
                        key={seat.seat_number}
                        onClick={() => onSeatToggle(seat.seat_number)}
                        style={{ gridColumnStart: seat.column_number }}
                        type="button"
                      >{seat.seat_number}</button>;
                    })}
                  </div>
                ))}
              </div>
              }
              {seatSelectionError && <p className="seat-limit-error" role="alert">{seatSelectionError}</p>}
            </div>
          </div>

          <aside className="seat-picker-summary adaptive-card h-fit rounded-[20px] bg-[var(--green-dark)] p-4 text-white sm:sticky sm:top-4 sm:p-5">
            <p className="text-xs font-bold tracking-[.16em] text-[var(--gold)]">BOOKING SUMMARY</p>
            <h3 className="mt-3 text-xl font-black">{trip.label}</h3>
            <div className="mt-4 space-y-2.5 border-y border-white/15 py-4 text-sm">
              <SummaryRow label="Travel date" value={formatTravelDate(date)} />
              <SummaryRow label="Passengers" value={String(passengers)} />
              <SummaryRow label="Selected seats" value={selectedSeats.length ? selectedSeats.join(", ") : "Choose seats"} />
              <SummaryRow label="Fare per rider" value={`ETB ${formatFare(trip.fare)}`} />
            </div>
            <div className="mt-4 rounded-xl bg-white/10 p-3"><div className="flex items-end justify-between"><span className="text-sm text-emerald-100">Total fare</span><strong className="text-2xl">ETB {formatFare(total)}</strong></div><p className="mt-1 text-xs text-emerald-100/75">{passengers} passenger{passengers === 1 ? "" : "s"} × ETB {formatFare(trip.fare)}</p></div>
            <p className={`mt-3 rounded-xl px-3 py-2 text-xs font-bold ${seatsRemaining === 0 ? "bg-emerald-400/15 text-emerald-100" : "bg-amber-300/15 text-amber-100"}`}>
              {seatsRemaining === 0 ? "✓ All passenger seats selected" : `Select ${seatsRemaining} more seat${seatsRemaining === 1 ? "" : "s"}`}
            </p>
            <p className="mt-3 text-xs leading-5 text-emerald-100/80">{isDemo ? "Preview only: this trip will not reserve seats or take payment." : "Your seats are protected when you continue to payment. No ticket is issued until payment is confirmed."}</p>
            <button className="mt-5 w-full rounded-xl bg-[var(--gold)] py-3.5 font-black text-[var(--green-dark)] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50" disabled={isBooking || seatMapLoading || Boolean(seatMapError) || !seatAvailability.length || seatsRemaining !== 0} onClick={onContinue} type="button">
              {isBooking ? "Confirming…" : "Continue to payment →"}
            </button>
            <button className="mt-3 w-full py-2 text-sm font-bold text-emerald-100" onClick={onCancel} type="button">Choose another journey</button>
          </aside>
        </div>
      </section>
      <div className="mobile-seat-total-bar" aria-live="polite">
        <div><span>{selectedSeats.length}/{passengers} seats</span><strong>ETB {formatFare(total)}</strong></div>
        <button aria-label={seatsRemaining === 0 ? "Continue to payment" : `Select ${seatsRemaining} more seat${seatsRemaining === 1 ? "" : "s"}`} className="seat-continue-button" disabled={isBooking || seatsRemaining !== 0} onClick={onContinue} type="button">
          {isBooking ? "Confirming…" : seatsRemaining === 0 ? "Continue to payment →" : `Select ${seatsRemaining} more`}
        </button>
      </div>
    </div>
  );
}

function isPreferredSeat(seat: SeatAvailability, allSeats: SeatAvailability[], preference: "Any" | "Window" | "Aisle") {
  if (preference === "Any") return false;
  const row = allSeats.filter((item) => item.row_number === seat.row_number).sort((first, second) => first.column_number - second.column_number);
  if (preference === "Window") return seat.column_number === row[0]?.column_number || seat.column_number === row[row.length - 1]?.column_number;
  if (row.length < 2) return false;
  let largestGap = 0;
  const aisleSeats = new Set<string>();
  for (let index = 0; index < row.length - 1; index += 1) {
    const gap = row[index + 1].column_number - row[index].column_number;
    if (gap > largestGap) {
      largestGap = gap;
      aisleSeats.clear();
    }
    if (gap === largestGap) {
      aisleSeats.add(row[index].seat_number);
      aisleSeats.add(row[index + 1].seat_number);
    }
  }
  return aisleSeats.has(seat.seat_number);
}

function buildSeatLabels(capacity: number) {
  const letters = ["A", "B", "C", "D"];
  return Array.from({ length: Math.max(0, Math.floor(capacity)) }, (_, index) => {
    const row = Math.floor(index / letters.length) + 1;
    return `${row}${letters[index % letters.length]}`;
  });
}

function BookingSteps({ active }: { active: "seats" | "payment" | "ticket" }) {
  const steps = [
    ["seats", "Seats"],
    ["payment", "Payment"],
    ["ticket", "Ticket"],
  ] as const;
  const activeIndex = steps.findIndex(([key]) => key === active);
  return <ol className="booking-steps" aria-label="Booking progress">{steps.map(([key, label], index) => <li className={index <= activeIndex ? "active" : ""} key={key}><i>{index + 1}</i><span>{label}</span></li>)}</ol>;
}

function SummaryRow({ label, light, value }: { label: string; light?: boolean; value: string }) {
  return <div className="flex items-center justify-between gap-3"><span className={light ? "text-[var(--muted)]" : "text-emerald-100"}>{label}</span><strong className="text-right">{value}</strong></div>;
}

function CheckoutQrPanel({ isDemo = false, reference }: { isDemo?: boolean; reference: string }) {
  return (
    <div className="flex flex-col items-center gap-3 border-t border-dashed border-slate-200 bg-[#f7faf7] px-4 py-5 text-center sm:flex-row sm:justify-center sm:text-left">
      {reference ? (
        <TicketQrCode isPreview={isDemo} reference={reference} size={128} />
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900" role="alert">Ticket reference unavailable; QR code could not be created.</p>
      )}
      <div className="min-w-0">
        <p className="text-[10px] font-black tracking-[0.14em] text-emerald-800">{isDemo ? "PREVIEW QR · NOT VALID" : "DIGITAL TICKET QR"}</p>
        <p className="mt-1 break-all font-mono text-xs font-bold text-slate-800">{reference ? `REF · ${reference}` : "No ticket reference"}</p>
        <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">{isDemo ? "This code is for preview reference only. It cannot be used for boarding." : "Show this code when boarding to open your ticket details."}</p>
      </div>
    </div>
  );
}

function PaymentModal({
  date,
  bookingGroup,
  holdExpiresAt,
  isDemo,
  onClose,
  onComplete,
  onDone,
  onVerify,
  passengers,
  reference,
  paymentError,
  paymentIntent,
  selectedSeats,
  state,
  total,
  trip,
}: {
  date: string;
  bookingGroup: BookingGroup | null;
  holdExpiresAt?: string;
  isDemo: boolean;
  onClose: () => void;
  onComplete: () => void;
  onDone: () => void;
  onVerify: () => void;
  passengers: number;
  reference: string;
  paymentError: string;
  paymentIntent: PaymentIntent | null;
  selectedSeats: string[];
  state: "ready" | "processing" | "pending" | "success" | "failed";
  total: number;
  trip: Trip;
}) {
  const isConfirmedPaid =
    state === "success" &&
    bookingGroup?.status === "confirmed" &&
    bookingGroup?.payment_status === "succeeded";
  const isPaymentSuccess = isDemo ? state === "success" : isConfirmedPaid;
  const primaryBooking = bookingGroup?.bookings[0];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-emerald-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={isDemo ? "Demo checkout" : "Payment confirmation"}>
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-x-hidden overflow-y-auto rounded-[2rem] bg-white shadow-2xl">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#12834e] to-[#075a39] p-6 text-white">
          <div className="absolute -right-12 -top-16 h-40 w-40 rounded-full bg-white/10" />
          <div className="relative flex items-center justify-between"><div className="text-2xl font-black">{isDemo ? "SholGo" : "telebirr"} <span className="rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold">{isDemo ? "DEMO · NO CHARGE" : "CHECKOUT"}</span></div><button className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-xl" onClick={onClose} type="button" aria-label="Close">×</button></div>
          <p className="relative mt-6 text-sm text-emerald-100">{isDemo ? "Preview checkout · no real payment" : "SholGo ticket payment"}</p>
          <p className="relative mt-1 text-4xl font-black">ETB {formatFare(total)}</p>
          <p className="relative mt-2 text-xs text-emerald-100">{passengers} × ETB {formatFare(trip.fare)}</p>
        </div>
        <div className="p-6">
          {paymentIntent && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <span className="font-bold text-slate-600">
                Payment intent · {paymentIntent.provider.toUpperCase()}
                {paymentIntent.provider_reference ? ` (${paymentIntent.provider_reference})` : ""}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 font-black uppercase ${paymentIntent.status === "succeeded" ? "bg-emerald-100 text-emerald-800" : paymentIntent.status === "failed" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-900"}`}>
                {paymentIntent.status}
              </span>
            </div>
          )}

          {isPaymentSuccess ? (
            <>
              <BookingSteps active="ticket" />
              {isDemo ? (
                <>
                  <div className="mt-4 flex items-center gap-3">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-100 text-xl font-black text-emerald-700">✓</div>
                    <div>
                      <h2 className="text-xl font-black">Demo ticket preview ready</h2>
                      <p className="text-sm text-[var(--muted)]">Your preview checkout is complete.</p>
                    </div>
                  </div>
                  <section aria-label="Demo ticket preview" className="mt-5 overflow-hidden rounded-[24px] border border-emerald-950/10 bg-white shadow-sm">
                    <div className="relative overflow-hidden bg-gradient-to-br from-[#063d31] via-[#08624b] to-[#0a8160] px-5 py-5 text-white">
                      <div className="absolute -right-12 -top-16 h-40 w-40 rounded-full border-[22px] border-white/5" />
                      <div className="relative flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-black tracking-[0.16em] text-[#f7c844]">SHOLGO · DEMO TICKET</p>
                          <h3 className="mt-2 text-xl font-black">Journey ticket preview</h3>
                        </div>
                        <span className="rounded-full bg-amber-200 px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wide text-amber-950">Not valid for travel</span>
                      </div>
                      <div className="relative mt-5 flex items-center gap-3">
                        <div className="min-w-0 flex-1"><span className="text-xs font-black text-[#f7c844]">● FROM</span><p className="mt-1 text-sm font-black leading-snug">{trip.origin}</p></div>
                        <div aria-hidden="true" className="w-8 shrink-0 border-t-2 border-dashed border-white/40" />
                        <span aria-hidden="true" className="text-xl">🚌</span>
                        <div aria-hidden="true" className="w-8 shrink-0 border-t-2 border-dashed border-white/40" />
                        <div className="min-w-0 flex-1 text-right"><span className="text-xs font-black text-[#f7c844]">◆ TO</span><p className="mt-1 text-sm font-black leading-snug">{trip.destination}</p></div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-t-2 border-dashed border-slate-200 px-5 py-5 text-sm sm:grid-cols-3">
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">TRAVEL DATE</p><p className="mt-1 font-black text-slate-800">{date ? formatTravelDate(date) : "Not selected"}</p></div>
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">DEPARTURE</p><p className="mt-1 font-black text-slate-800">{trip.departure} – {trip.arrival}</p></div>
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">SEAT(S)</p><p className="mt-1 font-black text-slate-800">{selectedSeats.join(", ") || "—"}</p></div>
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">PASSENGERS</p><p className="mt-1 font-black text-slate-800">{passengers}</p></div>
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">OPERATOR · SERVICE</p><p className="mt-1 font-black text-slate-800">{trip.operator} · {trip.coach}</p></div>
                      <div><p className="text-[10px] font-black tracking-[0.12em] text-slate-400">PAYMENT</p><p className="mt-1 font-black text-amber-800">Not charged</p></div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 bg-[#f7faf7] px-5 py-3">
                      <span className="text-sm font-bold text-slate-500">Preview fare · no charge</span>
                      <strong className="text-lg font-black text-[#102a24]">ETB {formatFare(total)}</strong>
                    </div>
                    <CheckoutQrPanel isDemo reference={reference} />
                  </section>
                  <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-center text-xs leading-5 text-amber-950">Preview only: no reservation or payment was made. This demo ticket cannot be used to board.</p>
                </>
              ) : (
                  <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-[var(--line)] bg-[var(--cream)] p-4">
                    <div>
                      <p className="text-xs font-bold text-[var(--orange)]">SHOLGO E-TICKET</p>
                      <p className="mt-1 font-bold">{trip.origin} → {trip.destination}</p>
                      <p className="text-sm text-[var(--muted)]">{trip.departure} · Seats {selectedSeats.join(", ")}</p>
                      <p className="mt-1 font-mono text-xs font-bold text-slate-500">{primaryBooking?.booking_reference ?? bookingGroup?.group_reference}</p>
                    </div>
                    <TicketQrCode
                      bookingId={primaryBooking?.id}
                      paymentStatus={bookingGroup?.payment_status}
                      reference={primaryBooking?.booking_reference ?? bookingGroup?.group_reference ?? reference}
                      size={76}
                      status={bookingGroup?.status}
                    />
                  </div>
              )}
                <button className="mt-5 w-full rounded-xl bg-[var(--green)] py-3.5 font-black text-white" onClick={onDone} type="button">{isDemo ? "View my trips" : "View confirmation"}</button>
            </>
          ) : state === "pending" ? (
            <>
              <BookingSteps active="payment" />
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <p className="font-black">Payment verification pending</p>
                <p className="mt-1 text-xs leading-5 text-amber-900/80">
                  We created your booking group ({bookingGroup?.group_reference}) and are verifying payment with {paymentIntent?.provider ?? "the payment provider"}. No boarding QR is issued until payment succeeds.
                </p>
                {paymentIntent?.checkout_url && (
                  <a className="mt-3 inline-block rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-black text-white" href={paymentIntent.checkout_url} rel="noreferrer" target="_blank">
                    Complete provider checkout →
                  </a>
                )}
              </div>
              <button className="mt-5 w-full rounded-xl bg-[#107a48] py-3.5 font-black text-white" onClick={onVerify} type="button">Verify payment status</button>
              <button className="mt-3 w-full py-2 text-sm font-bold text-[var(--muted)]" onClick={onClose} type="button">Close</button>
            </>
          ) : (
            <>
              <BookingSteps active="payment" />
              <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4"><span className="grid h-10 w-10 place-items-center rounded-full bg-white text-xl">🔒</span><div><p className="font-bold text-[var(--green-dark)]">Payment review</p><p className="mt-0.5 text-xs text-[var(--muted)]">Check your journey and seats before confirmation.</p></div></div>
              <div className="mt-5 space-y-3 rounded-2xl border border-[var(--line)] p-4 text-sm"><SummaryRow label="Journey" light value={trip.label} /><SummaryRow label="Seats" light value={selectedSeats.join(", ")} /><SummaryRow label="Passengers" light value={String(passengers)} /><div className="border-t border-[var(--line)] pt-3"><SummaryRow label="Total" light value={`ETB ${formatFare(total)}`} /></div></div>
              {isDemo && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-900">Demo only. No payment will be taken and no real ticket will be created.</p>}
              {paymentError && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700" role="alert">{paymentError}</p>}
              {holdExpiresAt && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-800">Seats are protected while you complete checkout.</p>}
              <button className="mt-5 w-full rounded-xl bg-[#107a48] py-3.5 font-black text-white disabled:opacity-60" disabled={state === "processing"} onClick={onComplete} type="button">
                {state === "processing" ? "Submitting booking & payment…" : state === "failed" ? "Retry payment" : "Confirm payment"}
              </button>
              <button className="mt-3 w-full py-2 text-sm font-bold text-[var(--muted)]" onClick={onClose} type="button">Back to seats</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SearchSelect({
  error,
  label,
  marker,
  onChange,
  options,
  recentOptions,
  value,
}: {
  error?: string;
  label: string;
  marker: "from" | "to";
  onChange: (value: string) => void;
  options: readonly string[];
  recentOptions: readonly string[];
  value: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredOptions = options.filter((option) => option.toLocaleLowerCase().includes(normalizedQuery));
  const matchingRecent = recentOptions.filter((option) => options.includes(option) && option !== value).slice(0, 3);

  function choose(option: string) {
    onChange(option);
    setQuery("");
    setOpen(false);
  }

  return (
    <label className={`location-field relative flex min-w-0 items-center gap-3 rounded-xl border bg-[var(--cream)] px-4 py-3 transition focus-within:border-[var(--green)] focus-within:ring-2 focus-within:ring-emerald-100 ${error ? "location-field-error" : "border-[var(--line)]"}`}>
      <span className={`text-sm ${marker === "from" ? "text-[var(--green)]" : "text-[var(--orange)]"}`}>
        {marker === "from" ? "●" : "◆"}
      </span>
      <span className="min-w-0 grow">
        <span className="block text-xs font-semibold text-[var(--muted)]">{label}</span>
        <input
          aria-label={label}
          aria-expanded={open}
          aria-invalid={Boolean(error)}
          className="mt-0.5 w-full bg-transparent text-sm font-bold text-[var(--ink)] outline-none"
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => { setQuery(""); setOpen(true); }}
          placeholder={value}
          value={open ? query : value}
        />
      </span>
      <span className="location-field-chevron" aria-hidden="true">⌄</span>
      {open && (
        <span className="location-menu" role="listbox" aria-label={`${label} location choices`}>
          {matchingRecent.length > 0 && !normalizedQuery && (
            <span className="location-menu-group">
              <small>RECENT LOCATIONS</small>
              {matchingRecent.map((option) => <button key={`recent-${option}`} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)} role="option" type="button"><i>↻</i>{option}</button>)}
            </span>
          )}
          <span className="location-menu-group">
            <small>{normalizedQuery ? "MATCHING LOCATIONS" : "ALL LOCATIONS"}</small>
            {filteredOptions.length ? filteredOptions.map((option) => <button aria-selected={option === value} key={option} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)} role="option" type="button"><i>{marker === "from" ? "●" : "◆"}</i>{option}</button>) : <em>No matching location found</em>}
          </span>
        </span>
      )}
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

function DateField({
  error,
  label,
  minimum,
  onChange,
  value,
}: {
  error?: string;
  label: string;
  minimum: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className={`date-field relative flex min-w-0 items-center gap-3 rounded-xl border bg-[var(--cream)] px-4 py-3 transition focus-within:border-[var(--green)] focus-within:ring-2 focus-within:ring-emerald-100 ${error ? "location-field-error" : "border-[var(--line)]"}`}>
      <span className="text-sm text-[var(--gold)]">▣</span>
      <span className="min-w-0 grow">
        <span className="block text-xs font-semibold text-[var(--muted)]">{label}</span>
        <input
          aria-label={label}
          className="mt-0.5 w-full bg-transparent text-sm font-bold text-[var(--ink)] outline-none"
          min={minimum || undefined}
          onChange={(event) => onChange(event.target.value)}
          type="date"
          value={value}
        />
      </span>
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

function formatTravelDate(value: string) {
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-ET", {
    day: "numeric",
    month: "short",
    weekday: "short",
  });
}

function RouteSkeletons() {
  return (
    <div className="grid gap-4" aria-label="Loading departures" aria-live="polite">
      {[0, 1, 2].map((item) => (
        <div className="route-skeleton h-36 rounded-2xl border border-[var(--line)] bg-white" key={item} />
      ))}
    </div>
  );
}
function toTrip(item: unknown): Trip | null {
  if (!item || typeof item !== "object") return null;
  const value = item as { id?: string; departure_at?: string; arrival_at?: string; fare_etb?: number; coach_name?: string; capacity?: number; available_seats?: number; route?: { id?: string; service_type?: ServiceType; public_code?: string; operator_name?: string; origin?: { name?: string }; destination?: { name?: string } } };
  if (!value.id || !value.departure_at || !value.arrival_at || !value.route?.service_type || !value.route.origin?.name || !value.route.destination?.name) return null;
  const departure = new Date(value.departure_at); const arrival = new Date(value.arrival_at);
  const durationMinutes = Math.max(0, Math.round((arrival.getTime() - departure.getTime()) / 60000));
  const duration = durationMinutes >= 60 ? `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m` : `${durationMinutes} min`;
  const time = (date: Date) => date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return {
    id: value.id,
    routeId: value.route.id,
    service: value.route.service_type,
    label: value.route.service_type === "city"
      ? `Route ${value.route.public_code ?? ""}`
      : `${value.route.origin.name} → ${value.route.destination.name}`,
    operator: value.route.operator_name ?? "Partner operator",
    departure: time(departure),
    arrival: time(arrival),
    departureIso: value.departure_at,
    arrivalIso: value.arrival_at,
    duration,
    origin: value.route.origin.name,
    destination: value.route.destination.name,
    fare: Number(value.fare_etb ?? 0),
    seats: value.available_seats ?? value.capacity ?? 0,
    capacity: value.capacity,
    tag: "Operator schedule",
    coach: value.coach_name ?? "Coach",
  };
}
function CompactInfo({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <article>
      <span>{icon}</span>
      <div><strong>{title}</strong><p>{text}</p></div>
    </article>
  );
}

function FooterLinks({ title, links }: { title: string; links: Array<[string, string]> }) {
  return (
    <nav className="footer-links" aria-label={title}>
      <strong>{title}</strong>
      {links.map(([label, href]) => <a href={href} key={`${label}-${href}`}>{label}</a>)}
    </nav>
  );
}
function TripCard({ featured, isSaved, onSave, onSelect, selected, trip }: { featured?: boolean; isSaved: boolean; onSave: () => void; onSelect: () => void; selected: boolean; trip: Trip }) {
  const soldOut = trip.seats <= 0;
  const limitedSeats = trip.seats > 0 && trip.seats < 8;
  const availabilityLabel = soldOut ? "Sold out" : limitedSeats ? `${trip.seats} seats left` : `${trip.seats} seats available`;
  return (
    <article aria-label={`${trip.label}, ${trip.origin} to ${trip.destination}, ETB ${formatFare(trip.fare)}`} className={`trip-result-card trip-result-${trip.service} ${featured ? "trip-result-featured" : ""} ${selected ? "trip-result-selected" : ""} ${soldOut ? "trip-result-sold-out" : ""}`}>
      <div className="trip-result-accent" aria-hidden="true" />
      <div className="trip-operator-mark" aria-hidden="true">
        <span>{trip.service === "city" ? "CITY" : "COACH"}</span>
        <i>▰</i>
      </div>
      <div className="trip-result-main">
        <div className="trip-result-badges">
          <span className="route-badge">{trip.label}</span>
          {featured && <span className="recommended-badge">Recommended</span>}
          <span className={soldOut ? "sold-out-badge" : "on-time-badge"}><i /> {soldOut ? "Sold out" : "On time"}</span>
        </div>
        <p className="trip-operator-name"><strong>{trip.operator}</strong><span>Operated with {trip.coach}</span><em>{trip.service === "city" ? "City service" : "Reserved coach"}</em></p>
        <div className="trip-timeline">
          <div><strong>{trip.departure}</strong><span>{trip.origin}</span></div>
          <div className="trip-duration"><span>{trip.duration}</span><i><b>›</b></i><small>Direct</small></div>
          <div><strong>{trip.arrival}</strong><span>{trip.destination}</span></div>
        </div>
      </div>
      <div className="trip-result-meta">
        <span className={limitedSeats ? "limited-seats" : soldOut ? "sold-out-seats" : ""}><b>{availabilityLabel}</b></span>
        <span>{trip.service === "city" ? "Frequent city service" : "Reserved seating"}</span>
        <span>QR digital ticket</span>
      </div>
      <div className="trip-result-price">
        <small>ONE-WAY FARE</small>
        <strong>ETB {formatFare(trip.fare)}</strong>
        <span>Taxes included</span>
      </div>
      <div className="trip-result-actions">
        <button aria-label={isSaved ? "Remove saved journey" : "Save journey"} aria-pressed={isSaved} className={isSaved ? "saved-trip-button" : ""} onClick={onSave} type="button">{isSaved ? "★" : "☆"}</button>
        <button disabled={soldOut} onClick={onSelect} type="button">{soldOut ? "Sold out" : selected ? "Selected" : "View journey"} {!soldOut && <span aria-hidden="true">→</span>}</button>
      </div>
    </article>
  );
}
function ConfirmationCard({ confirmation, onClose }: { confirmation: { title: string; detail: string; ticket?: string }; onClose: () => void }) {
  return <aside className="fixed bottom-24 left-1/2 z-40 w-[min(440px,calc(100%-32px))] -translate-x-1/2 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-2xl" role="status" aria-live="polite">
    <div className="flex items-start gap-3 bg-emerald-50 p-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--green)] text-xl font-black text-white">✓</span><div className="min-w-0 flex-1"><p className="font-bold text-[var(--green-dark)]">{confirmation.title}</p><p className="mt-1 text-sm leading-5 text-emerald-900/75">{confirmation.detail}</p></div><button className="text-lg text-emerald-800/60 hover:text-emerald-900" onClick={onClose} aria-label="Close confirmation" type="button">×</button></div>
    {confirmation.ticket && <div className="flex items-center justify-between gap-3 px-4 py-3"><div><p className="text-xs font-bold tracking-wide text-[var(--orange)]">TICKET CONFIRMATION</p><p className="mt-0.5 font-mono text-sm font-bold text-[var(--ink)]">{confirmation.ticket}</p></div><a className="rounded-lg bg-[var(--green)] px-3 py-2 text-xs font-bold text-white" href="/ticket">View ticket</a></div>}
  </aside>;
}

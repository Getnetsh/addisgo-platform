import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { styles } from "../src/mobile/styles";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import {
  createBookingGroup,
  createSeatHold,
  createSupportRequest,
  clearReadNotifications,
  cancelBooking,
  getPaymentIntentStatus,
  getSignedTicketQr,
  isApiConfigured,
  loadBookingTracking,
  loadBookings,
  loadNotifications,
  loadRiderProfile,
  loadSavedJourneys,
  loadServiceAlerts,
  loadTripSeatAvailability,
  loadSupportRequests,
  loadTrips,
  markNotificationRead,
  RateLimitError,
  releaseSeatHold,
  refreshPhoneSession,
  requestOtp,
  requestRefundReview,
  submitTripFeedback,
  removeSavedJourney,
  saveJourney,
  type SavedJourney,
  type ServiceAlert,
  type SupportRequest,
  type TripSeatAvailability,
  updateRiderProfile,
  type RiderProfile,
  uploadRiderAvatar,
  verifyOtp,
} from "../src/mobile/api";

import {
  BookingConfirmedModal,
  BottomNavigation,
  Destination,
  EmptyState,
  Legend,
  LocationModal,
  NotificationCenter,
  PaymentModal,
  ProgressLine,
  ProgressStep,
  QuickAccess,
  ReceiptCard,
  RoutePreview,
  ScheduleLoadingSkeleton,
  SignInModal,
  SwitchButton,
  TicketModal,
  TripFeedbackModal,
  TripTrackingModal,
  TripCard,
  TripsEmptyState,
  UpcomingTripCard,
} from "../src/mobile/components";
import {
  cityStops,
  cityTrips,
  accessibilitySettingsKey,
  emergencyContactKey,
  longStops,
  longTrips,
  languageKey,
  recentSearchesKey,
  tripRemindersKey,
  riderProfileKey,
  notificationsKey,
  notificationSettingsKey,
  riderKey,
  savedPlacesKey,
  ticketsKey,
} from "../src/mobile/data";
import {
  deleteRiderSession,
  readRiderSession,
  saveRiderSession,
  type StoredRiderSession,
} from "../src/mobile/session-storage";
import { gold, green } from "../src/mobile/theme";
import type {
  AppNotification,
  LiveTripTracking,
  Service,
  Tab,
  Ticket,
  TimeFilter,
  Trip,
} from "../src/mobile/types";

type SavedPlace = {
  icon: string;
  label: string;
  location: string;
};

type NotificationSettings = {
  bookingUpdates: boolean;
  departureReminders: boolean;
  seatHoldReminders: boolean;
};

type AccessibilitySettings = {
  assistance: boolean;
  prioritySeating: boolean;
  stepFreeAccess: boolean;
};

type EmergencyContact = {
  name: string;
  phone: string;
};

type ProfilePanel =
  | "language"
  | "notifications"
  | "emergency"
  | "payment"
  | "personal"
  | "tickets"
  | "savedJourneys"
  | "accessibility"
  | null;

type RecentSearch = {
  from: string;
  service: Service;
  to: string;
};

const cityStopCoordinates = [
  { latitude: 9.0219, longitude: 38.7902, name: "Megenagna" },
  { latitude: 9.0085, longitude: 38.7441, name: "Mexico Square" },
  { latitude: 9.0346, longitude: 38.7525, name: "Piassa" },
  { latitude: 8.9806, longitude: 38.7931, name: "Bole" },
  { latitude: 9.0088, longitude: 38.7314, name: "Lideta" },
];

function nearestCityStop(latitude: number, longitude: number): string {
  return cityStopCoordinates.reduce((nearest, stop) => {
    const nearestDistance = (nearest.latitude - latitude) ** 2 + (nearest.longitude - longitude) ** 2;
    const stopDistance = (stop.latitude - latitude) ** 2 + (stop.longitude - longitude) ** 2;
    return stopDistance < nearestDistance ? stop : nearest;
  }).name;
}

const defaultRecentSearches: RecentSearch[] = [
  { from: "Megenagna", service: "city", to: "Mexico Square" },
  { from: "Addis Ababa", service: "long", to: "Hawassa" },
];

const defaultNotificationSettings: NotificationSettings = {
  bookingUpdates: true,
  departureReminders: true,
  seatHoldReminders: true,
};

const defaultAccessibilitySettings: AccessibilitySettings = {
  assistance: false,
  prioritySeating: false,
  stepFreeAccess: false,
};

const defaultSavedPlaces: SavedPlace[] = [
  { icon: "home-variant-outline", label: "Home", location: "Megenagna" },
  { icon: "briefcase-outline", label: "Work", location: "Bole" },
  { icon: "heart-outline", label: "Favourite", location: "Mexico Square" },
];
const demoOtp = __DEV__ && process.env.EXPO_PUBLIC_DEMO_OTP === "true";
const ticketChangeCutoffMinutes = 120;

async function clearStoredRiderSession() {
  await Promise.allSettled([
    deleteRiderSession(),
    AsyncStorage.removeItem(riderKey),
  ]);
}

export default function Home() {
  const [service, setService] = useState<Service>("city");
  const [tab, setTab] = useState<Tab>("Home");
  const [signedIn, setSignedIn] = useState(false);
  const [phone, setPhone] = useState("+251");
  const [otp, setOtp] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [otpCooldownSeconds, setOtpCooldownSeconds] = useState(0);
  const [otpStatusMessage, setOtpStatusMessage] = useState<string | null>(null);
  const [signInVisible, setSignInVisible] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [seatAvailability, setSeatAvailability] = useState<TripSeatAvailability[]>([]);
  const [seatMapLoading, setSeatMapLoading] = useState(false);
  const [seatMapError, setSeatMapError] = useState("");
  const [seatHolds, setSeatHolds] = useState<
    Record<string, { token: string; expiresAt: string }>
  >({});
  const [holdingSeat, setHoldingSeat] = useState(false);
  const [searchComplete, setSearchComplete] = useState(false);
  const [searching, setSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(
    defaultRecentSearches,
  );
  const [travelDateOffset, setTravelDateOffset] = useState(0);
  const [showTravelCalendar, setShowTravelCalendar] = useState(false);
  const [passengers, setPassengers] = useState(1);
  const [paymentVisible, setPaymentVisible] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [confirmedTicket, setConfirmedTicket] = useState<Ticket | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [tripReminders, setTripReminders] = useState<string[]>([]);
  const [feedbackTicket, setFeedbackTicket] = useState<Ticket | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackSubmittedBookings, setFeedbackSubmittedBookings] = useState<string[]>([]);
  const [refundReviewRequests, setRefundReviewRequests] = useState<string[]>([]);
  const [tripsView, setTripsView] = useState<"upcoming" | "history">("upcoming");
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>(defaultNotificationSettings);
  const [emergencyContact, setEmergencyContact] =
    useState<EmergencyContact | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("+251");
  const [editingContact, setEditingContact] = useState(false);
  const [profilePanel, setProfilePanel] = useState<ProfilePanel>(null);
  const [riderName, setRiderName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [draftRiderName, setDraftRiderName] = useState("");
  const [remoteTrips, setRemoteTrips] = useState<Trip[]>([]);
  const [serviceAlerts, setServiceAlerts] = useState<ServiceAlert[]>([]);
  const [localNow, setLocalNow] = useState(() => new Date());
  const [lastScheduleRefresh, setLastScheduleRefresh] = useState<Date | null>(null);
  const [lastAccountSync, setLastAccountSync] = useState<Date | null>(null);
  const [accountSyncing, setAccountSyncing] = useState(false);
  const [accountSyncError, setAccountSyncError] = useState(false);
  const [apiStatus, setApiStatus] = useState<
    "checking" | "connected" | "local" | "offline"
  >(isApiConfigured() ? "checking" : "local");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [from, setFrom] = useState("Megenagna");
  const [to, setTo] = useState("Mexico Square");
  const [locationField, setLocationField] = useState<"from" | "to" | null>(
    null,
  );
  const [locating, setLocating] = useState(false);
  const [detailTicket, setDetailTicket] = useState<Ticket | null>(null);
  const [trackingTicket, setTrackingTicket] = useState<Ticket | null>(null);
  const [liveTracking, setLiveTracking] = useState<LiveTripTracking | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingLastRefreshed, setTrackingLastRefreshed] = useState<Date | null>(null);
  const [language, setLanguage] = useState<"en" | "am">("en");
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(
    defaultSavedPlaces,
  );
  const [editingSavedPlace, setEditingSavedPlace] = useState<SavedPlace | null>(
    null,
  );
  const [savedJourneys, setSavedJourneys] = useState<SavedJourney[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [supportCategory, setSupportCategory] = useState<SupportRequest["category"]>("booking");
  const [supportMessage, setSupportMessage] = useState("");
  const [sendingSupport, setSendingSupport] = useState(false);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("Today");
  const [fareFilter, setFareFilter] = useState<"Any" | "Under 100" | "Under 500">("Any");
  const [seatFilter, setSeatFilter] = useState<"Any" | "10+ seats" | "20+ seats">("Any");
  const [tripSort, setTripSort] = useState<"earliest" | "fare" | "seats">("earliest");
  const [comparisonTrips, setComparisonTrips] = useState<Trip[]>([]);
  const [accessibilitySettings, setAccessibilitySettings] = useState<AccessibilitySettings>(defaultAccessibilitySettings);
  const notifiedSeatHoldEvents = useRef(new Set<string>());
  const bookingIdempotencyKey = useRef<string | null>(null);
  const sampleTrips = service === "city" ? cityTrips : longTrips;
  const apiTrips = remoteTrips.filter((trip) => trip.service === service);
  const trips = apiTrips.length ? apiTrips : sampleTrips;
  const timeFilteredTrips = trips.filter((trip) => {
    if (timeFilter === "Today") return true;
    const hour = Number(trip.departure.split(":")[0]);
    if (timeFilter === "Morning") return hour < 12;
    if (timeFilter === "Afternoon") return hour >= 12 && hour < 17;
    return hour >= 17;
  });
  const routeTrips = searchComplete
    ? timeFilteredTrips.filter((trip) => trip.from === from && trip.to === to)
    : timeFilteredTrips;
  const visibleTrips = routeTrips
    .filter((trip) => {
      const fare = Number(trip.fare.replace(/\D/g, ""));
      const fitsFare = fareFilter === "Any" || (fareFilter === "Under 100" ? fare < 100 : fare < 500);
      const fitsSeats = seatFilter === "Any" || (seatFilter === "10+ seats" ? trip.seats >= 10 : trip.seats >= 20);
      return fitsFare && fitsSeats;
    })
    .sort((first, second) => {
      if (tripSort === "fare") {
        return Number(first.fare.replace(/\D/g, "")) - Number(second.fare.replace(/\D/g, ""));
      }
      if (tripSort === "seats") return second.seats - first.seats;
      return first.departure.localeCompare(second.departure);
    });
  const hasActiveScheduleFilters =
    timeFilter !== "Today" ||
    fareFilter !== "Any" ||
    seatFilter !== "Any" ||
    tripSort !== "earliest";
  const serviceRecentSearches = recentSearches.filter(
    (search) => search.service === service,
  );
  const nextCityTrip = service === "city" ? visibleTrips[0] : null;
  const homeUpcomingTicket = tickets.find((ticket) => ticket.status !== "cancelled");
  const serviceAlert = nextCityTrip && nextCityTrip.seats <= 20
    ? {
        detail: `${nextCityTrip.route} is filling quickly. Choose a seat soon.`,
        icon: "alert-circle-outline",
        title: "High demand on this route",
        tone: "warning" as const,
      }
    : null;
  const operatorServiceAlert = serviceAlerts.find(
    (alert) => (alert.serviceType === null || alert.serviceType === service) && alert.severity !== "good",
  );
  const displayedServiceAlert = operatorServiceAlert
    ? {
        detail: operatorServiceAlert.detail,
        icon: operatorServiceAlert.severity === "major"
          ? "alert-octagon-outline"
          : operatorServiceAlert.severity === "minor"
            ? "alert-circle-outline"
            : "check-circle-outline",
        title: operatorServiceAlert.routeCode
          ? `${operatorServiceAlert.routeCode} · ${operatorServiceAlert.title}`
          : operatorServiceAlert.title,
        tone: operatorServiceAlert.severity === "major"
          ? "major" as const
          : operatorServiceAlert.severity === "minor"
            ? "warning" as const
            : "success" as const,
      }
    : serviceAlert;
  const locations = service === "city" ? cityStops : longStops;
  const am = language === "am";
  const homeCopy = am
    ? {
        all: "ሁሉ",
        anyFare: "ማንኛውም ዋጋ",
        anySeats: "ማንኛውም መቀመጫ",
        afternoon: "ከሰዓት",
        available: "የሚገኙ ጉዞዎች",
        date: "ቀን",
        earliest: "ቀዳሚ",
        evening: "ምሽት",
        from: "ከ",
        lowestFare: "ዝቅተኛ ዋጋ",
        mostSeats: "ብዙ መቀመጫ",
        morning: "ጠዋት",
        passengers: "ተሳፋሪዎች",
        recent: "የቅርብ ፍለጋዎች",
        reset: "መልስ",
        to: "ወደ",
        today: "ዛሬ",
        trips: "ጉዞዎች",
      }
    : {
        all: "All",
        anyFare: "Any fare",
        anySeats: "Any seats",
        afternoon: "Afternoon",
        available: "Available departures",
        date: "Date",
        earliest: "Earliest",
        evening: "Evening",
        from: "From",
        lowestFare: "Lowest fare",
        mostSeats: "Most seats",
        morning: "Morning",
        passengers: "Passengers",
        recent: "RECENT SEARCHES",
        reset: "Reset",
        to: "To",
        today: "Today",
        trips: "trips",
      };
  useEffect(() => {
    void restoreRiderData();
    void refreshTrips();
  }, []);

  useEffect(() => {
    const clock = setInterval(() => {
      setLocalNow(new Date());
      void refreshTrips();
    }, 60_000);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && accessToken && isApiConfigured()) {
        void syncAccountData(accessToken);
      }
    });
    return () => subscription.remove();
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || !isApiConfigured()) return;
    const accountRefresh = setInterval(() => {
      void syncAccountData(accessToken);
    }, 60_000);
    return () => clearInterval(accountRefresh);
  }, [accessToken]);

  const refreshTracking = useCallback(async () => {
    if (!trackingTicket?.bookingId || !accessToken || !isApiConfigured()) return;
    setTrackingLoading(true);
    try {
      const nextTracking = await loadBookingTracking(accessToken, trackingTicket.bookingId);
      setLiveTracking(nextTracking);
      setTrackingError(null);
      setTrackingLastRefreshed(new Date());
      setTickets((current) => {
        const next = current.map((ticket) => ticket.bookingId === trackingTicket.bookingId
          ? {
            ...ticket,
            boardingStatus: nextTracking.boardingStatus,
            checkedInAt: nextTracking.checkedInAt ?? undefined,
            boardedAt: nextTracking.boardedAt ?? undefined,
            journeyStatus: nextTracking.journeyStatus,
            etaMinutes: nextTracking.etaMinutes,
            liveLocationLabel: nextTracking.locationLabel,
          }
          : ticket);
        void AsyncStorage.setItem(ticketsKey, JSON.stringify(next));
        return next;
      });
    } catch (error) {
      setTrackingError(error instanceof Error ? error.message : "Live tracking is unavailable.");
    } finally {
      setTrackingLoading(false);
    }
  }, [accessToken, trackingTicket?.bookingId]);

  useEffect(() => {
    if (!trackingTicket?.bookingId || !accessToken || !isApiConfigured()) {
      setLiveTracking(null);
      setTrackingLastRefreshed(null);
      return;
    }
    void refreshTracking();
    const interval = setInterval(() => void refreshTracking(), 30_000);
    return () => clearInterval(interval);
  }, [accessToken, refreshTracking, trackingTicket?.bookingId]);

  useEffect(() => {
    if (otpCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldownSeconds((current) => (current > 1 ? current - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldownSeconds]);

  useEffect(() => {
    const timers = Object.entries(seatHolds).flatMap(([seat, hold]) => {
      const expiresAt = new Date(hold.expiresAt).getTime();
      const remainingMs = expiresAt - Date.now();
      const expiryKey = `${hold.token}:expired`;
      const warningKey = `${hold.token}:warning`;
      const expireHold = () => {
        if (notifiedSeatHoldEvents.current.has(expiryKey)) return;
        notifiedSeatHoldEvents.current.add(expiryKey);
        setSeatHolds((current) => {
          const { [seat]: _expiredHold, ...remaining } = current;
          return remaining;
        });
        setSelectedSeats((current) => current.filter((item) => item !== seat));
        addNotification({
          title: "Seat hold expired",
          message: `Seat ${seat} was released because payment was not completed in time.`,
          tone: "warning",
        });
        if (accessToken && isApiConfigured()) {
          void releaseSeatHold({ accessToken, holdToken: hold.token });
        }
      };
      if (!Number.isFinite(expiresAt) || remainingMs <= 0) {
        expireHold();
        return [];
      }
      const warningTimer = setTimeout(() => {
        if (notifiedSeatHoldEvents.current.has(warningKey)) return;
        notifiedSeatHoldEvents.current.add(warningKey);
        addNotification({
          title: "Seat hold ending soon",
          message: `Seat ${seat} will be released in one minute. Complete payment to keep it.`,
          tone: "warning",
        });
      }, Math.max(0, remainingMs - 60_000));
      return [warningTimer, setTimeout(expireHold, remainingMs)];
    });
    return () => timers.forEach(clearTimeout);
  }, [accessToken, seatHolds]);

  async function restoreRiderData() {
    try {
      const [storedTickets, storedRider, storedNotifications, storedPlaces, storedNotificationSettings, storedEmergencyContact, storedLanguage, storedProfile, storedRecentSearches, storedTripReminders] =
        await AsyncStorage.multiGet([
          ticketsKey,
          riderKey,
          notificationsKey,
          savedPlacesKey,
          notificationSettingsKey,
          emergencyContactKey,
          languageKey,
          riderProfileKey,
          recentSearchesKey,
          tripRemindersKey,
        ]);
      if (storedTickets[1]) {
        const cachedTickets = JSON.parse(storedTickets[1]) as Ticket[];
        const sanitizedTickets = cachedTickets.map((ticket) => {
          const validOfflinePass =
            !ticket.isDemo &&
            ticket.status !== "cancelled" &&
            ticket.bookingStatus === "confirmed" &&
            ticket.paymentStatus === "succeeded" &&
            Boolean(ticket.qrToken);
          return {
            ...ticket,
            paymentVerified: validOfflinePass,
            qrToken: validOfflinePass ? ticket.qrToken : undefined,
          };
        });
        setTickets(sanitizedTickets);
        await AsyncStorage.setItem(ticketsKey, JSON.stringify(sanitizedTickets));
      }
      if (storedTripReminders[1]) {
        const savedReminders = JSON.parse(storedTripReminders[1]) as string[];
        if (Array.isArray(savedReminders)) setTripReminders(savedReminders);
      }
      if (storedNotifications[1]) {
        const savedNotifications = JSON.parse(
          storedNotifications[1],
        ) as AppNotification[];
        if (Array.isArray(savedNotifications)) {
          setNotifications(savedNotifications);
        }
      }
      type StoredRiderMeta = { phone?: string; userId?: string; accessToken?: string; refreshToken?: string };
      let rider: StoredRiderMeta | null = null;
      if (storedRider[1]) {
        rider = JSON.parse(storedRider[1]) as StoredRiderMeta;
        if (rider?.phone) setPhone(rider.phone);
      }
      let session: StoredRiderSession | null = null;
      try {
        session = await readRiderSession();
      } catch {
        // Do not restore credentials from unencrypted app storage on failure.
      }
      if (!session && rider?.userId && (rider.accessToken || rider.refreshToken)) {
        try {
          session = {
            userId: rider.userId,
            accessToken: rider.accessToken,
            refreshToken: rider.refreshToken,
          };
          await saveRiderSession(session);
        } catch {
          session = null;
        }
      }
      if (rider) {
        await AsyncStorage.setItem(riderKey, JSON.stringify({
          phone: rider.phone,
          userId: session?.userId ?? rider.userId,
        }));
      }
      if (session?.refreshToken) {
        try {
          const refreshed = await refreshPhoneSession(session.refreshToken);
          await saveRiderSession(refreshed);
          if (rider) await AsyncStorage.setItem(riderKey, JSON.stringify({ phone: rider.phone, userId: refreshed.userId }));
          setAccessToken(refreshed.accessToken);
          setSignedIn(true);
          if (isApiConfigured()) void syncAccountData(refreshed.accessToken);
        } catch {
          await clearStoredRiderSession();
          setAccessToken(null);
          setSignedIn(false);
        }
      } else if (session?.accessToken) {
        // Older sessions without refresh tokens remain protected until they expire.
        setAccessToken(session.accessToken);
        setSignedIn(true);
        if (isApiConfigured()) void syncAccountData(session.accessToken);
      }
      if (storedPlaces[1]) {
        const places = JSON.parse(storedPlaces[1]) as SavedPlace[];
        if (Array.isArray(places) && places.length) setSavedPlaces(places);
      }
      if (storedNotificationSettings[1]) {
        const settings = JSON.parse(
          storedNotificationSettings[1],
        ) as NotificationSettings;
        setNotificationSettings({ ...defaultNotificationSettings, ...settings });
      }
      if (storedEmergencyContact[1]) {
        const contact = JSON.parse(
          storedEmergencyContact[1],
        ) as EmergencyContact;
        if (contact.name && contact.phone) setEmergencyContact(contact);
      }
      if (storedLanguage[1] === "en" || storedLanguage[1] === "am") {
        setLanguage(storedLanguage[1]);
      }
      if (storedProfile[1]) {
        const profile = JSON.parse(storedProfile[1]) as { name?: string };
        if (profile.name) setRiderName(profile.name);
      }
      if (storedRecentSearches[1]) {
        const searches = JSON.parse(storedRecentSearches[1]) as RecentSearch[];
        if (Array.isArray(searches) && searches.length) setRecentSearches(searches);
      }
      const storedAccessibility = await AsyncStorage.getItem(accessibilitySettingsKey);
      if (storedAccessibility) {
        setAccessibilitySettings({
          ...defaultAccessibilitySettings,
          ...(JSON.parse(storedAccessibility) as AccessibilitySettings),
        });
      }
    } catch {
      // The current session continues normally if device storage is unavailable.
    }
  }

  async function refreshTrips() {
    if (!isApiConfigured()) {
      setApiStatus("local");
      return;
    }

    setApiStatus("checking");
    try {
      const [nextTrips, nextServiceAlerts] = await Promise.all([
        loadTrips(),
        loadServiceAlerts().catch(() => []),
      ]);
      setRemoteTrips(nextTrips);
      setServiceAlerts(nextServiceAlerts);
      setApiStatus("connected");
      setLastScheduleRefresh(new Date());
    } catch {
      setApiStatus("offline");
      // Sample trips remain available when the development API is offline.
    }
  }

  async function saveTickets(nextTickets: Ticket[]) {
    setTickets(nextTickets);
    await AsyncStorage.setItem(ticketsKey, JSON.stringify(nextTickets));
  }

  async function syncAccountData(token: string) {
    setAccountSyncing(true);
    try {
      const [bookingResult, notificationResult, profileResult, savedJourneyResult, supportResult] = await Promise.allSettled([
        loadBookings(token),
        loadNotifications(token),
        loadRiderProfile(token),
        loadSavedJourneys(token),
        loadSupportRequests(token),
      ]);
      if (bookingResult.status === "fulfilled") {
        const enrichedTickets = await Promise.all(
          bookingResult.value.map(async (ticket) => {
            const isConfirmedAndPaid =
              ticket.status !== "cancelled" &&
              ticket.bookingStatus === "confirmed" &&
              ticket.paymentStatus === "succeeded";
            if (!isConfirmedAndPaid || !ticket.bookingId) {
              return {
                ...ticket,
                paymentVerified: false,
                qrToken: undefined,
              };
            }
            if (ticket.qrToken) {
              return { ...ticket, paymentVerified: true };
            }
            try {
              const qr = await getSignedTicketQr(ticket.bookingId, token);
              const qrValid =
                Boolean(qr.qr_token) &&
                qr.status !== "cancelled" &&
                (qr.payment_status === undefined || qr.payment_status === "succeeded");
              return {
                ...ticket,
                paymentVerified: qrValid,
                qrToken: qrValid ? qr.qr_token : undefined,
                qrExpiresAt: qrValid ? (qr.expires_at ?? undefined) : undefined,
              };
            } catch {
              return {
                ...ticket,
                paymentVerified: false,
                qrToken: undefined,
              };
            }
          }),
        );
        await saveTickets(enrichedTickets);
      }
      if (notificationResult.status === "fulfilled") {
        setNotifications(notificationResult.value);
        await AsyncStorage.setItem(notificationsKey, JSON.stringify(notificationResult.value));
      }
      if (profileResult.status === "fulfilled") applyRemoteProfile(profileResult.value);
      if (savedJourneyResult.status === "fulfilled") setSavedJourneys(savedJourneyResult.value);
      if (supportResult.status === "fulfilled") setSupportRequests(supportResult.value);
      const refreshed = [bookingResult, notificationResult, profileResult, savedJourneyResult, supportResult]
        .some((result) => result.status === "fulfilled");
      setAccountSyncError(!refreshed);
      if (refreshed) setLastAccountSync(new Date());
    } catch {
      setAccountSyncError(true);
    } finally {
      setAccountSyncing(false);
    }
  }

  function applyRemoteProfile(profile: RiderProfile) {
    if (profile.full_name) {
      setRiderName(profile.full_name);
      void AsyncStorage.setItem(riderProfileKey, JSON.stringify({ name: profile.full_name }));
    }
    setAvatarUrl(profile.avatar_url ?? null);
    if (profile.emergency_name && profile.emergency_phone) {
      const contact = { name: profile.emergency_name, phone: profile.emergency_phone };
      setEmergencyContact(contact);
      void AsyncStorage.setItem(emergencyContactKey, JSON.stringify(contact));
    }
    const preferredLanguage = profile.preferred_language === "Amharic" ? "am" : "en";
    setLanguage(preferredLanguage);
    void AsyncStorage.setItem(languageKey, preferredLanguage);
    const settings = {
      bookingUpdates: profile.payment_alerts,
      departureReminders: profile.trip_alerts,
      seatHoldReminders: profile.service_alerts,
    };
    setNotificationSettings(settings);
    void AsyncStorage.setItem(notificationSettingsKey, JSON.stringify(settings));
  }

  function persistProfile(updates: Partial<RiderProfile>) {
    if (!accessToken || !isApiConfigured()) return;
    void updateRiderProfile(accessToken, updates).catch(() => undefined);
  }

  async function pickProfilePhoto() {
    if (!signedIn || !accessToken) {
      setSignInVisible(true);
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Allow photo access to choose a profile image.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      base64: true,
      quality: 0.65,
    });
    if (result.canceled || !result.assets[0]?.base64) return;
    const mimeType = result.assets[0].mimeType;
    const contentType = mimeType === "image/png" || mimeType === "image/webp"
      ? mimeType
      : "image/jpeg";
    setUploadingAvatar(true);
    try {
      const profile = await uploadRiderAvatar(
        accessToken,
        result.assets[0].base64,
        contentType,
      );
      applyRemoteProfile(profile);
    } catch (error) {
      const sessionExpired = error instanceof Error && /invalid or expired|invalid token|401/i.test(error.message);
      if (sessionExpired) {
        setAccessToken(null);
        setSignedIn(false);
        void clearStoredRiderSession();
        setSignInVisible(true);
      }
      Alert.alert(
        "Photo upload unavailable",
        sessionExpired
          ? "Your sign-in session expired. Please sign in again, then choose your photo."
          : error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  function addNotification(
    notification: Omit<AppNotification, "id" | "createdAt" | "read">,
  ) {
    const nextNotification: AppNotification = {
      ...notification,
      id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    setNotifications((current) => {
      const next = [nextNotification, ...current].slice(0, 30);
      void AsyncStorage.setItem(notificationsKey, JSON.stringify(next));
      return next;
    });
  }

  function openNotifications() {
    setNotificationsVisible(true);
    setNotifications((current) => {
      if (!current.some((notification) => !notification.read)) return current;
      const unreadIds = current
        .filter((notification) => !notification.read)
        .map((notification) => notification.id);
      if (accessToken && isApiConfigured()) {
        void Promise.all(
          unreadIds.map((notificationId) =>
            markNotificationRead(accessToken, notificationId),
          ),
        ).catch(() => undefined);
      }
      const next = current.map((notification) => ({
        ...notification,
        read: true,
      }));
      void AsyncStorage.setItem(notificationsKey, JSON.stringify(next));
      return next;
    });
  }

  function clearNotifications() {
    setNotifications([]);
    void AsyncStorage.removeItem(notificationsKey);
    if (accessToken && isApiConfigured()) {
      void clearReadNotifications(accessToken).catch(() => undefined);
    }
  }

  function openNotificationJourney(notification: AppNotification) {
    const matchingTicket = tickets.find((ticket) =>
      notification.bookingId ? ticket.bookingId === notification.bookingId : ticket.id === notification.tripId,
    );
    setNotificationsVisible(false);
    if (matchingTicket) {
      setTab("My Trips");
      setTrackingTicket(matchingTicket);
      return;
    }
    setTab("My Trips");
  }

  function formatHoldTime(expiresAt: string) {
    const date = new Date(expiresAt);
    if (Number.isNaN(date.getTime())) return "soon";

    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  async function signOut() {
    await clearStoredRiderSession();
    setAccessToken(null);
    setSignedIn(false);
  }

  function changeService(next: Service) {
    setService(next);
    setSearchComplete(false);
    if (next === "city") {
      setFrom("Megenagna");
      setTo("Mexico Square");
    } else {
      setFrom("Addis Ababa");
      setTo("Hawassa");
    }
  }

  function pickLocation(value: string) {
    const otherLocation = locationField === "from" ? to : from;
    if (value === otherLocation) {
      Alert.alert(
        "Choose a different stop",
        "Your starting point and destination cannot be the same.",
      );
      return;
    }
    if (locationField === "from") setFrom(value);
    if (locationField === "to") setTo(value);
    setSearchComplete(false);
    setLocationField(null);
  }

  function useSavedPlace(place: SavedPlace) {
    setTo(place.location);
    setSearchComplete(false);
    setTab("Home");
  }

  function resetScheduleFilters() {
    setTimeFilter("Today");
    setFareFilter("Any");
    setSeatFilter("Any");
    setTripSort("earliest");
  }

  async function updateSavedPlaceLocation(location: string) {
    if (!editingSavedPlace) return;
    const nextPlaces = savedPlaces.map((place) =>
      place.label === editingSavedPlace.label ? { ...place, location } : place,
    );
    setSavedPlaces(nextPlaces);
    setEditingSavedPlace(null);
    await AsyncStorage.setItem(savedPlacesKey, JSON.stringify(nextPlaces));
  }

  async function useNearbyStop() {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Location not shared", "Choose a starting stop manually, or allow location to find a nearby city-bus stop.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const stop = nearestCityStop(position.coords.latitude, position.coords.longitude);
      setService("city");
      setFrom(stop);
      setSearchComplete(false);
      setLocationField(null);
    } catch {
      Alert.alert("Location unavailable", "We could not find your location. Choose a starting stop manually instead.");
    } finally {
      setLocating(false);
    }
  }

  function isJourneySaved(trip: Trip) {
    return savedJourneys.some(
      (journey) => journey.journey_key === `route:${trip.routeId ?? trip.id}`,
    );
  }

  async function toggleSavedJourney(trip: Trip) {
    if (!accessToken || !signedIn) {
      setSignInVisible(true);
      return;
    }
    const journeyKey = `route:${trip.routeId ?? trip.id}`;
    const existing = savedJourneys.find((journey) => journey.journey_key === journeyKey);
    try {
      if (existing) {
        await removeSavedJourney(accessToken, existing.id);
        setSavedJourneys((current) => current.filter((journey) => journey.id !== existing.id));
        addNotification({ title: "Journey removed", message: `${trip.route} is no longer in your saved journeys.`, tone: "info" });
      } else {
        const saved = await saveJourney(accessToken, {
          id: trip.id,
          routeId: trip.routeId,
          route: trip.route,
          operator: trip.operator,
          from: trip.from ?? "Origin",
          to: trip.to ?? "Destination",
          service: trip.service ?? "city",
        });
        setSavedJourneys((current) => [saved, ...current]);
        addNotification({ title: "Journey saved", message: `${trip.route} is saved. You will receive route service updates.`, tone: "success" });
      }
    } catch (error) {
      Alert.alert("Saved journeys unavailable", error instanceof Error ? error.message : "Please try again.");
    }
  }

  function bookSavedJourney(journey: SavedJourney) {
    const savedRouteId = typeof journey.journey.routeId === "string" ? journey.journey.routeId : undefined;
    const savedTripId = typeof journey.journey.id === "string" ? journey.journey.id : undefined;
    const matchingTrip = trips.find(
      (trip) => trip.routeId === savedRouteId || trip.id === savedTripId,
    );

    if (matchingTrip) {
      setService(matchingTrip.service ?? "city");
      chooseTrip(matchingTrip);
      return;
    }

    const savedFrom = typeof journey.journey.from === "string" ? journey.journey.from : "";
    const savedTo = typeof journey.journey.to === "string" ? journey.journey.to : "";
    const savedService = journey.journey.service === "long" ? "long" : "city";
    if (savedFrom) setFrom(savedFrom);
    if (savedTo) setTo(savedTo);
    setService(savedService);
    setSearchComplete(false);
    setTab("Home");
    Alert.alert(
      "Journey updated",
      "We have loaded your saved route. Choose a current departure to continue.",
    );
  }

  async function deleteSavedJourney(journey: SavedJourney) {
    if (!accessToken) return;
    try {
      await removeSavedJourney(accessToken, journey.id);
      setSavedJourneys((current) => current.filter((item) => item.id !== journey.id));
      addNotification({
        title: "Saved route removed",
        message: "The route has been removed from your saved journeys.",
        tone: "info",
      });
    } catch (error) {
      Alert.alert(
        "Could not remove route",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  }

  function updateNotificationSetting(
    setting: keyof NotificationSettings,
    value: boolean,
  ) {
    setNotificationSettings((current) => {
      const next = { ...current, [setting]: value };
      void AsyncStorage.setItem(notificationSettingsKey, JSON.stringify(next));
      persistProfile(
        setting === "bookingUpdates"
          ? { payment_alerts: value }
          : setting === "departureReminders"
            ? { trip_alerts: value }
            : { service_alerts: value },
      );
      return next;
    });
  }

  function updateAccessibilitySetting(setting: keyof AccessibilitySettings, value: boolean) {
    setAccessibilitySettings((current) => {
      const next = { ...current, [setting]: value };
      void AsyncStorage.setItem(accessibilitySettingsKey, JSON.stringify(next));
      return next;
    });
  }

  function toggleTripComparison(trip: Trip) {
    setComparisonTrips((current) => {
      const exists = current.some((item) => item.id === trip.id);
      if (exists) return current.filter((item) => item.id !== trip.id);
      if (current.length >= 2) {
        Alert.alert("Compare two journeys", "Remove one selected journey before adding another.");
        return current;
      }
      return [...current, trip];
    });
  }

  function changeLanguage(nextLanguage: "en" | "am") {
    setLanguage(nextLanguage);
    void AsyncStorage.setItem(languageKey, nextLanguage);
    persistProfile({ preferred_language: nextLanguage === "am" ? "Amharic" : "English" });
    setProfilePanel(null);
  }

  function openPersonalDetails() {
    setDraftRiderName(riderName);
    setProfilePanel("personal");
  }

  function savePersonalDetails() {
    const name = draftRiderName.trim();
    if (!name) {
      Alert.alert("Name needed", "Enter the name you want to show on SholGo.");
      return;
    }
    setRiderName(name);
    void AsyncStorage.setItem(riderProfileKey, JSON.stringify({ name }));
    persistProfile({ full_name: name });
    setProfilePanel(null);
  }

  function openContactEditor() {
    setContactName(emergencyContact?.name ?? "");
    setContactPhone(emergencyContact?.phone ?? "+251");
    setEditingContact(true);
  }

  function saveEmergencyContact() {
    const name = contactName.trim();
    const phoneNumber = contactPhone.trim();
    if (!name || phoneNumber.length < 8) {
      Alert.alert("Contact details needed", "Enter a name and valid phone number.");
      return;
    }
    const next = { name, phone: phoneNumber };
    setEmergencyContact(next);
    void AsyncStorage.setItem(emergencyContactKey, JSON.stringify(next));
    persistProfile({ emergency_name: name, emergency_phone: phoneNumber });
    setEditingContact(false);
  }
  function searchBuses() {
    setSearching(true);
    setSearchComplete(false);
    setTimeout(() => {
      const currentSearch = { from, service, to };
      setRecentSearches((current) => {
        const next = [
          currentSearch,
          ...current.filter(
            (search) =>
              search.from !== currentSearch.from ||
              search.to !== currentSearch.to ||
              search.service !== currentSearch.service,
          ),
        ].slice(0, 4);
        void AsyncStorage.setItem(recentSearchesKey, JSON.stringify(next));
        return next;
      });
      setSearching(false);
      setSearchComplete(true);
    }, 550);
  }

  function swapLocations() {
    setFrom(to);
    setTo(from);
    setSearchComplete(false);
  }

  function applyRecentSearch(search: RecentSearch) {
    setService(search.service);
    setFrom(search.from);
    setTo(search.to);
    setSearchComplete(false);
  }

  function travelDateLabel(offset = travelDateOffset) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toLocaleDateString(language === "am" ? "am-ET" : "en-ET", {
      day: "numeric",
      month: "short",
      weekday: "short",
    });
  }

  function hasDeparturePassed(trip: Trip) {
    if ((trip.service ?? service) !== "long" || travelDateOffset !== 0) {
      return false;
    }
    const [hour, minute] = trip.departure.split(":").map(Number);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return false;
    const departure = new Date(localNow);
    departure.setHours(hour, minute, 0, 0);
    return departure.getTime() <= localNow.getTime();
  }

  function departureTimestampForTicket(trip: Trip) {
    if (trip.departureAt && !Number.isNaN(Date.parse(trip.departureAt))) {
      return trip.departureAt;
    }
    const [hour, minute] = trip.departure.split(":").map(Number);
    const departure = new Date(localNow);
    departure.setDate(
      departure.getDate() + ((trip.service ?? service) === "long" ? travelDateOffset : 0),
    );
    departure.setHours(hour, minute, 0, 0);
    if (departure.getTime() <= localNow.getTime()) departure.setDate(departure.getDate() + 1);
    return departure.toISOString();
  }

  function ticketChangeWindow(ticket: Ticket) {
    if (!ticket.departureAt) {
      return { allowed: true, detail: "Changes are available before boarding closes." };
    }
    const minutesUntilDeparture = Math.floor(
      (Date.parse(ticket.departureAt) - localNow.getTime()) / 60_000,
    );
    if (minutesUntilDeparture <= 0) {
      return { allowed: false, detail: "This journey has already departed." };
    }
    if (minutesUntilDeparture < ticketChangeCutoffMinutes) {
      return {
        allowed: false,
        detail: "Changes and cancellations close 2 hours before departure.",
      };
    }
    return {
      allowed: true,
      detail: `Changes close ${ticketChangeCutoffMinutes / 60} hours before departure.`,
    };
  }

  function bookingTotalFare(trip: Trip) {
    const unitFare = Number(trip.fare.replace(/\D/g, ""));
    if (!Number.isFinite(unitFare)) return trip.fare;
    return `ETB ${(unitFare * passengers).toLocaleString()}`;
  }

  function chooseTrip(trip: Trip) {
    void clearSeatHold();
    setSelectedTrip(trip);
    setSelectedSeats([]);
    void loadSeatMap(trip);
    if (!signedIn) setSignInVisible(true);
    else setTab("Bookings");
  }

  async function loadSeatMap(trip: Trip) {
    setSeatMapLoading(true);
    setSeatMapError("");
    setSeatAvailability([]);
    try {
      const isRemoteTrip = remoteTrips.some((item) => item.id === trip.id);
      if (!isRemoteTrip || !isApiConfigured()) throw new Error("Live seat selection is available when this departure is connected.");
      setSeatAvailability(await loadTripSeatAvailability(trip.id));
    } catch (error) {
      setSeatMapError(error instanceof Error ? error.message : "Seat availability could not be loaded.");
    } finally {
      setSeatMapLoading(false);
    }
  }

  function rebookTicket(ticket: Ticket) {
    const { reference, seat, paidAt, ...trip } = ticket;
    setService(trip.service ?? "city");
    setPassengers(Math.max(1, seat.split(",").length));
    chooseTrip(trip);
  }

  function findAlternativeForCancelledTrip(ticket: Ticket) {
    const [routeFrom, routeTo] = ticket.route.includes("→")
      ? ticket.route.split("→").map((place) => place.trim())
      : [from, to];
    setService(ticket.service ?? "city");
    setFrom(ticket.from ?? routeFrom);
    setTo(ticket.to ?? routeTo);
    setSearchComplete(true);
    setTab("Home");
  }

  function getHelpForTrip(ticket: Ticket) {
    setSupportCategory(ticket.journeyStatus === "delayed" ? "bus_delay" : "booking");
    setSupportMessage(`I need help with ${ticket.route}. Ticket reference: ${ticket.reference}.`);
    setTab("Support");
  }

  async function requestCancelledJourneyRefund(ticket: Ticket) {
    if (!ticket.bookingId || !accessToken || !isApiConfigured()) {
      Alert.alert("Refund review", "Connect your account to request a refund review for this cancelled journey.");
      return;
    }
    try {
      await requestRefundReview(accessToken, ticket.bookingId, "Operator cancelled journey");
      setRefundReviewRequests((current) => [...current, ticket.bookingId!]);
      addNotification({
        title: "Refund review requested",
        message: `We sent your refund review request for ${ticket.route}.`,
        tone: "success",
      });
    } catch (error) {
      Alert.alert("Refund request unavailable", error instanceof Error ? error.message : "Please try again.");
    }
  }

  async function sendTripFeedback(rating: number, comment: string) {
    if (!feedbackTicket?.bookingId || !accessToken || !isApiConfigured()) {
      Alert.alert("Feedback unavailable", "Connect your account to send feedback for this journey.");
      return;
    }
    setSubmittingFeedback(true);
    try {
      await submitTripFeedback(accessToken, feedbackTicket.bookingId, rating, comment);
      setFeedbackSubmittedBookings((current) => [...current, feedbackTicket.bookingId!]);
      addNotification({
        title: "Thank you for your feedback",
        message: `Your ${rating}-star rating for ${feedbackTicket.route} was saved.`,
        tone: "success",
      });
      setFeedbackTicket(null);
    } catch (error) {
      Alert.alert("Feedback unavailable", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSubmittingFeedback(false);
    }
  }

  function changeUpcomingTrip(ticket: Ticket) {
    const changeWindow = ticketChangeWindow(ticket);
    if (!changeWindow.allowed) {
      Alert.alert("Trip changes unavailable", changeWindow.detail);
      return;
    }
    const { reference, seat, paidAt, ...trip } = ticket;
    setService(trip.service ?? "city");
    setPassengers(Math.max(1, seat.split(",").length));
    setSelectedTrip(trip);
    setSelectedSeats([]);
    void loadSeatMap(trip);
    setTab("Bookings");
  }

  function cancelUpcomingTrip(ticket: Ticket) {
    const changeWindow = ticketChangeWindow(ticket);
    if (!changeWindow.allowed) {
      Alert.alert("Cancellation unavailable", changeWindow.detail);
      return;
    }
    Alert.alert(
      "Cancel this trip?",
      `Your seat${ticket.seat.includes(",") ? "s" : ""} ${ticket.seat} on ${ticket.route} will be released.`,
      [
        { text: "Keep trip", style: "cancel" },
        {
          text: "Cancel trip",
          style: "destructive",
          onPress: () => void cancelTripAndRequestReview(ticket),
        },
      ],
    );
  }

  async function cancelTripAndRequestReview(ticket: Ticket) {
    try {
      if (ticket.bookingId && accessToken && isApiConfigured()) {
        await cancelBooking(accessToken, ticket.bookingId);
        await requestRefundReview(
          accessToken,
          ticket.bookingId,
          "Changed travel plans",
        );
        await syncAccountData(accessToken);
      } else {
        await saveTickets(
          tickets.map((item) =>
            item.reference === ticket.reference
              ? { ...item, status: "cancelled" as const }
              : item,
          ),
        );
      }
      addNotification({
        title: "Trip cancelled",
        message: ticket.bookingId
          ? "Your cancellation is confirmed and your refund request is awaiting operator review."
          : `${ticket.route} has been moved to your trip history.`,
        tone: "info",
      });
      setTripsView("history");
    } catch (error) {
      Alert.alert(
        "Cancellation unavailable",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  }

  function toggleTripReminder(ticket: Ticket) {
    const isSet = tripReminders.includes(ticket.reference);
    const next = isSet
      ? tripReminders.filter((reference) => reference !== ticket.reference)
      : [...tripReminders, ticket.reference];
    setTripReminders(next);
    void AsyncStorage.setItem(tripRemindersKey, JSON.stringify(next));
    addNotification({
      title: isSet ? "Boarding reminder removed" : "Boarding reminder set",
      message: isSet
        ? `We will no longer remind you about ${ticket.route}.`
        : `We will remind you before your ${ticket.departure} departure on ${ticket.route}.`,
      tone: isSet ? "info" : "success",
    });
  }

  async function clearSeatHold() {
    const holdsToRelease = Object.values(seatHolds);
    setSeatHolds({});
    if (holdsToRelease.length && accessToken && isApiConfigured()) {
      await Promise.allSettled(
        holdsToRelease.map((hold) =>
          releaseSeatHold({ accessToken, holdToken: hold.token }),
        ),
      );
    }
  }

  async function selectSeat(seat: string) {
    if (!selectedTrip || holdingSeat) return;
    if (seatAvailability.find((item) => item.seat_number === seat)?.status !== "available") {
      Alert.alert("Seat unavailable", "Choose a seat marked available on this departure.");
      return;
    }
    if (hasDeparturePassed(selectedTrip)) {
      Alert.alert(
        "Departure time passed",
        "Choose Tomorrow in Journey details before selecting a seat.",
      );
      return;
    }
    if (selectedSeats.includes(seat)) {
      const currentHold = seatHolds[seat];
      if (currentHold && accessToken && isApiConfigured()) {
        await releaseSeatHold({ accessToken, holdToken: currentHold.token });
        setSeatHolds((current) => {
          const { [seat]: _releasedHold, ...remaining } = current;
          return remaining;
        });
      }
      setSelectedSeats((current) => current.filter((item) => item !== seat));
      void loadSeatMap(selectedTrip);
      return;
    }
    if (selectedSeats.length >= passengers) {
      Alert.alert(
        "Seat limit reached",
        `You selected ${passengers} passenger${passengers === 1 ? "" : "s"}. Deselect a seat to choose another.`,
      );
      return;
    }
    const isRemoteTrip = remoteTrips.some(
      (trip) => trip.id === selectedTrip.id,
    );
    if (!accessToken || !isRemoteTrip || !isApiConfigured()) {
      setSelectedSeats((current) => [...current, seat]);
      return;
    }

    setHoldingSeat(true);
    try {
      const hold = await createSeatHold({
        accessToken,
        tripId: selectedTrip.id,
        seatNumber: seat,
      });
      setSeatHolds((current) => ({
        ...current,
        [seat]: { token: hold.hold_token, expiresAt: hold.expires_at },
      }));
      setSelectedSeats((current) => [...current, seat]);
      addNotification({
        title: "Seat held",
        message: `Seat ${seat} is reserved until ${formatHoldTime(hold.expires_at)}. Complete payment to keep it.`,
        tone: "info",
      });
    } catch (error) {
      Alert.alert(
        "Seat unavailable",
        error instanceof Error ? error.message : "Please choose another seat.",
      );
      void loadSeatMap(selectedTrip);
    } finally {
      setHoldingSeat(false);
    }
  }
  async function signIn() {
    if (otpCooldownSeconds > 0 || otpSubmitting) return;
    if (!/^\+\d{8,15}$/.test(phone)) {
      Alert.alert(
        am ? "ትክክለኛ ስልክ ቁጥር ያስገቡ" : "Enter a valid number",
        am ? "የአገር ኮድን ያካትቱ፣ ለምሳሌ +2519XXXXXXXX።" : "Include your country code, for example +2519XXXXXXXX.",
      );
      return;
    }
    setOtpStatusMessage(null);
    setOtpSubmitting(true);
    try {
      if (!otpRequested) {
        if (__DEV__ && demoOtp && !isApiConfigured()) {
          setOtpRequested(true);
          Alert.alert(
            "Verification code ready",
            "For this local preview, enter 1234. No SMS is sent.",
          );
          return;
        }
        const response = await requestOtp(phone);
        setOtpRequested(true);
        Alert.alert(
          am ? "የማረጋገጫ ኮድ ተልኳል" : "Verification code ready",
          response.message ??
            (__DEV__ && demoOtp
              ? "For this local preview, enter 1234. No SMS is sent."
              : am
                ? "ወደ ስልክዎ የተላከውን የማረጋገጫ ኮድ ያስገቡ።"
                : "Enter the verification code sent to your phone."),
        );
        return;
      }
      const codePattern = __DEV__ && demoOtp ? /^\d{4}$/ : /^\d{4,6}$/;
      if (!codePattern.test(otp)) {
        Alert.alert(
          am ? "ኮድዎን ያስገቡ" : "Enter your code",
          __DEV__ && demoOtp
            ? "Enter the 4 digit preview code."
            : am
              ? "ከ4 እስከ 6 አሃዝ ያለውን የማረጋገጫ ኮድ ያስገቡ።"
              : "Enter the 4 to 6 digit verification code.",
        );
        return;
      }
      const session = await verifyOtp(phone, otp);
      await saveRiderSession(session);
      await AsyncStorage.setItem(riderKey, JSON.stringify({ phone, userId: session.userId })).catch(() => undefined);
      setAccessToken(session.accessToken);
      setSignedIn(true);
      setOtp("");
      setOtpRequested(false);
      setOtpCooldownSeconds(0);
      setOtpStatusMessage(null);
      setSignInVisible(false);
      setTab("Bookings");
      // Login must not wait for optional account data while a local API starts.
      void syncAccountData(session.accessToken);
    } catch (error) {
      if (error instanceof RateLimitError) {
        const waitSeconds = error.retryAfterSeconds ?? 60;
        setOtpCooldownSeconds(waitSeconds);
        setOtpStatusMessage(error.message);
        Alert.alert(
          am ? "በጣም ብዙ ሙከራዎች" : "Too many attempts",
          am
            ? `እባክዎ ከ${waitSeconds} ሰከንድ በኋላ እንደገና ይሞክሩ።`
            : `${error.message} Please wait ${waitSeconds}s before trying again.`,
        );
        return;
      }
      const message = error instanceof Error ? error.message : "Please try again.";
      setOtpStatusMessage(message);
      Alert.alert(am ? "መግባት አልተቻለም" : "Sign-in unavailable", message);
    } finally {
      setOtpSubmitting(false);
    }
  }
  function pay() {
    if (selectedTrip && hasDeparturePassed(selectedTrip)) {
      Alert.alert(
        am ? "የመነሻ ሰዓት አልፏል" : "Departure time passed",
        am
          ? "ወደ ክፍያ ከመቀጠልዎ በፊት በጉዞ ዝርዝር ውስጥ ነገን ይምረጡ።"
          : "Choose Tomorrow in Journey details before continuing to payment.",
      );
      return;
    }
    if (selectedSeats.length !== passengers) {
      Alert.alert(
        am ? "መቀመጫ ይምረጡ" : "Choose seats",
        am
          ? `ከመቀጠልዎ በፊት ${passengers} መቀመጫ ይምረጡ።`
          : `Please select ${passengers} seat${passengers === 1 ? "" : "s"} before continuing.`,
      );
      return;
    }
    if (!isApiConfigured()) {
      if (!__DEV__) {
        Alert.alert(
          "Online booking unavailable",
          "Secure payment confirmation is not connected yet. No ticket can be issued.",
        );
        void clearSeatHold();
        return;
      }
      bookingIdempotencyKey.current = null;
      setPaymentVisible(true);
      return;
    }
    if (!signedIn || !accessToken) {
      setSignInVisible(true);
      return;
    }
    const isRemoteTrip = remoteTrips.some(
      (trip) => trip.id === selectedTrip?.id,
    );
    if (
      isRemoteTrip &&
      selectedSeats.some((seat) => !seatHolds[seat])
    ) {
      Alert.alert(
        am ? "መቀመጫዎች አልተያዙም" : "Seats are not held",
        am
          ? "ወደ ክፍያ ከመቀጠልዎ በፊት የተመረጡት መቀመጫዎች እስኪያዙ ይጠብቁ።"
          : "Wait for every selected seat to be held before continuing to payment.",
      );
      return;
    }
    bookingIdempotencyKey.current = `bg-${selectedTrip?.id ?? "trip"}-${selectedSeats.join("-")}-${Date.now()}`;
    setPaymentVisible(true);
  }
  async function confirmPayment(paymentMethod: string) {
    if (!selectedTrip || !selectedSeats.length || paymentSubmitting) return;
    if (!isApiConfigured()) {
      if (!__DEV__) {
        await clearSeatHold().catch(() => undefined);
        Alert.alert(
          "Online booking unavailable",
          "Secure payment confirmation is not connected yet. No ticket has been issued.",
        );
        setPaymentVisible(false);
        return;
      }
      await clearSeatHold().catch(() => undefined);
      const ticket: Ticket = {
        ...selectedTrip,
        departureAt: departureTimestampForTicket(selectedTrip),
        seat: selectedSeats.join(", "),
        reference: `DEMO-${Date.now().toString().slice(-6)}`,
        paidAt: "Demo preview",
        isDemo: true,
        paymentVerified: false,
      };
      await saveTickets([ticket, ...tickets]);
      addNotification({
        title: "Demo booking preview",
        message: "No payment was taken. This preview is not valid for boarding.",
        tone: "info",
      });
      setSeatHolds({});
      setPaymentVisible(false);
      setSelectedSeats([]);
      setSelectedTrip(null);
      setConfirmedTicket(ticket);
      return;
    }

    if (!accessToken) {
      setPaymentVisible(false);
      setSignInVisible(true);
      return;
    }

    setPaymentSubmitting(true);
    try {
      const idempotencyKey =
        bookingIdempotencyKey.current ??
        `bg-${selectedTrip.id}-${selectedSeats.join("-")}-${Date.now()}`;
      bookingIdempotencyKey.current = idempotencyKey;

      const group = await createBookingGroup({
        accessToken,
        tripId: selectedTrip.id,
        passengers: selectedSeats.map((seat) => ({
          seat_number: seat,
          hold_token: seatHolds[seat]?.token,
        })),
        paymentMethod: paymentMethod.toLowerCase(),
        idempotencyKey,
      });

      const intent = await getPaymentIntentStatus(group.payment_intent_id, accessToken);
      const paymentStatus = intent.payment_status ?? intent.status ?? group.payment_status;

      if (paymentStatus !== "succeeded") {
        const isPending = paymentStatus === "pending" || paymentStatus === "processing";
        Alert.alert(
          am ? "ክፍያ አልተጠናቀቀም" : "Payment not completed",
          intent.failure_reason ??
            (isPending
              ? am
                ? "ክፍያዎ በመጠባበቅ ላይ ነው። ክፍያው ሲጠናቀቅ የመሳፈሪያ ትኬትዎ በMy Trips ውስጥ ይታያል።"
                : "Your payment is still pending. Once payment succeeds, your boarding pass will appear in My Trips."
              : am
                ? "ክፍያው ስላልተሳካ የመሳፈሪያ ትኬት አልተሰጠም።"
                : "Payment did not succeed, so no boarding pass was issued."),
        );
        setPaymentVisible(false);
        void syncAccountData(accessToken);
        return;
      }

      const issuedTickets: Ticket[] = await Promise.all(
        group.bookings.map(async (item) => {
          const isConfirmed = item.status === "confirmed";
          let qrToken: string | undefined;
          let qrExpiresAt: string | undefined;
          if (isConfirmed) {
            try {
              const qr = await getSignedTicketQr(item.id, accessToken);
              if (
                qr.qr_token &&
                qr.status !== "cancelled" &&
                (qr.payment_status === undefined || qr.payment_status === "succeeded")
              ) {
                qrToken = qr.qr_token;
                qrExpiresAt = qr.expires_at ?? undefined;
              }
            } catch {
              qrToken = undefined;
            }
          }
          const paymentVerified = isConfirmed && Boolean(qrToken);
          return {
            ...selectedTrip,
            bookingId: item.id,
            bookingGroupId: group.id,
            paymentIntentId: group.payment_intent_id,
            departureAt: departureTimestampForTicket(selectedTrip),
            fare: `ETB ${item.total_amount}`,
            seat: item.seat_number,
            reference: item.booking_reference,
            paidAt: new Date().toLocaleDateString(),
            status: item.status === "cancelled" ? "cancelled" : "active",
            bookingStatus: item.status,
            paymentStatus: "succeeded",
            paymentVerified,
            qrToken,
            qrExpiresAt,
            boardingStatus: item.boarding_status ?? "not_checked_in",
          };
        }),
      );

      await saveTickets([...issuedTickets, ...tickets]);
      addNotification({
        title: am ? "ቦታ ማስያዝ ተረጋግጧል" : "Booking confirmed",
        message: am
          ? `ለ${selectedSeats.join(", ")} መቀመጫ ክፍያዎ ተረጋግጧል።`
          : `Payment confirmed for seat${selectedSeats.length > 1 ? "s" : ""} ${selectedSeats.join(", ")}.`,
        tone: "success",
        bookingId: issuedTickets[0]?.bookingId,
        tripId: selectedTrip.id,
      });
      bookingIdempotencyKey.current = null;
      setSeatHolds({});
      setPaymentVisible(false);
      setSelectedSeats([]);
      setSelectedTrip(null);
      setConfirmedTicket(issuedTickets[0] ?? null);
    } catch (error) {
      Alert.alert(
        am ? "ቦታ ማስያዝ አልተቻለም" : "Booking failed",
        error instanceof Error ? error.message : "Could not complete your booking. Please try again.",
      );
    } finally {
      setPaymentSubmitting(false);
    }
  }

  function renderHome() {
    return (
      <>
        <View style={styles.hero}>
          <Image
            source={require("../assets/ethiopia-heritage-hero.png")}
            style={styles.heroBackgroundImage}
          />
          <Image
            source={require("../assets/sholgo-bus-hero.png")}
            style={styles.heroBusImage}
          />
          <LinearGradient
            colors={[
              "rgba(0,76,56,0.82)",
              "rgba(0,93,68,0.42)",
              "rgba(0,55,39,0.03)",
            ]}
            style={styles.heroOverlay}
          >
            <View style={styles.topRow}>
              <View>
                <View style={styles.brandRow}>
                  <MaterialCommunityIcons name="bus" color={gold} size={31} />
                  <Text style={styles.brand}>
                    Shol<Text style={styles.brandLight}>Go</Text>
                  </Text>
                </View>
                <Text style={styles.brandTagline}>
                  Travel Smart. Move Together.
                </Text>
              </View>
              <View style={styles.topActions}>
                <Pressable
                  onPress={() => changeLanguage(am ? "en" : "am")}
                  style={styles.languageButton}
                >
                  <Text style={styles.languageText}>{am ? "EN" : "አማ"}</Text>
                </Pressable>
                <View style={styles.profileNotificationWrap}>
                  <Pressable
                    accessibilityLabel="Open profile"
                    onPress={() => setTab("Profile")}
                    style={styles.homeProfileButton}
                  >
                    {avatarUrl ? (
                      <Image source={{ uri: avatarUrl }} style={styles.homeProfileImage} />
                    ) : (
                      <MaterialCommunityIcons
                        name={signedIn ? "account" : "account-outline"}
                        color={green}
                        size={20}
                      />
                    )}
                  </Pressable>
                  {notifications.some((notification) => !notification.read) ? (
                    <Pressable
                      accessibilityLabel="Open notifications"
                      onPress={openNotifications}
                      style={styles.profileNotificationBadge}
                    >
                      <MaterialCommunityIcons name="bell" color="#FFFFFF" size={11} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
            <Text style={styles.eyebrow}>
              {am ? "የኢትዮጵያ የአውቶቡስ ጉዞ ጓደኛ" : "ETHIOPIA’S BUS TRAVEL COMPANION"}
            </Text>
            <Text style={styles.heroTitle}>
              {service === "city" ? (
                am ? (
                  "በአዲስ አበባ ይጓዙ"
                ) : (
                  <>
                    Move around{"\n"}
                    <Text style={styles.heroGold}>Addis</Text>
                  </>
                )
              ) : am ? (
                "በኢትዮጵያ ይጓዙ"
              ) : (
                "Travel across Ethiopia"
              )}
            </Text>
            <Text style={styles.heroSubtitle}>
              {am
                ? "ቀላል፣ ፈጣን እና አስተማማኝ የአውቶቡስ ጉዞ።"
                : service === "city"
                  ? "Fast, clear city routes for everyday movement."
                  : "Find comfortable travel to Ethiopia’s cities."}
            </Text>
          </LinearGradient>
        </View>

        <View style={styles.searchCard}>
          <Text style={styles.searchPriorityLabel}>
            {am ? "ጉዞዎን ያቅዱ" : "Plan your journey"}
          </Text>
          <Text style={styles.searchPriorityTitle}>
            {am ? "ወዴት መሄድ ይፈልጋሉ?" : "Where would you like to go?"}
          </Text>
          <View style={styles.serviceSwitch}>
            <SwitchButton
              active={service === "city"}
              icon="bus"
              label={am ? "የከተማ አውቶቡስ" : "City bus"}
              onPress={() => changeService("city")}
            />
            <SwitchButton
              active={service === "long"}
              icon="road-variant"
              label={am ? "ረጅም ርቀት" : "Long distance"}
              onPress={() => changeService("long")}
            />
          </View>
          <View style={styles.inlineRoutePicker}>
            <Pressable
              onPress={() => setLocationField("from")}
              style={styles.inlineRouteSide}
            >
              <View style={styles.routeInputIcon}>
                <MaterialCommunityIcons name="map-marker" color={green} size={18} />
              </View>
              <View style={styles.inlineRouteCopy}>
                <Text style={styles.inlineRouteLabel}>{homeCopy.from}</Text>
                <Text numberOfLines={1} style={styles.inlineRouteValue}>{from}</Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityLabel="Swap departure and destination"
              onPress={swapLocations}
              style={styles.inlineRouteSwap}
            >
              <MaterialCommunityIcons name="swap-horizontal" color={green} size={18} />
            </Pressable>
            <Pressable
              onPress={() => setLocationField("to")}
              style={styles.inlineRouteSide}
            >
              <View style={[styles.routeInputIcon, styles.routeInputIconDestination]}>
                <MaterialCommunityIcons name="flag-variant" color="#E76D35" size={18} />
              </View>
              <View style={styles.inlineRouteCopy}>
                <Text style={styles.inlineRouteLabel}>{homeCopy.to}</Text>
                <Text numberOfLines={1} style={styles.inlineRouteValue}>{to}</Text>
              </View>
            </Pressable>
          </View>
          <View style={styles.recentSearches}>
            <Text style={styles.recentSearchesLabel}>{homeCopy.recent}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.recentSearchRow}>
                {serviceRecentSearches.map((search) => (
                  <Pressable
                    key={`${search.service}-${search.from}-${search.to}`}
                    onPress={() => applyRecentSearch(search)}
                    style={styles.recentSearchChip}
                  >
                    <MaterialCommunityIcons
                      name={search.service === "city" ? "bus" : "road-variant"}
                      color={green}
                      size={14}
                    />
                    <Text style={styles.recentSearchText}>
                      {search.from} → {search.to}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
          <Pressable
            disabled={searching}
            onPress={searchBuses}
            style={[
              styles.searchButton,
              searching && styles.searchButtonLoading,
            ]}
          >
            {searching ? (
              <ActivityIndicator color="white" />
            ) : (
              <>
                <MaterialCommunityIcons name="magnify" color="white" size={21} />
                <Text style={styles.searchButtonText}>
                  {am ? "አውቶቡሶችን ፈልግ" : "Search buses"}
                </Text>
              </>
            )}
          </Pressable>
          {searchComplete && (
            <>
              <Text style={styles.searchResult}>
                {visibleTrips.length
                  ? am
                    ? `${visibleTrips.length} ተዛማጅ ጉዞዎች ተገኝተዋል። ለመቀጠል መቀመጫ ይምረጡ።`
                    : `${visibleTrips.length} matching ${visibleTrips.length === 1 ? "trip" : "trips"} found. Select a seat to continue.`
                  : am
                    ? "ተዛማጅ ጉዞ አልተገኘም።"
                    : "No matching departures found."}
              </Text>
              {!visibleTrips.length && (
                <View style={styles.noResultsCard}>
                  <View style={styles.noResultsIcon}>
                    <MaterialCommunityIcons name="map-search-outline" color={green} size={25} />
                  </View>
                  <View style={styles.noResultsCopy}>
                    <Text style={styles.noResultsTitle}>
                      {am ? "አማራጭ ጉዞ ይሞክሩ" : "Try another journey"}
                    </Text>
                    <Text style={styles.noResultsDetail}>
                      {am
                        ? "በዚህ ጊዜ ለተመረጠው መስመር ጉዞ የለም።"
                        : "There is no scheduled bus for this route at this time."}
                    </Text>
                  </View>
                  <View style={styles.noResultsSuggestions}>
                    {defaultRecentSearches
                      .filter((search) => search.service === service)
                      .map((suggestion) => (
                        <Pressable
                          key={`${suggestion.from}-${suggestion.to}`}
                          onPress={() => applyRecentSearch(suggestion)}
                          style={styles.noResultsSuggestion}
                        >
                          <Text style={styles.noResultsSuggestionText}>
                            {suggestion.from} → {suggestion.to}
                          </Text>
                        </Pressable>
                      ))}
                  </View>
                  <View style={styles.noResultsActions}>
                    <Pressable
                      onPress={() => setSearchComplete(false)}
                      style={styles.noResultsSecondaryAction}
                    >
                      <Text style={styles.noResultsSecondaryText}>
                        {am ? "ሁሉንም አሳይ" : "Show all buses"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => changeService(service === "city" ? "long" : "city")}
                      style={styles.noResultsPrimaryAction}
                    >
                      <Text style={styles.noResultsPrimaryText}>
                        {service === "city"
                          ? am ? "ረጅም ርቀት" : "Long distance"
                          : am ? "የከተማ አውቶቡስ" : "City bus"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
        {homeUpcomingTicket ? (
          <View style={styles.homeUpcomingCard}>
            <View style={styles.homeUpcomingTopline}>
              <View style={styles.homeUpcomingBadge}>
                <View style={styles.homeUpcomingDot} />
                <Text style={styles.homeUpcomingBadgeText}>YOUR NEXT TRIP</Text>
              </View>
              <Pressable onPress={() => setTab("My Trips")}>
                <Text style={styles.homeUpcomingTripsLink}>My Trips</Text>
              </Pressable>
            </View>
            <Text numberOfLines={1} style={styles.homeUpcomingRoute}>{homeUpcomingTicket.route}</Text>
            <View style={styles.homeUpcomingInfo}>
              <Text style={styles.homeUpcomingDetail}>{homeUpcomingTicket.departure}</Text>
              <View style={styles.homeUpcomingDivider} />
              <Text style={styles.homeUpcomingDetail}>Seat {homeUpcomingTicket.seat}</Text>
              <View style={styles.homeUpcomingDivider} />
              <Text numberOfLines={1} style={styles.homeUpcomingDetail}>{homeUpcomingTicket.operator}</Text>
            </View>
            <Pressable onPress={() => setTrackingTicket(homeUpcomingTicket)} style={styles.homeUpcomingTrackButton}>
              <MaterialCommunityIcons name="crosshairs-gps" color="white" size={17} />
              <Text style={styles.homeUpcomingTrackText}>Track bus</Text>
            </Pressable>
          </View>
        ) : null}
        <RoutePreview from={from} to={to} isLongDistance={service === "long"} />
        {nextCityTrip && (
          <Pressable onPress={() => chooseTrip(nextCityTrip)} style={styles.liveArrivalCard}>
            <View style={styles.liveArrivalTop}>
              <View style={styles.liveArrivalBadge}>
                <MaterialCommunityIcons name="bus-clock" color="#CFFFDC" size={19} />
                <Text style={styles.liveArrivalBadgeText}>LIVE ARRIVAL</Text>
              </View>
              <View style={styles.liveArrivalEta}>
                <Text style={styles.liveArrivalMinutes}>3 min</Text>
                <Text style={styles.liveArrivalEtaLabel}>away</Text>
              </View>
            </View>
            <View style={styles.liveArrivalBody}>
              <View style={styles.liveArrivalBus}>
                <MaterialCommunityIcons name="bus" color={green} size={27} />
              </View>
              <View style={styles.liveArrivalCopy}>
                <Text style={styles.liveArrivalRoute}>{nextCityTrip.route}</Text>
                <Text style={styles.liveArrivalDetail}>{nextCityTrip.from} → {nextCityTrip.to} · {nextCityTrip.seats} seats left</Text>
              </View>
              <View style={styles.liveArrivalAction}>
                <Text style={styles.liveArrivalActionText}>Choose seat</Text>
                <MaterialCommunityIcons name="arrow-right" color="white" size={16} />
              </View>
            </View>
          </Pressable>
        )}
        {displayedServiceAlert && (
          <View
            style={[
              styles.serviceAlertCard,
              displayedServiceAlert.tone === "major"
                ? styles.serviceAlertMajor
                : displayedServiceAlert.tone === "warning"
                ? styles.serviceAlertWarning
                : styles.serviceAlertSuccess,
            ]}
          >
            <MaterialCommunityIcons
              name={displayedServiceAlert.icon as never}
              color={displayedServiceAlert.tone === "major" ? "#AD352B" : displayedServiceAlert.tone === "warning" ? "#A56A00" : green}
              size={23}
            />
            <View style={styles.serviceAlertCopy}>
              <Text style={styles.serviceAlertTitle}>{displayedServiceAlert.title}</Text>
              <Text style={styles.serviceAlertDetail}>{displayedServiceAlert.detail}</Text>
            </View>
          </View>
        )}
        {service === "city" && (
          <QuickAccess
            onSchedules={() => setSearchComplete(true)}
            onTrips={() => setTab("My Trips")}
            onSupport={() => setTab("Support")}
          />
        )}
        {service === "long" && (
          <View style={styles.popularSection}>
            <Text style={styles.sectionTitle}>Popular destinations</Text>
            <View style={styles.destinationRow}>
              <Destination name="Hawassa" />
              <Destination name="Bahir Dar" />
              <Destination name="Dire Dawa" />
            </View>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>{homeCopy.available}</Text>
            <Text style={styles.scheduleLocalTime}>
              {apiStatus === "connected" && lastScheduleRefresh
                ? `Updated ${lastScheduleRefresh.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · local time`
                : `Local time ${localNow.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
            </Text>
          </View>
          <View style={styles.scheduleHeaderActions}>
            {hasActiveScheduleFilters ? (
              <Pressable
                accessibilityLabel="Reset schedule filters"
                onPress={resetScheduleFilters}
                style={styles.scheduleResetButton}
              >
                <MaterialCommunityIcons name="close-circle-outline" color="#59766A" size={14} />
                <Text style={styles.scheduleResetText}>{homeCopy.reset}</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityLabel="Change departure sort order"
              onPress={() =>
                setTripSort((current) =>
                  current === "earliest" ? "fare" : current === "fare" ? "seats" : "earliest",
                )
              }
              style={styles.scheduleSortButton}
            >
              <MaterialCommunityIcons name="sort" color={green} size={15} />
              <Text style={styles.scheduleSortText}>
                {tripSort === "earliest" ? homeCopy.earliest : tripSort === "fare" ? homeCopy.lowestFare : homeCopy.mostSeats}
              </Text>
            </Pressable>
            <Text style={styles.viewAll}>{visibleTrips.length} {homeCopy.trips}</Text>
          </View>
        </View>
        <View style={styles.filterRow}>
          {(["Today", "Morning", "Afternoon", "Evening"] as TimeFilter[]).map(
            (filter) => (
              <Pressable
                key={filter}
                onPress={() => setTimeFilter(filter)}
                style={[
                  styles.filterChip,
                  timeFilter === filter && styles.filterChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    timeFilter === filter && styles.filterChipTextActive,
                  ]}
                >
                  {filter === "Today"
                    ? homeCopy.today
                    : filter === "Morning"
                      ? homeCopy.morning
                      : filter === "Afternoon"
                        ? homeCopy.afternoon
                        : homeCopy.evening}
                </Text>
              </Pressable>
            ),
          )}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.advancedFilterScroll}>
          <View style={styles.advancedFilterRow}>
            {(["Any", "Under 100", "Under 500"] as const).map((filter) => (
              <Pressable key={filter} onPress={() => setFareFilter(filter)} style={[styles.advancedFilterChip, fareFilter === filter && styles.advancedFilterChipActive]}>
                <MaterialCommunityIcons name="cash" color={fareFilter === filter ? "white" : green} size={14} />
                <Text style={[styles.advancedFilterChipText, fareFilter === filter && styles.advancedFilterChipTextActive]}>{filter === "Any" ? homeCopy.anyFare : filter}</Text>
              </Pressable>
            ))}
            {(["Any", "10+ seats", "20+ seats"] as const).map((filter) => (
              <Pressable key={filter} onPress={() => setSeatFilter(filter)} style={[styles.advancedFilterChip, seatFilter === filter && styles.advancedFilterChipActive]}>
                <MaterialCommunityIcons name="seat-passenger" color={seatFilter === filter ? "white" : green} size={14} />
                <Text style={[styles.advancedFilterChipText, seatFilter === filter && styles.advancedFilterChipTextActive]}>{filter === "Any" ? homeCopy.anySeats : filter}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
        {comparisonTrips.length ? (
          <View style={styles.tripComparisonCard}>
            <View style={styles.tripComparisonHeader}>
              <View>
                <Text style={styles.tripComparisonTitle}>Compare journeys</Text>
                <Text style={styles.tripComparisonHint}>{comparisonTrips.length === 1 ? "Choose one more departure to compare." : "Compare fare, time, and available seats."}</Text>
              </View>
              <Pressable onPress={() => setComparisonTrips([])}><Text style={styles.tripComparisonClear}>Clear</Text></Pressable>
            </View>
            {comparisonTrips.map((trip) => (
              <View key={trip.id} style={styles.tripComparisonRow}>
                <Text numberOfLines={1} style={styles.tripComparisonRoute}>{trip.route}</Text>
                <Text style={styles.tripComparisonValue}>{trip.departure}</Text>
                <Text style={styles.tripComparisonValue}>{trip.fare}</Text>
                <Text style={styles.tripComparisonValue}>{trip.seats} seats</Text>
              </View>
            ))}
          </View>
        ) : null}
        {apiStatus === "checking" && !remoteTrips.length ? (
          <ScheduleLoadingSkeleton />
        ) : (
          visibleTrips.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              onPress={() => chooseTrip(trip)}
              saved={isJourneySaved(trip)}
              onToggleSaved={() => void toggleSavedJourney(trip)}
              comparing={comparisonTrips.some((item) => item.id === trip.id)}
              onToggleCompare={() => toggleTripComparison(trip)}
            />
          ))
        )}
        {apiStatus !== "checking" && !visibleTrips.length && (
          <Text style={styles.noTrips}>
            {searchComplete
              ? "No departures match this route and time. Try another route or filter."
              : "No departures in this time range. Try another filter."}
          </Text>
        )}
      </>
    );
  }

  function renderBooking() {
    if (!selectedTrip)
      return (
        <EmptyState
          title="Choose your journey"
          detail="Search routes from Home, then select your bus and seat."
          action="Browse buses"
          onPress={() => setTab("Home")}
        />
      );
    const departurePassed = hasDeparturePassed(selectedTrip);
    const hasTravelSupportPreferences =
      accessibilitySettings.assistance ||
      accessibilitySettings.prioritySeating ||
      accessibilitySettings.stepFreeAccess;
    const bookingDates = Array.from({ length: 7 }, (_, offset) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return {
        day: date.toLocaleDateString(language === "am" ? "am-ET" : "en-ET", { day: "numeric" }),
        label: offset === 0 ? (am ? "ዛሬ" : "Today") : offset === 1 ? (am ? "ነገ" : "Tomorrow") : date.toLocaleDateString(language === "am" ? "am-ET" : "en-ET", { weekday: "short" }),
        offset,
      };
    });
    const seatRows = new Map<number, TripSeatAvailability[]>();
    for (const seat of seatAvailability) seatRows.set(seat.row_number, [...(seatRows.get(seat.row_number) ?? []), seat]);
    const seatMapColumnCount = Math.max(5, ...seatAvailability.map((seat) => seat.column_number));
    return (
      <View style={styles.screenPadding}>
        <Text style={styles.screenTitle}>Choose your seat</Text>
        <Text style={styles.screenText}>
          {selectedTrip.route} · {selectedTrip.departure}
        </Text>
        <View style={styles.progressRow}>
          <ProgressStep label="Review" active />
          <ProgressLine />
          <ProgressStep label="Seat" active />
          <ProgressLine />
          <ProgressStep label="Pay" />
          <ProgressLine />
          <ProgressStep label="Ticket" />
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryOperator}>{selectedTrip.operator}</Text>
          <View style={styles.summaryFareGroup}>
            <Text style={styles.summaryFare}>{bookingTotalFare(selectedTrip)}</Text>
            <Text style={styles.summaryFareNote}>
              {passengers} × {selectedTrip.fare}
            </Text>
          </View>
        </View>
        {(selectedTrip.service ?? service) === "long" && (
          <View style={styles.bookingPlannerCard}>
            <Text style={styles.bookingPlannerTitle}>Journey details</Text>
            <View style={styles.longPlannerRow}>
              <Pressable
                onPress={() => setShowTravelCalendar((visible) => !visible)}
                style={styles.longPlannerDate}
              >
                <MaterialCommunityIcons name="calendar-month" color={green} size={19} />
                <View>
                  <Text style={styles.longPlannerLabel}>{homeCopy.date}</Text>
                  <Text style={styles.longPlannerValue}>
                    {travelDateOffset === 0
                      ? `${am ? "ዛሬ" : "Today"} · ${travelDateLabel()}`
                      : travelDateOffset === 1
                        ? `${am ? "ነገ" : "Tomorrow"} · ${travelDateLabel()}`
                        : travelDateLabel()}
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-down" color="#667D72" size={18} />
              </Pressable>
              <View style={styles.longPlannerPassengers}>
                <Text style={styles.longPlannerLabel}>{homeCopy.passengers}</Text>
                <View style={styles.passengerControl}>
                  <Pressable
                    disabled={passengers === 1}
                    onPress={() => setPassengers((count) => Math.max(1, count - 1))}
                    style={[styles.passengerButton, passengers === 1 && styles.passengerButtonDisabled]}
                  >
                    <MaterialCommunityIcons name="minus" color={green} size={16} />
                  </Pressable>
                  <Text style={styles.passengerCount}>{passengers}</Text>
                  <Pressable
                    disabled={passengers === 6}
                    onPress={() => setPassengers((count) => Math.min(6, count + 1))}
                    style={[styles.passengerButton, passengers === 6 && styles.passengerButtonDisabled]}
                  >
                    <MaterialCommunityIcons name="plus" color={green} size={16} />
                  </Pressable>
                </View>
              </View>
            </View>
            {showTravelCalendar && (
              <View style={styles.travelCalendar}>
                {bookingDates.map((date) => (
                  <Pressable
                    key={date.offset}
                    onPress={() => {
                      setTravelDateOffset(date.offset);
                      setShowTravelCalendar(false);
                    }}
                    style={[
                      styles.travelCalendarDate,
                      travelDateOffset === date.offset && styles.travelCalendarDateActive,
                    ]}
                  >
                    <Text style={[styles.travelCalendarLabel, travelDateOffset === date.offset && styles.travelCalendarLabelActive]}>
                      {date.label}
                    </Text>
                    <Text style={[styles.travelCalendarDay, travelDateOffset === date.offset && styles.travelCalendarDayActive]}>
                      {date.day}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {departurePassed && (
              <View style={styles.departurePassedNotice}>
                <MaterialCommunityIcons name="clock-alert-outline" color="#9A6100" size={17} />
                <Text style={styles.departurePassedText}>
                  This departure has passed for today. Choose Tomorrow to book.
                </Text>
              </View>
            )}
          </View>
        )}
        {hasTravelSupportPreferences ? (
          <View style={styles.accessibilityBookingNotice}>
            <View style={styles.accessibilityBookingIcon}>
              <MaterialCommunityIcons name="human-wheelchair" color={green} size={20} />
            </View>
            <View style={styles.accessibilityBookingCopy}>
              <Text style={styles.accessibilityBookingTitle}>Travel preferences active</Text>
              <Text style={styles.accessibilityBookingText}>
                {accessibilitySettings.prioritySeating
                  ? "Priority seats are highlighted near the front of the bus."
                  : "Your saved accessibility preferences are ready for this journey."}
              </Text>
            </View>
          </View>
        ) : null}
        <View style={styles.busLayout}>
          <View style={styles.busHeader}>
            <Text style={styles.busHeaderText}>DRIVER</Text>
            <Text style={styles.busHeaderText}>Front of bus</Text>
          </View>
          <View style={styles.legend}>
            <Legend color={green} label="Selected" />
            <Legend color="#FFFFFF" label="Available" />
            <Legend color="#D6DED9" label="Booked or held" />
            <Legend color="#ADB8B1" label="Unavailable" />
          </View>
          <View style={styles.seatSelectionProgress}>
            <View style={styles.seatSelectionProgressCopy}>
              <Text style={styles.seatSelectionProgressTitle}>Seat selection</Text>
              <Text style={styles.seatSelectionProgressValue}>
                {selectedSeats.length} of {passengers} selected
              </Text>
            </View>
            <View style={styles.seatSelectionProgressTrack}>
              <View
                style={[
                  styles.seatSelectionProgressFill,
                  { width: `${Math.min(100, (selectedSeats.length / passengers) * 100)}%` },
                ]}
              />
            </View>
          </View>
          {seatMapLoading ? <ActivityIndicator color={green} /> : seatMapError ? <Text style={styles.seatMapMessage}>{seatMapError}</Text> : seatAvailability.length ? <View style={styles.seatGrid}>
            {[...seatRows.entries()].sort(([first], [second]) => first - second).map(([rowNumber, rowSeats]) => {
              const seatsByColumn = new Map(rowSeats.map((seat) => [seat.column_number, seat]));
              return <View key={rowNumber} style={styles.seatMapRow}>
                {Array.from({ length: seatMapColumnCount }, (_, index) => {
                  const column = index + 1;
                  const seat = seatsByColumn.get(column);
                  if (!seat) return <View key={`empty-${rowNumber}-${column}`} style={column === 3 ? styles.seatMapAisle : styles.seatMapEmpty} />;
                  const unavailable = seat.status !== "available";
                  const selected = selectedSeats.includes(seat.seat_number);
                  const seatStatus = seat.status === "booked" ? "booked" : seat.status === "held" ? "temporarily held" : seat.status === "unavailable" ? "reserved" : selected ? "selected" : "available";
                  return <Pressable
                    accessibilityLabel={`Seat ${seat.seat_number}, ${seatStatus}${seat.category === "accessible" ? ", accessible seat" : ""}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: unavailable || holdingSeat || departurePassed, selected }}
                    disabled={unavailable || holdingSeat || departurePassed}
                    key={seat.seat_number}
                    onPress={() => void selectSeat(seat.seat_number)}
                    style={[
                      styles.seat,
                      unavailable && styles.seatTaken,
                      (accessibilitySettings.prioritySeating && seat.row_number === 1 || seat.category === "accessible") && !unavailable && styles.seatPriority,
                      selected && styles.seatSelected,
                      { width: seatMapColumnCount > 6 ? "10%" : "16%" },
                    ]}
                  ><Text style={[styles.seatText, unavailable && styles.seatTextTaken, selected && styles.seatTextSelected]}>{seat.seat_number}</Text></Pressable>;
                })}
              </View>;
            })}
          </View> : <Text style={styles.seatMapMessage}>A seat map is not available for this departure yet.</Text>}
        </View>
        {!!selectedSeats.length && (
          <Text style={styles.seatHoldText}>
            {holdingSeat
              ? "Holding your selected seat…"
              : seatHolds[selectedSeats[0]]
                ? `${Object.keys(seatHolds).length} seat${Object.keys(seatHolds).length === 1 ? " is" : "s are"} held until ${new Date(seatHolds[selectedSeats[0]].expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
                : `${selectedSeats.length} of ${passengers} seats selected.`}
          </Text>
        )}
        <Pressable
          disabled={departurePassed}
          onPress={pay}
          style={[styles.continueButton, departurePassed && styles.continueButtonDisabled]}
        >
          <Text style={styles.continueButtonText}>
            {selectedSeats.length === passengers
              ? `Continue with ${selectedSeats.length} seat${selectedSeats.length === 1 ? "" : "s"}`
              : `Select ${passengers - selectedSeats.length} more seat${passengers - selectedSeats.length === 1 ? "" : "s"}`}
          </Text>
        </Pressable>
      </View>
    );
  }

  function renderTrips() {
    if (!tickets.length)
      return <TripsEmptyState onPress={() => setTab("Home")} />;
    const upcomingTicket = tickets.find((ticket) => ticket.status !== "cancelled" && ticket.journeyStatus !== "arrived");
    const pastTickets = tickets.filter(
      (ticket) => ticket.reference !== upcomingTicket?.reference,
    );
    return (
      <View style={styles.screenPadding}>
        <Text style={styles.screenTitle}>My trips</Text>
        <Text style={styles.screenText}>
          Your next journey, travel pass, and saved receipts.
        </Text>
        <View style={styles.tripsRefreshRow}>
          {lastAccountSync ? <View style={styles.tripsSyncStatus}>
            <View style={[styles.tripsSyncDot, accountSyncError && styles.tripsSyncDotOffline]} />
            <Text style={styles.tripsSyncText}>{accountSyncError ? "Using your last saved journey updates" : `Live updates checked ${lastAccountSync.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}</Text>
          </View> : <Text style={styles.tripsSyncText}>Your travel passes are available on this phone.</Text>}
          {accessToken && isApiConfigured() ? <Pressable disabled={accountSyncing} onPress={() => void syncAccountData(accessToken)} style={[styles.tripsRefreshButton, accountSyncing && styles.tripsRefreshButtonDisabled]}>
            <MaterialCommunityIcons color={green} name="refresh" size={14} />
            <Text style={styles.tripsRefreshButtonText}>{accountSyncing ? "Updating" : "Refresh"}</Text>
          </Pressable> : null}
        </View>
        <View style={styles.tripViewTabs}>
          <Pressable
            onPress={() => setTripsView("upcoming")}
            style={[styles.tripViewTab, tripsView === "upcoming" && styles.tripViewTabActive]}
          >
            <Text style={[styles.tripViewTabText, tripsView === "upcoming" && styles.tripViewTabTextActive]}>
              Upcoming
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTripsView("history")}
            style={[styles.tripViewTab, tripsView === "history" && styles.tripViewTabActive]}
          >
            <Text style={[styles.tripViewTabText, tripsView === "history" && styles.tripViewTabTextActive]}>
              History ({pastTickets.length})
            </Text>
          </Pressable>
        </View>
        {tripsView === "upcoming" ? (
          upcomingTicket ? (
            <>
            <Text style={styles.tripsSectionLabel}>UPCOMING JOURNEY</Text>
            <UpcomingTripCard
              ticket={upcomingTicket}
              onOpenTicket={() => setDetailTicket(upcomingTicket)}
              onTrackBus={() => setTrackingTicket(upcomingTicket)}
              onChangeTrip={() => changeUpcomingTrip(upcomingTicket)}
              onCancelTrip={() => cancelUpcomingTrip(upcomingTicket)}
              onGetHelp={() => getHelpForTrip(upcomingTicket)}
              changeAllowed={ticketChangeWindow(upcomingTicket).allowed}
              changeWindowDetail={ticketChangeWindow(upcomingTicket).detail}
              reminderSet={tripReminders.includes(upcomingTicket.reference)}
              onSetReminder={() => toggleTripReminder(upcomingTicket)}
            />
            {upcomingTicket.journeyStatus === "cancelled" ? <View style={styles.cancelledJourneyActions}>
              <View style={styles.cancelledJourneyCopy}>
                <MaterialCommunityIcons color="#A63B32" name="alert-circle-outline" size={21} />
                <View style={styles.cancelledJourneyTextWrap}>
                  <Text style={styles.cancelledJourneyTitle}>This departure was cancelled</Text>
                  <Text style={styles.cancelledJourneyDetail}>Choose another bus or send a refund review request.</Text>
                </View>
              </View>
              <View style={styles.cancelledJourneyButtons}>
                <Pressable onPress={() => findAlternativeForCancelledTrip(upcomingTicket)} style={styles.findAlternativeButton}>
                  <Text style={styles.findAlternativeButtonText}>Find another bus</Text>
                </Pressable>
                <Pressable disabled={!upcomingTicket.bookingId || refundReviewRequests.includes(upcomingTicket.bookingId)} onPress={() => void requestCancelledJourneyRefund(upcomingTicket)} style={[styles.cancelledRefundButton, (!upcomingTicket.bookingId || refundReviewRequests.includes(upcomingTicket.bookingId)) && styles.cancelledRefundButtonDisabled]}>
                  <Text style={styles.cancelledRefundButtonText}>{upcomingTicket.bookingId && refundReviewRequests.includes(upcomingTicket.bookingId) ? "Review requested" : "Request refund"}</Text>
                </Pressable>
              </View>
            </View> : null}
            </>
          ) : (
            <View style={styles.tripHistoryEmpty}>
              <Text style={styles.tripHistoryEmptyTitle}>No upcoming journey</Text>
              <Text style={styles.tripHistoryEmptyText}>
                Choose a bus from Home whenever you are ready to travel.
              </Text>
            </View>
          )
        ) : pastTickets.length ? (
          <>
            <Text style={styles.tripsSectionLabel}>SAVED RECEIPTS</Text>
            {pastTickets.map((ticket) => (
              <ReceiptCard
                key={ticket.reference}
                ticket={ticket}
                onPress={() => setDetailTicket(ticket)}
                onRebook={() => rebookTicket(ticket)}
                onRate={ticket.journeyStatus === "arrived" && ticket.bookingId && !feedbackSubmittedBookings.includes(ticket.bookingId) ? () => setFeedbackTicket(ticket) : undefined}
              />
            ))}
          </>
        ) : (
          <View style={styles.tripHistoryEmpty}>
            <Text style={styles.tripHistoryEmptyTitle}>No past trips yet</Text>
            <Text style={styles.tripHistoryEmptyText}>
              Completed journeys and receipts will be saved here.
            </Text>
          </View>
        )}
      </View>
    );
  }

  async function submitSupportRequest() {
    if (!accessToken || !signedIn) {
      setSignInVisible(true);
      return;
    }
    if (supportMessage.trim().length < 8) {
      Alert.alert("More detail needed", "Please describe the issue in at least a few words.");
      return;
    }
    setSendingSupport(true);
    try {
      const request = await createSupportRequest(accessToken, supportCategory, supportMessage.trim());
      setSupportRequests((current) => [request, ...current]);
      setSupportMessage("");
      addNotification({ title: "Support request sent", message: "Our operations team will review your request.", tone: "success" });
      Alert.alert("Request sent", "Your support request has been sent to the SholGo operations team.");
    } catch (error) {
      Alert.alert("Support unavailable", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSendingSupport(false);
    }
  }

  function renderSupport() {
    const labels: Record<SupportRequest["category"], string> = {
      booking: "Booking",
      bus_delay: "Bus delay",
      lost_item: "Lost item",
      accessibility: "Accessibility",
      other: "Other",
    };
    return (
      <View style={styles.screenPadding}>
        <Text style={styles.screenTitle}>Help & support</Text>
        <Text style={styles.screenText}>Get journey help without leaving your travel plan.</Text>
        <LinearGradient
          colors={["#075D46", "#11835D"]}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={styles.supportHero}
        >
          <View style={styles.supportHeroIcon}>
            <MaterialCommunityIcons name="headset" color={green} size={25} />
          </View>
          <View style={styles.supportHeroCopy}>
            <Text style={styles.supportHeroTitle}>Travel support when you need it</Text>
            <Text style={styles.supportHeroText}>Report a journey issue and follow its status here.</Text>
          </View>
        </LinearGradient>
        <Text style={styles.supportQuickLabel}>QUICK HELP</Text>
        <View style={styles.supportQuickGrid}>
          {[
            ["ticket-confirmation-outline", "Booking", "booking"],
            ["bus-clock", "Bus delay", "bus_delay"],
            ["human-wheelchair", "Accessibility", "accessibility"],
          ].map(([icon, label, category]) => (
            <Pressable
              key={category}
              onPress={() => setSupportCategory(category as SupportRequest["category"])}
              style={[styles.supportQuickCard, supportCategory === category && styles.supportQuickCardActive]}
            >
              <MaterialCommunityIcons name={icon as never} color={supportCategory === category ? "white" : green} size={22} />
              <Text style={[styles.supportQuickCardText, supportCategory === category && styles.supportQuickCardTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.supportComposer}>
          <View style={styles.supportComposerHeader}>
            <View>
              <Text style={styles.profilePanelTitle}>Tell us what happened</Text>
              <Text style={styles.profilePanelHint}>Choose a topic, then describe your issue.</Text>
            </View>
            <MaterialCommunityIcons name="message-text-outline" color={green} size={22} />
          </View>
          <View style={styles.filterRow}>
            {(Object.keys(labels) as SupportRequest["category"][]).map((category) => (
              <Pressable key={category} onPress={() => setSupportCategory(category)} style={[styles.filterChip, supportCategory === category && styles.filterChipActive]}>
                <Text style={[styles.filterChipText, supportCategory === category && styles.filterChipTextActive]}>{labels[category]}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput multiline onChangeText={setSupportMessage} placeholder="Tell us what happened and how we can help" style={styles.profileDetailsInput} value={supportMessage} />
          <Pressable disabled={sendingSupport} onPress={() => void submitSupportRequest()} style={styles.profileDetailsSave}>
            <Text style={styles.profileDetailsSaveText}>{sendingSupport ? "Sending…" : "Send request"}</Text>
          </Pressable>
        </View>
        <Text style={styles.tripsSectionLabel}>YOUR REQUESTS</Text>
        {supportRequests.length ? supportRequests.map((request) => (
          <View key={request.id} style={styles.supportRequestCard}>
            <View style={styles.supportRequestTopline}>
              <Text style={styles.supportRequestCategory}>{labels[request.category]}</Text>
              <View style={[styles.supportRequestStatus, request.status === "resolved" && styles.supportRequestStatusResolved]}>
                <Text style={[styles.supportRequestStatusText, request.status === "resolved" && styles.supportRequestStatusTextResolved]}>{request.status.replace("_", " ")}</Text>
              </View>
            </View>
            <Text style={styles.supportRequestMessage}>{request.message}</Text>
            {request.operator_note ? <Text style={styles.supportRequestNote}>SholGo: {request.operator_note}</Text> : <Text style={styles.supportRequestNote}>We will update you here.</Text>}
          </View>
        )) : <Text style={styles.noTrips}>No support requests yet.</Text>}
      </View>
    );
  }

  function renderProfile() {
    const profileItems = [
      {
        detail: riderName || "Your phone number and rider details",
        icon: "account-edit-outline",
        label: "Personal details",
        onPress: openPersonalDetails,
        section: "Account",
      },
      {
        detail: tickets.length
          ? `${tickets.length} ticket${tickets.length === 1 ? "" : "s"} saved on this phone`
          : "Your upcoming and completed journeys",
        icon: "ticket-confirmation-outline",
        label: "My tickets",
        onPress: () => setProfilePanel("tickets"),
        section: "Account",
      },
      {
        detail: savedJourneys.length
          ? `${savedJourneys.length} route${savedJourneys.length === 1 ? "" : "s"} ready to book again`
          : "Save routes to book them faster",
        icon: "star-outline",
        label: "Saved routes",
        onPress: () => setProfilePanel("savedJourneys"),
        section: "Travel preferences",
      },
      {
        detail: accessibilitySettings.assistance || accessibilitySettings.prioritySeating || accessibilitySettings.stepFreeAccess
          ? "Travel assistance preferences saved"
          : "Priority seating and assistance",
        icon: "human-wheelchair",
        label: "Accessibility",
        onPress: () => setProfilePanel("accessibility"),
        section: "Travel preferences",
      },
      {
        detail: language === "en" ? "English" : "አማርኛ",
        icon: "translate",
        label: "Language",
        onPress: () => setProfilePanel("language"),
        section: "Travel preferences",
      },
      {
        detail: "Booking and departure alerts",
        icon: "bell-outline",
        label: "Notifications",
        onPress: () => setProfilePanel("notifications"),
        section: "Travel preferences",
      },
      {
        detail: emergencyContact
          ? `${emergencyContact.name} · ${emergencyContact.phone}`
          : "Add someone for long-distance travel",
        icon: "shield-account-outline",
        label: "Emergency contact",
        onPress: () => setProfilePanel("emergency"),
        section: "Safety & payments",
      },
      {
        detail: "Telebirr · Merchant setup pending",
        icon: "wallet-outline",
        label: "Payment methods",
        onPress: () => setProfilePanel("payment"),
        section: "Safety & payments",
      },
    ];
    return (
      <View style={styles.screenPadding}>
        <Text style={styles.profileHeading}>My profile</Text>
        <Text style={styles.profileIntro}>
          Manage your rider account and travel preferences.
        </Text>
        <LinearGradient
          colors={["#075D46", "#11835D", "#0BA16C"]}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={styles.profileCard}
        >
          <Pressable
            accessibilityLabel="Change profile photo"
            disabled={uploadingAvatar}
            onPress={() => void pickProfilePhoto()}
            style={styles.profileAvatar}
          >
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.profileAvatarImage} />
            ) : (
              <MaterialCommunityIcons name="account" color={green} size={34} />
            )}
            {uploadingAvatar ? <ActivityIndicator color={green} size="small" style={styles.profileAvatarLoader} /> : null}
          </Pressable>
          <View style={styles.profileCopy}>
            <Text style={styles.profileName}>
              {riderName || (signedIn ? "SholGo rider" : "Guest rider")}
            </Text>
            <Text style={styles.profilePhone}>
              {signedIn ? phone : "Sign in to save your journeys"}
            </Text>
          </View>
          {signedIn && (
            <View style={styles.verifiedPill}>
              <MaterialCommunityIcons name="check-decagram" color="#D5FFE2" size={15} />
              <Text style={styles.verifiedText}>Verified</Text>
            </View>
          )}
        </LinearGradient>

        <View style={styles.profileTravelStats}>
          <Pressable
            onPress={() => setProfilePanel("tickets")}
            style={styles.profileTravelStat}
          >
            <MaterialCommunityIcons name="ticket-confirmation-outline" color={green} size={20} />
            <Text style={styles.profileTravelStatValue}>{tickets.length}</Text>
            <Text style={styles.profileTravelStatLabel}>Tickets</Text>
          </Pressable>
          <View style={styles.profileTravelStatDivider} />
          <Pressable
            onPress={() => setProfilePanel("savedJourneys")}
            style={styles.profileTravelStat}
          >
            <MaterialCommunityIcons name="star-outline" color={gold} size={20} />
            <Text style={styles.profileTravelStatValue}>{savedJourneys.length}</Text>
            <Text style={styles.profileTravelStatLabel}>Saved</Text>
          </Pressable>
          <View style={styles.profileTravelStatDivider} />
          <Pressable onPress={() => setTab("Support")} style={styles.profileTravelStat}>
            <MaterialCommunityIcons name="headset" color="#2B79C2" size={20} />
            <Text style={styles.profileTravelStatValue}>{supportRequests.length}</Text>
            <Text style={styles.profileTravelStatLabel}>Support</Text>
          </Pressable>
        </View>

        <View style={styles.profileMenuHeading}>
          <Text style={styles.profileMenuHeadingTitle}>Your travel account</Text>
          <Text style={styles.profileMenuHeadingHint}>Manage every part of your journey in one place</Text>
        </View>

        <View style={styles.profileMenu}>
          {profileItems.map((item, index) => (
            <View key={item.label}>
            {(index === 0 || profileItems[index - 1].section !== item.section) && (
              <View style={styles.profileGroupHeader}>
                <Text style={styles.profileGroupTitle}>{item.section}</Text>
                {item.section === "Safety & payments" ? (
                  <MaterialCommunityIcons name="shield-check-outline" color={green} size={16} />
                ) : null}
              </View>
            )}
            <Pressable
              onPress={
                item.onPress ??
                (() =>
                  Alert.alert(
                    item.label,
                    "This profile setting will be added in the next step.",
                  ))
              }
              style={styles.profileMenuItem}
            >
              <View style={styles.profileMenuIcon}>
                <MaterialCommunityIcons
                  name={item.icon as never}
                  color={green}
                  size={22}
                />
              </View>
              <View style={styles.profileMenuCopy}>
                <Text style={styles.profileMenuTitle}>{item.label}</Text>
                <Text style={styles.profileMenuDetail}>{item.detail}</Text>
              </View>
              <MaterialCommunityIcons
                name="chevron-right"
                color="#91A39A"
                size={24}
              />
            </Pressable>
            {item.label === "Notifications" && profilePanel === "notifications" && (
              <View style={styles.profileInlinePanel}>
                {[
                  ["bookingUpdates", "Booking updates", "Confirmation and ticket changes"],
                  ["departureReminders", "Departure reminders", "Alerts before your bus leaves"],
                  ["seatHoldReminders", "Seat-hold reminders", "Warnings before a selected seat expires"],
                ].map(([setting, title, detail], index) => (
                  <View
                    key={setting}
                    style={[
                      styles.notificationSettingRow,
                      index === 2 && styles.notificationSettingLast,
                    ]}
                  >
                    <View style={styles.notificationSettingCopy}>
                      <Text style={styles.notificationSettingTitle}>{title}</Text>
                      <Text style={styles.notificationSettingDetail}>{detail}</Text>
                    </View>
                    <Switch
                      onValueChange={(value) =>
                        updateNotificationSetting(
                          setting as keyof NotificationSettings,
                          value,
                        )
                      }
                      thumbColor="white"
                      trackColor={{ false: "#C7D4CD", true: green }}
                      value={notificationSettings[setting as keyof NotificationSettings]}
                    />
                  </View>
                ))}
              </View>
            )}
            {item.label === "My tickets" && profilePanel === "tickets" && (
              <View style={styles.profileInlinePanel}>
                {tickets.length ? (
                  tickets.slice(0, 2).map((ticket) => (
                    <Pressable
                      key={ticket.reference}
                      onPress={() => setDetailTicket(ticket)}
                      style={styles.inlineTicket}
                    >
                      <View style={styles.inlineTicketIcon}>
                        <MaterialCommunityIcons name="ticket-confirmation-outline" color={green} size={22} />
                      </View>
                      <View style={styles.inlineTicketCopy}>
                        <Text numberOfLines={1} style={styles.inlineTicketRoute}>{ticket.route}</Text>
                        <Text style={styles.inlineTicketDetail}>
                          Seat {ticket.seat} · {ticket.departure}
                        </Text>
                      </View>
                      <MaterialCommunityIcons name="chevron-right" color="#7C9085" size={22} />
                    </Pressable>
                  ))
                ) : (
                  <View style={styles.inlineEmptyTicket}>
                    <MaterialCommunityIcons name="ticket-outline" color={green} size={22} />
                    <Text style={styles.inlineEmptyTicketText}>No tickets yet. Book a bus to see your receipt here.</Text>
                    <Pressable onPress={() => setTab("Home")} style={styles.inlineTicketAction}>
                      <Text style={styles.inlineTicketActionText}>Find a bus</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
            {item.label === "Saved routes" && profilePanel === "savedJourneys" && (
              <View style={styles.profileInlinePanel}>
                {savedJourneys.length ? (
                  savedJourneys.map((journey) => {
                    const route = typeof journey.journey.route === "string"
                      ? journey.journey.route
                      : "Saved journey";
                    const operator = typeof journey.journey.operator === "string"
                      ? journey.journey.operator
                      : "Live operator schedule";
                    const service = journey.journey.service === "long" ? "Long distance" : "City bus";
                    return (
                      <View key={journey.id} style={styles.inlineTicket}>
                        <View style={styles.inlineTicketIcon}>
                          <MaterialCommunityIcons name="star" color={gold} size={21} />
                        </View>
                        <View style={styles.inlineTicketCopy}>
                          <Text numberOfLines={1} style={styles.inlineTicketRoute}>{route}</Text>
                          <Text style={styles.inlineTicketDetail}>{service} · {operator}</Text>
                        </View>
                        <Pressable
                          accessibilityLabel={`Remove ${route}`}
                          onPress={() => void deleteSavedJourney(journey)}
                          style={styles.removeSavedJourneyButton}
                        >
                          <MaterialCommunityIcons name="close" color="#8B564E" size={17} />
                        </Pressable>
                        <Pressable onPress={() => bookSavedJourney(journey)} style={styles.inlineTicketAction}>
                          <Text style={styles.inlineTicketActionText}>Book</Text>
                        </Pressable>
                      </View>
                    );
                  })
                ) : (
                  <View style={styles.inlineEmptyTicket}>
                    <MaterialCommunityIcons name="star-outline" color={green} size={22} />
                    <Text style={styles.inlineEmptyTicketText}>Tap the star on any departure to save it for a faster booking next time.</Text>
                    <Pressable onPress={() => setTab("Home")} style={styles.inlineTicketAction}>
                      <Text style={styles.inlineTicketActionText}>Browse</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
            {item.label === "Accessibility" && profilePanel === "accessibility" && (
              <View style={styles.profileInlinePanel}>
                {[
                  ["stepFreeAccess", "Step-free access", "Prefer services with easier boarding"],
                  ["prioritySeating", "Priority seating", "Show suitable seats first when available"],
                  ["assistance", "Travel assistance", "Tell the operator you may need help"],
                ].map(([setting, title, detail], index) => (
                  <View key={setting} style={[styles.notificationSettingRow, index === 2 && styles.notificationSettingLast]}>
                    <View style={styles.notificationSettingCopy}>
                      <Text style={styles.notificationSettingTitle}>{title}</Text>
                      <Text style={styles.notificationSettingDetail}>{detail}</Text>
                    </View>
                    <Switch
                      onValueChange={(value) => updateAccessibilitySetting(setting as keyof AccessibilitySettings, value)}
                      thumbColor="white"
                      trackColor={{ false: "#C7D4CD", true: green }}
                      value={accessibilitySettings[setting as keyof AccessibilitySettings]}
                    />
                  </View>
                ))}
              </View>
            )}
            {item.label === "Language" && profilePanel === "language" && (
              <View style={styles.profileInlinePanel}>
                <Text style={styles.profilePanelTitle}>Choose your language</Text>
                <View style={styles.languageOptions}>
                  <Pressable
                    onPress={() => changeLanguage("en")}
                    style={[styles.languageOption, language === "en" && styles.languageOptionActive]}
                  >
                    <Text style={[styles.languageOptionText, language === "en" && styles.languageOptionTextActive]}>English</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => changeLanguage("am")}
                    style={[styles.languageOption, language === "am" && styles.languageOptionActive]}
                  >
                    <Text style={[styles.languageOptionText, language === "am" && styles.languageOptionTextActive]}>አማርኛ</Text>
                  </Pressable>
                </View>
              </View>
            )}
            {item.label === "Personal details" && profilePanel === "personal" && (
              <View style={styles.profileInlinePanel}>
                <Text style={styles.profilePanelTitle}>Personal details</Text>
                <Text style={styles.profilePanelHint}>
                  Your phone number stays verified through sign-in.
                </Text>
                <TextInput
                  onChangeText={setDraftRiderName}
                  placeholder="Your display name"
                  style={styles.profileDetailsInput}
                  value={draftRiderName}
                />
                <Pressable onPress={savePersonalDetails} style={styles.profileDetailsSave}>
                  <Text style={styles.profileDetailsSaveText}>Save details</Text>
                </Pressable>
              </View>
            )}
            {item.label === "Emergency contact" && profilePanel === "emergency" && (
              <View style={styles.profileInlinePanel}>
                {editingContact ? (
                  <View style={styles.emergencyEditor}>
                    <Text style={styles.emergencyEditorLabel}>Trusted contact name</Text>
                    <TextInput
                      onChangeText={setContactName}
                      placeholder="Full name"
                      style={styles.emergencyInput}
                      value={contactName}
                    />
                    <Text style={styles.emergencyEditorLabel}>Phone number</Text>
                    <TextInput
                      keyboardType="phone-pad"
                      onChangeText={setContactPhone}
                      placeholder="+251..."
                      style={styles.emergencyInput}
                      value={contactPhone}
                    />
                    <View style={styles.emergencyEditorActions}>
                      <Pressable onPress={() => setEditingContact(false)} style={styles.emergencyCancel}>
                        <Text style={styles.emergencyCancelText}>Cancel</Text>
                      </Pressable>
                      <Pressable onPress={saveEmergencyContact} style={styles.emergencySave}>
                        <Text style={styles.emergencySaveText}>Save contact</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : emergencyContact ? (
                  <Pressable onPress={openContactEditor} style={styles.emergencyContactCard}>
                    <View style={styles.emergencyContactIcon}>
                      <MaterialCommunityIcons name="account-heart-outline" color={green} size={24} />
                    </View>
                    <View style={styles.emergencyContactCopy}>
                      <Text style={styles.emergencyContactName}>{emergencyContact.name}</Text>
                      <Text style={styles.emergencyContactPhone}>{emergencyContact.phone}</Text>
                    </View>
                    <MaterialCommunityIcons name="pencil-outline" color="#7C9085" size={20} />
                  </Pressable>
                ) : (
                  <Pressable onPress={openContactEditor} style={styles.emergencyEmptyCard}>
                    <View style={styles.emergencyContactIcon}>
                      <MaterialCommunityIcons name="plus" color={green} size={25} />
                    </View>
                    <View style={styles.emergencyContactCopy}>
                      <Text style={styles.emergencyContactName}>Add an emergency contact</Text>
                      <Text style={styles.emergencyContactPhone}>Choose someone we can notify if needed.</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" color="#7C9085" size={23} />
                  </Pressable>
                )}
              </View>
            )}
            {item.label === "Payment methods" && profilePanel === "payment" && (
              <View style={styles.profileInlinePanel}>
                <Pressable
                  onPress={() =>
                    Alert.alert(
                      "Telebirr payment",
                      "Payment confirmation is available. Connect your Telebirr merchant account to collect live payments.",
                    )
                  }
                  style={styles.paymentMethodCard}
                >
                  <View style={styles.profileTelebirrMark}>
                    <Text style={styles.profileTelebirrMarkText}>tele</Text>
                  </View>
                  <View style={styles.paymentMethodCopy}>
                    <Text style={styles.paymentMethodTitle}>Telebirr</Text>
                    <Text style={styles.paymentMethodDetail}>
                      Demo checkout · Ready for merchant setup
                    </Text>
                  </View>
                  <View style={styles.paymentReadyPill}>
                    <MaterialCommunityIcons name="check-circle" color="#0A9257" size={14} />
                    <Text style={styles.paymentReadyText}>Ready</Text>
                  </View>
                </Pressable>
                <View style={styles.paymentHint}>
                  <MaterialCommunityIcons name="lock-outline" color="#71857B" size={15} />
                  <Text style={styles.paymentHintText}>
                    SholGo never stores your payment PIN.
                  </Text>
                </View>
              </View>
            )}
            </View>
          ))}
        </View>
        {false && profilePanel === "language" && (
          <View style={styles.profilePanelCard}>
            <Text style={styles.profilePanelTitle}>Choose your language</Text>
            <View style={styles.languageOptions}>
              <Pressable
                onPress={() => changeLanguage("en")}
                style={[
                  styles.languageOption,
                  language === "en" && styles.languageOptionActive,
                ]}
              >
                <Text style={[styles.languageOptionText, language === "en" && styles.languageOptionTextActive]}>English</Text>
              </Pressable>
              <Pressable
                onPress={() => changeLanguage("am")}
                style={[
                  styles.languageOption,
                  language === "am" && styles.languageOptionActive,
                ]}
              >
                <Text style={[styles.languageOptionText, language === "am" && styles.languageOptionTextActive]}>አማርኛ</Text>
              </Pressable>
            </View>
          </View>
        )}
        {false && profilePanel === "personal" && (
          <View style={styles.profilePanelCard}>
            <Text style={styles.profilePanelTitle}>Personal details</Text>
            <Text style={styles.profilePanelHint}>
              Your phone number stays verified through sign-in.
            </Text>
            <TextInput
              onChangeText={setDraftRiderName}
              placeholder="Your display name"
              style={styles.profileDetailsInput}
              value={draftRiderName}
            />
            <Pressable onPress={savePersonalDetails} style={styles.profileDetailsSave}>
              <Text style={styles.profileDetailsSaveText}>Save details</Text>
            </Pressable>
          </View>
        )}
        <View style={styles.savedPlacesSection}>
          <View style={styles.savedPlacesHeader}>
            <View>
              <Text style={styles.savedPlacesTitle}>Saved places</Text>
              <Text style={styles.savedPlacesSubtitle}>
                Tap a place to use it as your destination.
              </Text>
            </View>
            <MaterialCommunityIcons name="map-marker-star-outline" color={gold} size={24} />
          </View>
          <View style={styles.savedPlacesGrid}>
            {savedPlaces.map((place) => (
              <View key={place.label} style={styles.savedPlaceCard}>
                <Pressable
                  accessibilityLabel={`Use ${place.label} as destination`}
                  onPress={() => useSavedPlace(place)}
                  style={styles.savedPlaceMain}
                >
                  <View style={styles.savedPlaceIcon}>
                    <MaterialCommunityIcons
                      name={place.icon as never}
                      color={green}
                      size={23}
                    />
                  </View>
                  <Text style={styles.savedPlaceLabel}>{place.label}</Text>
                  <Text numberOfLines={1} style={styles.savedPlaceLocation}>
                    {place.location}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityLabel={`Edit ${place.label} location`}
                  hitSlop={8}
                  onPress={() => setEditingSavedPlace(place)}
                  style={styles.savedPlaceEditButton}
                >
                  <MaterialCommunityIcons name="pencil-outline" color={green} size={14} />
                </Pressable>
              </View>
            ))}
          </View>
        </View>
        {false && profilePanel === "payment" && (
        <View style={styles.paymentSection}>
          <View style={styles.paymentHeader}>
            <View>
              <Text style={styles.paymentTitle}>Payment methods</Text>
              <Text style={styles.paymentSubtitle}>
                Choose how you pay for your tickets.
              </Text>
            </View>
            <MaterialCommunityIcons name="wallet-outline" color={green} size={24} />
          </View>
          <Pressable
            onPress={() =>
              Alert.alert(
                "Telebirr payment",
                "Payment confirmation is available. Connect your Telebirr merchant account to collect live payments.",
              )
            }
            style={styles.paymentMethodCard}
          >
            <View style={styles.profileTelebirrMark}>
              <Text style={styles.profileTelebirrMarkText}>tele</Text>
            </View>
            <View style={styles.paymentMethodCopy}>
              <Text style={styles.paymentMethodTitle}>Telebirr</Text>
              <Text style={styles.paymentMethodDetail}>
                Demo checkout · Ready for merchant setup
              </Text>
            </View>
            <View style={styles.paymentReadyPill}>
              <MaterialCommunityIcons name="check-circle" color="#0A9257" size={14} />
              <Text style={styles.paymentReadyText}>Ready</Text>
            </View>
          </Pressable>
          <View style={styles.paymentHint}>
            <MaterialCommunityIcons name="lock-outline" color="#71857B" size={15} />
            <Text style={styles.paymentHintText}>
              SholGo never stores your payment PIN.
            </Text>
          </View>
        </View>
        )}
        {false && profilePanel === "emergency" && (
        <View style={styles.emergencySection}>
          <View style={styles.emergencyHeader}>
            <View>
              <Text style={styles.emergencyTitle}>Emergency contact</Text>
              <Text style={styles.emergencySubtitle}>
                Useful for long-distance travel.
              </Text>
            </View>
            <MaterialCommunityIcons name="shield-account-outline" color={green} size={25} />
          </View>
          {editingContact ? (
            <View style={styles.emergencyEditor}>
              <Text style={styles.emergencyEditorLabel}>Trusted contact name</Text>
              <TextInput
                onChangeText={setContactName}
                placeholder="Full name"
                style={styles.emergencyInput}
                value={contactName}
              />
              <Text style={styles.emergencyEditorLabel}>Phone number</Text>
              <TextInput
                keyboardType="phone-pad"
                onChangeText={setContactPhone}
                placeholder="+251..."
                style={styles.emergencyInput}
                value={contactPhone}
              />
              <View style={styles.emergencyEditorActions}>
                <Pressable onPress={() => setEditingContact(false)} style={styles.emergencyCancel}>
                  <Text style={styles.emergencyCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={saveEmergencyContact} style={styles.emergencySave}>
                  <Text style={styles.emergencySaveText}>Save contact</Text>
                </Pressable>
              </View>
            </View>
          ) : emergencyContact ? (
            <Pressable onPress={openContactEditor} style={styles.emergencyContactCard}>
              <View style={styles.emergencyContactIcon}>
                <MaterialCommunityIcons name="account-heart-outline" color={green} size={24} />
              </View>
              <View style={styles.emergencyContactCopy}>
                <Text style={styles.emergencyContactName}>{emergencyContact?.name}</Text>
                <Text style={styles.emergencyContactPhone}>{emergencyContact?.phone}</Text>
              </View>
              <MaterialCommunityIcons name="pencil-outline" color="#7C9085" size={20} />
            </Pressable>
          ) : (
            <Pressable onPress={openContactEditor} style={styles.emergencyEmptyCard}>
              <View style={styles.emergencyContactIcon}>
                <MaterialCommunityIcons name="plus" color={green} size={25} />
              </View>
              <View style={styles.emergencyContactCopy}>
                <Text style={styles.emergencyContactName}>Add an emergency contact</Text>
                <Text style={styles.emergencyContactPhone}>Choose someone we can notify if needed.</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" color="#7C9085" size={23} />
            </Pressable>
          )}
        </View>
        )}
        <View style={styles.connectionCard}>
          <View
            style={[
              styles.connectionDot,
              apiStatus === "connected"
                ? styles.connectionOnline
                : apiStatus === "checking"
                  ? styles.connectionChecking
                  : styles.connectionOffline,
            ]}
          />
          <View style={styles.connectionCopy}>
            <Text style={styles.connectionTitle}>
              {apiStatus === "connected"
                ? "FastAPI connected"
                : apiStatus === "checking"
                  ? "Checking connection"
                  : apiStatus === "offline"
                    ? "Using saved travel data"
                    : "Local service"}
            </Text>
            <Text style={styles.connectionText}>
              {apiStatus === "connected"
                ? "Available trips are synced from your API."
                : apiStatus === "offline"
                  ? "Your tickets remain available on this phone."
                  : "Add the API address later when you are ready."}
            </Text>
          </View>
          <Pressable
            accessibilityLabel="Refresh API connection"
            onPress={() => void refreshTrips()}
            style={styles.refreshButton}
          >
            <MaterialCommunityIcons name="refresh" color={green} size={19} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => (signedIn ? void signOut() : setSignInVisible(true))}
          style={styles.continueButton}
        >
          <Text style={styles.continueButtonText}>
            {signedIn ? "Sign out" : "Sign in"}
          </Text>
        </Pressable>
      </View>
    );
  }

  const content =
    tab === "Home" ? (
      renderHome()
    ) : tab === "Bookings" ? (
      renderBooking()
    ) : tab === "My Trips" ? (
      renderTrips()
    ) : tab === "Profile" ? (
      renderProfile()
    ) : tab === "Support" ? (
      renderSupport()
    ) : (
      <EmptyState
        title="Need help?"
        detail="For journey support, contact SholGo customer care before your departure."
        action="Back to Home"
        onPress={() => setTab("Home")}
      />
    );
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.full}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.page}>
          {content}
        </ScrollView>
        <BottomNavigation active={tab} onChange={setTab} />
      </View>
      <SignInModal
        visible={signInVisible}
        phone={phone}
        otp={otp}
        setPhone={setPhone}
        setOtp={setOtp}
        onClose={() => {
          setSignInVisible(false);
          setOtp("");
          setOtpRequested(false);
          setOtpStatusMessage(null);
        }}
        onSubmit={signIn}
        otpRequested={otpRequested}
        demoOtp={demoOtp}
        cooldownSeconds={otpCooldownSeconds}
        statusMessage={otpStatusMessage}
        submitting={otpSubmitting}
        language={language}
      />
      <NotificationCenter
        visible={notificationsVisible}
        notifications={notifications}
        onClose={() => setNotificationsVisible(false)}
        onClear={clearNotifications}
        onOpenJourney={openNotificationJourney}
      />
      <PaymentModal
        visible={paymentVisible}
        trip={selectedTrip}
        seat={selectedSeats.join(", ") || null}
        totalFare={selectedTrip ? bookingTotalFare(selectedTrip) : null}
        passengers={passengers}
        onClose={() => {
          if (!paymentSubmitting) setPaymentVisible(false);
        }}
        onConfirm={(method) => void confirmPayment(method)}
        isLiveCheckout={isApiConfigured()}
        submitting={paymentSubmitting}
        language={language}
      />
      <BookingConfirmedModal
        ticket={confirmedTicket}
        onClose={() => {
          setConfirmedTicket(null);
          setTab("My Trips");
        }}
        onViewPass={() => {
          setDetailTicket(confirmedTicket);
          setConfirmedTicket(null);
          setTab("My Trips");
        }}
      />
      <LocationModal
        visible={locationField !== null || editingSavedPlace !== null}
        label={
          editingSavedPlace
            ? `Set ${editingSavedPlace.label}`
            : locationField === "from"
            ? "Where are you leaving from?"
            : "Where are you going?"
        }
        detail={
          editingSavedPlace
            ? `Choose the stop you use most for ${editingSavedPlace.label.toLowerCase()}.`
            : undefined
        }
        locations={
          editingSavedPlace
            ? Array.from(new Set([...cityStops, ...longStops]))
            : locations
        }
        onClose={() => {
          setLocationField(null);
          setEditingSavedPlace(null);
        }}
        locating={locating}
        onSelect={editingSavedPlace ? updateSavedPlaceLocation : pickLocation}
        onUseNearby={
          locationField === "from" && !editingSavedPlace
            ? () => void useNearbyStop()
            : undefined
        }
      />
      <TicketModal
        ticket={detailTicket}
        onClose={() => setDetailTicket(null)}
      />
      <TripFeedbackModal
        ticket={feedbackTicket}
        submitting={submittingFeedback}
        onClose={() => !submittingFeedback && setFeedbackTicket(null)}
        onSubmit={(rating, comment) => void sendTripFeedback(rating, comment)}
      />
      <TripTrackingModal
        ticket={trackingTicket}
        tracking={liveTracking}
        loading={trackingLoading}
        error={trackingError}
        lastRefreshed={trackingLastRefreshed}
        onClose={() => setTrackingTicket(null)}
        onRefresh={() => void refreshTracking()}
      />
    </SafeAreaView>
  );
}

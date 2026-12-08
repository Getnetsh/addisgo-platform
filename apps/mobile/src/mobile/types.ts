export type Service = "city" | "long";
export type Tab = "Home" | "My Trips" | "Bookings" | "Support" | "Profile";
export type TimeFilter = "Today" | "Morning" | "Afternoon" | "Evening";

export type Trip = {
  id: string;
  routeId?: string;
  route: string;
  operator: string;
  fare: string;
  departure: string;
  departureAt?: string;
  duration: string;
  arrivalAt?: string;
  seats: number;
  from?: string;
  to?: string;
  service?: Service;
};

export type Ticket = Trip & {
  bookingId?: string;
  reference: string;
  seat: string;
  paidAt: string;
  status?: "active" | "cancelled";
  boardingStatus?: "not_checked_in" | "checked_in" | "boarded" | "no_show";
  checkedInAt?: string;
  boardedAt?: string;
  journeyStatus?: LiveTripTracking["journeyStatus"];
  etaMinutes?: number | null;
  liveLocationLabel?: string | null;
};

export type LiveTripTracking = {
  journeyStatus: "scheduled" | "boarding" | "on_route" | "delayed" | "arrived" | "cancelled";
  locationLabel: string | null;
  latitude: number | null;
  longitude: number | null;
  etaMinutes: number | null;
  progressPercent: number;
  updatedAt: string | null;
  boardingStatus: "not_checked_in" | "checked_in" | "boarded" | "no_show";
  checkedInAt: string | null;
  boardedAt: string | null;
};

export type NotificationTone = "success" | "info" | "warning";

export type AppNotification = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  tone: NotificationTone;
  read: boolean;
  bookingId?: string;
  tripId?: string;
};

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
  duration: string;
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
};

export type LiveTripTracking = {
  journeyStatus: "scheduled" | "boarding" | "on_route" | "delayed" | "arrived" | "cancelled";
  locationLabel: string | null;
  etaMinutes: number | null;
  progressPercent: number;
  updatedAt: string | null;
};

export type NotificationTone = "success" | "info" | "warning";

export type AppNotification = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  tone: NotificationTone;
  read: boolean;
};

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

export type PaymentIntentStatus =
  | "requires_payment_method"
  | "requires_confirmation"
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired";

export type OtpRequestResponse = {
  status?: string;
  message?: string;
  retry_after_seconds?: number;
  expires_in_seconds?: number;
};

export type PaymentIntent = {
  id: string;
  booking_group_id?: string;
  amount_etb?: number;
  currency?: string;
  provider?: string;
  status: PaymentIntentStatus;
  payment_status?: PaymentIntentStatus;
  checkout_url?: string | null;
  provider_reference?: string | null;
  failure_reason?: string | null;
  updated_at?: string;
  created_at?: string;
};

export type BookingGroupPassengerInput = {
  seat_number: string;
  passenger_name?: string;
  passenger_phone?: string;
  hold_token?: string;
};

export type BookingGroupItem = {
  id: string;
  booking_reference: string;
  seat_number: string;
  total_amount: number;
  status: "pending" | "confirmed" | "cancelled";
  payment_status?: PaymentIntentStatus;
  boarding_status?: "not_checked_in" | "checked_in" | "boarded" | "no_show";
};

export type BookingGroup = {
  id: string;
  trip_id: string;
  status: "pending" | "confirmed" | "cancelled" | "failed";
  payment_status: PaymentIntentStatus;
  payment_intent_id: string;
  payment_intent?: PaymentIntent;
  total_amount: number;
  currency?: string;
  bookings: BookingGroupItem[];
  created_at?: string;
};

export type SignedQrResponse = {
  booking_id: string;
  qr_token: string;
  expires_at?: string | null;
  issued_at?: string | null;
  status?: "confirmed" | "cancelled" | "pending";
  payment_status?: PaymentIntentStatus;
};

export type Ticket = Trip & {
  bookingId?: string;
  bookingGroupId?: string;
  paymentIntentId?: string;
  isDemo?: boolean;
  paymentVerified?: boolean;
  paymentStatus?: PaymentIntentStatus;
  bookingStatus?: "pending" | "confirmed" | "cancelled";
  qrToken?: string;
  qrExpiresAt?: string;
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
  isStale?: boolean;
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

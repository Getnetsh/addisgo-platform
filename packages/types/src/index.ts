export type ServiceType = "city" | "intercity";

export type Trip = {
  id: string;
  routeId?: string;
  service: ServiceType;
  label: string;
  operator: string;
  departure: string;
  arrival: string;
  departureIso?: string;
  arrivalIso?: string;
  duration: string;
  origin: string;
  destination: string;
  fare: number;
  seats: number;
  capacity?: number;
  tag: string;
  coach: string;
};

export type BookingStatus = "pending" | "confirmed" | "cancelled" | "completed";

export type PaymentStatus = "unverified" | "pending" | "succeeded" | "failed" | "refunded";

export type Booking = {
  id: string;
  reference: string;
  tripId: string;
  seatNumber: string | null;
  passengerName: string;
  passengerPhone: string;
  totalAmount: number;
  status: BookingStatus;
  paymentStatus?: PaymentStatus;
};

export type StaffRole = "operator" | "dispatcher" | "supervisor" | "finance" | "admin";

export type StaffMember = {
  id: string;
  user_id: string;
  role: StaffRole;
  operator_id?: string | null;
  full_name?: string | null;
  email?: string | null;
  is_active: boolean;
  created_at?: string;
};

export type PaymentIntent = {
  id: string;
  booking_group_id?: string;
  provider: "telebirr" | "chapa" | string;
  amount_etb: number;
  currency: "ETB" | string;
  status: Extract<PaymentStatus, "pending" | "succeeded" | "failed">;
  checkout_url?: string | null;
  provider_reference?: string | null;
  failure_reason?: string | null;
  expires_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type BookingGroupSeatRequest = {
  seat_number: string;
  passenger_name: string;
  passenger_phone: string;
  hold_token?: string;
};

export type BookingGroupRequest = {
  trip_id: string;
  seats: BookingGroupSeatRequest[];
  payment_provider?: "telebirr" | "chapa" | string;
};

export type BookingGroup = {
  id: string;
  group_reference: string;
  trip_id: string;
  total_amount: number;
  status: BookingStatus;
  payment_status: PaymentStatus;
  bookings: Array<{
    id: string;
    booking_reference: string;
    seat_number: string;
    passenger_name: string;
    passenger_phone: string;
    total_amount: number;
    status: BookingStatus;
    payment_status: PaymentStatus;
  }>;
  payment_intent: PaymentIntent;
  created_at?: string;
};

export type SignedQrPayload = {
  booking_id: string;
  booking_reference: string;
  qr_token: string;
  issued_at: string;
  expires_at: string;
  algorithm?: string;
};

export type OperatorAnalyticsSummary = {
  gross_merchandise_value_etb: number;
  refunded_etb: number;
  net_settled_etb: number;
  total_bookings: number;
  confirmed_bookings: number;
  cancelled_bookings: number;
  boarded_bookings?: number;
  refund_requests_pending?: number;
  period_start?: string | null;
  period_end?: string | null;
};

export type PaginatedTripsResponse<TTrip = Trip> = {
  items: TTrip[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  synced_at?: string;
};

export type OutboxProcessResult = {
  processed: number;
  succeeded: number;
  failed: number;
  dead_lettered?: number;
  processed_at?: string;
};

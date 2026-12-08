import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import QRCode from "react-native-qrcode-svg";
import Svg, { Circle, Path } from "react-native-svg";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { destinationImages } from "./data";
import { styles } from "./styles";
import { gold, green, ink } from "./theme";
import type { AppNotification, LiveTripTracking, Tab, Ticket, Trip } from "./types";

function estimatedArrival(departure: string, duration: string): string {
  const [hours, minutes] = departure.split(":").map(Number);
  const durationHours = Number(duration.match(/(\d+)h/)?.[1] ?? 0);
  const durationMinutes = Number(duration.match(/(\d+) min/)?.[1] ?? 0);
  const totalMinutes = hours * 60 + minutes + durationHours * 60 + durationMinutes;
  const arrivalHours = Math.floor((totalMinutes / 60) % 24)
    .toString()
    .padStart(2, "0");
  const arrivalMinutes = (totalMinutes % 60).toString().padStart(2, "0");
  return `${arrivalHours}:${arrivalMinutes}`;
}

function departureCountdown(departureAt?: string): { label: string; urgent: boolean } | null {
  if (!departureAt || Number.isNaN(Date.parse(departureAt))) return null;
  const minutes = Math.ceil((Date.parse(departureAt) - Date.now()) / 60_000);
  if (minutes <= 0) return { label: "Departure time has passed", urgent: true };
  if (minutes <= 20) return { label: `Boarding soon · ${minutes} min`, urgent: true };
  if (minutes < 60) return { label: `Departs in ${minutes} min`, urgent: false };
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    return { label: `Departs in ${hours}h ${minutes % 60}m`, urgent: false };
  }
  return {
    label: `Departs ${new Date(departureAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`,
    urgent: false,
  };
}

export function SwitchButton({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  icon?: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.switchChoice, active && styles.switchChoiceActive]}
    >
      {icon ? (
        <MaterialCommunityIcons
          name={icon as never}
          color={active ? "white" : green}
          size={17}
        />
      ) : null}
      <Text style={[styles.switchText, active && styles.switchTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}
export function SearchRow({
  icon,
  label,
  value,
  onPress,
}: {
  icon: string;
  label: string;
  value: string;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.searchRow}>
      <MaterialCommunityIcons
        name={icon as never}
        color={green}
        size={24}
        style={styles.rowIcon}
      />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
      <MaterialCommunityIcons name="chevron-down" color="#5D7067" size={24} />
    </Pressable>
  );
}
export function Destination({
  name,
}: {
  name: keyof typeof destinationImages;
}) {
  return (
    <View style={styles.destination}>
      <Image source={destinationImages[name]} style={styles.destinationImage} />
      <LinearGradient
        colors={["transparent", "rgba(0,40,30,0.84)"]}
        style={styles.destinationOverlay}
      />
      <Text style={styles.destinationName}>{name}</Text>
    </View>
  );
}
export function RoutePreview({
  from,
  to,
  isLongDistance,
}: {
  from: string;
  to: string;
  isLongDistance: boolean;
}) {
  return (
    <View style={styles.routePreview}>
      <View style={styles.routeMap}>
        <Svg width="100%" height="48" viewBox="0 0 160 48">
          <Path
            d="M12 33 C42 1, 94 51, 145 15"
            fill="none"
            stroke={green}
            strokeDasharray="5 6"
            strokeWidth="3"
          />
          <Circle cx="12" cy="33" fill={green} r="7" />
          <Circle cx="145" cy="15" fill={green} r="7" />
        </Svg>
        <View style={styles.routePlaces}>
          <Text style={styles.routePlace}>{from}</Text>
          <Text style={styles.routePlace}>{to}</Text>
        </View>
      </View>
      <View style={styles.routeDivider} />
      <View style={styles.routeCopy}>
        <Text style={styles.routePreviewLabel}>
          {isLongDistance ? "YOUR JOURNEY" : "YOUR ROUTE"}
        </Text>
        <Text style={styles.routePreviewText}>
          {from} → {to}
        </Text>
      </View>
      <View style={styles.routeBus}>
        <MaterialCommunityIcons name="arrow-right" color={green} size={24} />
      </View>
    </View>
  );
}
export function QuickAccess({
  onSchedules,
  onTrips,
  onSupport,
}: {
  onSchedules: () => void;
  onTrips: () => void;
  onSupport: () => void;
}) {
  return (
    <View style={styles.quickSection}>
      <View style={styles.quickHeader}>
        <Text style={styles.quickTitle}>★ Quick Access</Text>
        <Text style={styles.quickSeeAll}>See All →</Text>
      </View>
      <View style={styles.quickRow}>
        <QuickItem icon="bus-clock" label="Schedules" onPress={onSchedules} />
        <QuickItem
          icon="map-marker-path"
          label="Routes Map"
          onPress={onSchedules}
        />
        <QuickItem icon="star-outline" label="Favorites" onPress={onTrips} />
        <QuickItem icon="headset" label="Support" onPress={onSupport} />
      </View>
    </View>
  );
}
export function QuickItem({
  icon,
  label,
  onPress,
}: {
  icon: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.quickItem}>
      <MaterialCommunityIcons name={icon as never} color={green} size={28} />
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}
export function ProgressStep({
  label,
  active = false,
}: {
  label: string;
  active?: boolean;
}) {
  return (
    <View style={styles.progressStep}>
      <View style={[styles.progressDot, active && styles.progressDotActive]}>
        <Text
          style={[
            styles.progressDotText,
            active && styles.progressDotTextActive,
          ]}
        >
          {active ? "✓" : "•"}
        </Text>
      </View>
      <Text
        style={[styles.progressLabel, active && styles.progressLabelActive]}
      >
        {label}
      </Text>
    </View>
  );
}
export function ProgressLine() {
  return <View style={styles.progressLine} />;
}
export function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSquare, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}
export function TripCard({
  trip,
  onPress,
  saved = false,
  onToggleSaved,
  comparing = false,
  onToggleCompare,
}: {
  trip: Trip;
  onPress: () => void;
  saved?: boolean;
  onToggleSaved?: () => void;
  comparing?: boolean;
  onToggleCompare?: () => void;
}) {
  const limitedSeats = trip.seats <= 10;
  const arrival = estimatedArrival(trip.departure, trip.duration);
  return (
    <View style={styles.tripCard}>
      <View style={styles.tripMainRow}>
        <View style={styles.tripTimeColumn}>
          <Text style={styles.tripDepartureTime}>{trip.departure}</Text>
          <Text style={styles.tripDepartureLabel}>DEPARTS</Text>
        </View>
        <View style={styles.tripTimeline}>
          <View style={styles.tripTimelineDot} />
          <View style={styles.tripTimelineLine} />
          <View style={styles.tripTimelineDot} />
        </View>
        <View style={styles.tripInfo}>
          <Text numberOfLines={1} style={styles.route}>
            {trip.from ?? trip.route} → {trip.to ?? "Destination"}
          </Text>
          <Text numberOfLines={1} style={styles.operator}>
            {trip.route} · {trip.operator}
          </Text>
          <Text style={styles.tripMeta}>{trip.duration} · Arrives {arrival}</Text>
        </View>
        <View style={styles.tripFareGroup}>
          <Text style={styles.tripFareLabel}>ONE WAY</Text>
          <Text style={styles.fare}>{trip.fare}</Text>
        </View>
      </View>
      <View style={styles.tripCardFooter}>
        <View
          style={[
            styles.tripAvailabilityPill,
            limitedSeats && styles.tripAvailabilityPillLimited,
          ]}
        >
          <View
            style={[
              styles.tripAvailabilityDot,
              limitedSeats && styles.tripAvailabilityDotLimited,
            ]}
          />
          <Text
            style={[
              styles.tripAvailabilityText,
              limitedSeats && styles.tripAvailabilityTextLimited,
            ]}
          >
            {limitedSeats ? "Limited seats" : `${trip.seats} seats available`}
          </Text>
        </View>
        <View style={styles.tripFooterActions}>
          {onToggleSaved ? (
            <Pressable accessibilityLabel={saved ? "Remove saved journey" : "Save journey"} onPress={onToggleSaved} style={styles.saveJourneyButton}>
              <MaterialCommunityIcons name={saved ? "star" : "star-outline"} color={saved ? gold : green} size={20} />
            </Pressable>
          ) : null}
          {onToggleCompare ? (
            <Pressable onPress={onToggleCompare} style={styles.compareJourneyButton}>
              <MaterialCommunityIcons name={comparing ? "check-circle" : "compare-horizontal"} color={comparing ? gold : green} size={18} />
            </Pressable>
          ) : null}
          <Pressable onPress={onPress} style={styles.selectButton}>
            <Text style={styles.selectButtonText}>Choose seat</Text>
            <MaterialCommunityIcons name="arrow-right" color="white" size={14} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function ScheduleLoadingSkeleton() {
  return (
    <View style={styles.scheduleSkeletonList}>
      {["first", "second", "third"].map((key) => (
        <View key={key} style={styles.scheduleSkeletonCard}>
          <View style={styles.scheduleSkeletonIcon} />
          <View style={styles.scheduleSkeletonCopy}>
            <View style={styles.scheduleSkeletonRoute} />
            <View style={styles.scheduleSkeletonDetail} />
            <View style={styles.scheduleSkeletonMeta} />
          </View>
          <View style={styles.scheduleSkeletonFare} />
        </View>
      ))}
    </View>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  onPress,
}: {
  title: string;
  detail: string;
  action: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.screenTitle}>{title}</Text>
      <Text style={styles.screenText}>{detail}</Text>
      <Pressable onPress={onPress} style={styles.continueButton}>
        <Text style={styles.continueButtonText}>{action}</Text>
      </Pressable>
    </View>
  );
}
export function TripsEmptyState({ onPress }: { onPress: () => void }) {
  return (
    <View style={styles.tripsEmpty}>
      <View style={styles.emptyIllustration}>
        <View style={styles.emptyTicket}>
          <MaterialCommunityIcons
            name="ticket-confirmation-outline"
            color={green}
            size={48}
          />
        </View>
        <View style={styles.emptyBus}>
          <MaterialCommunityIcons name="bus" color="white" size={30} />
        </View>
      </View>
      <Text style={styles.emptyTitle}>Your trips will appear here</Text>
      <Text style={styles.emptyDetail}>
        Once you book a seat, your travel pass and QR ticket will be ready in
        one tap.
      </Text>
      <Pressable onPress={onPress} style={styles.emptyAction}>
        <MaterialCommunityIcons name="magnify" color="white" size={20} />
        <Text style={styles.emptyActionText}>Find a bus</Text>
      </Pressable>
      <Text style={styles.emptyHint}>Plan your next journey with SholGo</Text>
    </View>
  );
}
export function ReceiptCard({
  ticket,
  onPress,
  onRebook,
  onRate,
}: {
  ticket: Ticket;
  onPress: () => void;
  onRebook?: () => void;
  onRate?: () => void;
}) {
  const cancelled = ticket.status === "cancelled";
  const completed = ticket.journeyStatus === "arrived";
  return (
    <View style={styles.receipt}>
      <View style={styles.receiptMain}>
        <View style={[styles.receiptRail, cancelled && styles.receiptRailCancelled]}>
          <MaterialCommunityIcons
            name={cancelled ? "close-circle-outline" : "ticket-confirmation-outline"}
            color="white"
            size={24}
          />
          <Text style={styles.receiptRailLabel}>{cancelled ? "CANCELLED" : ticket.isDemo ? "DEMO" : completed ? "COMPLETED" : ticket.paymentVerified ? "TRIP" : "RECORD"}</Text>
          <Text style={styles.receiptRailDate}>{ticket.paidAt}</Text>
        </View>
        <View style={styles.receiptInfo}>
          <View style={styles.receiptTopline}>
            <Text style={styles.receiptLabel}>{ticket.isDemo ? "DEMO PREVIEW" : ticket.paymentVerified ? "SHOLGO RECEIPT" : "UNVERIFIED RECORD"}</Text>
            <View style={[styles.receiptStatusPill, cancelled && styles.receiptStatusPillCancelled]}>
              <View style={[styles.receiptStatusDot, cancelled && styles.receiptStatusDotCancelled]} />
              <Text style={[styles.receiptStatusText, cancelled && styles.receiptStatusTextCancelled]}>
              {cancelled ? "Cancelled" : ticket.isDemo ? "Preview" : completed ? "Completed" : ticket.paymentVerified ? "Paid" : "Unverified"}
              </Text>
            </View>
          </View>
          <Text numberOfLines={1} style={styles.receiptRoute}>{ticket.route}</Text>
          <Text numberOfLines={1} style={styles.receiptDetail}>
            {ticket.operator} · Seat {ticket.seat}
          </Text>
          <View style={styles.receiptMetaRow}>
            <MaterialCommunityIcons name="clock-outline" color="#6F857A" size={13} />
            <Text style={styles.receiptMetaText}>{ticket.departure}</Text>
            <View style={styles.receiptMetaDivider} />
            <Text style={styles.receiptMetaText}>{ticket.fare}</Text>
          </View>
          <Text numberOfLines={1} style={styles.receiptReference}>Ref · {ticket.reference}</Text>
        </View>
      </View>
      <View style={styles.receiptActions}>
        <Pressable onPress={onPress} style={styles.receiptTicketAction}>
          <MaterialCommunityIcons name={ticket.paymentVerified ? "qrcode-scan" : "information-outline"} color="white" size={18} />
          <Text style={styles.receiptTicketActionText}>{completed ? "Receipt" : ticket.paymentVerified ? "Ticket" : "Record"}</Text>
        </Pressable>
        {onRebook && !ticket.isDemo && (
          <Pressable onPress={onRebook} style={styles.receiptRebookAction}>
            <MaterialCommunityIcons name="repeat" color={green} size={18} />
            <Text style={styles.receiptRebookActionText}>Rebook</Text>
          </Pressable>
        )}
        {onRate && (
          <Pressable onPress={onRate} style={styles.receiptRateAction}>
            <MaterialCommunityIcons name="star-outline" color={gold} size={18} />
            <Text style={styles.receiptRateActionText}>Rate trip</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function UpcomingTripCard({
  ticket,
  onOpenTicket,
  onTrackBus,
  onChangeTrip,
  onCancelTrip,
  onGetHelp,
  changeAllowed,
  changeWindowDetail,
  reminderSet,
  onSetReminder,
}: {
  ticket: Ticket;
  onOpenTicket: () => void;
  onTrackBus: () => void;
  onChangeTrip: () => void;
  onCancelTrip: () => void;
  onGetHelp: () => void;
  changeAllowed: boolean;
  changeWindowDetail: string;
  reminderSet: boolean;
  onSetReminder: () => void;
}) {
  const countdown = departureCountdown(ticket.departureAt);
  const boarding = ticket.boardingStatus ?? "not_checked_in";
  const boardingCopy = ticket.isDemo || !ticket.paymentVerified
    ? { icon: "information-outline", label: ticket.isDemo ? "DEMO ONLY" : "UNVERIFIED" }
    : boarding === "boarded"
    ? { icon: "bus-check", label: "ON BOARD" }
    : boarding === "checked_in"
      ? { icon: "check-decagram", label: "CHECKED IN" }
      : boarding === "no_show"
        ? { icon: "clock-alert-outline", label: "MISSED BOARDING" }
        : { icon: "qrcode-scan", label: "TICKET READY" };
  const boardingTime = boarding === "boarded" ? ticket.boardedAt : boarding === "checked_in" ? ticket.checkedInAt : undefined;
  return (
    <View style={styles.upcomingTripCard}>
      <View style={styles.upcomingTripTopline}>
        <View style={styles.upcomingLiveBadge}>
          <View style={styles.upcomingLiveDot} />
          <MaterialCommunityIcons color="#14743C" name={boardingCopy.icon as never} size={13} />
          <Text style={styles.upcomingLiveText}>{boardingCopy.label}</Text>
        </View>
        <MaterialCommunityIcons name="bus-clock" color={green} size={23} />
      </View>
      <Text style={styles.upcomingTripRoute}>{ticket.route}</Text>
      <Text style={styles.upcomingTripOperator}>{ticket.operator}</Text>
      {boardingTime ? <View style={styles.boardingTimeRow}>
        <MaterialCommunityIcons color={green} name="clock-check-outline" size={15} />
        <Text style={styles.boardingTimeText}>{boarding === "boarded" ? "Boarded" : "Checked in"} at {new Date(boardingTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
      </View> : null}
      {countdown ? <View style={[styles.upcomingCountdown, countdown.urgent && styles.upcomingCountdownUrgent]}>
        <MaterialCommunityIcons color={countdown.urgent ? "#A85B00" : green} name={countdown.urgent ? "clock-alert-outline" : "clock-fast"} size={15} />
        <Text style={[styles.upcomingCountdownText, countdown.urgent && styles.upcomingCountdownTextUrgent]}>{countdown.label}</Text>
      </View> : null}
      {ticket.journeyStatus === "delayed" ? <View style={styles.tripDelayNotice}>
        <MaterialCommunityIcons color="#A85B00" name="clock-alert-outline" size={18} />
        <View style={styles.tripDelayCopy}>
          <Text style={styles.tripDelayTitle}>Journey delayed</Text>
          <Text style={styles.tripDelayText}>{ticket.etaMinutes === null || ticket.etaMinutes === undefined ? "The operator will publish a new ETA shortly." : `Latest ETA: about ${ticket.etaMinutes} min${ticket.liveLocationLabel ? ` · bus near ${ticket.liveLocationLabel}` : ""}.`}</Text>
          <Pressable onPress={onGetHelp} style={styles.tripDelayHelpButton}>
            <Text style={styles.tripDelayHelpText}>Get help with this delay</Text>
            <MaterialCommunityIcons color="#8E5600" name="arrow-right" size={14} />
          </Pressable>
        </View>
      </View> : null}
      {ticket.journeyStatus === "boarding" ? <View style={styles.tripBoardingNotice}>
        <View style={styles.tripBoardingIcon}>
          <MaterialCommunityIcons color="white" name="bus-marker" size={20} />
        </View>
        <View style={styles.tripBoardingCopy}>
          <Text style={styles.tripBoardingTitle}>Boarding is now open</Text>
          <Text style={styles.tripBoardingText}>{ticket.liveLocationLabel ? `Meet the bus near ${ticket.liveLocationLabel} and keep your QR pass ready.` : "Please go to the departure point and keep your QR pass ready."}</Text>
        </View>
      </View> : null}
      <View style={styles.upcomingTripDetails}>
        <View>
          <Text style={styles.upcomingTripKey}>DEPARTURE</Text>
          <Text style={styles.upcomingTripValue}>{ticket.departure}</Text>
        </View>
        <View style={styles.upcomingDetailDivider} />
        <View>
          <Text style={styles.upcomingTripKey}>YOUR SEAT</Text>
          <Text style={styles.upcomingTripValue}>{ticket.seat}</Text>
        </View>
        <View style={styles.upcomingDetailDivider} />
        <View>
          <Text style={styles.upcomingTripKey}>REFERENCE</Text>
          <Text numberOfLines={1} style={styles.upcomingTripValue}>
            {ticket.reference}
          </Text>
        </View>
      </View>
      <View style={styles.upcomingTripActions}>
        {ticket.isDemo || !ticket.paymentVerified ? (
          <View style={styles.trackBusAction}>
            <MaterialCommunityIcons name="information-outline" color="white" size={19} />
            <Text style={styles.upcomingTripActionText}>{ticket.isDemo ? "Preview only" : "Record only"}</Text>
          </View>
        ) : (
          <Pressable onPress={onTrackBus} style={styles.trackBusAction}>
            <MaterialCommunityIcons name="crosshairs-gps" color="white" size={19} />
            <Text style={styles.upcomingTripActionText}>Track bus</Text>
          </Pressable>
        )}
        <Pressable onPress={onOpenTicket} style={styles.openTicketAction}>
          <MaterialCommunityIcons name={ticket.isDemo || !ticket.paymentVerified ? "information-outline" : "qrcode-scan"} color={green} size={19} />
          <Text style={styles.openTicketActionText}>{ticket.isDemo ? "Preview" : ticket.paymentVerified ? "Ticket" : "Record"}</Text>
        </Pressable>
      </View>
      {ticket.isDemo || !ticket.paymentVerified ? null : <View style={styles.upcomingTripSecondaryActions}>
        <Pressable onPress={onSetReminder} style={styles.reminderTripAction}>
          <MaterialCommunityIcons
            name={reminderSet ? "bell-check" : "bell-outline"}
            color={gold}
            size={17}
          />
          <Text style={styles.reminderTripActionText}>
            {reminderSet ? "Reminder set" : "Remind me"}
          </Text>
        </Pressable>
        <Pressable disabled={!changeAllowed} onPress={onChangeTrip} style={[styles.changeTripAction, !changeAllowed && styles.tripActionDisabled]}>
          <MaterialCommunityIcons name="calendar-edit" color={green} size={17} />
          <Text style={styles.changeTripActionText}>Change trip</Text>
        </Pressable>
        <Pressable disabled={!changeAllowed} onPress={onCancelTrip} style={[styles.cancelTripAction, !changeAllowed && styles.tripActionDisabled]}>
          <MaterialCommunityIcons name="close-circle-outline" color="#B44A3D" size={17} />
          <Text style={styles.cancelTripActionText}>Cancel trip</Text>
        </Pressable>
      </View>}
      <Text style={[styles.tripChangePolicy, !changeAllowed && styles.tripChangePolicyLocked]}>
        {changeWindowDetail}
      </Text>
    </View>
  );
}

export function TripTrackingModal({
  ticket,
  tracking,
  loading,
  error,
  lastRefreshed,
  onClose,
  onRefresh,
}: {
  ticket: Ticket | null;
  tracking: LiveTripTracking | null;
  loading: boolean;
  error: string | null;
  lastRefreshed: Date | null;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [from, to] = ticket?.route.includes("→")
    ? ticket.route.split("→").map((place) => place.trim())
    : ["Megenagna", "Mexico Square"];
  const statusLabel = tracking
    ? tracking.journeyStatus.replace("_", " ")
    : "scheduled";
  const etaLabel = tracking?.etaMinutes === null || tracking?.etaMinutes === undefined
    ? "—"
    : `${tracking.etaMinutes} min`;
  const estimatedArrivalLabel = tracking?.etaMinutes === null || tracking?.etaMinutes === undefined
    ? null
    : new Date(Date.now() + tracking.etaMinutes * 60_000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  const hasLiveCoordinates = tracking?.latitude !== null && tracking?.latitude !== undefined
    && tracking?.longitude !== null && tracking?.longitude !== undefined;
  const tripEnded = tracking?.journeyStatus === "arrived" || tracking?.journeyStatus === "cancelled";
  const gpsAgeMs = tracking?.updatedAt
    ? Date.now() - new Date(tracking.updatedAt).getTime()
    : Number.POSITIVE_INFINITY;
  const liveLocationIsStale =
    Boolean(tracking?.isStale) ||
    tripEnded ||
    !Number.isFinite(gpsAgeMs) ||
    gpsAgeMs > 120_000;
  const riderBoardingStatus = tracking?.boardingStatus ?? ticket?.boardingStatus ?? "not_checked_in";
  const riderBoardingCopy = riderBoardingStatus === "boarded"
    ? { icon: "bus-check", label: "You are on board", tone: "success" }
    : riderBoardingStatus === "checked_in"
      ? { icon: "check-decagram", label: "You are checked in", tone: "success" }
      : riderBoardingStatus === "no_show"
        ? { icon: "clock-alert-outline", label: "Boarding was missed", tone: "warning" }
        : { icon: "qrcode-scan", label: ticket?.paymentVerified ? "QR ticket ready for boarding" : "Boarding pass unavailable", tone: "neutral" };

  return (
    <Modal
      transparent
      animationType="slide"
      visible={ticket !== null}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.tripTrackingModal}>
          <View style={styles.trackingHandle} />
          <View style={styles.trackingModalHeader}>
            <View>
              <Text style={styles.receiptLabel}>
                {liveLocationIsStale ? "TRIP TRACKING · STALE" : "LIVE JOURNEY"}
              </Text>
              <Text style={styles.trackingModalTitle}>Track your bus</Text>
            </View>
            <View style={styles.trackingHeaderActions}>
              <Pressable disabled={loading} onPress={onRefresh} style={[styles.trackingRefreshButton, loading && styles.trackingRefreshButtonDisabled]}>
                <MaterialCommunityIcons name="refresh" color={green} size={19} />
              </Pressable>
              <Pressable onPress={onClose} style={styles.trackingCloseButton}>
                <MaterialCommunityIcons name="close" color={ink} size={22} />
              </Pressable>
            </View>
          </View>
          <View style={styles.trackingStatusCard}>
            <View style={styles.trackingBusIcon}>
              <MaterialCommunityIcons name="bus" color="white" size={28} />
            </View>
            <View style={styles.trackingStatusCopy}>
              <Text style={styles.trackingStatusTitle}>
                {statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1)}
              </Text>
              <Text style={styles.trackingStatusText}>
                {loading
                  ? "Refreshing live journey details…"
                  : error
                    ? error
                    : tracking?.locationLabel
                      ? liveLocationIsStale
                        ? `Last known location near ${tracking.locationLabel} (stale).`
                        : `Bus currently near ${tracking.locationLabel}.`
                      : hasLiveCoordinates
                        ? liveLocationIsStale
                          ? tripEnded
                            ? "Trip has ended; last recorded GPS position is shown."
                            : "Last known GPS position is stale (over 2 min old)."
                          : "Live GPS position received from your operator."
                        : "Live location will appear when the operator starts the journey."}
              </Text>
            </View>
            <View style={styles.trackingEta}>
              <Text style={styles.trackingEtaValue}>{etaLabel}</Text>
              <Text style={styles.trackingEtaLabel}>ETA</Text>
              {estimatedArrivalLabel ? <Text style={styles.trackingArrivalTime}>~{estimatedArrivalLabel}</Text> : null}
            </View>
          </View>
          <View style={[styles.trackingBoardingState, riderBoardingCopy.tone === "success" && styles.trackingBoardingStateSuccess, riderBoardingCopy.tone === "warning" && styles.trackingBoardingStateWarning]}>
            <MaterialCommunityIcons color={riderBoardingCopy.tone === "warning" ? "#A85B00" : green} name={riderBoardingCopy.icon as never} size={16} />
            <Text style={[styles.trackingBoardingText, riderBoardingCopy.tone === "warning" && styles.trackingBoardingTextWarning]}>{riderBoardingCopy.label}</Text>
          </View>
          {hasLiveCoordinates ? (
            <View style={[styles.trackingGpsBadge, liveLocationIsStale && styles.trackingGpsBadgeStale]}>
              <MaterialCommunityIcons
                color={liveLocationIsStale ? "#8C5A00" : green}
                name={liveLocationIsStale ? "clock-alert-outline" : "crosshairs-gps"}
                size={15}
              />
              <Text style={[styles.trackingGpsText, liveLocationIsStale && styles.trackingGpsTextStale]}>
                {tripEnded
                  ? "Stale GPS · trip ended"
                  : liveLocationIsStale
                    ? "Stale GPS · last update over 2 min ago"
                    : "Live GPS shared by operator"}
              </Text>
            </View>
          ) : null}
          <View style={styles.liveMapCard}>
            <Text style={styles.liveMapLabel}>{liveLocationIsStale ? "LAST KNOWN ROUTE" : "LIVE ROUTE"}</Text>
            <Svg width="100%" height="112" viewBox="0 0 320 112">
              <Path
                d="M26 81 C72 23, 136 107, 190 49 S267 42, 296 28"
                fill="none"
                stroke="#0B7A45"
                strokeDasharray="7 6"
                strokeWidth="5"
              />
              <Circle cx="26" cy="81" fill="#0B7A45" r="10" />
              <Circle cx="190" cy="49" fill="#F5B700" r="12" />
              <Circle cx="296" cy="28" fill="#1565C0" r="10" />
            </Svg>
            <View style={styles.liveMapLabels}>
              <Text numberOfLines={1} style={styles.liveMapPlace}>
                {from}
              </Text>
              <Text style={styles.liveMapOnRoute}>{liveLocationIsStale ? "Last known" : "Bus now"}</Text>
              <Text numberOfLines={1} style={styles.liveMapPlace}>
                {to}
              </Text>
            </View>
            <View>
              <View style={styles.trackingProgress}>
                <View
                  style={[
                    styles.trackingProgressFill,
                    {
                    width: `${Math.max(0, Math.min(100, tracking?.progressPercent ?? 0))}%`,
                    },
                  ]}
                />
              </View>
              <Text style={[styles.trackingStatusText, styles.trackingProgressText]}>
                {tracking ? `${tracking.progressPercent}% of the route completed` : "Waiting for live route updates"}
              </Text>
              {tracking?.updatedAt ? <Text style={styles.trackingUpdatedText}>Last updated {new Date(tracking.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{liveLocationIsStale ? " · waiting for a fresh operator update" : ""}</Text> : null}
              {lastRefreshed ? <Text style={styles.trackingRefreshText}>Checked {lastRefreshed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · refreshes every 30 sec</Text> : null}
            </View>
          </View>
          <View style={styles.trackingInfoRow}>
            <View>
              <Text style={styles.trackingInfoKey}>DEPARTURE</Text>
              <Text style={styles.trackingInfoValue}>{ticket?.departure}</Text>
            </View>
            <View>
              <Text style={styles.trackingInfoKey}>YOUR SEAT</Text>
              <Text style={styles.trackingInfoValue}>{ticket?.seat}</Text>
            </View>
            <View>
              <Text style={styles.trackingInfoKey}>OPERATOR</Text>
              <Text numberOfLines={1} style={styles.trackingInfoValue}>
                {ticket?.operator}
              </Text>
            </View>
          </View>
          <Pressable onPress={onClose} style={styles.continueButton}>
            <Text style={styles.continueButtonText}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
export function BottomNavigation({
  active,
  onChange,
}: {
  active: Tab;
  onChange: (tab: Tab) => void;
}) {
  const items: [string, Tab][] = [
    ["home-variant-outline", "Home"],
    ["map-marker-path", "My Trips"],
    ["headset", "Support"],
    ["account-circle-outline", "Profile"],
  ];
  return (
    <View style={styles.navigation}>
      {items.map(([icon, tab]) => (
        <Pressable
          key={tab}
          onPress={() => onChange(tab)}
          style={styles.navItem}
        >
          <MaterialCommunityIcons
            name={icon as never}
            color={active === tab ? green : "#677C71"}
            size={26}
          />
          <Text style={[styles.navLabel, active === tab && styles.navActive]}>
            {tab}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function NotificationCenter({
  visible,
  notifications,
  onClose,
  onClear,
  onOpenJourney,
}: {
  visible: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onClear: () => void;
  onOpenJourney: (notification: AppNotification) => void;
}) {
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.notificationBackdrop}>
        <View style={styles.notificationCard}>
          <View style={styles.notificationHeader}>
            <View>
              <Text style={styles.notificationTitle}>Notifications</Text>
              <Text style={styles.notificationSubtitle}>
                Booking and seat updates are saved on this phone.
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close notifications"
              onPress={onClose}
              style={styles.notificationClose}
            >
              <MaterialCommunityIcons name="close" color={ink} size={21} />
            </Pressable>
          </View>
          {notifications.length ? (
            <>
              <ScrollView
                style={styles.notificationScroll}
                contentContainerStyle={styles.notificationList}
                showsVerticalScrollIndicator={false}
              >
                {notifications.map((notification) => (
                  <Pressable
                    key={notification.id}
                    disabled={!notification.bookingId && !notification.tripId}
                    onPress={() => onOpenJourney(notification)}
                    style={[
                      styles.notificationItem,
                      !notification.read && styles.notificationItemUnread,
                    ]}
                  >
                    <View
                      style={[
                        styles.notificationIcon,
                        notification.tone === "success" &&
                          styles.notificationIconSuccess,
                        notification.tone === "warning" &&
                          styles.notificationIconWarning,
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={
                          notification.tone === "success"
                            ? "check-circle-outline"
                            : notification.tone === "warning"
                              ? "clock-alert-outline"
                              : "seat-outline"
                        }
                        color={
                          notification.tone === "warning" ? "#9A6500" : green
                        }
                        size={22}
                      />
                    </View>
                    <View style={styles.notificationCopy}>
                      <Text style={styles.notificationItemTitle}>
                        {notification.title}
                      </Text>
                      <Text style={styles.notificationItemMessage}>
                        {notification.message}
                      </Text>
                      <Text style={styles.notificationItemTime}>
                        {formatNotificationTime(notification.createdAt)}
                      </Text>
                      {(notification.bookingId || notification.tripId) ? <Text style={styles.notificationJourneyAction}>Open journey →</Text> : null}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable onPress={onClear} style={styles.notificationClear}>
                <Text style={styles.notificationClearText}>Clear all</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.notificationEmpty}>
              <MaterialCommunityIcons
                name="bell-check-outline"
                color={green}
                size={34}
              />
              <Text style={styles.notificationEmptyTitle}>All caught up</Text>
              <Text style={styles.notificationEmptyText}>
                Your next booking or seat update will appear here.
              </Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

function formatNotificationTime(createdAt: string) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return "Just now";

  return `${date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} · ${date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export function SignInModal({
  visible,
  phone,
  otp,
  setPhone,
  setOtp,
  onClose,
  onSubmit,
  otpRequested,
  demoOtp,
  cooldownSeconds = 0,
  statusMessage,
  submitting = false,
  language = "en",
}: {
  visible: boolean;
  phone: string;
  otp: string;
  setPhone: (phone: string) => void;
  setOtp: (otp: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  otpRequested: boolean;
  demoOtp: boolean;
  cooldownSeconds?: number;
  statusMessage?: string | null;
  submitting?: boolean;
  language?: "en" | "am";
}) {
  const am = language === "am";
  const isDevDemo = __DEV__ && demoOtp;
  const isDisabled = submitting || cooldownSeconds > 0;
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{am ? "ወደ SholGo ይግቡ" : "Sign in to SholGo"}</Text>
          <Text style={styles.modalDetail}>
            {otpRequested && isDevDemo
              ? "For this local preview, enter 1234. No SMS will be sent."
              : am
                ? "ለመቀጠል የሞባይል ቁጥርዎን እና የማረጋገጫ ኮድዎን ያስገቡ።"
                : "Enter your mobile number and verification code to continue."}
          </Text>
          {cooldownSeconds > 0 || statusMessage ? (
            <View style={styles.rateLimitNotice}>
              <Text style={styles.rateLimitNoticeText}>
                {cooldownSeconds > 0
                  ? am
                    ? `በጣም ብዙ ሙከራዎች። እባክዎ ከ${cooldownSeconds} ሰከንድ በኋላ እንደገና ይሞክሩ።`
                    : `Too many attempts. Please wait ${cooldownSeconds}s before trying again.`
                  : statusMessage}
              </Text>
            </View>
          ) : null}
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            style={styles.phoneInput}
            placeholder="+251913655539"
          />
          {otpRequested ? (
            <TextInput
              value={otp}
              onChangeText={setOtp}
              keyboardType="number-pad"
              maxLength={isDevDemo ? 4 : 6}
              secureTextEntry
              style={styles.phoneInput}
              placeholder={am ? "የማረጋገጫ ኮድ" : "Verification code"}
            />
          ) : null}
          <Pressable
            disabled={isDisabled}
            onPress={onSubmit}
            style={[styles.continueButton, isDisabled && styles.continueButtonDisabled]}
          >
            <Text style={styles.continueButtonText}>
              {cooldownSeconds > 0
                ? am
                  ? `ከ${cooldownSeconds}ሰ በኋላ ይሞክሩ`
                  : `Try again in ${cooldownSeconds}s`
                : submitting
                  ? am
                    ? "በማረጋገጥ ላይ..."
                    : "Please wait..."
                  : otpRequested
                    ? am
                      ? "አረጋግጥና ግባ"
                      : "Verify and sign in"
                    : am
                      ? "የማረጋገጫ ኮድ ላክ"
                      : "Send verification code"}
            </Text>
          </Pressable>
          <Pressable onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancelText}>{am ? "ሰርዝ" : "Cancel"}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
type EthiopianPaymentMethod = {
  accent: string;
  code: string;
  domain: string;
  name: string;
  type: string;
};

const ethiopianPaymentMethods: EthiopianPaymentMethod[] = [
  { accent: "#1F74D1", code: "T", domain: "telebirr.et", name: "Telebirr", type: "Mobile wallet" },
  { accent: "#197A51", code: "CBE", domain: "combanketh.et", name: "CBE Birr", type: "Commercial Bank of Ethiopia" },
  { accent: "#E87329", code: "A", domain: "awashbank.com", name: "Awash Bank", type: "Mobile or internet banking" },
  { accent: "#173E7A", code: "D", domain: "dashenbanksc.com", name: "Dashen Bank", type: "Mobile or internet banking" },
  { accent: "#6A3D93", code: "BOA", domain: "bankofabyssinia.com", name: "Bank of Abyssinia", type: "Mobile or internet banking" },
  { accent: "#00865A", code: "COOP", domain: "coopbankoromia.com.et", name: "Coopbank", type: "Mobile or internet banking" },
  { accent: "#0A9257", code: "AB", domain: "abaybank.com.et", name: "Abay Bank", type: "Bank transfer" },
  { accent: "#123B6D", code: "AIB", domain: "addisintbanksc.com", name: "Addis International Bank", type: "Bank transfer" },
  { accent: "#A64221", code: "AH", domain: "ahadubank.com", name: "Ahadu Bank", type: "Bank transfer" },
  { accent: "#295D40", code: "AM", domain: "amharabank.com.et", name: "Amhara Bank", type: "Bank transfer" },
  { accent: "#167755", code: "BOO", domain: "coopbankoromia.com.et", name: "Bank of Oromiyaa", type: "Bank transfer" },
  { accent: "#B04A1A", code: "BE", domain: "berhanbanksc.com", name: "Berhan Bank", type: "Bank transfer" },
  { accent: "#8B302F", code: "BU", domain: "bunnabanksc.com", name: "Bunna Bank", type: "Bank transfer" },
  { accent: "#035E87", code: "DG", domain: "debubglobalbank.com", name: "Debub Global Bank", type: "Bank transfer" },
  { accent: "#394D63", code: "DBE", domain: "dbethiopia.gov.et", name: "Development Bank of Ethiopia", type: "Bank transfer" },
  { accent: "#6E236A", code: "EN", domain: "enatbanksc.com", name: "Enat Bank", type: "Bank transfer" },
  { accent: "#C55B1A", code: "GD", domain: "gadaabank.com.et", name: "Gadaa Bank", type: "Bank transfer" },
  { accent: "#22623C", code: "GB", domain: "gohbetochbank.com", name: "Goh Betoch Bank", type: "Bank transfer" },
  { accent: "#114A83", code: "HB", domain: "hibretbank.com", name: "Hibret Bank", type: "Bank transfer" },
  { accent: "#336B52", code: "HJ", domain: "hijrbank.com", name: "Hijra Bank", type: "Bank transfer" },
  { accent: "#CB9B1F", code: "LB", domain: "lionbank.com", name: "Lion International Bank", type: "Bank transfer" },
  { accent: "#143B6D", code: "NIB", domain: "nibbanksc.com", name: "Nib International Bank", type: "Bank transfer" },
  { accent: "#24835C", code: "OM", domain: "omobanksc.com", name: "Omo Bank", type: "Bank transfer" },
  { accent: "#7C4044", code: "RB", domain: "rammisbank.et", name: "Rammis Bank", type: "Bank transfer" },
  { accent: "#1E7C69", code: "SH", domain: "shabellebank.com", name: "Shabelle Bank", type: "Bank transfer" },
  { accent: "#0D6D51", code: "SD", domain: "sidamabanksc.com", name: "Sidama Bank", type: "Bank transfer" },
  { accent: "#68461E", code: "SK", domain: "siketbank.com", name: "Siket Bank", type: "Bank transfer" },
  { accent: "#7B287C", code: "SQ", domain: "sinqeebank.com", name: "Sinqee Bank", type: "Bank transfer" },
  { accent: "#1D6B9F", code: "TS", domain: "tsehaybank.com", name: "Tsehay Bank", type: "Bank transfer" },
  { accent: "#A4531C", code: "TD", domain: "tsedeybank.com", name: "Tsedey Bank", type: "Bank transfer" },
  { accent: "#00715D", code: "WG", domain: "wegagen.com", name: "Wegagen Bank", type: "Bank transfer" },
  { accent: "#6A4234", code: "ZZ", domain: "zamzambank.com", name: "Zamzam Bank", type: "Bank transfer" },
  { accent: "#174B79", code: "ZM", domain: "zemenbank.com", name: "Zemen Bank", type: "Bank transfer" },
];

function OnlineBankMark({ method, small = false }: { method: EthiopianPaymentMethod; small?: boolean }) {
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <View style={[styles.paymentBankMark, small && styles.paymentBankMarkSmall, { backgroundColor: method.accent }]}>
      {!logoFailed ? (
        <Image
          onError={() => setLogoFailed(true)}
          source={{ uri: `https://www.google.com/s2/favicons?domain=${method.domain}&sz=128` }}
          style={styles.paymentBankLogo}
        />
      ) : (
        <Text style={[styles.paymentBankMarkText, small && styles.paymentBankMarkTextSmall]}>{method.code}</Text>
      )}
    </View>
  );
}

export function PaymentModal({
  visible,
  trip,
  seat,
  totalFare,
  passengers,
  onClose,
  onConfirm,
  isLiveCheckout = false,
  submitting = false,
  language = "en",
}: {
  visible: boolean;
  trip: Trip | null;
  seat: string | null;
  totalFare: string | null;
  passengers: number;
  onClose: () => void;
  onConfirm: (paymentMethod: string) => void;
  isLiveCheckout?: boolean;
  submitting?: boolean;
  language?: "en" | "am";
}) {
  const am = language === "am";
  const [selectedMethod, setSelectedMethod] = useState(ethiopianPaymentMethods[0]);
  const [showMethods, setShowMethods] = useState(false);
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.paymentCard}>
          <View style={styles.paymentIcon}>
            <MaterialCommunityIcons
              name="wallet-outline"
              color={green}
              size={31}
            />
          </View>
          <Text style={styles.modalTitle}>Review your payment</Text>
          <Text style={styles.modalDetail}>
            Confirm your journey before SholGo issues your ticket.
          </Text>
          <View style={styles.checkoutSteps}>
            <CheckoutStep icon="check" label="Review" active />
            <View style={styles.checkoutLine} />
            <CheckoutStep icon="credit-card-outline" label="Pay" active />
            <View style={styles.checkoutLine} />
            <CheckoutStep icon="ticket-confirmation-outline" label="Ticket" />
          </View>
          <View style={styles.paymentSummary}>
            <View>
              <Text style={styles.paymentKey}>JOURNEY</Text>
              <Text style={styles.paymentRoute}>{trip?.route}</Text>
              <Text style={styles.paymentDetail}>
                {trip?.operator} · Seat {seat} · {passengers} passenger
                {passengers === 1 ? "" : "s"}
              </Text>
            </View>
            <Text style={styles.paymentFare}>{totalFare ?? trip?.fare}</Text>
          </View>
          <View style={styles.paymentMethodsHeader}>
            <Text style={styles.paymentMethodsTitle}>{am ? "የመክፈያ ዘዴ ይምረጡ" : "Choose payment method"}</Text>
            <Text style={styles.paymentMethodsCaption}>
              {isLiveCheckout
                ? am
                  ? "ደህንነቱ የተጠበቀ ክፍያ · ከተረጋገጠ በኋላ ትኬት ይሰጣል"
                  : "Verified checkout · ticket issued after payment succeeds"
                : "Demo checkout · no money is charged"}
            </Text>
          </View>
          <Pressable onPress={() => setShowMethods((current) => !current)} style={styles.paymentSelector}>
            <OnlineBankMark method={selectedMethod} />
            <View style={styles.paymentMethodOptionCopy}>
              <Text style={styles.paymentMethodOptionTitle}>{selectedMethod.name}</Text>
              <Text style={styles.paymentMethodOptionDetail}>{selectedMethod.type}</Text>
            </View>
            <MaterialCommunityIcons name={showMethods ? "chevron-up" : "chevron-down"} color={green} size={23} />
          </Pressable>
          {showMethods ? (
            <ScrollView contentContainerStyle={styles.paymentMethodDropdown} nestedScrollEnabled style={styles.paymentMethodDropdownScroll}>
              {ethiopianPaymentMethods.map((method) => (
              <Pressable
                key={method.name}
                onPress={() => {
                  setSelectedMethod(method);
                  setShowMethods(false);
                }}
                style={[
                  styles.paymentMethodOption,
                  selectedMethod.name === method.name && styles.paymentMethodOptionSelected,
                ]}
              >
                <OnlineBankMark method={method} small />
                <View style={styles.paymentMethodOptionCopy}>
                  <Text numberOfLines={1} style={styles.paymentMethodOptionTitle}>{method.name}</Text>
                  <Text numberOfLines={1} style={styles.paymentMethodOptionDetail}>{method.type}</Text>
                </View>
                {selectedMethod.name === method.name ? (
                  <MaterialCommunityIcons name="check-circle" color={green} size={18} />
                ) : null}
              </Pressable>
            ))}
            </ScrollView>
          ) : null}
          <Pressable
            disabled={submitting}
            onPress={() => onConfirm(selectedMethod.name)}
            style={[styles.paymentButton, submitting && styles.continueButtonDisabled]}
          >
            <MaterialCommunityIcons
              name="lock-check-outline"
              color="white"
              size={19}
            />
            <Text style={styles.continueButtonText}>
              {submitting
                ? am
                  ? "ክፍያ በማረጋገጥ ላይ..."
                  : "Confirming payment..."
                : am
                  ? `በ${selectedMethod.name} ይቀጥሉ`
                  : `Continue with ${selectedMethod.name}`}
            </Text>
          </Pressable>
          <Pressable onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancelText}>Go back</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function BookingConfirmedModal({
  ticket,
  onClose,
  onViewPass,
}: {
  ticket: Ticket | null;
  onClose: () => void;
  onViewPass: () => void;
}) {
  return (
    <Modal
      transparent
      animationType="fade"
      visible={ticket !== null}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.confirmationCard}>
          <View style={styles.confirmationIcon}>
            <MaterialCommunityIcons
              name="check-decagram"
              color="white"
              size={48}
            />
          </View>
          <Text style={styles.confirmationTitle}>{ticket?.isDemo ? "Demo booking preview" : "Booking confirmed"}</Text>
          <Text style={styles.confirmationDetail}>
            {ticket?.isDemo
              ? "No payment was taken. This preview is not a ticket and cannot be used for boarding."
              : "Your SholGo travel pass is ready. Keep it available when you board."}
          </Text>
          <View style={styles.confirmationSummary}>
            <View>
              <Text style={styles.paymentKey}>JOURNEY</Text>
              <Text style={styles.confirmationRoute}>{ticket?.route}</Text>
              <Text style={styles.confirmationSeat}>
                {ticket?.operator} · Seat {ticket?.seat}
              </Text>
            </View>
            <Text style={styles.confirmationFare}>{ticket?.fare}</Text>
          </View>
          <View style={styles.referenceRow}>
            <MaterialCommunityIcons
              name="ticket-outline"
              color={green}
              size={19}
            />
            <Text style={styles.referenceText}>{ticket?.reference}</Text>
          </View>
          {ticket?.isDemo || !ticket?.paymentVerified || !ticket?.qrToken ? null : (
            <Pressable onPress={onViewPass} style={styles.continueButton}>
              <MaterialCommunityIcons name="qrcode" color="white" size={19} />
              <Text style={styles.continueButtonText}>Open travel pass</Text>
            </Pressable>
          )}
          <Pressable onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancelText}>View My Trips</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function CheckoutStep({
  icon,
  label,
  active = false,
}: {
  icon: string;
  label: string;
  active?: boolean;
}) {
  return (
    <View style={styles.checkoutStep}>
      <View style={[styles.checkoutDot, active && styles.checkoutDotActive]}>
        <MaterialCommunityIcons
          name={icon as never}
          color={active ? "white" : "#71877B"}
          size={13}
        />
      </View>
      <Text
        style={[styles.checkoutLabel, active && styles.checkoutLabelActive]}
      >
        {label}
      </Text>
    </View>
  );
}
export function LocationModal({
  visible,
  label,
  detail,
  locating = false,
  locations,
  onClose,
  onSelect,
  onUseNearby,
}: {
  visible: boolean;
  label: string;
  detail?: string;
  locating?: boolean;
  locations: string[];
  onClose: () => void;
  onSelect: (location: string) => void;
  onUseNearby?: () => void;
}) {
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{label}</Text>
          <Text style={styles.modalDetail}>
            {detail ?? "Choose a stop to update your search."}
          </Text>
          {onUseNearby ? (
            <Pressable
              disabled={locating}
              onPress={onUseNearby}
              style={styles.nearbyLocationOption}
            >
              <View style={styles.nearbyLocationIcon}>
                <MaterialCommunityIcons name="crosshairs-gps" color={green} size={20} />
              </View>
              <View style={styles.nearbyLocationCopy}>
                <Text style={styles.nearbyLocationTitle}>
                  {locating ? "Finding your nearby stop…" : "Use my current location"}
                </Text>
                <Text style={styles.nearbyLocationDetail}>
                  Find the closest city-bus stop automatically
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" color={green} size={20} />
            </Pressable>
          ) : null}
          {locations.map((location) => (
            <Pressable
              key={location}
              onPress={() => onSelect(location)}
              style={styles.locationOption}
            >
              <Text style={styles.locationText}>● {location}</Text>
              <Text style={styles.locationArrow}>›</Text>
            </Pressable>
          ))}
          <Pressable onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
export function TicketModal({
  ticket,
  onClose,
}: {
  ticket: Ticket | null;
  onClose: () => void;
}) {
  const boarding = ticket?.boardingStatus ?? "not_checked_in";
  const isConfirmedAndPaid =
    !ticket?.isDemo &&
    ticket?.journeyStatus !== "cancelled" &&
    ticket?.journeyStatus !== "arrived" &&
    ticket?.status !== "cancelled" &&
    ticket?.bookingStatus === "confirmed" &&
    ticket?.paymentStatus === "succeeded" &&
    Boolean(ticket?.qrToken);
  const passState = ticket?.isDemo
    ? { label: "DEMO ONLY", detail: "No payment was taken. This preview is not valid for boarding.", icon: "information-outline", tone: "invalid" }
    : (ticket?.status === "cancelled" || ticket?.journeyStatus === "cancelled")
    ? { label: "CANCELLED", detail: "This ticket is no longer valid for boarding.", icon: "close-circle-outline", tone: "invalid" }
    : ticket?.journeyStatus === "arrived"
    ? { label: "COMPLETED", detail: "Keep this receipt for your records.", icon: "check-decagram", tone: "used" }
    : !isConfirmedAndPaid
    ? { label: "PAYMENT UNVERIFIED", detail: "Payment could not be verified or signed QR pass is unavailable. This record is not valid for boarding.", icon: "information-outline", tone: "invalid" }
    : boarding === "boarded"
      ? { label: "USED · BOARDED", detail: "This journey has been marked as boarded.", icon: "check-decagram", tone: "used" }
      : boarding === "no_show"
        ? { label: "MISSED BOARDING", detail: "This ticket can no longer be used for this departure.", icon: "clock-alert-outline", tone: "invalid" }
        : boarding === "checked_in"
          ? { label: "CHECKED IN", detail: "Show this QR pass when you board.", icon: "check-circle-outline", tone: "valid" }
          : { label: "VALID FOR BOARDING", detail: "Show this QR pass when you board.", icon: "shield-check-outline", tone: "valid" };
  const canScan = passState.tone === "valid" && isConfirmedAndPaid;
  const qrValue = isConfirmedAndPaid && ticket?.qrToken ? ticket.qrToken : "";
  return (
    <Modal
      transparent
      animationType="slide"
      visible={ticket !== null}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <ScrollView contentContainerStyle={styles.ticketModalScroll}>
          <View style={styles.ticketModal}>
            <Text style={styles.receiptLabel}>{ticket?.isDemo ? "SHOLGO · DEMO PREVIEW" : ticket?.paymentVerified ? "SHOLGO · YOUR TRAVEL PASS" : "SHOLGO · UNVERIFIED RECORD"}</Text>
            <Text style={styles.ticketTitle}>{ticket?.route}</Text>
            <View style={[styles.ticketStateBadge, passState.tone === "used" && styles.ticketStateUsed, passState.tone === "invalid" && styles.ticketStateInvalid]}>
              <MaterialCommunityIcons color={passState.tone === "invalid" ? "#A63B32" : passState.tone === "used" ? "#335F4A" : green} name={passState.icon as never} size={15} />
              <Text style={[styles.ticketStateText, passState.tone === "used" && styles.ticketStateTextUsed, passState.tone === "invalid" && styles.ticketStateTextInvalid]}>{passState.label}</Text>
            </View>
            <View style={styles.ticketLine} />
            <View style={styles.ticketDetails}>
              <View>
                <Text style={styles.ticketKey}>OPERATOR</Text>
                <Text style={styles.ticketValue}>{ticket?.operator}</Text>
              </View>
              <View>
                <Text style={styles.ticketKey}>SEAT</Text>
                <Text style={styles.ticketValue}>{ticket?.seat}</Text>
              </View>
              <View>
                <Text style={styles.ticketKey}>DEPARTURE</Text>
                <Text style={styles.ticketValue}>{ticket?.departure}</Text>
              </View>
              <View>
                <Text style={styles.ticketKey}>FARE</Text>
                <Text style={styles.ticketValue}>{ticket?.fare}</Text>
              </View>
            </View>
            {ticket?.isDemo || !ticket?.paymentVerified ? null : <JourneyTracker boardingStatus={boarding} journeyStatus={ticket?.journeyStatus} route={ticket?.route} ticketStatus={ticket?.status} />}
            {canScan && qrValue ? <View style={styles.largeQr}>
              <QRCode value={qrValue} size={164} color={ink} backgroundColor="white" />
            </View> : <View style={styles.ticketInactivePass}>
              <MaterialCommunityIcons color={passState.tone === "invalid" ? "#A63B32" : green} name={passState.icon as never} size={38} />
              <Text style={styles.ticketInactivePassTitle}>{passState.label}</Text>
              <Text style={styles.ticketInactivePassText}>{passState.detail}</Text>
            </View>}
            <Text style={styles.ticketReference}>{ticket?.reference}</Text>
            <Text style={styles.ticketHint}>
              {passState.detail}
            </Text>
            <View style={styles.offlinePassNotice}>
              <MaterialCommunityIcons name="wifi-off" color={green} size={17} />
              <Text style={styles.offlinePassNoticeText}>
                {ticket?.isDemo
                  ? "Demo previews are stored on this phone only; no boarding pass was issued."
                  : ticket?.paymentVerified
                    ? "This QR pass stays available on this phone without internet."
                    : "No verified payment record is available; no boarding pass was issued."}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.continueButton}>
              <Text style={styles.continueButtonText}>Done</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
export function TripFeedbackModal({
  ticket,
  submitting,
  onClose,
  onSubmit,
}: {
  ticket: Ticket | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (rating: number, comment: string) => void;
}) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  return (
    <Modal transparent animationType="slide" visible={ticket !== null} onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.feedbackModal}>
          <View style={styles.feedbackModalTopline}>
            <View>
              <Text style={styles.receiptLabel}>SHOLGO FEEDBACK</Text>
              <Text style={styles.feedbackTitle}>How was your journey?</Text>
            </View>
            <Pressable onPress={onClose} style={styles.trackingCloseButton}>
              <MaterialCommunityIcons color={ink} name="close" size={22} />
            </Pressable>
          </View>
          <Text numberOfLines={1} style={styles.feedbackRoute}>{ticket?.route}</Text>
          <Text style={styles.feedbackPrompt}>Your feedback helps operators improve future trips.</Text>
          <View style={styles.ratingRow}>
            {[1, 2, 3, 4, 5].map((value) => <Pressable key={value} onPress={() => setRating(value)} style={styles.ratingStar}>
              <MaterialCommunityIcons color={value <= rating ? gold : "#D7E2DB"} name={value <= rating ? "star" : "star-outline"} size={35} />
            </Pressable>)}
          </View>
          <TextInput maxLength={600} multiline onChangeText={setComment} placeholder="Tell us what went well or what could improve (optional)" placeholderTextColor="#82938A" style={styles.feedbackInput} value={comment} />
          <Pressable disabled={submitting} onPress={() => onSubmit(rating, comment)} style={[styles.continueButton, submitting && styles.continueButtonDisabled]}>
            <Text style={styles.continueButtonText}>{submitting ? "Sending…" : "Send feedback"}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function JourneyTracker({ boardingStatus, journeyStatus, route, ticketStatus }: { boardingStatus?: Ticket["boardingStatus"]; journeyStatus?: Ticket["journeyStatus"]; route?: string; ticketStatus?: Ticket["status"] }) {
  const [from, to] = route?.includes("→")
    ? route.split("→").map((place) => place.trim())
    : ["Megenagna", "Mexico Square"];
  return (
    <View style={styles.tracker}>
      <View style={styles.trackerHeader}>
        <View>
          <Text style={styles.trackerTitle}>Journey tracking</Text>
          <Text style={styles.trackerStatus}>● {ticketStatus === "cancelled" || journeyStatus === "cancelled" ? "Cancelled" : journeyStatus === "arrived" ? "Journey completed" : boardingStatus === "boarded" ? "Boarded" : boardingStatus === "checked_in" ? "Checked in" : journeyStatus === "delayed" ? "Delayed" : journeyStatus === "on_route" ? "On route" : "Ready for boarding"}</Text>
        </View>
        <MaterialCommunityIcons name="crosshairs-gps" color={green} size={23} />
      </View>
      <Svg width="100%" height="58" viewBox="0 0 300 58">
        <Path
          d="M18 40 C82 0, 186 59, 278 18"
          fill="none"
          stroke={green}
          strokeDasharray="6 6"
          strokeWidth="3"
        />
        <Circle cx="18" cy="40" fill={green} r="8" />
        <Circle cx="278" cy="18" fill={gold} r="8" />
      </Svg>
      <View style={styles.trackerStops}>
        <View>
          <Text style={styles.trackerStopLabel}>START</Text>
          <Text style={styles.trackerStop}>{from}</Text>
        </View>
        <View style={styles.trackerEnd}>
          <Text style={styles.trackerStopLabel}>DESTINATION</Text>
          <Text style={styles.trackerStop}>{to}</Text>
        </View>
      </View>
    </View>
  );
}

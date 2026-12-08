-- Prevent rider clients from choosing a booking status during direct table inserts.
-- Ticket creation must move to a trusted payment-finalization transaction before
-- any authenticated client write policy is restored.
drop policy if exists "riders can create own bookings" on public.bookings;

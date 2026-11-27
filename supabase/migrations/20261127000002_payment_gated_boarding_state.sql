-- Old bookings were confirmed without provider settlement evidence. Keep them
-- visible for reconciliation, but do not treat them as paid or boardable.
alter table public.bookings
  add column if not exists payment_status text not null default 'unverified'
    check (payment_status in ('unverified', 'pending', 'succeeded', 'failed', 'refunded'));

create index if not exists bookings_payment_boarding_idx
  on public.bookings (trip_id, payment_status, boarding_status);

-- Refund requests are review records. Payment providers perform the actual settlement.
create type public.refund_request_status as enum ('requested', 'reviewing', 'approved', 'rejected');

create table public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  rider_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  status public.refund_request_status not null default 'requested',
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index refund_requests_rider_idx on public.refund_requests (rider_id, created_at desc);
alter table public.refund_requests enable row level security;
create policy "riders can view own refund requests" on public.refund_requests
  for select to authenticated using (rider_id = auth.uid());

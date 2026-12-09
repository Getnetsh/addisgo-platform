-- Lock down trip_feedback (added in 20261123000000_trip_feedback.sql without RLS).
-- Writes go through the API's service role; riders may only read their own rows.
-- Idempotent so it is safe whether or not the earlier migration has been applied.

create table if not exists public.trip_feedback (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  rider_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trip_feedback_rider_created_idx
  on public.trip_feedback (rider_id, created_at desc);

alter table public.trip_feedback enable row level security;

revoke all on table public.trip_feedback from public, anon, authenticated;
grant select, insert, update, delete on table public.trip_feedback to service_role;
grant select on table public.trip_feedback to authenticated;

drop policy if exists "riders can view own trip feedback" on public.trip_feedback;
create policy "riders can view own trip feedback"
  on public.trip_feedback
  for select
  to authenticated
  using (rider_id = auth.uid());

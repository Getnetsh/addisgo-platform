-- One post-trip rating per booking. Feedback is available to operations teams
-- without exposing a rider's other travel history.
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

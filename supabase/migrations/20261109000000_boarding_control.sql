-- Operational boarding state is kept separate from the commercial booking status.
alter table public.bookings
  add column if not exists boarding_status text not null default 'not_checked_in'
    check (boarding_status in ('not_checked_in', 'checked_in', 'boarded', 'no_show')),
  add column if not exists checked_in_at timestamptz,
  add column if not exists boarded_at timestamptz;

create index if not exists bookings_trip_boarding_status_idx
  on public.bookings (trip_id, boarding_status);

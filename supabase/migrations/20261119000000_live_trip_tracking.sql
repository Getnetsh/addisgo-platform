-- Operator-published journey progress. Riders can only read status for a trip they booked.
alter table public.trips
  add column if not exists journey_status text not null default 'scheduled'
    check (journey_status in ('scheduled', 'boarding', 'on_route', 'delayed', 'arrived', 'cancelled')),
  add column if not exists live_location_label text,
  add column if not exists eta_minutes integer check (eta_minutes is null or eta_minutes between 0 and 1440),
  add column if not exists progress_percent integer not null default 0 check (progress_percent between 0 and 100),
  add column if not exists tracking_updated_at timestamptz;

create index if not exists trips_journey_status_idx on public.trips (journey_status);

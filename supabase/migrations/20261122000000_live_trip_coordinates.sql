-- Optional operator GPS position for a live journey. Coordinates are only shown
-- to riders who hold a ticket for the specific trip.
alter table public.trips
  add column if not exists live_latitude double precision
    check (live_latitude is null or live_latitude between -90 and 90),
  add column if not exists live_longitude double precision
    check (live_longitude is null or live_longitude between -180 and 180);


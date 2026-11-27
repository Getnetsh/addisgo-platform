-- Trip tracking columns were added after the public trip-read policy, which
-- exposed live coordinates and operator status to anonymous direct queries.
-- Rider apps use the allowlisted API schedule and owner-checked tracking route.
drop policy if exists "public can view trips" on public.trips;
revoke all privileges on table public.trips from public, anon, authenticated;

-- Rider-owned frequent journeys, stored as snapshots so city and intercity services
-- remain available even if an individual departure changes.
create table if not exists public.saved_journeys (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references auth.users(id) on delete cascade,
  journey_key text not null,
  journey jsonb not null,
  alerts_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rider_id, journey_key)
);

create index if not exists saved_journeys_rider_idx on public.saved_journeys (rider_id, created_at desc);
alter table public.saved_journeys enable row level security;
create policy "riders can view own saved journeys" on public.saved_journeys for select to authenticated using (rider_id = auth.uid());

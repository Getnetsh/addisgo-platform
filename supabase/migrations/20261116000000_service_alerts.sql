-- Operator-published service notices shown to all riders.
create table if not exists public.service_alerts (
  id uuid primary key default gen_random_uuid(),
  route_id uuid references public.routes(id) on delete set null,
  service_type public.service_type,
  severity text not null check (severity in ('good', 'minor', 'major')),
  title text not null check (char_length(title) between 3 and 120),
  detail text not null check (char_length(detail) between 3 and 800),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists service_alerts_active_updated_idx
  on public.service_alerts (is_active, updated_at desc);

alter table public.service_alerts enable row level security;
create policy "public can view active service alerts"
  on public.service_alerts for select using (is_active = true);

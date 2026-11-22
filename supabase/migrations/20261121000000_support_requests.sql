create type public.support_request_status as enum ('open', 'in_progress', 'resolved', 'closed');
create type public.support_request_category as enum ('booking', 'bus_delay', 'lost_item', 'accessibility', 'other');

create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references auth.users(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete set null,
  category public.support_request_category not null,
  message text not null,
  status public.support_request_status not null default 'open',
  operator_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index support_requests_rider_idx on public.support_requests (rider_id, created_at desc);
alter table public.support_requests enable row level security;
create policy "riders can view own support requests" on public.support_requests
  for select to authenticated using (rider_id = auth.uid());

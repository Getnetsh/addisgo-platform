-- Operator & staff identity model (DEV-P0-02, DEV-P2-02).
-- Adds multi-operator ownership, staff role assignments, and actor attribution on audit logs.

create table if not exists public.operators (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Seed a default operator so existing routes/trips can be associated cleanly.
insert into public.operators (name, slug)
values ('SholGo Default Operator', 'sholgo-default')
on conflict (slug) do nothing;

alter table public.routes
  add column if not exists operator_id uuid references public.operators(id) on delete set null;

alter table public.trips
  add column if not exists operator_id uuid references public.operators(id) on delete set null;

create index if not exists routes_operator_id_idx
  on public.routes (operator_id)
  where operator_id is not null;

create index if not exists trips_operator_id_idx
  on public.trips (operator_id)
  where operator_id is not null;

create table if not exists public.operator_staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  operator_id uuid not null references public.operators(id) on delete cascade,
  role text not null check (role in ('admin', 'dispatcher', 'attendant', 'support', 'finance')),
  route_scope text[],
  active boolean not null default true,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, operator_id)
);

create index if not exists operator_staff_user_id_idx
  on public.operator_staff (user_id);

create index if not exists operator_staff_active_operator_idx
  on public.operator_staff (operator_id, role)
  where active = true and revoked_at is null;

-- Attribute critical operator actions to a concrete auth user and role.
alter table public.operator_audit_log
  add column if not exists actor_user_id uuid references auth.users(id) on delete set null,
  add column if not exists actor_role text;

create index if not exists operator_audit_log_actor_user_idx
  on public.operator_audit_log (actor_user_id, created_at desc)
  where actor_user_id is not null;

-- RLS: service_role has full access; authenticated staff can read their own membership & operators.
alter table public.operators enable row level security;
alter table public.operator_staff enable row level security;

revoke all on table public.operators from public, anon, authenticated;
grant select, insert, update, delete on table public.operators to service_role;
grant select on table public.operators to authenticated;

revoke all on table public.operator_staff from public, anon, authenticated;
grant select, insert, update, delete on table public.operator_staff to service_role;
grant select on table public.operator_staff to authenticated;

drop policy if exists "staff can view own membership" on public.operator_staff;
create policy "staff can view own membership"
  on public.operator_staff
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "staff can view own operators" on public.operators;
create policy "staff can view own operators"
  on public.operators
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.operator_staff s
      where s.operator_id = operators.id
        and s.user_id = auth.uid()
        and s.active = true
        and s.revoked_at is null
    )
  );

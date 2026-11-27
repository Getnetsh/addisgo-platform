-- First server-side audit trail for consequential operator actions.
-- The API writes with the service role; clients have no direct access.
create table if not exists public.operator_audit_log (
  id bigint generated always as identity primary key,
  actor_type text not null default 'operator',
  actor_id text,
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists operator_audit_log_created_at_idx
  on public.operator_audit_log (created_at desc);
create index if not exists operator_audit_log_resource_idx
  on public.operator_audit_log (resource_type, resource_id, created_at desc);

alter table public.operator_audit_log enable row level security;

-- Keep this trail append-only, including for service-role API requests.
create or replace function public.prevent_operator_audit_log_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'operator audit records cannot be changed or removed';
end;
$$;

drop trigger if exists operator_audit_log_append_only on public.operator_audit_log;
create trigger operator_audit_log_append_only
  before update or delete on public.operator_audit_log
  for each row execute function public.prevent_operator_audit_log_mutation();

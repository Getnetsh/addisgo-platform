-- Private rider preferences. Access is only through the authenticated rider API.
alter table public.profiles
  add column if not exists emergency_name text,
  add column if not exists emergency_phone text,
  add column if not exists emergency_relationship text check (emergency_relationship in ('Family', 'Friend', 'Other')),
  add column if not exists share_trip_status boolean not null default false,
  add column if not exists preferred_language text not null default 'English' check (preferred_language in ('English', 'Amharic')),
  add column if not exists trip_alerts boolean not null default true,
  add column if not exists payment_alerts boolean not null default true,
  add column if not exists service_alerts boolean not null default true,
  add column if not exists default_passengers integer not null default 1 check (default_passengers between 1 and 4),
  add column if not exists seat_preference text not null default 'Any' check (seat_preference in ('Any', 'Window', 'Aisle')),
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_profile_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_profile_updated_at();

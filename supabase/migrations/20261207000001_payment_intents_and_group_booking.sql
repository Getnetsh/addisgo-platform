-- Payment intents, group bookings, webhook replay protection, and refunds
-- (DEV-P0-03, DEV-P0-04, DEV-P0-06, DEV-P1-04).

-- Extend public.booking_status enum to distinguish unpaid pending_payment reservations.
alter type public.booking_status add value if not exists 'pending_payment';

create table if not exists public.booking_groups (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete restrict,
  idempotency_key text not null unique,
  total_amount_etb numeric(10,2) not null check (total_amount_etb >= 0),
  currency text not null default 'ETB',
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'confirmed', 'failed', 'canceled', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists booking_groups_rider_idx
  on public.booking_groups (rider_id, created_at desc);

create index if not exists booking_groups_trip_status_idx
  on public.booking_groups (trip_id, status);

alter table public.bookings
  add column if not exists booking_group_id uuid references public.booking_groups(id) on delete set null;

create index if not exists bookings_booking_group_id_idx
  on public.bookings (booking_group_id)
  where booking_group_id is not null;

create table if not exists public.payment_intents (
  id uuid primary key default gen_random_uuid(),
  booking_group_id uuid not null references public.booking_groups(id) on delete cascade,
  rider_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  provider_reference text,
  amount_etb numeric(10,2) not null check (amount_etb >= 0),
  currency text not null default 'ETB',
  status text not null default 'created'
    check (status in ('created', 'pending', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded')),
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_intents_booking_group_idx
  on public.payment_intents (booking_group_id);

create index if not exists payment_intents_rider_idx
  on public.payment_intents (rider_id, created_at desc);

create index if not exists payment_intents_provider_ref_idx
  on public.payment_intents (provider, provider_reference)
  where provider_reference is not null;

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  payment_intent_id uuid references public.payment_intents(id) on delete set null,
  payload_hash text not null,
  status text not null default 'received',
  processed_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid not null references public.payment_intents(id) on delete cascade,
  refund_request_id uuid references public.refund_requests(id) on delete set null,
  amount_etb numeric(10,2) not null check (amount_etb > 0),
  reason text,
  provider_refund_id text,
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed')),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_refunds_intent_idx
  on public.payment_refunds (payment_intent_id, created_at desc);

-- Atomically reserves seats and creates booking_groups, bookings, and payment_intents
-- using server-authoritative trip fare and a per-trip advisory lock.
create or replace function public.create_booking_group_with_payment_intent(
  p_rider_id uuid,
  p_trip_id uuid,
  p_seat_numbers text[],
  p_passenger_name text,
  p_passenger_phone text,
  p_provider text,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns table (
  booking_group_id uuid,
  payment_intent_id uuid,
  booking_ids uuid[],
  total_amount_etb numeric,
  currency text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seats text[];
  v_seat text;
  v_fare_etb numeric(10,2);
  v_is_bookable boolean;
  v_existing_group public.booking_groups%rowtype;
  v_existing_intent_id uuid;
  v_existing_booking_ids uuid[];
  v_group_id uuid;
  v_intent_id uuid;
  v_booking_id uuid;
  v_booking_ids uuid[] := '{}';
  v_total_amount numeric(10,2);
  v_valid_seat_count integer;
begin
  if p_rider_id is null or p_trip_id is null then
    raise exception 'rider_id and trip_id are required';
  end if;
  if length(trim(coalesce(p_idempotency_key, ''))) = 0 then
    raise exception 'idempotency_key is required';
  end if;
  if length(trim(coalesce(p_passenger_name, ''))) = 0
     or length(trim(coalesce(p_passenger_phone, ''))) = 0 then
    raise exception 'passenger_name and passenger_phone are required';
  end if;
  if length(trim(coalesce(p_provider, ''))) = 0 then
    raise exception 'provider is required';
  end if;
  if p_seat_numbers is null or coalesce(array_length(p_seat_numbers, 1), 0) = 0 then
    raise exception 'At least one seat must be selected';
  end if;

  select array_agg(upper(trim(s)) order by ordinality)
  into v_seats
  from unnest(p_seat_numbers) with ordinality as t(s, ordinality);

  if exists (select 1 from unnest(v_seats) s where length(s) = 0) then
    raise exception 'Seat numbers cannot be empty';
  end if;
  if (select count(distinct s) from unnest(v_seats) s) <> array_length(v_seats, 1) then
    raise exception 'Duplicate seat numbers are not allowed';
  end if;

  -- Serialize concurrent booking attempts on the same trip.
  perform pg_advisory_xact_lock(hashtext(p_trip_id::text));

  -- Idempotency check after acquiring lock.
  select * into v_existing_group
  from public.booking_groups
  where idempotency_key = p_idempotency_key;

  if found then
    if v_existing_group.rider_id <> p_rider_id then
      raise exception 'Idempotency key belongs to another rider';
    end if;

    select id into v_existing_intent_id
    from public.payment_intents
    where public.payment_intents.booking_group_id = v_existing_group.id
    order by created_at asc
    limit 1;

    select coalesce(array_agg(b.id order by b.seat_number), '{}')
    into v_existing_booking_ids
    from public.bookings b
    where b.booking_group_id = v_existing_group.id;

    return query
    select v_existing_group.id,
           v_existing_intent_id,
           v_existing_booking_ids,
           v_existing_group.total_amount_etb,
           v_existing_group.currency;
    return;
  end if;

  select t.fare_etb, t.is_bookable
  into v_fare_etb, v_is_bookable
  from public.trips t
  where t.id = p_trip_id
  for share;

  if not found or not v_is_bookable then
    raise exception 'Trip is not available for booking';
  end if;

  -- Purge expired holds for this trip before evaluating availability.
  delete from public.seat_holds
  where trip_id = p_trip_id and expires_at <= now();

  -- Verify all requested seats exist in trip_seats and are unblocked.
  select count(*)
  into v_valid_seat_count
  from public.trip_seats ts
  where ts.trip_id = p_trip_id
    and ts.seat_number = any(v_seats)
    and ts.is_blocked = false;

  if v_valid_seat_count <> array_length(v_seats, 1) then
    raise exception 'One or more selected seats are unavailable or blocked';
  end if;

  -- Reject if any seat already has an active booking.
  if exists (
    select 1
    from public.bookings b
    where b.trip_id = p_trip_id
      and b.seat_number = any(v_seats)
      and b.status in ('pending', 'pending_payment', 'confirmed')
  ) then
    raise exception 'One or more selected seats have already been booked';
  end if;

  -- Reject if any seat is held by another rider.
  if exists (
    select 1
    from public.seat_holds sh
    where sh.trip_id = p_trip_id
      and sh.seat_number = any(v_seats)
      and sh.expires_at > now()
      and sh.passenger_id <> p_rider_id
  ) then
    raise exception 'One or more selected seats are held by another rider';
  end if;

  -- Server-authoritative fare calculation.
  v_total_amount := v_fare_etb * array_length(v_seats, 1);

  insert into public.booking_groups (
    rider_id, trip_id, idempotency_key, total_amount_etb, currency, status
  )
  values (
    p_rider_id, p_trip_id, p_idempotency_key, v_total_amount, 'ETB', 'pending_payment'
  )
  returning id into v_group_id;

  foreach v_seat in array v_seats loop
    -- Ensure rider holds the seat during the payment window.
    insert into public.seat_holds (trip_id, seat_number, passenger_id, expires_at)
    values (p_trip_id, v_seat, p_rider_id, now() + interval '15 minutes')
    on conflict (trip_id, seat_number) do update
      set passenger_id = excluded.passenger_id,
          expires_at = excluded.expires_at
      where public.seat_holds.expires_at <= now()
         or public.seat_holds.passenger_id = excluded.passenger_id;

    insert into public.bookings (
      booking_group_id,
      passenger_id,
      trip_id,
      seat_number,
      passenger_name,
      passenger_phone,
      total_amount,
      status,
      payment_status
    )
    values (
      v_group_id,
      p_rider_id,
      p_trip_id,
      v_seat,
      trim(p_passenger_name),
      trim(p_passenger_phone),
      v_fare_etb,
      'pending_payment',
      'pending'
    )
    returning id into v_booking_id;

    v_booking_ids := array_append(v_booking_ids, v_booking_id);
  end loop;

  insert into public.payment_intents (
    booking_group_id,
    rider_id,
    provider,
    amount_etb,
    currency,
    status,
    idempotency_key,
    metadata
  )
  values (
    v_group_id,
    p_rider_id,
    trim(p_provider),
    v_total_amount,
    'ETB',
    'created',
    p_idempotency_key,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_intent_id;

  return query
  select v_group_id, v_intent_id, v_booking_ids, v_total_amount, 'ETB'::text;
end;
$$;

revoke all on function public.create_booking_group_with_payment_intent(
  uuid, uuid, text[], text, text, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.create_booking_group_with_payment_intent(
  uuid, uuid, text[], text, text, text, text, jsonb
) to service_role;

-- Atomically verifies settlement amount/currency and confirms payment_intent,
-- booking_group, and child bookings while consuming matching seat_holds.
create or replace function public.finalize_payment_intent_and_bookings(
  p_payment_intent_id uuid,
  p_provider_reference text,
  p_amount_etb numeric,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_intent public.payment_intents%rowtype;
  v_group public.booking_groups%rowtype;
begin
  select *
  into v_intent
  from public.payment_intents
  where id = p_payment_intent_id
  for update;

  if not found then
    raise exception 'Payment intent not found';
  end if;

  if v_intent.status = 'succeeded' then
    return jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'booking_group_id', v_intent.booking_group_id,
      'status', 'succeeded',
      'already_finalized', true
    );
  end if;

  if v_intent.status not in ('created', 'pending') then
    raise exception 'Payment intent cannot be finalized from status %', v_intent.status;
  end if;

  if p_amount_etb is null
     or p_amount_etb <> v_intent.amount_etb
     or upper(trim(coalesce(p_currency, ''))) <> upper(trim(v_intent.currency)) then
    raise exception 'Payment amount or currency mismatch';
  end if;

  select *
  into v_group
  from public.booking_groups
  where id = v_intent.booking_group_id
  for update;

  if not found then
    raise exception 'Booking group not found';
  end if;

  update public.payment_intents
  set status = 'succeeded',
      provider_reference = coalesce(nullif(trim(p_provider_reference), ''), provider_reference),
      settled_at = now(),
      updated_at = now()
  where id = v_intent.id;

  update public.booking_groups
  set status = 'confirmed',
      updated_at = now()
  where id = v_group.id;

  update public.bookings
  set status = 'confirmed',
      payment_status = 'succeeded'
  where booking_group_id = v_group.id;

  delete from public.seat_holds sh
  using public.bookings b
  where b.booking_group_id = v_group.id
    and sh.trip_id = b.trip_id
    and sh.seat_number = b.seat_number
    and sh.passenger_id = b.passenger_id;

  return jsonb_build_object(
    'payment_intent_id', v_intent.id,
    'booking_group_id', v_group.id,
    'status', 'succeeded',
    'already_finalized', false
  );
end;
$$;

revoke all on function public.finalize_payment_intent_and_bookings(
  uuid, text, numeric, text
) from public, anon, authenticated;
grant execute on function public.finalize_payment_intent_and_bookings(
  uuid, text, numeric, text
) to service_role;

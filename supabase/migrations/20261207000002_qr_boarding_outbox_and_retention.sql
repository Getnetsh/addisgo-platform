-- QR replay protection, payment-gated boarding state machine, notification outbox,
-- and live location retention cleanup (DEV-P1-01, DEV-P1-02, DEV-P1-05).

create table if not exists public.ticket_qr_nonces (
  nonce text primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  used_at timestamptz not null default now(),
  actor_user_id uuid references auth.users(id) on delete set null
);

create index if not exists ticket_qr_nonces_booking_idx
  on public.ticket_qr_nonces (booking_id, used_at desc);

-- Atomic compare-and-set boarding transition with payment gate and audit logging.
-- Normalizes 'not_boarded' -> 'not_checked_in' to match bookings.boarding_status CHECK constraint.
create or replace function public.transition_boarding_state(
  p_booking_id uuid,
  p_target_status text,
  p_actor_user_id uuid,
  p_reason text default null,
  p_supervisor_override boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target text;
  v_booking public.bookings%rowtype;
  v_actor_role text;
  v_operator_id uuid;
begin
  v_target := case
    when lower(trim(coalesce(p_target_status, ''))) = 'not_boarded' then 'not_checked_in'
    else lower(trim(coalesce(p_target_status, '')))
  end;

  if v_target not in ('not_checked_in', 'checked_in', 'boarded', 'no_show') then
    raise exception 'Invalid target boarding status: %', p_target_status;
  end if;

  select *
  into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  -- Payment-gated boarding invariant: unpaid or unconfirmed bookings cannot transition.
  if v_booking.payment_status <> 'succeeded' or v_booking.status <> 'confirmed' then
    raise exception 'Booking must be paid and confirmed before boarding state transitions';
  end if;

  if v_booking.boarding_status = v_target then
    return jsonb_build_object(
      'booking_id', v_booking.id,
      'previous_status', v_booking.boarding_status,
      'boarding_status', v_target,
      'changed', false
    );
  end if;

  if not (
    (v_booking.boarding_status = 'not_checked_in' and v_target in ('checked_in', 'no_show'))
    or (v_booking.boarding_status = 'checked_in' and v_target in ('boarded', 'no_show'))
  ) then
    if not coalesce(p_supervisor_override, false)
       or length(trim(coalesce(p_reason, ''))) = 0 then
      raise exception 'Invalid boarding transition from % to % without supervisor override and reason',
        v_booking.boarding_status, v_target;
    end if;
  end if;

  update public.bookings
  set boarding_status = v_target,
      checked_in_at = case
        when v_target = 'checked_in' and checked_in_at is null then now()
        when v_target = 'not_checked_in' then null
        else checked_in_at
      end,
      boarded_at = case
        when v_target = 'boarded' and boarded_at is null then now()
        when v_target in ('not_checked_in', 'checked_in', 'no_show') then null
        else boarded_at
      end
  where id = v_booking.id;

  if p_actor_user_id is not null then
    select coalesce(t.operator_id, r.operator_id)
    into v_operator_id
    from public.trips t
    join public.routes r on r.id = t.route_id
    where t.id = v_booking.trip_id;

    select s.role
    into v_actor_role
    from public.operator_staff s
    where s.user_id = p_actor_user_id
      and (v_operator_id is null or s.operator_id = v_operator_id)
      and s.active = true
      and s.revoked_at is null
    order by s.created_at asc
    limit 1;
  end if;

  insert into public.operator_audit_log (
    actor_type,
    actor_id,
    actor_user_id,
    actor_role,
    action,
    resource_type,
    resource_id,
    metadata
  )
  values (
    'operator',
    coalesce(p_actor_user_id::text, 'system'),
    p_actor_user_id,
    v_actor_role,
    case when coalesce(p_supervisor_override, false) then 'boarding_state_override' else 'boarding_state_transition' end,
    'booking',
    v_booking.id::text,
    jsonb_build_object(
      'trip_id', v_booking.trip_id,
      'from', v_booking.boarding_status,
      'to', v_target,
      'supervisor_override', coalesce(p_supervisor_override, false),
      'reason', nullif(trim(coalesce(p_reason, '')), '')
    )
  );

  return jsonb_build_object(
    'booking_id', v_booking.id,
    'previous_status', v_booking.boarding_status,
    'boarding_status', v_target,
    'changed', true
  );
end;
$$;

revoke all on function public.transition_boarding_state(
  uuid, text, uuid, text, boolean
) from public, anon, authenticated;
grant execute on function public.transition_boarding_state(
  uuid, text, uuid, text, boolean
) to service_role;

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  user_id uuid references auth.users(id) on delete cascade,
  channel text not null check (channel in ('in_app', 'sms', 'push')),
  template_key text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'dead_letter')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts > 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists notification_outbox_poll_idx
  on public.notification_outbox (next_attempt_at asc)
  where status in ('pending', 'processing');

-- Purges stale GPS coordinates from completed/cancelled or expired trips.
create or replace function public.cleanup_expired_trip_locations(
  p_retention_hours integer default 72
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cleaned integer;
begin
  if p_retention_hours is null or p_retention_hours < 1 then
    raise exception 'p_retention_hours must be at least 1';
  end if;

  update public.trips
  set live_latitude = null,
      live_longitude = null,
      live_location_label = null
  where (
    live_latitude is not null
    or live_longitude is not null
    or live_location_label is not null
  )
    and (
      journey_status in ('arrived', 'cancelled')
      or arrival_at <= now() - make_interval(hours => p_retention_hours)
    )
    and coalesce(tracking_updated_at, arrival_at) <= now() - make_interval(hours => p_retention_hours);

  get diagnostics v_cleaned = row_count;
  return v_cleaned;
end;
$$;

revoke all on function public.cleanup_expired_trip_locations(integer) from public, anon, authenticated;
grant execute on function public.cleanup_expired_trip_locations(integer) to service_role;

-- Fix the local/Postgres function output name colliding with the table column.
-- This only replaces the seat-hold function; existing holds and bookings remain intact.
create or replace function public.hold_seat(
  p_trip_id uuid,
  p_seat_number text,
  p_passenger_id uuid
)
returns table (hold_token uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_seat text := upper(trim(p_seat_number));
begin
  delete from public.seat_holds
  where public.seat_holds.expires_at <= now();

  perform pg_advisory_xact_lock(hashtext(p_trip_id::text || ':' || normalized_seat));

  if exists (
    select 1 from public.bookings
    where trip_id = p_trip_id
      and seat_number = normalized_seat
      and status in ('pending', 'confirmed')
  ) then
    raise exception 'This seat has already been booked';
  end if;

  insert into public.seat_holds (trip_id, seat_number, passenger_id, expires_at)
  values (p_trip_id, normalized_seat, p_passenger_id, now() + interval '5 minutes')
  on conflict (trip_id, seat_number) do update
    set passenger_id = excluded.passenger_id,
        expires_at = excluded.expires_at
    where public.seat_holds.expires_at <= now()
       or public.seat_holds.passenger_id = excluded.passenger_id
  returning public.seat_holds.hold_token, public.seat_holds.expires_at
  into hold_token, expires_at;

  if hold_token is null then
    raise exception 'This seat is being held by another rider';
  end if;

  return next;
end;
$$;

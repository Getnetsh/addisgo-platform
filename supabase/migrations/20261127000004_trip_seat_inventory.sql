-- Per-departure seat layouts and availability. Seat inventory is exposed to
-- riders only through the API's safe projection, never through direct table access.
create table if not exists public.trip_seats (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  seat_number text not null check (length(trim(seat_number)) between 1 and 8),
  row_number integer not null check (row_number between 1 and 100),
  column_number integer not null check (column_number between 1 and 8),
  category text not null default 'standard' check (category in ('standard', 'accessible')),
  is_blocked boolean not null default false,
  blocked_reason text check (blocked_reason in ('maintenance', 'company', 'accessibility', 'other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, seat_number),
  unique (trip_id, row_number, column_number),
  check ((is_blocked and blocked_reason is not null) or (not is_blocked and blocked_reason is null))
);

create index if not exists trip_seats_trip_order_idx
  on public.trip_seats(trip_id, row_number, column_number);
alter table public.trip_seats enable row level security;
revoke all on table public.trip_seats from public, anon, authenticated;
grant select, insert, update, delete on table public.trip_seats to service_role;

-- Existing departures receive a conventional 2 + aisle + 2 layout. Operators
-- can replace numbering and positions through the guarded RPC below.
insert into public.trip_seats (trip_id, seat_number, row_number, column_number)
select t.id,
       (((seat.ordinality - 1) / 4) + 1)::text || chr(65 + ((seat.ordinality - 1) % 4)::integer),
       ((seat.ordinality - 1) / 4 + 1)::integer,
       case when ((seat.ordinality - 1) % 4) < 2
            then ((seat.ordinality - 1) % 4 + 1)::integer
            else ((seat.ordinality - 1) % 4 + 2)::integer
       end
from public.trips t
cross join lateral generate_series(1, t.capacity) as seat(ordinality)
on conflict (trip_id, seat_number) do nothing;

create or replace function public.configure_trip_seat_layout(
  p_trip_id uuid,
  p_seats jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  layout_count integer;
begin
  if jsonb_typeof(p_seats) <> 'array' then
    raise exception 'Seat layout must be an array';
  end if;
  layout_count := jsonb_array_length(p_seats);
  if layout_count < 1 or layout_count > 100 then
    raise exception 'Seat layout must contain between 1 and 100 seats';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_seats) as seat(
      seat_number text, row_number integer, column_number integer,
      category text, is_blocked boolean, blocked_reason text
    )
    where seat.seat_number is null or length(trim(seat.seat_number)) not between 1 and 8
       or seat.row_number not between 1 and 100
       or seat.column_number not between 1 and 8
       or coalesce(seat.category, 'standard') not in ('standard', 'accessible')
       or coalesce(seat.is_blocked, false) and coalesce(seat.blocked_reason, '') not in ('maintenance', 'company', 'accessibility', 'other')
       or not coalesce(seat.is_blocked, false) and seat.blocked_reason is not null
  ) then
    raise exception 'Seat layout contains invalid seat details';
  end if;
  if (select count(distinct upper(trim(seat.seat_number))) from jsonb_to_recordset(p_seats) as seat(seat_number text)) <> layout_count
     or (select count(distinct (seat.row_number, seat.column_number)) from jsonb_to_recordset(p_seats) as seat(row_number integer, column_number integer)) <> layout_count then
    raise exception 'Seat numbers and positions must be unique';
  end if;

  perform 1 from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'Trip not found';
  end if;
  perform 1 from public.trip_seats where trip_id = p_trip_id for update;

  if exists (
    select 1
    from public.bookings booking
    join public.trip_seats current_seat
      on current_seat.trip_id = booking.trip_id and current_seat.seat_number = booking.seat_number
    left join jsonb_to_recordset(p_seats) as proposed(
      seat_number text, row_number integer, column_number integer,
      category text, is_blocked boolean, blocked_reason text
    ) on upper(trim(proposed.seat_number)) = upper(trim(current_seat.seat_number))
    where booking.trip_id = p_trip_id and booking.status in ('pending', 'confirmed')
      and (proposed.seat_number is null
        or proposed.row_number <> current_seat.row_number
        or proposed.column_number <> current_seat.column_number
        or coalesce(proposed.is_blocked, false))
  ) then
    raise exception 'A booked seat cannot be removed, moved, or blocked';
  end if;
  if exists (
    select 1 from public.bookings booking
    where booking.trip_id = p_trip_id and booking.status in ('pending', 'confirmed')
      and not exists (
        select 1 from jsonb_to_recordset(p_seats) as proposed(seat_number text, is_blocked boolean)
        where upper(trim(proposed.seat_number)) = upper(trim(booking.seat_number))
          and not coalesce(proposed.is_blocked, false)
      )
  ) then
    raise exception 'A booked seat cannot be removed or blocked';
  end if;
  if exists (
    select 1
    from public.seat_holds hold
    join public.trip_seats current_seat
      on current_seat.trip_id = hold.trip_id and current_seat.seat_number = hold.seat_number
    left join jsonb_to_recordset(p_seats) as proposed(
      seat_number text, row_number integer, column_number integer,
      category text, is_blocked boolean, blocked_reason text
    ) on upper(trim(proposed.seat_number)) = upper(trim(current_seat.seat_number))
    where hold.trip_id = p_trip_id and hold.expires_at > now()
      and (proposed.seat_number is null
        or proposed.row_number <> current_seat.row_number
        or proposed.column_number <> current_seat.column_number
        or coalesce(proposed.is_blocked, false))
  ) then
    raise exception 'A held seat cannot be removed, moved, or blocked';
  end if;
  if exists (
    select 1 from public.seat_holds hold
    where hold.trip_id = p_trip_id and hold.expires_at > now()
      and not exists (
        select 1 from jsonb_to_recordset(p_seats) as proposed(seat_number text, is_blocked boolean)
        where upper(trim(proposed.seat_number)) = upper(trim(hold.seat_number))
          and not coalesce(proposed.is_blocked, false)
      )
  ) then
    raise exception 'A held seat cannot be removed or blocked';
  end if;

  delete from public.trip_seats current_seat
  where current_seat.trip_id = p_trip_id
    and not exists (
      select 1 from jsonb_to_recordset(p_seats) as proposed(seat_number text)
      where upper(trim(proposed.seat_number)) = upper(trim(current_seat.seat_number))
    );

  insert into public.trip_seats (
    trip_id, seat_number, row_number, column_number, category, is_blocked, blocked_reason, updated_at
  )
  select p_trip_id, upper(trim(seat.seat_number)), seat.row_number, seat.column_number,
         coalesce(seat.category, 'standard'), coalesce(seat.is_blocked, false),
         case when coalesce(seat.is_blocked, false) then seat.blocked_reason else null end, now()
  from jsonb_to_recordset(p_seats) as seat(
    seat_number text, row_number integer, column_number integer,
    category text, is_blocked boolean, blocked_reason text
  )
  on conflict (trip_id, seat_number) do update
    set row_number = excluded.row_number,
        column_number = excluded.column_number,
        category = excluded.category,
        is_blocked = excluded.is_blocked,
        blocked_reason = excluded.blocked_reason,
        updated_at = now();

  update public.trips set capacity = layout_count where id = p_trip_id;
end;
$$;

revoke all on function public.configure_trip_seat_layout(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.configure_trip_seat_layout(uuid, jsonb) to service_role;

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
  delete from public.seat_holds where seat_holds.expires_at <= now();
  perform pg_advisory_xact_lock(hashtext(p_trip_id::text || ':' || normalized_seat));

  perform 1 from public.trip_seats seat
  where seat.trip_id = p_trip_id and seat.seat_number = normalized_seat and not seat.is_blocked
  for update;
  if not found then
    raise exception 'This seat is unavailable';
  end if;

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

revoke all on function public.hold_seat(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.hold_seat(uuid, text, uuid) to service_role;

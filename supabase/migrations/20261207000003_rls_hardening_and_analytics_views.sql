-- RLS hardening for payment, QR, and outbox tables + operator financial analytics view
-- (DEV-P0-05, DEV-P2-01).

-- Enable RLS and lock down direct table privileges on all new sensitive tables.
alter table public.booking_groups enable row level security;
alter table public.payment_intents enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.payment_refunds enable row level security;
alter table public.ticket_qr_nonces enable row level security;
alter table public.notification_outbox enable row level security;

revoke all on table public.booking_groups from public, anon, authenticated;
grant select, insert, update, delete on table public.booking_groups to service_role;
grant select on table public.booking_groups to authenticated;

drop policy if exists "riders can view own booking groups" on public.booking_groups;
create policy "riders can view own booking groups"
  on public.booking_groups
  for select
  to authenticated
  using (rider_id = auth.uid());

revoke all on table public.payment_intents from public, anon, authenticated;
grant select, insert, update, delete on table public.payment_intents to service_role;
grant select on table public.payment_intents to authenticated;

drop policy if exists "riders can view own payment intents" on public.payment_intents;
create policy "riders can view own payment intents"
  on public.payment_intents
  for select
  to authenticated
  using (rider_id = auth.uid());

-- Internal/operational tables: service_role only.
revoke all on table public.payment_webhook_events from public, anon, authenticated;
grant select, insert, update, delete on table public.payment_webhook_events to service_role;

revoke all on table public.payment_refunds from public, anon, authenticated;
grant select, insert, update, delete on table public.payment_refunds to service_role;

revoke all on table public.ticket_qr_nonces from public, anon, authenticated;
grant select, insert, update, delete on table public.ticket_qr_nonces to service_role;

revoke all on table public.notification_outbox from public, anon, authenticated;
grant select, insert, update, delete on table public.notification_outbox to service_role;

-- Aggregated financial summary per operator/route/date without exposing rider PII.
create or replace view public.operator_financial_summary
with (security_invoker = true)
as
select
  coalesce(t.operator_id, r.operator_id) as operator_id,
  o.name as operator_name,
  r.id as route_id,
  r.public_code as route_code,
  date_trunc('day', coalesce(pi.settled_at, pi.created_at))::date as settlement_date,
  pi.currency,
  count(distinct pi.id) as settled_intent_count,
  coalesce(sum(pi.amount_etb), 0)::numeric(12,2) as gmv_etb,
  coalesce(sum(pr.refunded_amount_etb), 0)::numeric(12,2) as refunded_etb,
  (coalesce(sum(pi.amount_etb), 0) - coalesce(sum(pr.refunded_amount_etb), 0))::numeric(12,2) as net_settled_etb
from public.payment_intents pi
join public.booking_groups bg on bg.id = pi.booking_group_id
join public.trips t on t.id = bg.trip_id
join public.routes r on r.id = t.route_id
left join public.operators o on o.id = coalesce(t.operator_id, r.operator_id)
left join (
  select
    payment_intent_id,
    coalesce(sum(amount_etb) filter (where status = 'succeeded'), 0) as refunded_amount_etb
  from public.payment_refunds
  group by payment_intent_id
) pr on pr.payment_intent_id = pi.id
where pi.status in ('succeeded', 'refunded', 'partially_refunded')
group by
  coalesce(t.operator_id, r.operator_id),
  o.name,
  r.id,
  r.public_code,
  date_trunc('day', coalesce(pi.settled_at, pi.created_at))::date,
  pi.currency;

revoke all on public.operator_financial_summary from public, anon, authenticated;
grant select on public.operator_financial_summary to service_role;

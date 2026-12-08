---
title: "SholGo Technical Design Document"
subtitle: "Implementation Security Deployment and Operations Baseline"
author: "SholGo Engineering"
date: "27 November 2026"
document-code: "TDD-SG-001"
version: "2.0 — Engineering Edition"
status: "Current-state and target-state design; production launch blocked by P0 gates"
---

# Document control

| Field | Value |
|---|---|
| Audience | Backend, web, mobile, database, QA, DevOps, security, support, and technical due-diligence reviewers. |
| Purpose | Explain the codebase as it exists, define the target design for safe end-to-end operation, and give maintainers a repeatable path to develop, deploy, monitor, recover, and improve it. |
| Companion | *SholGo Business Requirements & Investment Case*, BRD-SG-001. Requirement identifiers in that document should be used in issues and pull requests. |
| System baseline | SholGo repository and migration set as of 27 November 2026. Confirm exact Git commit when issuing a release copy. |
| Primary environment | Local Docker/Supabase stack documented in repository README. No production deployment or SLO is evidenced by the repository. |

**Current-state versus target-state rule.** Every “current” statement describes code/configuration inspected in the repository and is not a claim of production validation. **Target** describes the engineering requirement for a controlled commercial pilot. Do not remove this distinction when copying sections into implementation tickets.

**Launch safety rule.** Booking creation currently returns `503` in every environment; a migration removes the direct rider insert policy, and web/mobile release builds do not create local tickets. Existing web history and cached/API mobile records are treated as payment-unverified until provider evidence exists; clients do not render boarding QR codes for those records. Development-only mobile previews are labeled as demos and cannot produce a valid boarding QR. This is a display safeguard, not a database or operator-manifest reconciliation. Do not enable public paid booking until provider-backed settlement, atomic booking finalization, migration application, authoritative reconciliation of legacy records across the database and operator flows, and the remaining P0 sign-offs are complete.

\newpage

# Contents

1. System purpose and engineering principles
2. Repository map and runtime inventory
3. Architecture and trust boundaries
4. Identity, roles, and access control
5. Data model and migration ownership
6. API catalog and contract rules
7. End-to-end workflows
8. Booking, seat-hold, payment, and refund state design
9. Boarding and ticket validation
10. Tracking, service alerts, and notifications
11. Web and mobile application design
12. Security and privacy controls
13. Error handling, idempotency, and recovery
14. Environments, configuration, and secrets
15. Build, release, migration, and deployment runbook
16. Testing and acceptance strategy
17. Observability, support, and incident response
18. Backup, restore, retention, and continuity
19. Maintenance and change management
20. Prioritized implementation backlog and release gates
21. Architecture decisions and open decisions
- Appendix D: release checklist
- Appendix E: glossary
- Appendix F: development checklist, acceptance and closure record

# System purpose and engineering principles

## System boundary

SholGo is a scheduled bus-travel booking and operator workflow system. It has four current runtime areas:

1. **Rider web** — Next.js experience for searching, booking, ticket access, account details, support, and live journey information.
2. **Rider mobile** — Expo / React Native client using shared TypeScript data and presentation packages.
3. **Operator portal** — web routes within the Next.js application for schedule/departure administration, manifests, ticket lookup, boarding, notices, tracking, support, refunds, and audit review.
4. **Trusted API and Supabase** — FastAPI provides trusted mutations and rider-scoped reads; Supabase supplies PostgreSQL, Auth, Storage, and local service orchestration.

The product does not currently contain a separate driver app, provider settlement service, dedicated dispatch engine, dedicated operator identity provider, external notification worker, or production observability stack.

## Non negotiable engineering invariants

- The server derives rider identity from a verified Supabase access token. A client-supplied rider ID is never authoritative.
- The browser/mobile may contain only Supabase URL and publishable key. `SUPABASE_SERVICE_ROLE_KEY` and operator secrets stay in the API's managed secret store.
- Fare, trip availability, seat uniqueness, booking owner, payment state, cancellation eligibility, and boarding eligibility are resolved on the trusted side.
- No booking is called paid or confirmed until an authenticated, amount-matched provider event or provider query is persisted and finalized idempotently.
- One active paid booking can occupy a given `(trip_id, normalized_seat_number)` pair. Database constraints remain the final guard.
- Ticket lifecycle, payment lifecycle, and boarding lifecycle are separate state machines. Current client booking history has no provider settlement proof and is displayed as unverified; clients must not infer `paid` from `confirmed` or render a boarding credential from a booking reference.
- Trip-location access is scoped to an active eligible booking, and freshness is visible. A public trip-catalog policy must not expose private tracking fields.
- Every consequential staff operation is individually authorized, attributable, and durably audited.
- Migrations are append-only after release. A schema rollback is a forward repair unless the exact reverse is tested and safe.
- Provider downtime or unknown payment outcome must preserve an unknown/pending state; it must not produce a false success or a duplicate charge.

## Service qualities (target requirements)

Numeric targets below are initial engineering objectives for staging and pilot; the product owner and operator must approve them against pilot scope before they become contractual SLOs.

| Quality | Initial target | Measurement boundary |
|---|---|---|
| Availability | 99.5% monthly for the booking API during staffed pilot hours. | Successful health-checked API requests; exclude planned maintenance only when communicated. |
| API latency | p95 under 800 ms for ordinary reads; p95 under 1.5 s for booking mutations, excluding provider checkout time. | Server request duration by route and status. |
| Booking correctness | Zero duplicate active seats; zero confirmed-without-verified-payment records. | DB invariant checks and daily reconciliation. |
| Notification creation | 99% of critical trip-state changes enqueued within 60 seconds. | Outbox event creation timestamp to worker enqueue; delivery tracked separately. |
| Tracking freshness | Rider UI marks data stale after 120 seconds without a valid update; target operator post interval around 30 seconds while active. | Server timestamp compared to client display. |
| Recovery point (RPO) | Target at most 24 hours of data loss in initial pilot; improve to a provider-supported point-in-time plan if available. | Restore exercise evidence. |
| Recovery time (RTO) | Target restore of critical booking and operator service within 8 hours for initial pilot. | Timed restore exercise. |
| Mobile stability | Agree crash-free session target before store release; target at least 99% in closed pilot. | Platform crash reporting with privacy review. |

# Repository map and runtime inventory

## Directory map

| Path | Responsibility | Notes / owner boundary |
|---|---|---|
| `apps/api/app/main.py` | FastAPI routes and workflow orchestration. | Current route layer directly constructs Supabase queries; target refactor separates router, service, repository, provider, and audit/outbox modules. |
| `apps/api/app/schemas.py` | Pydantic request and response shapes. | Use strict validation, field bounds, explicit enums, and stable error response models. |
| `apps/api/app/security.py` | Supabase bearer validation. | `current_user_id()` resolves user via `auth.get_user`. |
| `apps/api/app/config.py` | API settings and CORS allowlist. | Cached settings; currently uses API `.env` and `.env.local`. |
| `apps/api/app/supabase_client.py` | Server-side Supabase client creation. | Adds local `site-packages` path; server-only service role key. |
| `apps/api/requirements.txt` | Python requirements. | Ranged FastAPI, Uvicorn, Supabase and pydantic-settings; no lock file is present. |
| `apps/web/src/app/` | Next.js routes for rider and operator experiences. | `operator/page.tsx` contains a large operator UI; the unused nested duplicate `ticket/src/app/*` route tree was removed. |

| `apps/web/src/components/booking-experience.tsx` | Rider booking experience. | Review for demo/local-only behavior and actual authenticated API usage. |
| `apps/web/src/components/ticket-qr.tsx` | Web QR rendering. | A QR payload containing a reference/URL is not a signed credential. |
| `apps/web/src/lib/supabase/{client,server}.ts` | Browser/server Supabase clients. | Check whether direct client usage is restricted to Auth and explicitly authorized reads. |
| `apps/mobile/app/` and `App.tsx` | Expo Router app shell and screens. | Route entry points and app lifecycle. |
| `apps/mobile/src/mobile/api.ts` | Mobile API/Auth data access. | Central API boundary, token handling, request timeout/error policy. |
| `apps/mobile/src/mobile/components.tsx` | Rider experience components. | Large shared screen/component module; split by bounded feature after feature behavior is tested. |
| `apps/mobile/src/mobile/data.ts` | Static/mock journey content and local seed-like display data. | Keep demo data clearly separate from API-backed production state. |
| `apps/mobile/src/mobile/types.ts` | UI/shared mobile types. | Prefer generated/shared API contract types. |
| `packages/types/src/index.ts` | Cross-client domain interfaces. | Current manually maintained TypeScript shapes; generate or contract-test against API schemas. |
| `packages/ui/src/index.ts` | Shared UI tokens/content. | Does not replace platform-specific accessibility validation. |
| `supabase/migrations/` | Ordered SQL schema and policy changes. | 18 migrations in current inventory; never rewrite applied production files. |
| `supabase/config.toml`, `supabase/seed.sql` | Local Supabase configuration and sample data. | Seed must remain synthetic and must never be applied to production. |
| `scripts/seed_live_preview.py` | Preview schedule seeding helper. | Run only against an explicitly approved non-production project. |

## Current technology stack

| Layer | Declared / evidenced technology | Version evidence | Target practice |
|---|---|---|---|
| Rider/operator web | Next.js App Router, TypeScript, React, Tailwind CSS v4, Bootstrap package present. | Next 16.4.3, React 19.3, TypeScript 5. | Pin Node major and lockfile; use one styling system per page; build in CI. |
| Mobile | Expo Router, React Native, TypeScript, AsyncStorage, Expo Location, QR generation. | Expo ~58.0.22, React Native 0.88.1, TypeScript ~6.0.3. | EAS or approved native build pipeline; secure token storage; device matrix. |
| API | Python FastAPI, Pydantic Settings, Supabase Python client, Uvicorn. | Requirements ranges: FastAPI >=0.115,<1; Uvicorn >=0.30,<1; Supabase >=2,<3; pydantic-settings >=2,<3; Python >=3.12 per README. | Create locked Python dependency artifact; run as non-root behind TLS reverse proxy; production server workers and health checks. |
| Database | Supabase-managed PostgreSQL. | Local Supabase CLI/Docker; SQL migrations dated 2026-10-30 through 2026-11-27. | Use separate projects per environment, reviewed RLS, backups and migration rehearsal. |
| Identity | Supabase Auth. | OTP flow and API token validation in code. | Production OTP provider, abuse controls, MFA decision, account lifecycle. |
| Object storage | Supabase Storage private `rider-avatars` bucket. | Migration seeds private bucket. | Validate Storage RLS, signed URL TTL, malware/content checking, deletion lifecycle. |
| Local infra | Docker Desktop + Supabase CLI. | README. | Separate compose and cloud environment configuration; never share local secrets. |
| API docs | FastAPI Swagger UI (`/docs`), ReDoc (`/redoc`), and OpenAPI schema (`/openapi.json`) are available outside production and disabled when `APP_ENV=production`. | `apps/api/app/main.py`, API README. | Keep docs disabled in production unless an authenticated, approved contract publication path is implemented; publish a versioned contract for client integration. |
| Payments | None integrated in current repo. | Booking API sets confirmed directly. | Provider adapter, signed webhooks, reconciliation, refunds, idempotency, merchant-of-record decision. |
| Push / SMS | No production delivery provider evidenced. | In-app notification rows only; demo OTP. | Provider abstraction and durable outbox / retry. |

**Version governance.** Dependency declarations and `package-lock.json` establish development inputs, not a guaranteed supported matrix. Each release should record exact Node, npm, Python, Expo, Xcode / Android SDK, Supabase CLI, database image, and dependency lock versions. Upgrade one platform boundary at a time; run the full regression matrix.

# Architecture and trust boundaries

## Logical context

![SholGo current application boundary and target provider integrations](assets/sholgo-system-context.png)

| Boundary | Components | Data crossing boundary | Required control |
|---|---|---|---|
| Public client | Web browser and rider app | Public schedules; rider session token; booking, profile, support requests. | HTTPS, minimal client state, no privileged credentials. |
| Operator client | Next.js operator pages | Operator actions, manifest, sensitive passenger details, tracking updates. | Per-user identity + role + operator/route scope; no shared production key. |
| API service | FastAPI application | Bearer validation; trusted mutations and privileged Supabase operations. | Server-side secrets, schema validation, authorization, request IDs, rate limits. |
| Data service | Supabase Auth, Postgres, Storage | User identity, booking and passenger details, trip updates, support, avatars, audit. | RLS per table/action; private storage; encryption and backup. |
| Payment service (target) | Approved provider + SholGo payment adapter/webhook | Payment intent/reference, amount/currency, provider events and settlement status. | Signature verification, replay protection, idempotency, reconciliation. |
| Messaging providers (target) | SMS/WhatsApp/email/push | Minimum recipient and message data necessary. | Consent, provider DPA, rate limits, redaction, retry and retention. |

## Current request path

1. Web or mobile reads the public API base URL from `NEXT_PUBLIC_API_URL` / `EXPO_PUBLIC_API_URL` and configures Supabase Auth with public URL + publishable key.
2. Rider authenticates with Supabase; client obtains an access token.
3. Client sends `Authorization: Bearer <access-token>` to FastAPI for rider-scoped actions.
4. FastAPI validates the token with Supabase Auth, obtains the canonical user UUID, and constructs a server Supabase client with `SUPABASE_SERVICE_ROLE_KEY`.
5. API reads/writes PostgreSQL/Storage through the Supabase client. Service-role access bypasses RLS; API must enforce every ownership and purpose check explicitly.
6. Operator requests currently include `X-Operator-Key`, compared to one shared environment secret.

## Target deployment topology

**Development:** developer workstation → Next web/mobile dev servers and local FastAPI → local Supabase stack in Docker.

**Staging:** separate web deployment, API service, Supabase project/database/storage, provider sandboxes, staging domain, synthetic test data, restricted staff accounts, monitoring and restore practice.

**Production:** TLS reverse proxy/CDN → web application; TLS reverse proxy → API container/service; API → production Supabase project; verified webhook ingress → API payment handler; API/outbox worker → approved communication provider; central telemetry and backup destination. Production is a target topology, not an existing deployment claim.

## Scaling and failure isolation

- FastAPI remains stateless and horizontally scalable; session identity is verified on each request or via short-lived verified claims only after documented key/JWKS validation is implemented.
- Supabase/Postgres enforces seat uniqueness and transactional booking finalization. In-process locks are not sufficient across multiple API replicas.
- Tracking updates are latest-state operational data; use an append-only history/retention design only if business or legal requirements need it. Do not store high-frequency coordinates forever by default.
- Notifications are post-commit side effects. Store an outbox row in the same database transaction and deliver asynchronously with deduplication.
- Payment webhooks may be delivered more than once and out of order; provider event IDs and valid transitions are required.
- If an external provider is unavailable, expose degraded functionality explicitly (e.g. no new online payments) while preserving ticket access and operator fallback.

# Identity roles and access control

## Current authentication

`current_user_id()` uses FastAPI HTTP Bearer credentials, calls `get_supabase().auth.get_user(token)`, and derives the UUID from the verified `response.user.id`. Invalid or expired credentials return 401. Public schedule and service-alert endpoints currently require no rider token.

The repository documents a demo OTP `1234` for local development. This is not production authentication. Production requires an approved SMS or WhatsApp delivery provider, OTP expiry and attempt limits, resend throttling, abuse controls, phone-change/recovery flow, account deletion, and device acceptance evidence.

## Target principal model

| Principal | Authentication | Scope | Example permissions |
|---|---|---|---|
| Anonymous visitor | None | Public catalog and active public alerts only. | View bookable departure data; no passenger/contact fields; no direct coordinates. |
| Rider | Supabase Auth access token | Own profile, booking, saved journeys, notifications, support and refund request. | Read own; create allowed request; update only own preferences. |
| Operator dispatcher | Individual staff identity (IdP/Supabase Auth + membership record) | Assigned operator and routes. | Create/update assigned departures; publish scoped alerts; update trip status. |
| Boarding staff | Individual staff identity | Assigned departure(s) and manifest necessary for boarding. | Validate ticket; set check-in/boarded/no-show; no refund decision by default. |
| Support agent | Individual staff identity | Support queue, minimum passenger and trip data. | Triage and resolve case; cannot alter fare or settle refund. |
| Finance reviewer | Individual staff identity | Payment/reconciliation/refund records. | Review and approve defined financial actions; no secret or raw card access. |
| Platform administrator | Strong identity, MFA, approval | Organization and role management. | Invite/revoke staff, approve roles, configuration change with audit. |
| Service identity | Managed API/provider credentials | Specific service purpose. | Supabase service role server-side; payment webhook signing secret; storage operations. |

## Required authorization controls

- Replace `OPERATOR_ACCESS_KEY` with staff sessions; treat the current key as a temporary development convenience only.
- Require MFA or a documented risk-approved alternative for privileged production staff.
- Store operator membership and permissions as data; check active membership, organization, route assignment, and action on every API call.
- Deny by default. Record role grants, removals, failed privileged requests, and high-impact configuration changes.
- Require a second authorized reviewer for refunds above a management-defined threshold and for changes to payment account / commission configuration.
- Rate limit OTP, booking creation, QR validation, support submission, and webhook endpoints separately.
- Never trust `operator_id`, `passenger_id`, actor ID, fare, status, or ownership from a client payload without server-side comparison.

## Access matrix

| Resource | Anonymous | Rider | Boarding staff | Dispatcher | Support | Finance/admin |
|---|---|---|---|---|---|---|
| Stops/routes/bookable trips | Read public allowlisted fields | Read | Read | Read/update assigned | Read minimal | Read; admin changes controlled |
| Passenger profile | None | Own only | None unless boarding policy requires | None | Minimum for assigned case | Limited approved purpose |
| Booking/ticket | None | Own only | Selected trip manifest | Assigned operational fields | Case-related fields | Payment/reconciliation fields |
| Live coordinates | None | Own eligible ticket only | Assigned active trip | Assigned trip update | None by default | No routine access |
| Support request | None | Own only | None | None by default | Assigned queue | Audit / escalation |
| Refund review | None | Own request only | None | Request visibility only | Assist | Review/approve; settlement separate |
| Audit log | None | None | Own activity only if needed | Assigned operator activity | Relevant activity | Authorized read/export; append-only writes |
| Avatar object | None | Own private object | None | None | None | Restricted support tooling only |

# Data model and migration ownership

## Current entities

| Entity | Key attributes / relationships | Current policy / concern |
|---|---|---|
| `auth.users` | Supabase-managed identity; canonical user UUID. | Auth provider and account lifecycle configuration is external to SQL migration. |
| `profiles` | `id → auth.users`, name/phone, emergency info, language and alerts, passenger/seat preferences, `avatar_path`. | Own-row policies for browser reads/updates exist; private fields must not be exposed to other users. |
| `stops` | Name, city, optional coordinates; unique `(name, city)`. | Public SELECT policy. Validate coordinate pair and canonical names. |
| `routes` | City/intercity type, code, origin/destination stop IDs, operator name. | Public SELECT. Current operator trip create upserts route by public code; authorize route ownership before reuse/update. |
| `trips` | Route, departure/arrival, fare_etb, coach, capacity, bookability; later journey status, GPS, ETA, progress, freshness. | New migration removes the broad direct public SELECT and grants; public API catalog omits tracking fields, while rider tracking checks booking ownership. Verify all deployed grants and policies after migration. |
| `bookings` | Reference, rider, trip, seat, passenger data, total, booking status, payment status, boarding status and timestamps. | Unique `(trip_id, seat_number)` applies to all records, including cancelled rows; may prevent rebooking a canceled seat. API uses service role. New payment-status migration defaults existing rows to `unverified`; only verified payment may enter the boarding flow. |
| `seat_holds` | Trip, normalized seat, passenger, unique token, expiry. | Holds protected by RLS; hold RPC uses an advisory transaction lock and can be executed only by the service role. |
| `trip_seats` | Per-trip seat label, row/column position, category, blocked state and operator reason. | RLS enabled with no direct client policy; the API returns only status/position. Database RPC protects seats attached to active bookings or holds and lets the service role update layout. |
| `notifications` | Rider/operator audience, optional recipient, kind/text, booking/trip refs, read timestamp. | Rider own-read policy; API writes as service role. No outbox/delivery status. |
| `service_alerts` | Route/type scope, severity, text, active flag, timestamps. | Public SELECT of active alerts; no edit/deactivate API and no expiry field yet. |
| `saved_journeys` | Rider, key, JSON snapshot, alerts flag. | Own SELECT policy; API is owner-filtered. Validate JSON size/schema and avoid arbitrary PII. |
| `refund_requests` | Unique booking, rider, reason, review status/note, reviewer time. | Rider own SELECT. `approved` is review state only; no actual provider settlement record. |
| `support_requests` | Rider, optional booking, category, message, status, operator note, timestamps. | Rider own SELECT. API operator read/update; no individual actor identity or assignment / SLA columns. |
| `operator_audit_log` | Identity sequence, actor type/ID, action, resource, metadata, time. | Append-only trigger against UPDATE/DELETE; service-role insert bypasses RLS, current API writes best-effort; actor ID not set from shared key. |
| `rider-avatars` bucket | Private object path `<user_id>/avatar.<extension>`. | Bucket set private; review object policies, size/content scanning, old-object deletion, signed URL behavior. |

## Target data model additions

Before production payments and multi-operator onboarding, add reviewed migrations for:

- `operators` and `operator_memberships` with active status, role, route/departure grants, invitation and revocation timestamps.
- Payment `payment_intents` or equivalent with booking-group ID, provider, provider reference, amount in minor units, ISO currency, current state, idempotency key, timestamps, and safe metadata.
- `payment_events` immutable provider event IDs, payload digest, verified state, received/processed timestamps, result, and retry/error classification; do not retain full sensitive webhook body without purpose.
- `booking_groups` and `booking_passengers` if multi-passenger checkout must be all-or-nothing; preserve one ticket/seat identity per passenger while linking to one checkout/payment.
- Durable `outbox_events` for notifications, operator audit, payment follow-up, and analytics. Unique event key plus processing lease and retry metadata.
- `refund_settlements` or provider transaction records so review status is not confused with settled funds.
- `request_idempotency` or entity-level idempotency keys for booking/payment writes with a constrained retention period.
- Explicit `service_alerts.starts_at`, `ends_at`, `resolved_at`, `created_by`, `updated_by`; add scope indexes.
- `operator_audit_log.actor_id` FK to staff principal or stable service identity; add request ID and before/after digest where appropriate.
- Optional `operator_id` foreign keys on routes/trips/bookings plus ownership checks for multi-operator operation.

## Money and time rules

- Current storage uses `fare_etb numeric(10,2)`. Before adding other currencies or settlement providers, decide money representation. Preferred payment model: integer minor units + ISO 4217 currency per amount; if ETB precision rules require a different exponent, encode it through an explicit currency metadata table.
- Never calculate totals from binary floating-point. Validate server-side decimal arithmetic and provider minor-unit conversion.
- Persist timestamps as `timestamptz` in UTC. Display in the explicitly selected local time zone; store departure local-zone context if future routes cross zones.
- Validate `arrival_at > departure_at`, `capacity > 0`, fare nonnegative, seat normalization, location coordinate ranges, and immutable booking reference uniqueness.

## Migration procedure

1. Add a new timestamped SQL migration; do not edit an already shared migration.
2. Keep it transactional where supported and make rerun behavior explicit (`IF NOT EXISTS` only where it does not hide an invalid partial state).
3. Add constraints and indexes based on query plan and data volume; avoid locking large live tables for long periods.
4. Add/modify RLS and grants in the same reviewed migration as table exposure changes.
5. Test from an empty local database and from a database at the current migration head.
6. Test role allow/deny behavior with anon, authenticated rider A, rider B, staff role, and service role.
7. Capture a before-deploy backup; run migration on staging; verify generated schema and app compatibility.
8. For destructive changes, use expand → dual-read/write → backfill → switch → contract in separate releases.
9. Record migration ID, duration, operator, database version, verification output, and recovery plan.

# API catalog and contract rules

## Current conventions

- Base prefix: `/api/v1`.
- Rider auth: `Authorization: Bearer <Supabase access token>`.
- Operator auth: `X-Operator-Key` (shared key; must be replaced before production).
- Request validation: Pydantic models in `apps/api/app/schemas.py` for most writes.
- API server: FastAPI / Uvicorn; Swagger UI, ReDoc, and OpenAPI are available outside production and disabled in production.
- CORS: comma-separated `ALLOWED_ORIGINS`; current default includes localhost web and Expo development origin.
- Response payloads mix Pydantic models and Supabase-shaped dictionaries. Target: stable response envelope, documented errors, and generated client types.

## Current endpoint map

| Method and path | Auth | Purpose | Important behavior / concern |
|---|---|---|---|
| `GET /api/v1/health` | Public | API liveness. | Confirms only that the API process responds; does not prove database readiness. |
| `GET /api/v1/ready` | Public | Check Supabase `trips`, `bookings.payment_status`, and `trip_seats`. | Returns 503 if database connectivity or required schema is unavailable; expose through deployment readiness checks. |
| `GET /api/v1/trips` | Public | List bookable trip catalog and related route/stop fields, with current available-seat counts. | Counts exclude booked, held, and operator-blocked seats; bounded to 200 trips. Live tracking fields are served only through owner-checked booking tracking. |
| `GET /api/v1/trips/{trip_id}/seats` | Public | Return the configured seat position and available, booked, held, or unavailable status for every seat. | Booked/held/blocked seats remain visible but cannot be selected. Contains no rider data or private block reason; status is advisory until the hold RPC succeeds. |
| `GET /api/v1/service-alerts` | Public | List active notices, up to 50. | Active-only DB policy; expiry/target audience still needed. |
| `GET /api/v1/operator/trips` | Shared operator key | Operator trips, seat layout, and nested booking manifest, latest 50. | Includes passenger name/phone; require per-operator/trip scope, pagination, and audit read events if policy requires. |
| `GET /api/v1/operator/notifications` | Shared operator key | Operator inbox. | One shared audience; assignment/roles not supported. |
| `POST /api/v1/operator/notifications/{id}/read` | Shared operator key | Mark operator notification read. | Actor identity absent. |
| `GET /api/v1/operator/audit-log` | Shared operator key | Latest 100 audit records. | Fixed limit; no filtering/pagination; access shared. |
| `POST /api/v1/operator/trips` | Shared operator key | Upsert route/stops, create trip, and configure its seat layout. | Multi-query write is not atomic; route upsert by code can alter/reuse another route. |
| `PATCH /api/v1/operator/trips/{id}/seats` | Shared operator key | Configure labels, row/column arrangement, accessible category, and withheld seats with maintenance/company/accessibility/other reasons. | Database rejects removing/moving/withholding a seat tied to an active booking or hold; action is audited. Riders only receive the unavailable status. |
| `PATCH /api/v1/operator/trips/{id}/status` | Shared operator key | Pause or reopen booking. | Does not check departure state or notify booked riders. |
| `PATCH /api/v1/operator/trips/{id}/tracking` | Shared operator key | Status, label, ETA, progress, optional coordinates. | Updates row then best-effort creates inbox notifications; no rate/freshness/outbox control. |
| `POST /api/v1/operator/service-alerts` | Shared operator key | Publish alert; best-effort saved-route notices. | No update/resolve route, expiry, or notification outbox. |
| `POST /api/v1/operator/tickets/validate` | Shared operator key | Resolve QR URL/reference in selected trip. | Requires confirmed + succeeded payment; rejects canceled, already-boarded, and no-show records. QR remains an unsigned reference. |
| `PATCH /api/v1/operator/bookings/{id}/boarding` | Shared operator key | Advance payment-verified booking through boarding states. | Compare-and-set prevents concurrent overwrite; no reset/correction, individual actor, or supervisor approval yet. |
| `GET /api/v1/rider/notifications` | Rider token | Rider inbox; max 50. | Aliases `/notifications`; both present. |
| `POST /api/v1/rider/notifications/{id}/read` | Rider token | Mark owned rider notice read. | Aliases `/notifications/{id}/read`. |
| `GET /api/v1/notifications` | Rider token | Rider inbox. | Duplicated route functionality. |
| `POST /api/v1/notifications/{id}/read` | Rider token | Mark owned rider notice read. | Duplicated route functionality. |
| `GET /api/v1/support-requests/me` | Rider token | Rider's support requests. | Owner filter in query. |
| `POST /api/v1/support-requests` | Rider token | Create support request. | Supplied booking ID is UUID-validated and owner-checked; response contains only rider-safe fields. Support workflow still lacks assignment, staff roles, and status history. |
| `GET /api/v1/operator/support-requests` | Shared operator key | List all cases and selected booking data. | No paging, assignment, or field minimization. |
| `PATCH /api/v1/operator/support-requests/{id}` | Shared operator key | Update status and note. | No explicit 404 before update but returns 404 if empty; actor and allowed transition missing. |
| `POST /api/v1/bookings` | Rider token | Booking endpoint reserved for the future payment-finalization flow. | Returns 503 in every environment until verified provider settlement is implemented; no booking row is written. |
| `POST /api/v1/seat-holds` | Rider token | Create five-minute hold through `hold_seat` RPC. | RPC checks active booking and uses advisory transaction lock; verify grants and expiry load. |
| `DELETE /api/v1/seat-holds/{token}` | Rider token | Release rider-owned hold. | Owner filter present; idempotent delete. |
| `GET /api/v1/bookings/me` | Rider token | List own bookings with trip status. | Paginate; response join includes tracking columns. |
| `GET /api/v1/bookings/{id}/tracking` | Rider token | Return booking-scoped trip and location state. | Ownership filter exists; align with RLS and response projection. |
| `PATCH /api/v1/bookings/{id}/cancel` | Rider token | Cancel own booking when >2 hours before departure. | Fixed two-hour cutoff; policy is hard-coded; payment/refund effect not atomic. |
| `POST /api/v1/bookings/{id}/refund-request` | Rider token | Create/upsert refund review after cancellation. | Review record only; actual provider refund is not performed. |
| `GET /api/v1/operator/refund-requests` | Shared operator key | List refund requests. | PII-bearing fields; limit/paging, permissions, and reconciliation required. |
| `PATCH /api/v1/operator/refund-requests/{id}` | Shared operator key | Mark reviewing/approved/rejected and notify rider. | Approval is not settlement; no actor and no provider call. |
| `GET /api/v1/profile` | Rider token | Own profile and signed avatar URL. | Private storage; signed link TTL 1 hour. |
| `PATCH /api/v1/profile` | Rider token | Update own preferences. | Pydantic fields constrain values; validate contact/emergency consistency and audit privacy-sensitive changes. |
| `POST /api/v1/profile/avatar` | Rider token | Upload base64 JPEG/PNG/WebP up to 5 MiB. | Check file type by bytes, image dimensions, memory limits, rate limit, malware policy, and old-object cleanup. |
| `GET /api/v1/saved-journeys` | Rider token | List owned saved journey snapshots. | Snapshot schema and JSON bounds required. |
| `POST /api/v1/saved-journeys` | Rider token | Upsert owned journey key/snapshot. | JSON schema/size and canonical key rules required. |
| `PATCH /api/v1/saved-journeys/{id}` | Rider token | Toggle alerts. | Owner filter present. |
| `DELETE /api/v1/saved-journeys/{id}` | Rider token | Delete owned saved journey. | Owner filter present. |

## Target API contract

Organize API into versioned resource routers and service modules:

```text
apps/api/app/
  main.py                     # app lifecycle, middleware, router mounting
  api/v1/{health,trips,auth_proxy,bookings,payments,profiles,notifications,
          support,refunds,operator_trips,boarding,service_alerts,webhooks}.py
  core/{config,logging,errors,security,rate_limit,request_context}.py
  domain/{booking,payment,boarding,refund,tracking,operator}.py
  repositories/{booking,payment,trip,profile,...}.py
  providers/{payments/<provider>,otp/<provider>,messaging/<provider>}.py
  workers/{outbox,settlement_reconciliation,hold_expiry}.py
  tests/{unit,integration,contract,security}/
```

Contract rules:

- Prefix resource routes `/api/v1`; keep provider callbacks at a dedicated, documented webhook path.
- Require `Content-Type: application/json` for writes; enforce maximum body size and request timeout.
- Include a correlation/request ID in response header, structured logs, and durable transaction metadata.
- Use explicit error schema: `{code, message, request_id, field_errors?}`. Never expose SQL, stack trace, service key, or provider secret.
- Return `401` for missing/invalid identity, `403` for authenticated but unauthorized, `404` for not visible/not found, `409` for state/seat conflict, `422` for schema/business validation, `429` for rate limit, `503` for dependency outage. Do not use `404` to hide a payment state if support needs a safe authenticated recovery flow; define deliberately.
- Use cursor or bounded page-size pagination for manifests, bookings, notifications, support, and audit history.
- Version destructive contract changes; make additive optional fields backward-compatible for app-store release lag.
- Generate OpenAPI from FastAPI and validate TypeScript shared/client types against it in CI.

## Target lifecycle endpoints

| Method and path (target) | Principal | Purpose / invariants |
|---|---|---|
| `GET /api/v1/trips?origin_id=&destination_id=&service_type=&date=&cursor=` | Public | Filtered/paginated catalog; safe projection only; no tracking coordinates. |
| `GET /api/v1/trips/{trip_id}/seats` | Public or rider | Seat availability snapshot; explicitly advisory until a hold succeeds. |
| `POST /api/v1/seat-holds` | Rider | Create a hold with idempotency key; validate trip and seat. |
| `DELETE /api/v1/seat-holds/{hold_id}` | Owning rider | Release a live hold; repeated release is safe. |
| `POST /api/v1/booking-groups` | Rider | Validate all passengers/seats and create one pending group/payment intent atomically. |
| `GET /api/v1/booking-groups/{id}` | Owning rider | Read authoritative state; supports recovery after timeout/deep link. |
| `GET /api/v1/bookings/me?cursor=` | Rider | Cursor-paginated own tickets; no cross-rider joins. |
| `GET /api/v1/bookings/{id}/ticket` | Owning rider | Return ticket payload and receipt once paid/eligible. |
| `GET /api/v1/bookings/{id}/tracking` | Owning eligible rider | Return trip updates and fresh/stale location only while policy allows. |
| `POST /api/v1/bookings/{id}/cancellation` | Owning rider | Quote policy/refund outcome, accept cancellation, then process idempotently. |
| `POST /api/v1/bookings/{id}/refund-requests` | Owning rider | Open review request; response explicitly distinguishes review from settlement. |
| `GET /api/v1/payments/{payment_id}` | Owning rider / finance role | Read payment state and safe provider reference. |
| `POST /api/v1/webhooks/payments/{provider}` | Provider signature | Validate raw callback, persist unique event, process allowed transition. |
| `GET /api/v1/operator/departures?date=&status=&cursor=` | Dispatcher / boarding staff | Assigned organization/route scope; least-data manifest. |
| `POST /api/v1/operator/departures` | Dispatcher | Create departure under owned route with transaction and audit. |
| `PATCH /api/v1/operator/departures/{id}` | Dispatcher | Update permitted schedule fields with version/conflict control. |
| `POST /api/v1/operator/departures/{id}/pause-booking` | Dispatcher | Stop new sales without deleting existing tickets. |
| `POST /api/v1/operator/departures/{id}/cancel` | Elevated dispatcher | Explicit cancellation workflow, affected rider list, notice, and refund decision. |
| `POST /api/v1/operator/departures/{id}/tickets/validate` | Boarding staff | Trip-bound validation; atomic response classification and replay protection. |
| `POST /api/v1/operator/bookings/{id}/boarding-transitions` | Boarding staff / supervisor | Enforce permitted state transitions and actor-attributed audit. |
| `POST /api/v1/operator/departures/{id}/tracking` | Authorized operator device | Validate active trip, role, timestamp, coordinates, rate and stop-sharing state. |
| `POST /api/v1/operator/service-alerts` | Dispatcher | Create scoped, expiring notice and outbox event. |
| `PATCH /api/v1/operator/service-alerts/{id}` | Dispatcher | Update/resolve alert; append history and notify affected riders. |
| `GET /api/v1/operator/support-requests?status=&cursor=` | Support role | Assigned queue, minimum necessary data, field-level role enforcement. |
| `PATCH /api/v1/operator/support-requests/{id}` | Assigned support role | Status/response transition, SLA timestamps and audit. |
| `GET /api/v1/operator/refund-requests?status=&cursor=` | Finance role | Review queue with provider settlement state separated. |
| `POST /api/v1/operator/refund-requests/{id}/decision` | Finance approver | Approval/rejection; maker-checker rule where amount exceeds threshold. |
| `GET /api/v1/operator/audit-log?resource=&actor=&cursor=` | Auditor/admin | Filtered, paginated, read-only event history. |

The paths above are target design guidance and are not claims that endpoints already exist. The implementation issue should explicitly note any version or path chosen differently.

# End to end workflows

## Authentication and session refresh

### Current flow

1. Rider client calls Supabase Auth OTP endpoint or provider-backed sign-in.
2. Demo configuration may accept OTP `1234`; README explicitly says this does not send an SMS/WhatsApp message and must not be used in production.
3. Supabase returns access/refresh tokens. Mobile stores credentials in Expo SecureStore; legacy AsyncStorage sessions are migrated into SecureStore and removed from the unencrypted record. AsyncStorage keeps only phone/user ID metadata. The browser uses its Supabase client session; review secure HttpOnly cookie behavior before production deployment.
4. API receives bearer access token, calls Supabase Auth `get_user`, and trusts only the returned user ID.
5. Expired/invalid token yields 401; client should refresh through Supabase and retry a read once. Do not replay a non-idempotent write unless it has an idempotency key.

### Target production flow

1. Normalize phone to E.164; apply per-phone, IP/device, and destination rate limits; respond uniformly to avoid account enumeration.
2. Generate provider challenge with expiry, retry and attempt limits in the identity provider; do not persist raw OTP in app logs or analytics.
3. Verify OTP, issue session, store credentials in platform-appropriate secure storage (mobile SecureStore/keychain; web secure HttpOnly cookies when architecture allows).
4. Validate identity and current account status on every privileged operation; apply token audience/issuer/expiry constraints.
5. On logout or account deletion, revoke/expire tokens per provider capability, clear local ticket/session cache as defined, and preserve legally required financial record separately under policy.
6. Add phone change, lost device, refresh-token theft, blocked account, and deletion acceptance cases.

## Search and trip discovery

1. Client validates required origin, destination, date, and service type, then requests `GET /api/v1/trips` or target filtered search query.
2. API selects only public safe fields; server filters bookable trips and future dates; results sort by departure time and use bounded pagination.
3. API joins public route/stop references. It does not expose passenger rows, operator private notes, emergency details, or live coordinates to anonymous users.
4. Client formats timestamps with correct local time zone and currency; an empty list, unavailable API, stale schedule, and invalid search receive distinct states.
5. For production, cache public catalog briefly at edge only if cache invalidation and operator pause behavior are correct.

## Seat selection and hold

1. Client retrieves seat availability for one trip; availability is advisory until a hold succeeds.
2. Client normalizes seat label (trim + uppercase) and posts trip ID plus seat.
3. API validates authenticated rider, trip bookability, departure cutoff, seat within coach/capacity map, and rate limit.
4. PostgreSQL `hold_seat` RPC takes transaction-scoped advisory lock on trip+normalized seat, verifies the seat exists and is not operator-blocked, removes expired holds, rejects active booking, and upserts a hold only if expired or same rider.
5. Unique `(trip_id, seat_number)` on `seat_holds` prevents two current hold rows; five-minute expiry is returned.
6. Client starts a visible countdown and refreshes seat state when another rider wins. It never assumes hold if API timed out; query/retry with idempotency key.
7. Release hold on explicit cancel; expire through DB function/cleanup schedule. Cleanup must not delete non-expired hold and must be safe across replicas.
8. Booking finalization consumes exact hold token, exact rider, trip, seat, and unexpired timestamp in the same transaction as payment confirmation.

**Current gap:** hold is optional on `POST /bookings`; there is a separate availability race between hold verification and booking insert because those operations are not one transaction. Target must close it with a single SQL function/RPC or transaction boundary.

`trip_seats` stores each departure's label and visual position, with an optional standard/accessibility category and operator-only block reason (`maintenance`, `company`, `accessibility`, or `other`). Riders see booked and held seats as disabled, and blocked seats as unavailable without the internal reason. Operators configure rows with comma-separated positions and `-` aisle/empty cells; seat labels and positions can be changed before use. The database refuses to remove, move, or block a seat with a pending/confirmed booking or active hold. Existing trips are backfilled in a 2 + aisle + 2 pattern. Apply migration `20261127000004_trip_seat_inventory.sql` before deploying this API. The seat map is deliberately advisory; PostgreSQL's hold RPC makes the final availability decision.

## Booking and checkout (target)

![Target paid-booking lifecycle](assets/sholgo-booking-lifecycle.png)

1. Client sends trip ID, held seat(s), passenger details, booking group idempotency key, and approved checkout choice. Client total is ignored.
2. API re-reads active trip, current server fare, bookability, seat capacity, hold ownership and expiry, cancellation rules, and inventory in one transaction.
3. API creates `booking_group` / pending booking rows and a durable payment intent using immutable fare snapshot; returns safe provider checkout instructions and expiry.
4. Client opens approved provider checkout. It cannot mark its own payment or ticket as successful.
5. Webhook handler validates provider signature over raw bytes, timestamp/replay window, provider account, amount, currency, intent/reference, and event ID. Store event ID with unique constraint before applying.
6. Transaction changes payment to `succeeded` only for valid allowed transition, finalizes all seat bookings exactly once, consumes holds, writes receipt/ticket payload metadata, inserts audit/outbox records.
7. Duplicate webhook returns successful acknowledgement after confirming event already processed; it does not duplicate bookings, ledger entries, or notices.
8. Browser return/deep link asks API for status; it is informational and cannot be the authoritative payment proof.
9. If callback is absent/unknown, leave state pending/unknown, do a provider status query and periodic reconciliation. Do not issue a paid ticket until verified.
10. If payment succeeds after hold expiry or inventory conflict, use a defined compensation path: secure seat reacquisition, alternate seat approval, or full provider refund; never silently mark unavailable seat paid.

## Ticket retrieval and offline use

1. Rider opens My Trips and API returns only own bookings plus safe trip/ticket fields.
2. Current behavior: web/mobile history can render booking reference and trip details, but payment verification is absent and no boarding QR is shown. Target behavior: after verified settlement and finalization, render a signed/opaque trip-bound ticket credential.
3. Cache the minimum ticket view on device for offline access, encrypted using platform secure storage or an approved local DB; set expiry and logout/delete behavior.
4. QR payload in current baseline is a URL/reference that operator types or pastes. Target should use a signed, short-claim token or random opaque lookup value, include booking and trip binding, and avoid PII.
5. Offline ticket display is not the same as offline validation. If the boarding device is offline, use a signed manifest snapshot with expiry, local replay prevention and later reconciliation, or require a documented manual fallback. The business must select one model.
6. A screenshot or copied QR cannot be treated as one-time secure boarding unless server/shared device records the first accepted use. Define allowed correction and supervisor override path.

## Boarding and ticket validation

1. Staff authenticates with an individual account and selects a departure assigned to them.
2. Client scans QR or submits booking reference and trip ID.
3. API checks staff permission, trip assignment, booking belongs to trip, booking/payment status is eligible, cancellation/refund state, date/window, and previous boarding state.
4. API returns minimum passenger/seat details and `valid`, `already_boarded`, `cancelled`, `wrong_trip`, `payment_pending`, or `not_found` result.
5. Staff confirms passenger and records `checked_in` then `boarded`. One SQL transaction updates status, timestamps, actor, and audit/outbox.
6. Concurrent validation is guarded by row lock / conditional transition; only one request can move `checked_in → boarded` successfully.
7. `no_show` is permitted only after configured boarding cutoff and supervisor/role rule; transitions are audited and reversible only by an approved correction reason.

## Cancellation refund and support

1. Rider sees cancellation cutoff and fee/refund calculation before confirmation, derived from operator contract and market policy.
2. API locks booking and checks owner, current state, trip departure in UTC, and policy version.
3. Cancellation creates durable state and, if payment exists, refund request/intent as a distinct provider operation; never conflate “request submitted,” “approved,” and “settled.”
4. Provider refund event or provider query confirms settlement; API stores provider reference and amount; finance report reconciles to settlement batch.
5. Rider receives a durable in-app update plus configured channel; failed notification does not reverse valid cancellation.
6. If a support case includes a booking ID, the create route UUID-validates it and confirms it belongs to the authenticated rider; a missing or other-rider booking returns the same 404 response. The route returns only rider-safe fields. Automated rider A/B denial and mobile/web workflow evidence remain required.
7. Case has owner, priority, SLA, status, timeline, private operator notes, rider-visible response, and closure reason. Only authorized agents see details.

## Operator departure administration

The operator dashboard payment total now sums only confirmed bookings whose payment status is `succeeded`; seats and booking records remain listed for operational reconciliation. This is a status-based interim total, not a provider/ledger-reconciled financial report, and should not be used for accounting or settlement.

1. Dispatcher signs in; API verifies individual role, operator, and route scope.
2. Create/edit form validates stop identity, route code, service type, departure/arrival, time zone, fare, coach seat map/capacity, schedule validity, and duplicate departures.
3. API uses a transaction: create/reuse operator-owned route, insert trip, record audit event and notification/outbox if needed.
4. Pause-booking operation prevents new holds/bookings while preserving confirmed tickets; operators must select rider notice / cancellation consequence where trip itself changes.
5. Departure cancellation is a distinct state transition from “bookability paused”; it triggers rider case/payment workflow and cannot silently delete the trip.
6. Manifest views use pagination and minimum necessary passenger data; exports are audited and role-restricted.

## Live trip tracking

1. Authorized staff selects an active trip and grants location permission on an approved device.
2. Client posts journey status, progress, ETA, label and coordinates at agreed interval only during the trip.
3. API validates staff-to-trip scope, coordinate bounds, timestamp freshness, physically plausible movement, request rate, and active trip state.
4. API persists latest location / status and optional history per approved retention policy; `tracking_updated_at` is server-derived.
5. Rider endpoint requires booking ownership and returns safe location fields only for that trip.
6. Client shows last-update time and stale status; no location is represented as live if older than threshold.
7. Staff can stop sharing, trip arrival ends collection automatically, and retention job removes data at policy cutoff.
8. Current public `trips` SELECT policy was created before tracking columns; review direct Supabase access to later-added GPS fields. API-level ownership check does not protect direct table reads.

## Alerts and notifications

1. Operator alert is scoped to route/service type and includes severity, start, end/expiry, title, detail, creator and update history.
2. API commits alert and outbox event atomically.
3. Outbox worker resolves eligible rider recipients using owned booking/saved journey; it deduplicates per alert and rider.
4. In-app inbox is source of truth; push/SMS/email are delivery channels with consent and retry.
5. Provider errors use bounded exponential backoff and dead-letter/review queue; do not retry permanently invalid phone/token indefinitely.
6. Event payload contains references and minimal copy, not full passenger profile, payment details, or unneeded GPS.
7. Rider preferences control optional alert categories. Safety/transaction notices may have different legal and consent basis; counsel and provider terms determine.

# Booking seat hold payment and refund state design

## Separate state machines

| Domain | Proposed states | Notes |
|---|---|---|
| Seat hold | `active → consumed`; `active → released`; `active → expired` | Hold token bound to rider/trip/seat; only server/database changes state. |
| Payment | `created → pending → succeeded`; or `failed`, `cancelled`, `expired`, `unknown/reconciliation_required`; later `partially_refunded` / `refunded` | Provider event plus amount/currency validation; terminal transitions are idempotent. |
| Booking | `pending_payment → confirmed`; or `payment_failed`, `cancelled`, `refund_pending`, `refunded`, `expired` | `confirmed` requires verified successful payment or documented cash-at-counter booking mode. |
| Boarding | `not_checked_in → checked_in → boarded`; alternatively `not_checked_in/checked_in → no_show`; authorized correction returns state with reason. | Boarding does not alter payment; cancelled/refunded booking cannot board. |
| Refund review | `requested → reviewing → approved/rejected`; approval creates a provider refund request; settlement has its own state. | `approved` does not mean money reached rider. |

## State transition rules

- All transitions validate prior state with `UPDATE ... WHERE id = ? AND state = expected` or locked transaction; check affected row count.
- Transition functions are the only write path for lifecycle status; avoid unconstrained update endpoints.
- Save actor identity, transition, event time, source, request ID, and reason where applicable.
- Use provider event timestamp for provider ordering only after signature verification; retain server receipt time separately.
- Unknown provider outcome is not failure and is not success. Keep seat/payment state recoverable, query provider, and reconcile.
- A failed payment releases hold only when provider cannot later settle or compensation policy handles late success.
- Cancellation eligibility is based on server clock and explicit trip timezone/policy snapshot; do not hard-code the current fixed 2-hour rule.

## Target transaction boundary

Create a PostgreSQL RPC (security-definer only when required; fixed `search_path`; explicit grant) that takes trusted rider, trip, seat set, hold token(s), payment event/intent ID, and policy version. The routine must:

1. Lock payment intent and holds in deterministic order.
2. Confirm callback has already been signature-verified by trusted API and event is unique.
3. Confirm intent amount/currency equals immutable server-calculated amount.
4. Confirm each hold belongs to same rider/trip/seat and is valid; check trip remains open and seats not booked.
5. Insert booking group and one booking per seat/passenger under unique constraints.
6. Set payment to succeeded and booking state to confirmed; store provider reference.
7. Consume holds; write audit/outbox event; return safe result.
8. Commit once. Any precondition failure rolls back all rows.

No service-role direct sequential inserts should reproduce this multi-row workflow.

## Idempotency design

- Client provides high-entropy idempotency key per booking submission. Scope by rider and operation; store request digest and response/result.
- Same key and same request returns same booking/payment result. Same key with different request returns 409.
- Provider payment intent uses provider idempotency key; callback uses unique provider event ID; transaction has unique payment intent per booking group.
- Notification and analytics outbox rows have stable event key; worker records attempt count, next attempt, lease, completion and error class.
- Retention of idempotency records must exceed the longest provider retry/settlement window, then can be archived/expired under policy.

# Boarding and ticket validation

## Current schema states

`booking_status`: `pending`, `confirmed`, `cancelled`.

`payment_status` (new migration): `unverified`, `pending`, `succeeded`, `failed`, `refunded`; existing records default to `unverified`. The current API has no provider settlement adapter, so new booking creation remains disabled and no client or operator may set `succeeded` as proof of payment.

`boarding_status`: `not_checked_in`, `checked_in`, `boarded`, `no_show`.

The API now requires `status=confirmed` and `payment_status=succeeded` before ticket validation or boarding updates. Boarding uses compare-and-set on the prior state to prevent concurrent overwrites. Allowed changes are `not_checked_in → checked_in`, `checked_in → boarded`, and `not_checked_in|checked_in → no_show` only at/after scheduled departure. `boarded` and `no_show` are terminal in this implementation; there is no reset path. The migration defaults every existing booking to `unverified`, so historical records cannot board until finance reconciliation and a trusted settlement process update them. Individual staff identity, actor attribution, supervisor correction, and an approved no-show cutoff remain incomplete. Apply the new migration before deploying the API; until then, ticket validation and boarding return `503`.

## Target boarding matrix

| Current booking/payment state | Existing boarding state | Allowed next action | Rejected action |
|---|---|---|---|
| Confirmed + `succeeded` | Not checked in | Check in; no-show at/after departure under current provisional rule. | Direct `boarded`; no-show before departure. |
| Confirmed + `succeeded` | Checked in | Boarded; no-show at/after departure under current provisional rule. | Second concurrent boarding; reset without correction reason. |
| Confirmed + `succeeded` | Boarded | Read “already boarded”; no correction path is currently implemented. | Board again or reset. |
| Cancelled / refunded / payment not `succeeded` | Any except historical record | No boarding. | Check-in/board. |
| Unknown provider outcome | Not checked in | Hold boarding and route to supervisor/reconciliation. | Treat as paid because client shows a success screen. |

## QR payload and safety properties

Current QR utilities generate an encoded URL/reference and current operator UI can accept a reference or URL. This is useful for retrieval but is not a cryptographically signed, one-time boarding token. Target QR design should:

- Contain an opaque booking identifier or signed claim with version, booking ID, trip ID, expiration, and key ID; never include name, phone, fare or bearer auth token.
- Be verified online against current booking/payment/boarding state.
- Rotate signing keys with overlap and key ID; reject unknown/expired versions safely.
- Bind QR to one trip; wrong-trip scanning must be rejected.
- Prevent replay through an atomic state transition, not just client display.
- Define offline scan policy before implementation; short expiry and signed manifest are required if offline validation is allowed.

# Tracking service alerts and notifications

## Location collection contract

- Collection begins only after dispatcher/staff action on an active trip with location permission.
- Target periodic send interval is approximately 30 seconds while the app is active; use adaptive lower frequency when stationary if approved.
- Each sample carries trip ID, latitude, longitude, client capture time, accuracy radius, monotonic sequence; server sets received time and checks membership/state.
- Reject NaN/infinite coordinates, out-of-range values, implausible jumps, stale timestamps, and updates after trip terminal state.
- Rider response includes location label, last update time, stale flag, ETA/progress with source, and route origin/destination. Do not promise street-level precision without tests.
- Target stale threshold begins at 120 seconds; product owner may adjust based on real device/network tests.
- Store current location separately from optional history. Initial history retention: no more than 30 days unless operator contract or law requires a shorter/longer period and counsel approves.
- Remove or coarsen location after purpose ends; log access without copying coordinates into general logs.

## Service alert lifecycle

Target fields: `id`, scope (operator/trip/route/service type), severity, title, text, `starts_at`, `ends_at`, `resolved_at`, `created_by`, `updated_by`, created/updated time, policy/version, and optional linked incident. Alert queries must filter active time window; “active=true” alone can leave stale notices visible indefinitely.

## Notification architecture

1. Domain transaction writes an outbox event.
2. Worker leases pending event using `FOR UPDATE SKIP LOCKED`, with idempotent event key and lease expiry.
3. Recipient resolver filters current valid rider subscriptions and preferences.
4. Worker writes in-app notification; external provider request is attempted with provider idempotency if supported.
5. Provider receipt, attempt, outcome and safe error code are stored. Raw secrets and full message payload are not written to logs.
6. Retry transient errors with bounded exponential backoff + jitter; dead-letter permanent errors for operator review.
7. Dashboard monitors oldest outbox age, delivery rate, provider failures, and messages without a recipient.

# Web and mobile application design

## Web application

- Next.js App Router application serves rider pages and `/operator` in current `apps/web` workspace.
- Supabase SSR/browser helpers are in `apps/web/src/lib/supabase/`.
- API origin uses `NEXT_PUBLIC_API_URL`; do not put service-role or operator shared secret in a `NEXT_PUBLIC_*` value.
- Booking creation through the web UI is blocked outside local development until provider-backed settlement exists. The direct booking server action and authenticated rider insert policy were removed; all future booking/payment mutations must use one trusted API transaction. Existing history is labeled payment-unverified and web/mobile ticket views omit QR codes; this client guard does not reconcile stored booking rows or operator manifests.
- Mobile demo OTP is honored only in Expo development mode. Access and refresh tokens use Expo SecureStore; migration removes legacy tokens from AsyncStorage, which retains only rider phone/user ID. If SecureStore is unavailable, sign-in fails closed. Local demo passes are marked `DEMO`, do not contain a boarding QR, and state that no payment was taken; release builds refuse offline/local ticket issuance. Cached legacy tickets and API booking records are set to payment-unverified in the client and cannot show a boarding QR; server-side reconciliation remains required.
- Operator pages should be split into route-level modules: dashboard, departures, manifest, ticket validation, alerts/tracking, support/refunds, audit, users/roles.
- Add a shared query/request layer with token refresh, abort/timeout, stable error mapping, request ID capture, and no automatic replay of non-idempotent writes without idempotency key.
- Accessibility: keyboard navigation, visible focus, semantic heading/landmarks, screen-reader labels, contrast, reduced motion, responsive table/manifest alternatives.

## Mobile application

- Expo Router entry is `apps/mobile/App.tsx` / `app/`; app package is `@addisgo/mobile`; app display name SholGo but Expo slug/scheme and bundle identifiers still use `addisgo`.
- `src/mobile/api.ts` centralizes Supabase auth and API calls. `components.tsx` currently holds many features and should be decomposed gradually by product domain.
- Local ticket availability is a product promise in README; review storage implementation and make offline ticket behavior explicit. AsyncStorage is reserved for non-secret preferences and cached content, not bearer tokens.
- Expo SecureStore is configured for native builds. Verify restore, refresh, sign-out deletion, reinstall/backup behavior, and legacy-session migration on physical iOS and Android devices. Expo web authentication remains disabled until browser-appropriate secure session storage is implemented.
- Location permission copy currently describes rider “Near me” stop discovery. Operator live GPS requires a separate role-aware permission, background/foreground behavior and privacy notice.
- Test app suspend/resume, network handoff, low storage, expired session, force quit, deep link, QR display brightness, screen zoom, and device time skew.
- Rename scheme/package IDs only through a managed app migration plan; store upgrades must keep stable bundle identifiers unless a new app listing is intended.

## Shared types and validation

`packages/types` is manually maintained. Target source contract is FastAPI/Pydantic OpenAPI, with generated TypeScript types and runtime validation at network boundary (e.g. generated Zod schema or equivalent). UI-local view models may differ but must map to explicit API DTOs. Add compatibility checks so a changed response cannot silently break older installed mobile clients.

## Branding and legacy page cleanup

Current repository has historical `addisgo` package identifiers and an unusual duplicate set under `apps/web/src/app/ticket/src/app/`. Before store submission or public site release:

1. Identify imports/routes/references to nested duplicate pages and whether any are reachable.
2. Remove or archive only after checking links and build routes.
3. Align app scheme, display names, product copy, metadata, and API OpenAPI title with SholGo where safe.
4. Preserve released bundle/package identifiers; changing package identity can make an existing installation update impossible.
5. Update tests, deep links, privacy policy, store assets, icon and splash screen only after brand approval.

# Security and privacy controls

## Current controls and gaps

| Control | Current evidence | Required follow-up |
|---|---|---|
| Rider token validation | API calls Supabase `auth.get_user` and derives user ID. | Check audience/issuer/expiry behavior, request timeout, auth provider rate limits and outage behavior. |
| Mobile session storage | Native app stores access/refresh tokens in Expo SecureStore; legacy AsyncStorage credentials are migrated and removed. | Verify migration, refresh, deletion, reinstall/backup behavior on physical devices; browser session storage remains a separate release gate. |
| Privileged database key | API uses service-role key only server-side per README. | Enforce secret scanning and deployment config guard; remove duplicate key from clients, examples and logs. |
| Operator auth | Shared `OPERATOR_ACCESS_KEY` compared to `X-Operator-Key`. | Replace before production; revoke and rotate shared development key. |
| CORS | Allowlist from `ALLOWED_ORIGINS`, defaults local origins. | Production exact origins; `allow_credentials` review; no wildcard. |
| Database RLS | Enabled on feature tables; own-row policies for profile/bookings/saved journeys/notifications/support/refunds. New migration removes direct public/anonymous/authenticated access to `trips`; public schedule API excludes tracking fields and booking tracking is owner-filtered. | Apply and verify trip-access migration; inventory every table, remaining grants, policy roles, function execute grants, nested relation behavior and storage objects. |
| Input validation | Pydantic fields and SQL constraints. | Validate route ownership, business state, structured passenger/seat data, URL/reference, body size, request frequency. |
| Audit | Append-only trigger prevents UPDATE/DELETE on audit table. | Transactional capture, verified actor ID, access scope, retention/export, audit read monitoring. |
| Logs | Python logger used for selected errors. | JSON structured logs; redact tokens, OTPs, phone, passenger names, full webhook payload, GPS. |
| Avatar storage | Bucket marked private; signed URL generated for one hour. | Storage RLS, content inspection, dimensions, upload abuse controls, delete old versions, signed URL leak handling. |
| Webhook | None present. | Signature, replay, idempotent event store, merchant/amount/currency verification. |
| Backups | No backup automation evidenced in repository. | Encrypted automated backups and proven restore. |

## Security baseline

- HTTPS/TLS end-to-end to the API and web; HSTS and safe security headers at edge.
- Secrets in managed secret storage; least-privilege service identities; rotation procedure; no production `.env` committed.
- Pin dependencies with lockfiles and produce dependency/SBOM scan in CI. Resolve critical/high exploitable vulnerabilities before release or record formal mitigation/exception owner.
- Restrict API body sizes, file upload type and image dimensions; add request/OTP/validation rate limits and bot controls.
- Apply secure cookies, CSRF protections for cookie-authenticated writes, CSP, dependency integrity, and safe redirect allowlist in web.
- Mobile: secure token storage, certificate/network policy per platform, no secret in Expo public env or bundle, privacy manifest/store disclosures, lost-device/logout behavior.
- Database: RLS policy per table/action, minimum grants, fixed `search_path` on SECURITY DEFINER functions, input-safe RPCs, no function execution for `anon` unless explicitly intended.
- Encrypt backups; restrict export access; test restore permissions and keys.
- Create incident process for secret exposure, account takeover, duplicate charge, PII leakage, GPS disclosure, provider outage and lost device.

## Privacy inventory and purpose

| Data class | Examples | Purpose | Controls / retention decision |
|---|---|---|---|
| Identity/contact | Auth UUID, phone, name, emergency contact. | Sign-in, passenger communication, accessibility/safety. | Minimize fields; own/staff role scope; retention/deletion approved by counsel. |
| Travel | Route, stop, departure, booking reference, seat, passenger details. | Fulfill ticket and passenger manifest. | Restrict to rider and assigned operator staff; retain per legal/contract need. |
| Payment references | Provider, amount, currency, intent/refund ID, status. | Settlement and dispute resolution. | Never store card credentials; apply finance retention; avoid PII in event logs. |
| Live location | Coordinates, accuracy, trip and update times. | Active journey visibility / operations. | Collect only while active; ticket-scoped; precision, retention and deletion policy required. |
| Support messages | Rider text, booking link, operator note. | Resolve customer issue. | Limit sensitive free text; agent assignment; privacy notice; defined retention. |
| Device and telemetry | Request ID, app version, coarse device diagnostics. | Reliability/security. | Minimize; aggregate where possible; retention and vendor terms documented. |

## Threat review starter

| Threat | Example | Principal defense | Verification |
|---|---|---|---|
| Horizontal privilege escalation | Rider guesses another booking UUID. | Owner filter on every query + RLS + deny-by-default API. | Rider A/B access-control suite. |
| Direct DB coordinate leak | Client queries public trips policy after GPS columns added. | Restrict column/table access, separate public view, RLS / view design. | Test anonymous/authenticated direct Supabase query for coordinates. |
| Shared operator secret compromise | Key copied from browser storage or leaked. | Individual staff identity, roles, MFA, rotation. | Secret scan and role revocation tests. |
| Seat/payment race | Two users pay for same held seat. | Transactional hold consumption and unique DB constraint; compensation. | Parallel concurrency and delayed webhook tests. |
| Forged/replayed callback | Attacker sends fake provider-success JSON. | Signature validation, event uniqueness, raw-body verification, amount/account check. | Invalid signature/replay/mismatch contract tests. |
| QR replay | Copy ticket QR to another trip/device. | Trip-bound opaque/signed token + atomic one-time boarding transition. | Cross-trip and double-scan test. |
| OTP abuse / enumeration | Request many OTP or infer account presence. | Rate limits, uniform responses, provider protections, monitoring. | Load and abuse tests. |
| Sensitive log exposure | Token or phone in error logs. | Redaction filter, no raw body / auth header. | Automated canary-secret log scan. |

# Error handling idempotency and recovery

## Error taxonomy

| Condition | HTTP / code | Client behavior | Operator action |
|---|---|---|---|
| Missing/expired rider session | 401 / `AUTH_REQUIRED` | Refresh session once; otherwise sign in. | None unless auth failure spikes. |
| Role or route not permitted | 403 / `FORBIDDEN` | Explain access without exposing existence. | Review staff grant if unexpected. |
| Missing or not visible resource | 404 / `NOT_FOUND` | Offer safe navigation/reload. | Check data/policy if staff workflow. |
| Seat already held/booked | 409 / `SEAT_UNAVAILABLE` | Refresh inventory; choose another seat. | Monitor conflict ratio, not necessarily incident. |
| State transition conflict | 409 / `STATE_CONFLICT` | Refresh current status; don't repeat blindly. | Inspect request ID and actor. |
| Invalid input | 422 / `VALIDATION_ERROR` | Show field-specific safe messages. | None unless misuse. |
| Rate limit | 429 / `RATE_LIMITED` | Wait; show retry time. | Check abuse dashboard. |
| Provider timeout/uncertain payment | 202/409 with `PAYMENT_PENDING` per contract | Show pending; do not retry with new intent. | Reconciliation queue checks provider. |
| Database/provider unavailable | 503 / `DEPENDENCY_UNAVAILABLE` | Preserve local input and retry safely. | Alert on readiness/SLO; apply incident runbook. |
| Unexpected failure | 500 / `INTERNAL_ERROR` | Show request ID, retain retry key. | Investigate redacted structured logs. |

## Retry rules

- GET and explicitly idempotent operations may retry with bounded exponential backoff and jitter.
- POST booking/payment/boarding/refund must carry idempotency key or transition version; never blindly repeat after timeout.
- API timeouts should be shorter than upstream/provider timeouts or return a recoverable pending reference.
- Client abort does not prove server transaction aborted. Client first queries status by idempotency key/intent ID.
- For Supabase or network error after commit, query durable row before starting a new business operation.

## Circuit and degraded modes

- Disable new online checkout if provider health/signature verification is unhealthy; keep access to already-confirmed tickets.
- If Auth or database unavailable, fail closed for mutations; do not accept cached credentials as proof of current payment.
- If push provider down, retain in-app inbox and enqueue retry.
- If location unavailable, show “last updated”/stale and status text; don't fabricate ETA.
- If operator portal unavailable during boarding, follow signed/approved offline manifest or manual exception log process.

# Environments configuration and secrets

## Environment separation

| Environment | Purpose | Data / providers | Access |
|---|---|---|---|
| Local | Feature development and unit / integration. | Supabase local, synthetic data, demo OTP only. | Developer workstation; no real passenger data. |
| CI | Reproducible checks per commit. | Ephemeral database or isolated test project, fake provider. | Automated short-lived credentials. |
| Staging | Release rehearsal, device/UAT, sandbox provider tests. | Separate Supabase project; synthetic accounts; provider sandboxes. | Named engineering/operator testers; no public access. |
| Production | Approved rider and operator service. | Production Auth/DB/storage and verified providers. | Least privilege; protected deploy process; audited admin access. |

Never point seed script, migration reset, or local CLI to production. Environment/project references should be reviewed before any destructive command.

## Current environment variables

| Variable | Consumer | Meaning / handling |
|---|---|---|
| `SUPABASE_URL` | API | Supabase project URL. Secret-adjacent configuration, not a credential by itself. |
| `PUBLIC_SUPABASE_URL` | API | Public/reverse-proxy URL used to rewrite signed avatar URLs. |
| `SUPABASE_SERVICE_ROLE_KEY` | API only | Privileged key; never client, log, build output, or committed env. |
| `ALLOWED_ORIGINS` | API | Comma-separated CORS origin allowlist. Production value must be exact. |
| `OPERATOR_ACCESS_KEY` | API; temporary client boundary risk | Shared key currently protects operator endpoints. Remove from browser client before public use. |
| `NEXT_PUBLIC_API_URL` | Web | Public API root, typically `/api/v1`. Not secret. |
| `NEXT_PUBLIC_SUPABASE_URL` | Web | Public Supabase endpoint. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Web | Publishable client key; depends on correct RLS. |
| `EXPO_PUBLIC_API_URL` | Mobile | API root; must not include server credential. |
| `EXPO_PUBLIC_SUPABASE_URL` | Mobile | Supabase endpoint. |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Mobile | Publishable key; not an authorization control. |
| `EXPO_PUBLIC_DEMO_OTP` | Local/demo mobile | Development-only fixed OTP; production build must fail if configured. |
| Future `PAYMENT_*` | API / webhook worker | Provider credentials, callback secret, merchant/account IDs, sandbox mode. Introduce after provider selected. |
| Future `OTP_*`, `PUSH_*`, `EMAIL_*` | API/worker | Provider keys, sender/account IDs, webhook secrets. Store with environment-specific rotation. |

Use a `.env.example` containing variable names and safe dummy values, never a real key. Startup validation should fail production boot on missing/unsafe values (demo OTP, localhost origin, weak shared key, sandbox payment mode).

# Build release migration and deployment runbook

## Local development from a clean checkout

The commands below follow the repository README; shell syntax may vary by operating system.

1. Install supported Node.js 20+ and Python 3.12+, Docker Desktop, and Supabase CLI; record versions.
2. At repository root run `npm ci` (prefer lockfile-reproducible install to generic `npm install`).
3. Start Docker and run `npx supabase start`; inspect the returned local URLs/keys and project status.
4. Run `npx supabase db push` against local stack and load synthetic seed data only when needed.
5. Create `apps/api/.env` from `.env.example`; configure local Supabase URL, service key, `ALLOWED_ORIGINS`, and a development-only operator secret.
6. Create Python virtual environment under `apps/api/.venv`, install from a locked requirements file, then run `uvicorn app.main:app --app-dir apps/api --reload --host 127.0.0.1 --port 8000` from repo root (or from `apps/api` with `uvicorn app.main:app --reload --port 8000`).
7. Create `apps/web/.env.local` from example; start `npm run dev:web`; verify rider and `/operator` routes.
8. Start Expo from `apps/mobile`: `npx expo start --lan --clear --port 8087`; use development API host reachable from device, not `localhost`.
9. Confirm `/api/v1/health`, `/docs`, Auth flow, schedule display, and no server key in browser/mobile network bundle.

## CI pipeline (target)

For every pull request:

1. Verify formatting/lint for TypeScript and Python; fail on changed-file lint errors.
2. Install from lockfiles and run dependency audit / secret scan.
3. Run web/mobile type checks and production web build.
4. Run API unit tests, static analysis, import/lint checks, OpenAPI generation and contract diff.
5. Launch isolated PostgreSQL/Supabase test environment; apply all migrations from empty and upgrade paths; run RLS/SQL integration tests.
6. Run booking concurrency, callback signature/idempotency, ownership, QR, refund, cancellation, notification retry, and tracking authorization tests.
7. Build mobile development artifacts; store release binaries only through protected signing pipeline.
8. Publish immutable artifact with commit SHA, dependency/SBOM record, build logs and test result.

Protected main/release branch requires peer review, all P0 checks, no unresolved critical vulnerability, and explicit owner for migration/deployment.

## Staging deploy

1. Confirm target project ref, environment, release commit, and change record.
2. Snapshot current DB schema/migration head and verify fresh backup.
3. Apply additive migrations to staging; record logs and duration.
4. Deploy API and web immutable artifacts; run smoke check and readiness probe.
5. Verify provider sandbox, auth, staff role, schedule search, seat hold race test, payment success/failure/duplicate/timeout, ticket retrieval, boarding, cancellation/refund, support, and alert flows.
6. Run mobile build on physical iOS/Android devices, including background/suspend/network permissions if applicable.
7. Run RLS deny cases, log redaction scan, secret-exposure scan, restore rehearsal, and failure/rollback rehearsal.
8. Product, operator, finance, security and engineering owners sign the staging release record.

## Production deploy (target not current capability)

1. Approve change, release window, status page/customer notice if needed, migration plan, monitoring dashboard, rollback decision, and named incident lead.
2. Verify encrypted backup and restore point; pause scheduled seed jobs and any unreviewed data imports.
3. Deploy additive/compatible schema migration before application if required; don't remove columns in same release.
4. Deploy API in a way that maintains backward compatibility; confirm readiness and provider webhook endpoint.
5. Deploy web. Release mobile builds through staged rollout / test track; app-store delays require API compatibility with last supported app version.
6. Execute read-only smoke tests, one approved test booking/payment where permitted, webhook replay test in sandbox only, and operator manifest/ticket validation.
7. Monitor error rate, p95 latency, duplicate booking checks, payment pending queue, provider callbacks, support queue, GPS staleness, and outbox lag.
8. Roll back app artifact for code failures. If schema has advanced, use forward-fix or verified migration reversal; do not restore DB casually if it would erase new bookings/payments.
9. Store release note, migration IDs, build SHA, test artifacts, sign-offs, metrics comparison, and incidents in controlled release archive.

## Mobile release notes

- Confirm app name, scheme, package/bundle IDs, icon, splash assets, permission copy, privacy disclosures, store listing, support URL, and account deletion path.
- Generate signed artifact only on controlled machine/CI with signing credentials in secret storage. Never commit keystore/private key/cert.
- Test release-mode build (not Expo Go only) on supported minimum OS/device classes.
- Use internal test, limited staged rollout, crash/feedback review, then broad release.
- Keep API response compatibility for old installed app versions; use minimum supported client version only with a safe upgrade path.
- Store version/build number, commit SHA, EAS/Xcode/Gradle inputs, signing identity, and rollout status.

# Testing and acceptance strategy

No automated product test suite is described as established in README. Build test coverage alongside critical flows before launch. Test creation/execution is a future engineering gate, not represented as existing evidence.

## Test layers

| Layer | Coverage | Required examples |
|---|---|---|
| Unit | Pure domain transitions, amount calculation, normalization and validation. | Fare snapshot, time zone/cancellation cutoff, seat label normalization, payment transition, boarding transition, idempotency digest. |
| API integration | FastAPI routes with Supabase/database test project and fake providers. | Rider ownership, role scopes, CORS, error schema, file size, request IDs, webhook raw-body signature. |
| Database integration | SQL migrations, RPCs, RLS and concurrent transactions. | Simultaneous same-seat hold, expired hold replacement, booking/payment atomicity, audit immutability, direct-coordinate deny. |
| Contract | OpenAPI + generated TypeScript client and older client compatibility. | Required/optional fields, enum evolution, status code/error schema. |
| Web component / browser | Rider and operator flows. | Search, auth, validation, no double submit, offline/timeout, keyboard/screen reader, role-hidden routes plus API enforcement. |
| Mobile | iOS/Android device and release build. | QR offline access, session expiry, push/deep links, background/resume, network switch, location permission and stale state. |
| End-to-end | Full journey through provider sandbox. | Search → hold → payment → callback → ticket → boarding → cancellation/refund → reconciliation. |
| Security | Static/dependency, secret, authorization, abuse and penetration tests. | Role escalation, webhook replay, OTP brute force, QR replay, IDOR, storage leak, log PII. |
| Operational | Failure recovery and release. | Provider outage, DB outage, delayed callback, backup restore, migration rollback/forward repair, lost operator device. |
| Performance | Expected pilot load and burst. | Search read volume, seat contention at departure launch, webhook burst, notification backlog, operator manifest pagination. |

## Minimum acceptance suites

**Booking and payment:** two riders request same seat simultaneously; one hold wins. Same rider retries same key and receives same result. Expired hold cannot be consumed. Forged signature rejected. Wrong amount/currency/provider account rejected. Duplicate and out-of-order events are safe. Provider timeout remains pending. One success results in exactly one confirmed ticket. A late payment after expiry uses compensation.

**Authorization and privacy:** rider A cannot read/change rider B profile, booking, tracking, avatar, notifications, saved routes, refund or support. Anonymous client cannot query GPS columns. Boarding staff cannot view unrelated departures or approve refund. Support agent cannot change fares. Staff revocation takes effect. Audit writes have actor and cannot be edited/deleted.

**Boarding:** wrong trip and cancelled ticket reject; paid ticket validates; duplicate scan returns already boarded; concurrent scans yield one transition; offline/manual path records safe evidence; supervisor correction needs reason.

**Support/refund:** rider cannot attach another rider's booking to request. Review approval is distinct from provider settlement. Duplicate refund request is idempotent. Provider failure leaves refund pending, alerts finance, and notifies rider only with accurate status.

**Tracking and alerts:** out-of-range, stale, future, implausible, unauthorized, and post-arrival location updates reject. Rider without a ticket sees no coordinates. An alert expires and stops appearing; notification retry does not duplicate the inbox item.

## Definition of done

A feature is done only when its BRD requirement ID is in the ticket; API schema, UI, database and access-control changes agree; migrations and rollback strategy are documented; tests cover success, denial, error, retry and concurrent behavior as relevant; telemetry and support instructions exist; accessible/localized strings are reviewed; user data and retention implications are approved; and deployment evidence is attached.

## Development checklist and closeout control

Use [`SholGo_Development_Checklist.md`](SholGo_Development_Checklist.md) as the working register for the backlog in this document. Each checklist item has a unique ID, an accountable role, acceptance criteria, required evidence, status, acceptance record, and closure record. Create or link one issue per item; keep the issue as the day-to-day source for discussion and evidence, then update the register when its status changes.

### Status meanings

| Status | Meaning |
|---|---|
| Open | Work has not started or has no active owner. |
| In progress | An owner is implementing or resolving the item. |
| Blocked | Work cannot proceed; the blocker and decision owner are recorded in the linked issue. |
| Ready for acceptance | Implementation is complete and evidence is attached; acceptance review is pending. |
| Accepted | The required reviewer(s) verified the acceptance criteria and recorded their name and date. |
| Closed | The accepted change is merged into the approved branch and the item's required release/deployment evidence is recorded. A development-only item may close after merge if no deployment is required. |
| Reopened | A regression, missing evidence, or failed follow-up invalidated prior acceptance or closure. Preserve the earlier decision and record the reason. |

### Who accepts and closes an item

1. **Implementing owner** completes the work, links the BRD requirement and TDD section, attaches evidence, and moves the item to `Ready for acceptance`. The author does not approve their own change.
2. **Independent technical reviewer** accepts engineering, security, data, and test criteria. **Product/business owner** also accepts rider/operator behavior and business rules. **Operations, finance, security/privacy, or counsel** accepts the criteria assigned to that function. Record each required person's full name/role and acceptance date; an approval comment or review link is evidence.
3. **Issue assignee or designated workstream lead** marks the item `Closed` only after required acceptance is recorded, the change is merged, and the applicable evidence is present (for example CI result, migration review, staging UAT, release SHA, restore record, or provider reconciliation). Record the closer's full name/role and closure date, plus the linked issue/PR/release record.
4. **Release manager** may close a release gate only after all required checklist items are closed and the release checklist in Appendix D is signed. A checklist checkbox means `Closed`, not merely implemented or accepted.
5. If the work regresses or evidence is invalidated, the **issue assignee** reopens it, records who reopened it and when, explains why, and preserves the previous acceptance/closure history.

Use ISO dates (`YYYY-MM-DD`) and the project-approved timezone or UTC consistently. The linked GitHub issue's `closed_by` and `closed_at` are the system record; mirror those values in the checklist so a downloaded copy remains auditable. Never backdate a closure or fill a name/date on behalf of another reviewer.

# Observability support and incident response

## Telemetry baseline

Instrument API requests with structured JSON fields: timestamp, level, service, environment, request ID, route template, method, status, duration, result code, safe actor category, and dependency latency. Redact Authorization, cookies, OTPs, provider signatures, secrets, full request bodies, passenger phone/name and coordinates.

Metrics:

- Request count, 4xx/5xx rate, latency p50/p95/p99 by route.
- Auth provider failure, OTP request/verification and rate-limit counts (aggregate, no code/phone labels).
- Seat hold success/conflict/expiry; booking created/confirmed/cancelled; duplicate protection hits.
- Payment intent count by state, webhook signature rejection, processing age, duplicate event, amount mismatch and reconciliation variance.
- Boarding validation outcomes, double-scan rejects, manifest latency.
- Tracking sample age and stale-share ratio; avoid labels that contain trip/rider identifiers.
- Outbox oldest age, attempts, dead letters, notification provider success/failure.
- Database connection pool/latency, API memory/CPU, storage errors, backup age and last restore test.

Alerts page named owner for: payment discrepancy; duplicate active seat; unexpected confirmed-unpaid booking; sustained API 5xx; database unavailability; backup stale; critical webhook failure; high-priority support case overdue; suspected PII exposure; and unexpected coordinate access.

## Operational dashboards

1. **Service health:** request availability/latency, database readiness, auth/provider status, deploy annotations.
2. **Booking funnel:** searches, holds, pending payment, confirmed, cancellation, payment reconciliation.
3. **Operator service:** active departures, manifest access, boarding progress, stale tracking, service alerts.
4. **Customer support:** case age, priority, assignment, resolution, refund review and settlement state.
5. **Security and audit:** login/rate-limit events, staff role changes, denied actions, data export and audit writer health.

Dashboards must aggregate/limit personal data and be access-controlled by role.

## Incident severity and first response

| Severity | Example | Initial response | Customer / business action |
|---|---|---|---|
| SEV-1 | Confirmed payment mismatch/duplicate charge, broad booking corruption, sensitive-data exposure, safety-critical failure. | Page technical lead, finance/security as relevant; stop risky mutations/provider flow; preserve logs/evidence. | Notify affected partner/users under counsel-approved process; reconcile and provide safe manual service. |
| SEV-2 | Booking or boarding unavailable on a pilot route, provider callback backlog, broad login issue. | Incident lead assigned; assess scope; disable affected path if necessary. | Operator uses manual manifest/fallback; support posts accurate status. |
| SEV-3 | Isolated bug or delayed notice with workaround. | Issue owner, prioritized fix, monitor. | Support responds and records case. |
| SEV-4 | Cosmetic or low-impact issue. | Backlog and scheduled release. | No broad notification unless user impact warrants. |

Incident sequence: detect → declare → assign incident commander → protect riders and funds → contain → preserve evidence → restore safe operation → reconcile records → notify according to approved policy → root-cause review → tracked prevention work. Do not delete logs or modify audit rows during response.

## Runbook starters

### Payment callback delayed or unknown

1. Keep booking unconfirmed/pending; do not ask rider to initiate another payment without checking intent.
2. Search by internal payment intent/reference and provider event IDs; never paste secret or card data into chat/log.
3. Query provider using server credential or approved console; compare account, amount, currency, final status.
4. Replay event through idempotent handler or create reconciliation case; record operator and result.
5. Confirm exactly one booking or initiate authorized refund/compensation for unavailable seat.
6. Notify rider only after verified state; close exception after settlement report matches.

### Duplicate seat or concurrency alarm

1. Stop new paid booking on affected trip; keep read-only ticket access.
2. Query active bookings and holds; compare provider settlements and timestamps.
3. Identify customer/seat impact; operator contacts affected riders under approved policy.
4. Reconcile DB invariant, correct using reviewed transaction; preserve audit.
5. Re-enable only after concurrency test and migration/constraint health pass.

### Operator credential or device lost

1. Revoke individual identity/session and device tokens immediately; with current shared-key design, rotate key and redeploy API/client configuration.
2. Inspect audit logs, privileged requests, manifest/export access, and location changes for compromise window.
3. Notify security owner and affected operator; preserve evidence; change credentials from a clean device.
4. Document incident and test revocation before returning staff access.

### Database or Supabase unavailable

1. Fail closed on booking/boarding state changes; preserve safe ticket display if locally cached.
2. Confirm provider status and local connectivity; do not reset project or run destructive seed.
3. Follow provider recovery guidance; use backup restore only with approved incident lead.
4. Once restored, reconcile payments, outbox events, holds, and operator offline actions before reopening writes.

# Backup restore retention and continuity

## Backup requirements

- Use managed Supabase backup / PITR capability appropriate to chosen plan plus periodic encrypted logical exports if approved.
- Back up schema, booking/payment/refund state, required audit logs, and storage objects separately; verify checksums and encryption.
- Store backups in a separate account/project/security boundary from production; limit access to named operators.
- Define RPO/RTO, retention, deletion and legal hold with business and counsel; initial pilot targets are in Section 1.3.
- Alert when last successful backup exceeds policy; record backup metadata without secret values.

## Restore exercise

At least before live payment and quarterly thereafter:

1. Restore into isolated project/database using documented credentials.
2. Apply any required PITR point; verify migration head, RLS, storage policies, and auth linkage.
3. Compare booking counts, payment totals, refund exceptions and audit sequence to expected snapshot.
4. Validate a rider login, ticket retrieval, operator manifest, callback reconciliation and support query in isolated environment.
5. Record measured RPO/RTO, gaps, evidence and follow-up owner.

## Retention deletion plan

Create a data retention schedule by data class, legal purpose, account deletion, finance dispute period, operator contract, and location purpose. Deletion workflow must distinguish (a) delete/anonymize profile and avatar, (b) preserve minimum transaction evidence where lawful, (c) remove stale location and notification data, (d) handle backups until expiry, and (e) respond to access/export requests. Do not promise full deletion before engineering and counsel define exceptions.

# Maintenance and change management

## Change workflow

1. Open issue with BRD requirement ID, user impact, current behavior, target behavior, acceptance cases, data/authorization impact, and rollout/rollback.
2. Update API schema/shared types and design docs when contracts change.
3. Implement migration, domain service, endpoint, web/mobile state and telemetry under feature flag if risk warrants.
4. Peer review by an owner independent of author for payment, security, migrations, and PII changes.
5. Run relevant unit/integration/contract/device tests and security checks.
6. Deploy to staging, conduct operator UAT, verify deny cases and recovery behavior.
7. Release via versioned artifact with migration note, support training and monitoring window.
8. Review measured impact; update TDD/BRD and remove obsolete feature flags after safe period.

## Dependency and platform upgrades

- Maintain Node and Python lockfiles; review upstream security advisories regularly.
- Upgrade Expo SDK, React Native, Next.js, FastAPI, Supabase clients and database version in separate controlled changes.
- Read upstream release notes and migration guides; check supported native module compatibility before upgrading Expo.
- Build app in release mode on physical devices; verify deep links, auth refresh, QR, location permission, and store package identity.
- Pin toolchain in CI and release record; avoid unbounded future versions for core runtime.

## Data and operator runbook upkeep

- Every schema change updates the entity inventory and RLS matrix.
- Every route change updates OpenAPI endpoint inventory and shared client types.
- Every payment/provider change updates callback verification, settlement and incident procedure.
- Every support/refund change updates operator training and rider-facing policy.
- Every location change updates privacy notice, tracking freshness and retention process.
- Review privileged users and provider keys quarterly and at staff departure.

# Prioritized implementation backlog and release gates

| Priority | Work item | Dependency | Exit evidence |
|---|---|---|---|
| P0-01 | Decide pilot geography/operator/merchant-of-record/payment provider and currency / fee model. | Partner and counsel input. | Signed decision record; provider contract / sandbox access. |
| P0-02 | Replace shared operator key with individual identity, role/membership model, MFA decision, scope checks, and audit actor. | P0-01 organization model. | Role matrix; allow/deny suite; revocation proof; no shared secret in client. |
| P0-03 | Build booking group/payment intent state model and transactional hold/payment/booking finalization. | Provider contract, data model. | No confirmed-unpaid ticket; concurrent and retry tests; reconciliation evidence. |
| P0-04 | Implement provider webhook verification, idempotency, replay protection, payment status query, settlement/refund handling. | P0-03 provider selection. | Sandbox success/failure/duplicate/mismatch/timeout tests and daily report. |
| P0-05 | Review/fix RLS, grants, RPC execution privileges, storage policies and public GPS exposure. | Current schema inventory. | Signed table/action matrix; negative DB test outputs. |
| P0-06 | Verify seat hold and multi-passenger booking atomicity; handle canceled seat rebooking. | P0-03 DB transition design. | Concurrent tests and tested schema constraints. |
| P0-07 | Remove demo OTP from prod builds; integrate provider, rate limits and secure mobile token storage. | Provider and account lifecycle decision. | Physical-device OTP and abuse tests. |
| P0-08 | Centralize booking flow in API; remove parallel client/server-action/localStorage booking path from launch route. | P0-03. | One authoritative mutation path; e2e parity. |
| P0-09 | Consolidate support/refund to persistent API; enforce booking ownership; define SLA and actual settlement status. | Policy and provider. | Support and refund e2e; no local-only support in release path. |
| P0-10 | Implement production config validation, TLS, structured redacted logs, health/readiness, alerting, backup and restore. | Hosting choice and on-call owner. | Staging run, restore certificate, incident rota. |
| P0-11 | Add end-to-end security/privacy/counsel review for pilot model; define passenger/location retention. | Local legal review. | Written approvals and closure plan for critical findings. |
| P1-01 | Implement durable outbox, push/SMS/email delivery, dedupe, retry and delivery dashboard. | Provider and consent rules. | Failure/retry tests and message metrics. |
| P1-02 | Harden QR and boarding state machine; define offline manifest and replay model. | Operator field process. | Device acceptance; wrong-trip/replay/double-scan tests. |
| P1-03 | Add search filters, pagination, freshness, trip/route ownership and schedule-change history. | Operator schema. | Operator UAT and performance test. |
| P1-04 | Normalize multi-passenger/group booking and passenger/seat association. | Commercial policy and API contract. | All seats/charges atomic and passenger manifest accurate. |
| P1-05 | Finish live tracking, stale-state UX, opt-in/location permission, trip terminal behavior, retention cleanup. | Operator device test and privacy approval. | 30-second pilot flow with stale/offline/revoke tests. |
| P1-06 | Web accessibility, English/Amharic review, mobile crash/error telemetry and device matrix. | UX and translation review. | Accessibility report and target-device acceptance. |
| P1-07 | Remove or deliberately archive duplicate nested `/ticket/src/app` implementation; rebrand safely. | Route/import audit and release decision. | Build route inventory and deep link checks. |
| P2-01 | Operator analytics and financial dashboard with privacy-safe, reconciled measures. | Event/metric dictionary. | Revenue vs GMV distinction; ledger reconciliation. |
| P2-02 | Operator schedule integration/import and role-scoped multi-operator tenancy. | Partner scale evidence. | Reproducible onboarding and operator isolation tests. |
| P2-03 | Push reminders, accessibility booking attributes, map provider and route visualization. | Pilot feedback and provider/legal choices. | Measured customer need and cost case. |

## No go conditions

Do not launch public paid service if any of these are true: a booking can be confirmed without verified settlement; any direct table query exposes private coordinates/passenger data; staff access is an unrevokable shared key; callback can be forged/replayed; refund approval is represented as paid without settlement; a route lacks an accountable operator and staffed boarding; no restore evidence exists; support/safety contact has no staffed owner; production still permits demo OTP or sample records.

# Architecture decisions and open decisions

## Decisions adopted for current design

| ID | Decision | Rationale | Status |
|---|---|---|---|
| ADR-SG-001 | Keep a trusted FastAPI boundary for booking/operator mutations while using Supabase for Auth/PostgreSQL/Storage. | Existing stack, developer familiarity, and managed data services; reduces custom auth/database operations. | Current implementation; validate service boundary and load. |
| ADR-SG-002 | Rider identity is sourced from verified Supabase Auth token, never request body. | Prevents client-controlled rider ID. | Implemented in current API dependency; expand tests. |
| ADR-SG-003 | Seat claim uses Postgres transaction/advisory lock and a unique seat key. | Database is the concurrency authority across API instances. | Initial RPC exists; confirmation needs same transaction. |
| ADR-SG-004 | Keep payment state, booking state, and boarding state separate. | Distinct commercial and operational lifecycles. | Partly implemented for boarding; payment state absent. |
| ADR-SG-005 | In-app notification is the durable baseline; external delivery is asynchronous. | Provider failure must not invalidate booking. | Target; outbox not implemented. |
| ADR-SG-006 | Rider location is exposed through booking-scoped API; public trip catalog must not expose coordinates. | Minimizes passenger tracking disclosure. | API ownership exists; direct DB policy review required. |

## Decisions requiring owners

| ID | Decision | Owner / input |
|---|---|---|
| ADR-SG-007 | Which payment providers, merchant account and seller-of-record model? | Business, operator, finance, provider, counsel. |
| ADR-SG-008 | Is online checkout card/wallet only, cash-at-counter, or mixed? | Product, partner, finance, counsel. |
| ADR-SG-009 | Do multi-passenger seats share one checkout and one refund policy? | Product, operator, finance. |
| ADR-SG-010 | Which identity provider and operator tenancy model? | Engineering, operations, security. |
| ADR-SG-011 | What deployment host, Supabase plan/region, RPO/RTO and data residency? | Engineering, finance, privacy counsel. |
| ADR-SG-012 | Which SMS/WhatsApp, push, email, map and telemetry vendors? | Product, operations, procurement, privacy. |
| ADR-SG-013 | What is offline boarding guarantee? | Operator, product, security. |
| ADR-SG-014 | What are cancellation cutoffs, no-show rules, fees, taxes, and refunds by route? | Operator, finance, counsel. |
| ADR-SG-015 | What location resolution, retention, customer visibility and emergency promise is appropriate? | Product, operator, privacy counsel. |

# Appendix A. Environment variable catalog

Keep the authoritative environment example files aligned with this table. These names describe current config or target names; do not add secrets to source control.

| Name | Required in | Sensitivity | Validation |
|---|---|---|---|
| `SUPABASE_URL` | API | Public project address | HTTPS production origin; expected project ref. |
| `PUBLIC_SUPABASE_URL` | API | Public proxy address | HTTPS; same approved project proxy. |
| `SUPABASE_SERVICE_ROLE_KEY` | API | Secret / privileged | Required only server-side; fail if exposed in `NEXT_PUBLIC_` / `EXPO_PUBLIC_`. |
| `ALLOWED_ORIGINS` | API | Public config | Exact comma-separated origins; no wildcard with credentials. |
| `APP_ENV` | API | Public config | Defaults to `production`; set `development` explicitly in local `.env`; production enables strict startup validation. |
| `OPERATOR_ACCESS_KEY` | API current only | Secret | Local development only; production startup rejects any configured shared key. Individual staff auth is still required before operator routes can be enabled in production. |
| `NEXT_PUBLIC_API_URL` | Web | Public config | HTTPS production API root; no trailing path mismatch. |
| `NEXT_PUBLIC_SUPABASE_URL` | Web | Public config | Expected Supabase project. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Web | Public key | RLS required; never service role. |
| `EXPO_PUBLIC_API_URL` | Mobile | Public config | Device-reachable API; HTTPS in store build. |
| `EXPO_PUBLIC_SUPABASE_URL` | Mobile | Public config | Correct project per build profile. |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Mobile | Public key | Publishable only. |
| `EXPO_PUBLIC_DEMO_OTP` | Local only | Development secret/test value | Build pipeline rejects for staging/prod. |
| `PAYMENT_PROVIDER`, `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET` | Future API | Secret | Provider adapter allowlist; sandbox/production keys segregated. |
| `OTP_PROVIDER_*` | Future Auth adapter | Secret | Provider-specific verification and sending limits. |
| `PUSH_PROVIDER_*`, `EMAIL_PROVIDER_*` | Future worker | Secret | Encrypted storage; rotate and monitor. |
| `SENTRY_DSN` or telemetry endpoint | Future clients/API | May be public endpoint key | Configure PII scrubbing and environment tag before release. |

# Appendix B. Data and access checklist

Before adding a table, view, storage bucket, RPC or API response, answer:

1. Who owns each row and what organization/trip does it belong to?
2. Which roles can select, insert, update, delete, export, or invoke it?
3. Does RLS cover anon, authenticated, and service role? Are grants narrower than RLS assumptions?
4. Does a public view expose later-added columns through wildcard selection?
5. Can a relation join reveal passenger phone, notes, or location to a broad reader?
6. Is a SECURITY DEFINER RPC needed? Does it fix `search_path`, validate caller identity, and have explicit EXECUTE grants?
7. What is the retention/deletion rule, audit event, backup implication, and migration path?
8. Are negative tests included for a second rider, unrelated operator, revoked staff member, and anonymous request?

# Appendix C. Current API request models

| Model | Fields and constraints (current) |
|---|---|
| `BookingCreate` | `trip_id`; `seat_number` 1–8 chars; `passenger_name` 2–120; `passenger_phone` 6–32; optional `hold_token`. |
| `SeatHoldCreate` | `trip_id`; `seat_number` 1–8 chars. |
| `OperatorTripCreate` | Route code 2–32; `city`/`intercity`; origin/destination and city each 2–120; operator/coach 2–120; datetime departure/arrival; fare >0; capacity 1–100. |
| `OperatorTripStatusUpdate` | `is_bookable` boolean. |
| `OperatorTripTrackingUpdate` | Journey enum `scheduled`, `boarding`, `on_route`, `delayed`, `arrived`, `cancelled`; location label max 120; ETA 0–1440; progress 0–100; latitude −90..90; longitude −180..180. |
| `OperatorBoardingUpdate` | `not_checked_in`, `checked_in`, `boarded`, `no_show`. |
| `OperatorTicketValidationRequest` | `ticket_reference` 3–300 chars; `trip_id`. |
| `OperatorServiceAlertCreate` | Optional route ID/service type; severity `good`, `minor`, `major`; title 3–120; detail 3–800. |
| `SupportRequestCreate` | Category `booking`, `bus_delay`, `lost_item`, `accessibility`, `other`; message 8–1200; optional booking ID. |
| `OperatorSupportRequestUpdate` | Status `open`, `in_progress`, `resolved`, `closed`; operator note max 1200. |
| `RefundRequestCreate` | Reason default “Changed travel plans”, 3–500 chars. |
| `OperatorRefundReview` | `reviewing`, `approved`, `rejected`; optional note max 500. |
| `RiderProfileUpdate` | Optional profile/emergency preferences; language English/Amharic; passenger count 1–4; seat preference Any/Window/Aisle. |
| `RiderAvatarUpload` | Base64 image 16–7,000,000 chars; JPEG/PNG/WebP; decoded limit 5 MiB. |
| `SavedJourneyCreate/Update` | Journey key 3–500, arbitrary JSON journey; boolean alert preference. |

\newpage

# Appendix D. Release checklist

## D.1 Before staging

- [ ] Requirement IDs and acceptance criteria included in release issue.
- [ ] Peer review complete; no debug endpoint, demo OTP or secret in production config.
- [ ] Web/mobile/API type checks and build complete; CI test evidence attached.
- [ ] Migration tested from empty and previous head; RLS/policy grants reviewed.
- [ ] Provider callback tested for valid, invalid, duplicate, delayed, mismatched, and replayed event.
- [ ] Accessibility, language and target-device checks complete for touched flows.
- [ ] Data/privacy notice and support instructions updated.

## D.2 Before production

- [ ] Partner agreement and route/schedule/boarding process approved.
- [ ] Production secrets installed by authorized operator; no sandbox credentials remain.
- [ ] Individual staff accounts and role scopes tested; shared operator key removed.
- [ ] Latest encrypted backup and restore evidence available.
- [ ] Monitoring, alerts, incident commander, support owner and escalation contacts active.
- [ ] Payment reconciliation and refund process staffed.
- [ ] Staff trained; manual/offline fallback rehearsed.
- [ ] Staged rollout and rollback/forward-fix plan approved.
- [ ] Release SHA, migration IDs, approvals, and smoke-test result recorded.

# Appendix E. Glossary

| Term | Definition |
|---|---|
| RLS | PostgreSQL row-level security used to restrict rows by role and policy. |
| Seat hold | Temporary, server-owned claim on a seat while a rider completes checkout. |
| Provider callback / webhook | Authenticated server-to-server event from a payment or messaging provider. |
| Outbox | Durable event row committed with a domain transaction and delivered asynchronously. |
| Idempotency | Repeating the same logical request produces the same result without duplicate business effects. |
| Merchant of record | Entity contractually responsible for selling the service and related payment/tax obligations. |
| RPO | Maximum targeted time window of data that may be lost after recovery. |
| RTO | Maximum targeted time to restore a service after outage. |
| PII | Information that identifies or can reasonably be linked to a person. |
| Pilot | Controlled, limited operating deployment with explicit participants, support, scope and exit criteria. |
| Current | Directly evidenced in checked-in repository; not necessarily deployed or production-verified. |
| Target | Required design or control for a future controlled production pilot. |

# Appendix F. Development checklist and closure record

The detailed implementation register is maintained in [`SholGo_Development_Checklist.md`](SholGo_Development_Checklist.md). It maps the P0/P1/P2 work in the engineering backlog to acceptance evidence and contains ownership, status, acceptance, and closure fields. Its dated repository snapshot separates partial implementation from formal acceptance: no item is accepted or closed until evidence is reviewed and the responsible people record their decisions. Update the snapshot as work and sign-offs change. Apply the status definitions and closeout controls in “Development checklist and closeout control” above.

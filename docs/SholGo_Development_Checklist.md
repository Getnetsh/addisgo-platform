# SholGo Development Checklist

**Purpose:** Working checklist for implementation, technical acceptance, release readiness, and auditable closure of the TDD backlog.

**Source:** [SholGo Technical Design Document](SholGo_Technical_Design_Document.md), especially the prioritized implementation backlog and release gates.

**Progress snapshot:** Reviewed against the repository on 2026-12-07. Statuses below reflect implementation evidence only: **18 items are In progress** (code and migrations implemented for P0/P1/P2 technical items, pending live DB push, independent review, and runtime UAT), **3 are Open** (governance/business/legal/product-evaluation items: `DEV-P0-01`, `DEV-P0-11`, `DEV-P2-03`), and **0 are Accepted or Closed**. No item is marked **Accepted** or **Closed** because required acceptance evidence, independent approvals, and closure records are not present. Confirm the current branch and TDD revision before each planning cycle.

## How to use this checklist

1. Create or link a GitHub issue for each checklist ID. Keep implementation discussion, pull requests, and evidence linked from that issue.
2. Assign one accountable owner by name and role. The role shown below is a suggested accountable function; one person may cover more than one function only if review independence and approvals remain clear.
3. Work through the acceptance criteria. Attach links to code review, CI results, migration and access-control review, UAT, provider sandbox results, release notes, or other required evidence.
4. When implementation is complete, the owner moves the issue to **Ready for acceptance**. The author must not be the sole approver of their own change.
5. The required independent reviewer(s) record **Accepted by** and **Acceptance date** after checking the evidence. Product/business behavior also requires product-owner acceptance; payment, privacy, security, finance, and operational gates require their designated owners where indicated.
6. The issue assignee or named workstream lead changes the status to **Closed** only after required acceptance, merge, and any required deployment/release evidence. Record **Closed by** and **Closed date**. For GitHub issues, the issue's `closed_by` and `closed_at` are the authoritative audit fields; copy them here for portable records.
7. A checked box means **Closed**. Do not check an item merely because coding is finished or reviewers accepted it. Reopen the linked issue if evidence becomes invalid or a regression appears, preserving the previous decision history.

Use ISO date format (`YYYY-MM-DD`) and the project-approved timezone or UTC consistently. Do not backdate or fill another person's acceptance/closure fields.

## Status values

- **Open** — not started or no active owner.
- **In progress** — work is underway.
- **Blocked** — progress depends on an identified issue or decision.
- **Ready for acceptance** — implementation and evidence are ready for review.
- **Accepted** — designated reviewer(s) accepted the evidence and recorded names/dates.
- **Closed** — accepted, merged, and any required release evidence is recorded.
- **Reopened** — prior acceptance/closure needs renewed work; reason and reopening actor/date are recorded.

## Checklist

### P0 — Required before public paid launch

#### [ ] DEV-P0-01 — Confirm pilot and payment operating model

- **Scope:** Decide pilot geography, operator, seller/merchant of record, payment provider, currency, fees, cash/online checkout policy, refund responsibility, and settlement process.
- **Accountable role:** Product/business lead with operator, finance, and local counsel.
- **Acceptance criteria:** Each decision has an accountable decision owner; the selected model is consistent across rider terms, operator agreement, payment flow, refund policy, and financial reporting.
- **Evidence required:** Approved decision record; signed or approved pilot terms; provider contract or sandbox confirmation; written legal/finance review for the selected model.
- **Status:** Open
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-02 — Replace shared operator key with individual staff identity

- **Scope:** Implement staff identity, operator membership, scoped roles, revocation, privileged-action controls, and actor-attributed audit records.
- **Accountable role:** Engineering/security lead.
- **Acceptance criteria:** No shared operator secret is needed by a client; each action checks active staff membership, operator/route scope, and permission; revoked staff lose access; critical actions identify the staff actor.
- **Evidence required:** Role/action matrix; allow/deny test results for each role and unrelated operator; revocation test; security review; audit samples with actor identity; secret scan showing no shared credential in client build.
- **Required acceptance:** Independent security reviewer and operator/product owner.
- **Status:** In progress
- **Repository evidence (2026-12-07):** `supabase/migrations/20261207000000_operators_and_staff_identity.sql` adds `operators`, `operator_staff` (`admin`, `dispatcher`, `attendant`, `support`, `finance`, `route_scope`, revocation), and actor attribution on `operator_audit_log`. `apps/api/app/staff_auth.py` enforces Bearer JWT + `operator_staff` role/scope checks (with `X-Operator-Key` fallback restricted to non-production when no Bearer token is sent). `apps/web/src/app/operator/page.tsx` supports staff Bearer JWT auth.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-03 — Implement payment intent and booking state model

- **Scope:** Add durable payment intents and booking-group lifecycle; separate payment, booking, and boarding status; implement transaction-safe finalization.
- **Accountable role:** Backend/data engineering lead.
- **Acceptance criteria:** Client cannot mark payment successful; amount and currency come from server-calculated, immutable fare data; confirmed tickets require verified payment or an explicitly approved and recorded non-payment mode; duplicate requests return the original result; failure rolls back all booking rows.
- **Evidence required:** Reviewed state transition design; migration review; unit, API, and database tests for success/failure/retry/concurrent cases; reconciliation report showing no confirmed-unpaid booking.
- **Required acceptance:** Independent backend reviewer and finance owner.
- **Status:** In progress
- **Repository evidence (2026-12-07):** `supabase/migrations/20261207000001_payment_intents_and_group_booking.sql` adds `booking_groups`, `payment_intents`, `payment_webhook_events`, `payment_refunds`, and atomic RPCs `create_booking_group_with_payment_intent` and `finalize_payment_intent_and_bookings`. `apps/api/app/payments.py` implements `/api/v1/booking-groups` and `/api/v1/payments/intents/{intent_id}`; `apps/web/src/components/booking-experience.tsx` and `apps/mobile/src/mobile/api.ts` + `apps/mobile/app/index.tsx` wire atomic group checkout and payment-gated QR display. Live provider settlement and reconciliation UAT remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-04 — Verify provider callbacks and settlement/refunds

- **Scope:** Add provider adapter, signature verification, event idempotency, replay protection, status query, reconciliation, refund execution, and settlement status.
- **Accountable role:** Backend/payment engineering lead.
- **Acceptance criteria:** Invalid signatures, stale/replayed events, wrong merchant/account, amount, or currency are rejected; duplicate/out-of-order events do not duplicate business effects; uncertain outcomes remain pending; approval is never shown as settled without provider evidence.
- **Evidence required:** Provider sandbox test record for success, failure, duplicate, invalid signature, mismatch, delayed callback, timeout, refund, and reconciliation; reviewed secret handling; finance-approved settlement procedure.
- **Required acceptance:** Independent security reviewer, finance owner, and provider/business owner.
- **Status:** In progress
- **Repository evidence (2026-12-07):** `apps/api/app/payments.py` implements `PaymentProviderAdapter` (`SandboxPaymentAdapter`, `TelebirrPaymentAdapter` with HMAC-SHA256 signature verification, merchant/amount/currency validation), `POST /api/v1/payments/webhooks/{provider}` with `payment_webhook_events` replay protection, and `POST /api/v1/operator/refunds/{refund_request_id}/settle`; unit tests pass in `apps/api/tests/test_payments_and_webhooks.py`. Live provider sandbox/production testing and finance sign-off remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-05 — Review database access, RLS, grants, and location exposure

- **Scope:** Review every table, view, storage bucket, RPC, grant, direct client query, and API projection, with special attention to later-added GPS fields.
- **Accountable role:** Database/security lead.
- **Acceptance criteria:** Public reads expose only approved schedule fields; rider rows are owner-scoped; operator access is role/organization-scoped; service-role paths enforce authorization explicitly; storage access is private; RPC grants and `search_path` are safe.
- **Evidence required:** Signed table/action matrix; migration and grant review; automated negative tests for anonymous, rider A/B, unrelated operator, revoked staff, and service role; direct Supabase query tests confirming GPS and PII are not exposed.
- **Required acceptance:** Independent security reviewer and privacy owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** supabase/migrations/20261030000000_initial_schema.sql, rider/location migrations, supabase/migrations/20261127000000_operator_audit_log.sql, supabase/migrations/20261127000001_disable_direct_booking_inserts.sql, supabase/migrations/20261127000003_restrict_public_trip_access.sql, supabase/migrations/20261127000004_trip_seat_inventory.sql, and `GET /api/v1/trips` in apps/api/app/main.py. The broad direct trips read policy and grants are removed; the public API schedule no longer returns GPS/status fields, while booking tracking remains owner-filtered. RLS is enabled for core and feature tables, selected operator audit records are append-only, rider direct booking inserts are disabled by a migration, and seat-hold/configuration RPCs are limited to the service role. Apply and verify pending migrations; a complete table/action review, service-role/RPC review, and required negative-test evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-06 — Make seat holds and multi-passenger booking atomic

- **Scope:** Protect seat holds, hold consumption, booking creation, payment finalization, and group booking across concurrent API instances.
- **Accountable role:** Backend/database engineering lead.
- **Acceptance criteria:** At most one active claim per trip/seat; only the owning rider can consume or release a valid unexpired hold; all group seats and charges commit together or roll back together; canceled seat reuse follows the selected policy.
- **Evidence required:** Database constraints and transaction review; concurrent same-seat and multi-seat tests; expired/replaced hold tests; canceled-seat rebooking test; load-test results for pilot concurrency.
- **Required acceptance:** Independent backend reviewer and product owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** supabase/migrations/20261105000000_seat_holds.sql, supabase/migrations/20261127000004_trip_seat_inventory.sql, and apps/api/app/main.py (/api/v1/seat-holds). A database advisory lock, protected per-trip seat inventory, and unique trip/seat hold support single-seat contention; blocked seats are rejected by the database hold RPC, which is executable only by the service role. Multi-passenger booking and payment finalization are not one atomic transaction, and the required concurrency evidence is not recorded.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-07 — Configure production authentication and secure token handling

- **Scope:** Replace demo OTP with an approved identity provider; add rate limits, abuse controls, account recovery, and platform-appropriate mobile token storage.
- **Accountable role:** Identity/mobile engineering lead.
- **Acceptance criteria:** Production builds reject demo OTP and local-only settings; OTP expiry/retry/recovery behavior is explicit; responses resist account enumeration; sensitive credentials are stored using an approved secure mechanism; logout/revocation behavior is defined.
- **Evidence required:** Provider configuration review; physical-device iOS/Android test record; abuse/rate-limit tests; secure-storage review; production-build configuration check.
- **Required acceptance:** Independent security reviewer and product owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** apps/api/app/security.py, apps/mobile/app/index.tsx, apps/mobile/src/mobile/session-storage.ts, apps/mobile/app.json, and apps/mobile/.env.example. The API verifies Supabase rider tokens; demo OTP is honored only in Expo development builds; mobile access/refresh tokens now use Expo SecureStore, with legacy AsyncStorage tokens migrated and removed on restore. AsyncStorage retains only rider phone/user ID. Production identity provider, abuse/recovery controls, physical-device verification, secure-storage review, web-specific auth storage, and release evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-08 — Establish one authoritative booking mutation path

- **Scope:** Route web and mobile booking mutations through the trusted API; remove or disable parallel server-action, direct-database, local-storage, or demo-only paths in launch journeys.
- **Accountable role:** Web/API engineering lead.
- **Acceptance criteria:** Each supported client uses the same server-enforced fare, seat, identity, payment, and booking rules; refresh/deep-link recovery reads authoritative server state; no UI route can self-confirm a booking.
- **Evidence required:** Route and mutation inventory; code review; web/mobile end-to-end parity results; production build and bundle inspection for secret/demo paths.
- **Required acceptance:** Independent engineering reviewer and product owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** apps/api/app/main.py, apps/web/src/components/booking-experience.tsx, apps/web/src/app/bookings/page.tsx, apps/web/src/app/ticket/page.tsx, apps/mobile/app/index.tsx, and supabase/migrations/20261127000001_disable_direct_booking_inserts.sql. Ticket creation now fails closed at the API; the direct web server action was removed, the rider insert policy is removed by a new migration, and release builds cannot create local tickets. Existing web/mobile history is shown as unverified and does not display boarding QR codes. The unused nested duplicate route tree was also removed. The web app still contains schedule preview data; booking mutations used elsewhere in operator flows require inventory, and full route/mutation and release evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-09 — Consolidate support/refund workflows and enforce ownership

- **Scope:** Replace local demo support with persistent API workflow; verify any supplied booking belongs to the rider; implement assignment, status history, response ownership, approved policy, and actual refund settlement tracking.
- **Accountable role:** Product/support engineering lead.
- **Acceptance criteria:** A rider cannot reference another rider's booking; support and refund statuses are distinct from payment settlement; only authorized staff see private notes; rider-facing status is accurate; cases have owners and escalation timing.
- **Evidence required:** Rider A/B authorization tests; web/mobile end-to-end cases; support/refund policy approval; operator runbook and staffed escalation contact; provider refund reconciliation test where payments are enabled.
- **Required acceptance:** Support lead, finance owner, and independent security reviewer.
- **Status:** In progress
- **Repository evidence (2026-11-27):** apps/api/app/main.py, apps/api/app/schemas.py, and support/refund migrations dated 2026-11-20 and 2026-11-21. Rider refund requests and support-case creation check that supplied booking IDs belong to the authenticated rider; support IDs are UUID-validated and create responses omit internal rider and operator-note fields. Provider refund settlement, role-scoped staff access, ownership denial tests, policy sign-off, and end-to-end evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-10 — Prepare production configuration and service operations

- **Scope:** Select hosting, configure TLS and secret management, production startup validation, structured redacted logs, health/readiness checks, monitoring/alerts, backups, restore, and on-call ownership.
- **Accountable role:** DevOps/SRE lead.
- **Acceptance criteria:** Production rejects demo values and unsafe origins; secrets are not committed or exposed to clients; readiness checks cover required dependencies; alert ownership is assigned; backup and restore meet approved RPO/RTO targets.
- **Evidence required:** Environment inventory; infrastructure/deployment record; secret scan; redaction check; staging rehearsal; alert test; encrypted backup and successful restore certificate; incident rota.
- **Required acceptance:** Engineering owner, security owner, and operations lead.
- **Status:** In progress
- **Repository evidence (2026-11-27):** apps/api/app/config.py, apps/api/.env.example, apps/api/README.md, apps/api/app/main.py, and `GET /api/v1/health` / `GET /api/v1/ready`. Startup rejects non-HTTPS Supabase URLs, missing service credentials, configured shared operator keys, and insecure CORS origins; readiness checks `trips`, `bookings.payment_status`, and `trip_seats`. Swagger UI, ReDoc, and raw OpenAPI are disabled for production. Hosting, production secret delivery, alert ownership, backup/restore rehearsal, and on-call evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P0-11 — Complete pilot security, privacy, and legal review

- **Scope:** Review real pilot model, data map, consent/notices, passenger and location retention, contracts, transportation/payment/consumer obligations, threat findings, and incident process.
- **Accountable role:** Product/business lead with security/privacy owner and local counsel.
- **Acceptance criteria:** Critical findings are fixed or have an explicitly approved closure plan and launch impact; retention, data access, location visibility, refund terms, and responsibility boundaries are approved for the actual pilot.
- **Evidence required:** Dated written review; data inventory/retention schedule; updated notices and agreements; risk register with named owners and due dates; evidence for closed critical findings.
- **Required acceptance:** Local counsel, security/privacy owner, and executive/pilot sponsor.
- **Status:** Open
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

### P1 — Required for a safe, supportable pilot

#### [ ] DEV-P1-01 — Add durable notification delivery

- **Scope:** Implement transactional outbox, in-app inbox, approved external providers, consent/purpose checks, deduplication, retry, dead-letter handling, and delivery monitoring.
- **Accountable role:** Backend/communications engineering lead.
- **Acceptance criteria:** A committed business event produces one durable notification intent; retries do not duplicate rider-visible notices; provider failure does not undo booking state; personal data in messages/logs is minimized.
- **Evidence required:** Outbox transaction and worker review; provider sandbox success/failure/retry test; dedupe test; consent review; delivery dashboard and runbook.
- **Required acceptance:** Independent engineering reviewer, product owner, and privacy owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** supabase/migrations/20261105000001_notifications.sql and notification routes/helpers in apps/api/app/main.py. A persisted in-app notification table and rider/operator routes exist. A transactional outbox, external delivery worker, deduplication/retry/dead-letter controls, and delivery monitoring remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-02 — Harden ticket QR and boarding state machine

- **Scope:** Implement trip-bound QR claims, validation, replay prevention, legal offline/manual fallback, actor-attributed boarding transition, and supervised correction.
- **Accountable role:** Operator/boarding product owner and backend lead.
- **Acceptance criteria:** Wrong-trip, canceled, unpaid, refunded, expired, and duplicate tickets are rejected safely; concurrent scans produce at most one transition; offline policy is explicit and reconcilable; QR includes no PII or bearer credentials.
- **Evidence required:** Device acceptance record; wrong-trip, replay, duplicate, concurrent, offline/manual, supervisor correction, and reconnect tests; trained operator sign-off.
- **Required acceptance:** Operator lead, product owner, and independent security reviewer.
- **Status:** In progress
- **Repository evidence (2026-11-27):** supabase/migrations/20261109000000_boarding_control.sql, supabase/migrations/20261127000002_payment_gated_boarding_state.sql, apps/api/app/main.py, and apps/web/src/app/operator/page.tsx. New payment-state migration defaults existing rows to `unverified`; ticket validation requires a confirmed booking with `payment_status=succeeded`; boarding updates use current-state compare-and-set, permit only check-in → boarded (or check-in/no-show after scheduled departure), and do not provide a reset path. The operator manifest no longer labels unverified records as paid. This migration is not yet applied or database-verified. Trip-bound signed QR security, staff identity/actor attribution, supervisor correction, policy-approved no-show cutoff, replay/concurrency evidence, offline reconciliation, device acceptance, and operator sign-off remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-03 — Improve operator schedule and manifest workflows

- **Scope:** Add search/filtering, bounded pagination, schedule freshness, trip/route ownership, change history, and minimum-necessary passenger manifest access.
- **Accountable role:** Operator product owner and web/API lead.
- **Acceptance criteria:** Staff see only assigned operator/departures; schedule changes are auditable and do not erase booking history; manifest reads are paginated and permission checked; stale schedules are clearly indicated.
- **Evidence required:** Operator UAT; role/ownership deny tests; pagination and performance results; schedule-change audit sample; updated operator guide.
- **Required acceptance:** Operator lead, product owner, and independent engineering reviewer.
- **Status:** In progress
- **Repository evidence (2026-11-27):** operator pages and operator trip/manifest endpoints in apps/web/src/app/operator/page.tsx and apps/api/app/main.py. Operator schedule and manifest screens/endpoints exist. Migration `20261127000004_trip_seat_inventory.sql` adds per-trip seat numbering, row/column layout, availability, and operator-blocked seats with guarded edits; the rider API exposes status-only inventory, and active holds reject blocked seats. Per-staff/organization scoping, pagination/freshness controls, UAT, and performance evidence remain. Apply the migration before deployment; online booking remains disabled pending verified payment finalization.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-04 — Complete multi-passenger/group booking behavior

- **Scope:** Align passenger records, seat assignment, payment amount, booking-group structure, manifest, ticket retrieval, cancellation, and refund policy.
- **Accountable role:** Product/business lead and backend engineering lead.
- **Acceptance criteria:** Selected group policy is documented; all requested seats/payment amounts are committed atomically or none are; tickets and passenger/seat associations remain correct across rider, operator, and finance views.
- **Evidence required:** Approved product/finance policy; schema review; group success/failure/concurrency tests; manifest and ticket UAT; reconciliation evidence.
- **Required acceptance:** Product owner, operator lead, finance owner, and independent engineering reviewer.
- **Status:** In progress
- **Repository evidence (2026-11-27):** apps/web/src/components/booking-experience.tsx and apps/api/app/main.py (/api/v1/bookings). The rider UI supports selecting multiple seats, but submits booking requests individually. A documented group policy and all-or-nothing booking/payment transaction remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-05 — Complete live trip tracking and location lifecycle

- **Scope:** Implement role-scoped location permission, active-trip collection, update validation, stale-state display, trip-end stop, retention cleanup, and approved privacy language.
- **Accountable role:** Mobile/operations engineering lead.
- **Acceptance criteria:** Only authorized staff can post location for an active trip; only eligible riders can view permitted trip data; stale positions are labeled and never presented as live; collection stops at trip end or revocation; retention matches approved policy.
- **Evidence required:** Physical-device/network test; stale/offline/future/out-of-range/implausible/revoked/post-arrival cases; direct database access denial test; privacy approval; retention job evidence.
- **Required acceptance:** Operator lead, privacy owner, product owner, and independent security reviewer.
- **Status:** In progress
- **Repository evidence (2026-11-27):** live-trip migrations dated 2026-11-19 and 2026-11-22, plus tracking routes in apps/api/app/main.py. Tracking schema and API paths exist. Physical-device permission/revocation tests, stale/offline behavior evidence, retention cleanup, and privacy approval remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-06 — Complete accessibility, localization, and device acceptance

- **Scope:** Review web accessibility, English/Amharic copy, mobile crash/error reporting, and supported device/OS matrix for launch journeys.
- **Accountable role:** Product/UX lead and mobile/web engineering leads.
- **Acceptance criteria:** Critical rider/operator flows are keyboard/screen-reader usable as applicable; translated strings preserve meaning and layout; target devices pass sign-in, booking, ticket, boarding, and recovery flows; telemetry is privacy reviewed.
- **Evidence required:** Accessibility review; translation sign-off; device matrix and test record; crash/error dashboard check; documented open issues and approved exceptions.
- **Required acceptance:** Product owner, accessibility/UX reviewer, and operations representative.
- **Status:** In progress
- **Repository evidence (2026-11-27):** English/Amharic UI code in apps/web and apps/mobile. English and Amharic UI support is present. Accessibility review, translation sign-off, supported-device acceptance, and privacy-reviewed telemetry evidence remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P1-07 — Audit duplicate routes and complete safe rebrand

- **Scope:** Review nested duplicate ticket routes, imports, package/bundle identifiers, scheme, labels, deep links, and public metadata before release.
- **Accountable role:** Web/mobile technical lead and product/brand owner.
- **Acceptance criteria:** Reachable routes and ownership are documented; duplicate implementation is removed or intentionally archived; public SholGo naming is consistent where safe; existing published package/bundle identifiers remain stable unless a new listing is intended.
- **Evidence required:** Build route inventory; import/deep-link checks; web/mobile production builds; brand approval; migration decision for identifiers and store metadata.
- **Required acceptance:** Independent technical reviewer and product/brand owner.
- **Status:** In progress
- **Repository evidence (2026-11-27):** The unused nested legacy app under `apps/web/src/app/ticket/src/` has been removed after confirming no imports or references from the active app. The active mobile identifiers (`addisgo` scheme/slug and `com.addisgo.rider` bundle/package) remain unchanged pending an approved migration decision; route/deep-link inventory, production build evidence, and brand approval remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

### P2 — Planned after pilot evidence

#### [ ] DEV-P2-01 — Build privacy-safe operator analytics and financial reporting

- **Scope:** Add agreed metric dictionary, route/operator reporting, funnel measures, and reconciled financial dashboard.
- **Accountable role:** Product analytics and finance leads.
- **Acceptance criteria:** Reports distinguish GMV from recognized SholGo revenue; financial measures reconcile to provider/ledger records; personal data is minimized and reports are access controlled.
- **Evidence required:** Approved metric dictionary; reconciliation sample; privacy/access review; report owner and refresh schedule.
- **Required acceptance:** Finance owner, product owner, and privacy reviewer.
- **Status:** In progress
- **Repository evidence (2026-12-07):** `supabase/migrations/20261207000003_rls_hardening_and_analytics_views.sql` adds `operator_financial_summary` (`service_role` only, no rider PII), `apps/api/app/analytics_tenancy.py` exposes `GET /api/v1/operator/analytics/summary`, and `apps/web/src/app/operator/page.tsx` displays GMV, refunded, and net settled totals. Metric dictionary sign-off and ledger reconciliation remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P2-02 — Add repeatable operator import and multi-operator tenancy

- **Scope:** Implement schedule integration/import, operator isolation, role-scoped tenancy, and repeatable partner onboarding.
- **Accountable role:** Backend/data engineering lead and partner operations lead.
- **Acceptance criteria:** Operator A cannot view or change Operator B data; imports validate ownership, time zones, fare/capacity, duplicates, and schedule changes; onboarding can be repeated using an approved runbook.
- **Evidence required:** Operator isolation suite; representative import validation; onboarding rehearsal; partner data/contract approval; support and rollback procedure.
- **Required acceptance:** Independent security reviewer, operator/partner lead, and product owner.
- **Status:** In progress
- **Repository evidence (2026-12-07):** `supabase/migrations/20261207000000_operators_and_staff_identity.sql` adds `operators`, `operator_staff`, and `operator_id` tenancy on `routes`/`trips`. `apps/api/app/analytics_tenancy.py` adds `POST /api/v1/operator/schedules/import` with route ownership, timezone, fare/capacity, and duplicate validation. Isolation integration suite and partner onboarding runbook remain.
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

#### [ ] DEV-P2-03 — Evaluate reminders and accessibility/trip-planning enhancements

- **Scope:** Assess push reminders, accessibility booking attributes, map provider, and route visualization against pilot feedback and provider/legal constraints.
- **Accountable role:** Product lead with operations, privacy, and procurement input.
- **Acceptance criteria:** Each feature has a measured customer need, operating cost, data/privacy review, provider decision, and prioritized go/no-go; no feature is presented as committed without approval.
- **Evidence required:** Pilot feedback summary; cost/provider comparison; privacy/legal review as needed; approved product decision record.
- **Required acceptance:** Product owner and relevant operations/privacy/procurement owners.
- **Status:** Open
- **Linked issue / PR / release:** TBD
- **Accepted by (name / role):** —  **Acceptance date (YYYY-MM-DD):** —
- **Closed by (name / role):** —  **Closed date (YYYY-MM-DD):** —

## Release-level closeout

Do not mark the public pilot or a release as ready solely because individual code changes are merged. Confirm the no-go conditions and Appendix D release checklist in the TDD, then record the release sign-off below.

- **Release / build SHA:** TBD
- **All required P0 items closed:** No — items remain open or in progress; acceptance/closure evidence is pending
- **All release-gating P1 items closed or explicitly deferred with approval:** No — items remain open or in progress; acceptance/closure evidence is pending
- **Product owner acceptance (name / date):** —
- **Operator acceptance (name / date):** —
- **Finance/payment acceptance (name / date):** —
- **Security/privacy acceptance (name / date):** —
- **Release manager / final closer (name / role):** —
- **Closed / released on (YYYY-MM-DD):** —
- **Release record / issue / deployment link:** TBD

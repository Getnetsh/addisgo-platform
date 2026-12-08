---
title: "SholGo Business Requirements and Investment Case"
subtitle: "Investor and Strategic Partner Edition"
author: "SholGo"
date: "27 November 2026"
document-code: "BRD-SG-001"
version: "2.0 — Investor Edition"
status: "Confidential discussion draft — financial terms subject to management confirmation"
---

# Document control

| Field | Value |
|---|---|
| Document purpose | Explain the customer problem, product, operating model, resource plan, investment use, milestones, risks, and measurable outcomes in plain language. |
| Intended readers | Investors, strategic partners, transport operators, grant makers, and non-technical decision makers. |
| Product stage | Early product / pre-commercial pilot. Repository capabilities exist; public commercial launch, live payment processing, and operating traction are not evidenced in the repository. |
| First-market planning assumption | Addis Ababa, with a small, explicitly selected intercity corridor only after the city pilot has met its exit criteria. This is a proposed plan, not a confirmed operating commitment. |
| Companion document | *SholGo Technical Design Document*, TDD-SG-001. |
| Source of truth | SholGo repository at the commit associated with this document release; README, application code, API, package manifests, configuration examples, and ordered Supabase migrations. |

**Confidentiality and reliance.** This is a planning document for discussion. It is not an offer to sell securities, a financial forecast, legal advice, a market study, or a promise of service availability. No user, revenue, market-share, partnership, regulatory approval, or investment return is represented as achieved unless supported by separate dated evidence.

**Status labels.** **In repository** means code or schema is present; it does not by itself prove production operation. **Partial/demo** means a UI, sample flow, or development integration exists but is not a commercial service. **Proposed** means future scope. **Decision required** means management, operator, provider, or counsel must decide before implementation or launch.

\newpage

# Contents

1. Investor summary
2. The customer problem and opportunity
3. SholGo product and customer value
4. Product maturity and evidence
5. Target customers and launch focus
6. Revenue model and unit-economics plan
7. Go-to-market and pilot design
8. Capital plan and use of proceeds
9. Milestones, outcomes, and investor reporting
10. Requirements and scope register
11. Operating model and governance
12. Risk register and mitigations
13. Assumptions and decisions required
14. Diligence and evidence index
- Appendices: user journeys, measures, glossary

# Investor summary

## The proposition

**SholGo is building a digital booking and operations service for scheduled city and intercity bus travel in Ethiopia.** Riders can discover departures, select seats, manage tickets, and receive journey updates. Transport operators can publish schedules, manage passenger manifests, validate tickets, record boarding, send service notices, and share trip progress.

The strategic opportunity is to connect fragmented timetable and passenger workflows with a focused digital layer that can be adopted route by route. The initial product foundation already includes rider web and mobile experiences, an operator web portal, a Python API, Supabase-backed identity and data, seat-hold logic, ticket references and QR-style passes, support and refund-review flows, and live journey fields. The next financing objective is to turn this foundation into a safe, verified pilot with real operators and riders.

## What the investment would finance

The proposed capital is intended to move SholGo through a gated launch programme:

1. Establish a narrow operating scope with one accountable transport partner and a selected set of routes.
2. Close payment, booking integrity, access-control, privacy, support, and operational-readiness gaps.
3. Verify rider, operator, and boarding journeys on real devices and with test transactions.
4. Run a controlled pilot with staffed support and daily financial and service review.
5. Use measured pilot evidence to decide whether to expand the route network and customer acquisition.

Capital should be released against stage gates and budget reporting. The first tranche funds evidence and launch readiness; later spend expands only after partner, safety, service, and contribution-margin conditions are met.

## The investment case at a glance

| Investor question | SholGo answer at this stage |
|---|---|
| What is being built? | A rider booking and digital-ticket experience linked to an operator schedule, manifest, boarding, service-alert, and trip-status workflow. |
| What exists? | A repository with web, mobile, API, shared packages, migrations, local development setup, and preview-schedule tooling. Feature-level status is in Section 4. |
| What has not been proven? | Public commercial launch, live payment settlement, production OTP delivery, recurring demand, operator contract conversion, service reliability at scale, and revenue. |
| Who pays? | Proposed payers are transport operators and/or riders. The commission, booking fee, subscription, and settlement arrangement remain commercial decisions requiring partner validation. |
| Where first? | Proposed focused pilot in Addis Ababa, bounded by selected route(s), operator(s), devices, hours, and support capacity. |
| What is the immediate financing objective? | An **illustrative ETB 34 million planning target** for a 12-month, single-city, one-operator pilot programme, with controlled readiness and launch spending. It is an assumption-led working case, not a management-approved raise or vendor-quoted budget. |
| What returns can be claimed today? | No return, valuation, revenue forecast, or traction claim is made in this document. The pilot is designed to generate evidence for a later operating forecast and expansion decision. |

## Why SholGo may be worth testing

- **A concrete operational wedge.** Digital seat inventory, ticket lookup, boarding records, and trip communications address connected parts of the bus journey rather than only creating a brochure or timetable.
- **Multiple access points.** The repository includes a responsive rider website and an Expo rider app, plus a browser-based operator portal.
- **A local-market foundation.** ETB fare fields, Ethiopian city examples, English and Amharic preferences, and local travel routes appear in the current product and sample content. These are product signals, not evidence of market fit.
- **Incremental deployment path.** A partner can begin with a controlled route and a small operating group; broader route coverage, payment integrations, and automated communications can follow after evidence.
- **Clear technical risks.** The payment-confirmation gap, shared operator credential, unverified policies, and incomplete production operations are identified openly with closure criteria in the companion TDD.

# The customer problem and opportunity

## Problem framing

SholGo starts from a set of hypotheses to validate with riders and transport operators. It does not present these hypotheses as independently researched market facts.

| Stakeholder | Problem hypothesis to validate | What SholGo tests |
|---|---|---|
| Rider | Departure and seat information can be hard to compare or confirm remotely; trip changes may be communicated through disconnected channels. | Searchable schedule, seat selection, digital booking reference, ticket access, alerts, and trip updates. |
| Bus operator | Reservations, passenger lists, ticket checks, and departure changes may rely on manual entry or separate tools. | One operator workspace for departures, manifests, validation, boarding, alerts, and tracking updates. |
| Crew / boarding staff | Confirming a passenger and preventing reuse of a ticket can be slow and inconsistent. | Booking-reference / QR-value lookup, selected-trip check, and explicit boarding states. |
| Transport business owner | It can be difficult to see demand and occupancy by departure and route in a timely way. | A digital manifest and pilot reporting set; management analytics remain a future product requirement. |

## Discovery required before capital scale up

The first 30–60 days of a funded programme should validate, not assume:

- How many licensed or otherwise authorized operators are willing to pilot, on which routes, with what schedule and inventory commitments.
- What riders currently use to discover schedules and reserve seats, where they encounter uncertainty, and what makes them trust a digital ticket.
- The acceptable purchase channel and local payment methods, and who bears payment, refund, and chargeback risk.
- The operator's existing passenger manifest and boarding process, devices, network coverage, training time, and support expectations.
- Applicable transport, consumer, payment, privacy, tax, and record-retention requirements for the selected service model.
- Actual trip frequency, seat capacity, load factor, fare, cancellations, support costs, partner settlement terms, and acquisition cost from primary evidence.

**Evidence standard.** Use dated interview notes, written pilot intent, operating data shared with permission, provider quotations, counsel review, and observed pilot results. Do not turn interview counts or expressions of interest into signed partnerships or customer traction.

# SholGo product and customer value

## Product description

SholGo is a digital layer for scheduled bus travel with two connected workspaces:

| Experience | Primary user | Value intended |
|---|---|---|
| Rider website | Rider comparing and managing journeys | Find a departure, choose a seat, access tickets and trip information, manage account preferences, and request support. |
| Rider mobile app | Rider using a phone before and during travel | Book and retrieve tickets, present a QR-style pass, view journey status, use saved routes and notifications, and access supported ticket details offline. |
| Operator portal | Operator dispatcher, ticket desk, or boarding team | Create and manage departures, review manifests, validate ticket references, record check-in / boarded / no-show, publish service alerts, and update location and ETA fields. |
| Trusted API | Web and mobile clients | Validate rider identity, enforce server-side operations, coordinate seat holds, and read/write Supabase data with a server-only service key. |
| Supabase data services | Application and operator records | PostgreSQL data, Auth, private avatar storage, and database functions/migrations. |

## Value by stakeholder

**For riders:** easier discovery and ticket retrieval, clearer departure information, access to seat and boarding status, and a digital channel for support and service notices.

**For operators:** a structured departure list and passenger manifest, a repeatable ticket check, explicit boarding records, and a shared channel for communicating disruption.

**For a transport partner:** a pilot can reveal whether digital reservation and operational records improve seat utilization, service communication, or reconciliation. Each result must be measured against the partner's baseline.

**For SholGo:** evidence to determine the strongest commercial model, the cost to acquire and support a rider, and the time and cost required to onboard another operator.

## End to end customer journey

| Stage | Rider action | Operator / platform action | Evidence of value |
|---|---|---|---|
| Discover | Select origin, destination, date, and service type. | Publish accurate, bookable trips with fare and capacity. | Search-to-trip selection rate; schedule accuracy. |
| Select | Review departure and select available seat(s). | Seat inventory is protected against simultaneous claims. | Seat conflict rate; time to select. |
| Confirm | Authenticate, provide passenger details, and confirm booking. | Server validates identity and creates the booking record. In current code this can mark a booking confirmed without verified payment. | Confirmed-booking completion and mismatch count. |
| Prepare | Open ticket / QR-style pass, review service notices. | Provide booking-scoped status and operator service updates. | Ticket retrieval success; alert reach. |
| Board | Present ticket; crew checks the selected trip and records boarding. | Validate booking and update not-checked-in / checked-in / boarded / no-show state. | Ticket validation time; duplicate/replay prevention. |
| Travel | View status, ETA, last location update, and support options. | Operator shares journey status or GPS update. | Freshness, support response, arrival status. |
| Resolve | Cancel within policy or submit a refund-review request / support issue. | Operator reviews the request; actual money movement must be handled and reconciled separately. | Resolution time; refund reconciliation. |

## Service boundaries

The initial product is a scheduled bus journey service. It is not currently a bus fleet-management system, a guaranteed live map, an independently operated payment processor, an insurance product, an identity-verification provider, or an automated refund settlement platform. Those boundaries affect the pilot promise and are stated again in the TDD.

# Product maturity and evidence

## Evidence based capability snapshot

| Capability | Repository evidence | Investor-facing status | Launch implication |
|---|---|---|---|
| Rider search and trip listing | Web and mobile clients; API public trip query; routes, stops, and trips schema. | In repository; sample/demo content also exists. | Validate schedule ownership, freshness, and real operator data. |
| Booking and ticket reference | API creates bookings; web/mobile ticket views; QR-style value represents a ticket reference / URL. | Partial; payment is not integrated into the booking confirmation boundary. | P0: no public paid-booking launch until payment proof and booking finalization are atomic and verified. |
| Seat hold | Database `hold_seat` function uses advisory locking and five-minute expiry; API issues a hold token. | In repository. | Add high-concurrency and expiry/reclaim tests; protect all booking paths through one atomic workflow. |
| Rider authentication | Supabase Auth; API checks bearer token through Supabase. Demo OTP `1234` is documented. | Local/demo path; production provider not configured in repository. | Configure verified provider, throttling, abuse protection, recovery, and device tests. |
| Operator access | Shared `OPERATOR_ACCESS_KEY` and `X-Operator-Key` protect portal endpoints. | Partial access control. | Replace with individually authenticated, role-scoped staff identities before live operations. |
| Boarding | Ticket validation and boarding status APIs / migration. | In repository. | Verify scan UX and replay behavior; add identity-level audit and device acceptance. |
| Live trip updates | Operator status, ETA, progress, label, and GPS coordinates. Mobile/web read tracking. | In repository; GPS is operator-device initiated at about 30-second intervals per README. | Determine duty-of-care scope, GPS permissions, reliability, precision, retention, and stale-state behavior. |
| Notifications | Database inbox and API notifications. | In-app inbox only; push/SMS provider not configured. | Add delivery providers, consent, retry/outbox, and delivery monitoring if required for pilot. |
| Cancellation / refund | Booking cancellation endpoint; refund requests are review records. | Partial workflow; no provider-backed refund action. | Set written policy and implement actual refund integration or clearly constrain pilot payment method. |
| Support | API support request and operator review; web has some local demo support UI. | Partial; web flow includes local demo-only behavior. | Consolidate support into API, staff queue, routing, SLA, and privacy process. |
| Saved journeys / profiles | API and migrations for rider preferences and saved routes. | In repository. | Confirm RLS, export/delete, and data retention across environments. |
| Audit | Append-only operator audit table and API writes for selected mutations. | First implementation present; writes are best-effort and actor identity is not individualized. | Make writes transactional / outbox-backed, identify each staff actor, and restrict access. |
| Production operations | Local Docker/Supabase workflow documented. | No production SLO, backup/restore evidence, monitoring setup, or launch environment in the repository. | Establish production ownership, telemetry, backups, restore exercises, and release controls. |

## Traction and commercial status

As of the document date, this repository does not provide evidence of public launch, paying riders, recurring bookings, revenue, signed operator agreements, completed payment settlement, or verified market share. Sample routes, screenshots, mock figures, demo OTP, local browser storage, and preview seed data are not commercial traction. Any investor presentation should update this section only when evidence is dated, attributable, and approved for disclosure.

## Product readiness position

SholGo should be described as an **early product foundation preparing for a controlled pilot**, not as a proven live marketplace. Capital funds the remaining product assurance and operating proof as well as the partner and rider work needed to validate demand.

# Target customers and launch focus

## First customer profile

The first partner should be a bus operator that:

- Has authority to offer the selected scheduled route(s), accurate departure and fare data, and permission to sell the defined seat inventory digitally.
- Can appoint a pilot owner and provide a dispatcher / boarding point of contact.
- Can train staff to use the manifest, ticket validation, and boarding workflow.
- Will share agreed baseline and pilot operating metrics in a privacy-safe form.
- Accepts a documented process for schedule changes, cancellations, customer support, refunds, and settlement.
- Has routes and operating hours that match SholGo's staffing, device, network, and safety capacity.

The first rider segments should be defined with the operator and discovery interviews. Candidate segments include repeat intercity travelers, commuters using scheduled city services, and people who need to plan travel in advance. This is a research plan, not a verified segment ranking.

## Pilot geography and scope

**Planning assumption:** begin in Addis Ababa with one cooperating operator and a small set of routes selected for dependable schedule data, staffed boarding, and manageable support. Add an intercity corridor only if local counsel, operator processes, trip communications, and settlement are ready. No route or partner is represented as signed by this document.

Pilot guardrails:

- Invitation-based enrollment and a capped daily booking volume.
- Named operational owner and staffed support coverage for every operating window.
- Limit product promises to verified capabilities; display clear labels where a service is manual or delayed.
- Do not enable public paid transactions until payment verification, refund path, RLS review, OTP, and incident response gates are approved.
- Maintain a manual fallback manifest and customer communication process agreed with the operator.

## Expansion logic

Expansion is earned by evidence, not by a calendar. An additional operator, route, or city requires a repeatable partner onboarding checklist, reliable data feed or schedule-entry process, positive or improving contribution per booking, a safe support model, and reviewed market rules. The platform's configuration and schema do not alone establish local regulatory or commercial readiness.

# Revenue model and unit economics plan

## Commercial options to validate

No pricing or take rate is committed. Test the options below with operators and riders, including who is the merchant of record and who carries refund, tax, and chargeback duties.

| Option | Potential payer | Charging basis | Questions to answer |
|---|---|---|---|
| Booking commission | Operator or rider, depending contract | Percentage of completed/settled ticket value | What operator margin supports it? Is the commission applied before or after taxes/fees? |
| Per-ticket platform fee | Rider or operator | Fixed ETB fee per confirmed ticket | Does it cover payment and support cost without reducing conversion? |
| Operator subscription | Operator | Monthly fee by feature / departure volume | Is the value recurring and budgeted by operators? |
| SaaS plus lower commission | Operator | Subscription plus small transaction charge | Does predictable revenue improve economics for either side? |
| Implementation / onboarding | Operator / institutional partner | One-time configuration, training, data import, and support | Is the work repeatable or services-heavy? |

## Contribution model

For each completed booking, measure:

**Net platform revenue** = platform fee / contracted commission + any approved ancillary revenue − discounts funded by SholGo.

**Variable service cost** = payment-processing charges + messaging / verification charges + variable cloud and storage + per-booking support + operator incentive / acquisition cost allocation + refunds, reversals, and fraud loss actually borne by SholGo.

**Contribution per completed booking** = net platform revenue − variable service cost.

**Pilot contribution** = total contribution − fixed pilot operating costs.

Inputs to obtain before a full investor forecast: actual average ticket value by route, bookable capacity and departure count, observed conversion, cancellation/refund rate, operator commission or subscription, payer of payment fees, payment-provider quotations, taxes, verified acquisition spend, support time per case, staffing costs, and expected no-show / fraud loss. Do not use a gross booking amount as SholGo revenue.

## Revenue recognition and settlement principle

SholGo must distinguish ticket value collected on behalf of an operator from platform-earned fees. Finance and counsel must determine contractual seller, customer receipt, tax treatment, payment custody, settlement timing, refund liability, and revenue recognition before reporting GMV or revenue to investors.

# Go to market and pilot design

## Partner led launch

The recommended entry is a partner-led route pilot rather than a broad consumer launch:

1. Identify and qualify a transport partner; confirm operating authority and route ownership.
2. Map schedules, fares, seat labels, departure changes, boarding, refund, and customer-support processes.
3. Sign a pilot memorandum / agreement specifying data rights, service boundaries, settlement, customer ownership, support, incident reporting, and exit terms.
4. Configure the partner, stops, routes, staff roles, and service policies; import only approved data.
5. Train dispatch and boarding staff; rehearse test trips and recovery procedures.
6. Invite a defined rider cohort through the partner's existing customer channels and controlled campaigns.
7. Review service, safety, and cash reconciliation daily; tune operations before paid volume is increased.

## Demand and supply plan

| Lever | Pilot approach | Spending control |
|---|---|---|
| Operator supply | Direct business development, a named implementation owner, route data setup, in-person workflow training. | No expansion team until a partner is qualified and the pilot workflow repeats. |
| Rider demand | Partner communications, route-level referrals, campus/employer/community channels only where confirmed. | Small cohort and capped paid acquisition; track attributable completed journeys, not downloads alone. |
| Trust and retention | Accurate notices, boarding certainty, accessible support, transparent cancellation/refund terms. | Measure support burden and repeat booking alongside acquisition. |
| Digital acquisition | Route landing pages, app distribution, and tested conversion campaigns. | Set cost-per-completed-journey ceiling from observed contribution, not vanity impressions. |

## Pilot phases and exit gates

| Phase | Scope | Required evidence to proceed |
|---|---|---|
| A. Validate | Partner discovery, rider research, service-model and legal review, cost quotes. | Written pilot intent; validated process maps; agreed data and unit-economics inputs. |
| B. Prepare | Close P0 security, payment, booking-integrity, OTP, support, backup, monitoring, and device gates. | Signed readiness checklist; test evidence; on-call and fallback owners named. |
| C. Closed pilot | Limited route(s), invited cohort, controlled transaction volume, staffed hours. | Every booking reconciles; boarding check works; support and refund cases are resolved under policy; no unresolved critical incident. |
| D. Public route launch | Wider route visibility and paid acquisition within capacity. | Stable service baseline; approved operator economics; positive or improving contribution; support capacity proven. |
| E. Replicate | Add routes / partner using a repeatable runbook. | Second route/partner onboarding time and quality match agreed targets. |

# Capital plan and use of proceeds

## Funding objective

Raise capital for a bounded readiness and pilot programme that delivers measurable evidence, not for an open-ended feature build. The recommended initial planning horizon is a **12-month programme**, subject to management confirming runway, launch geography, team model, partner scope, and cash budget.

**Illustrative planning target: ETB 34.0 million for 12 months.** This is a transparent scenario to make the resource requirement discussable, not a market quote, a confirmed company budget, or a forecast. It assumes Addis Ababa, one operator, a deliberately limited set of routes, an average six-person core team with some specialist assurance contracted, a capped rider acquisition experiment, and no SholGo-funded custody of operator ticket proceeds. It does not assume a second city, large-scale incentives, a separate driver network, or a high-availability multi-region architecture. Management must replace the inputs with payroll proposals, provider quotations, operator scope, and counsel fees before using this figure as a formal fundraising ask.

## Budget build up for the requested round

| Cost pool | What it funds | Cost driver / evidence to collect | Disbursement gate |
|---|---|---|---|
| Product and engineering team | Payment/booking integrity, operator identity and roles, RLS, API/client completion, testing, release support. | **ETB 17.0M** planning envelope: ~6 average core FTE over 12 months (engineering lead, two product engineers, QA/release capacity, product/partner implementation, and pilot operations/support); blended fully loaded cost is an assumption, not a local compensation benchmark. | Approved roles and monthly payroll report; P0 acceptance. |
| Security, legal and technical assurance | Independent access-control review, privacy/counsel review, payment callback review, focused penetration test, device/UAT support. | **ETB 3.0M** placeholder envelope; obtain written scope and quotes. | Approved pilot model; findings report and closure plan. |
| Cloud, communications and software | Hosted API/database/storage, monitoring, backups, DNS/TLS, OTP/payment sandbox and limited usage fees. | **ETB 1.5M** for the year, equivalent to ETB 125K/month average; usage/provider minimums must be quoted. | Environment and provider selected; monthly actuals reported. |
| Operator onboarding and field setup | Schedule and seat-map setup, training, pilot devices/accessories, travel, field rehearsal. | **ETB 2.5M**; assumes one partner and a limited route set. | Signed pilot terms and staff training plan. |
| Pilot service operations | Support coverage, operator coordination, issue/refund handling, field support during pilot. | **ETB 2.5M**; final amount depends on service hours and support staffing. | Staffed operating window and defined escalation. |
| Rider acquisition and capped incentives | Route-level communications, referral/channel experiments, measured promo/incentive pool. | **ETB 3.5M** hard cap; campaigns pause if contribution or service quality thresholds are missed. | Closed-pilot conversion and weekly cohort review. |
| Finance, administration and company costs | Accounting, payroll administration, banking, reporting and routine company operations. | **ETB 1.0M** planning envelope; confirm incorporation and tax obligations. | Monthly reconciled accounts and spend report. |
| Contingency | FX movements, provider onboarding, replacement devices, unforeseen assurance or field needs. | **ETB 3.0M**, about 9.7% of the ETB 31.0M base envelope; release requires written approval. | Board/management approval and variance note. |
| **Illustrative 12-month planning target** | **Single-city, one-operator controlled pilot** | **ETB 34.0M** | Re-cost before a formal financing commitment. |

### Scenario range

| Scenario | Planning amount | Scope assumption | Main trade-off |
|---|---:|---|---|
| Lean validation | ETB 24M | ~4 average FTE, one partner, very limited routes, mostly founder-led discovery and minimal paid acquisition. | Slower closure of technical work; less support capacity and narrower pilot evidence. |
| **Base planning case** | **ETB 34M** | ~6 average core FTE, one partner, limited route set, 12 months, specialist assurance contracted, capped acquisition. | Recommended working case for a decision-ready discussion; still requires quotes and management approval. |
| Expanded pilot | ETB 48M | ~8 average FTE and/or two partner implementations, more support hours, larger device/assurance and acquisition budgets. | Broader evidence at greater burn; should be released only after the first partner gates pass. |

These are resource-planning scenarios, not three investor return forecasts. ETB is the working currency; no USD conversion is shown because the financing date and conversion basis have not been selected. Salary levels, taxes, provider prices, partner contributions, and payment float can materially change the total. If the chosen operating model makes SholGo responsible for holding or advancing ticket proceeds, this budget is incomplete and must be redesigned with finance and counsel.

**Budget formula:** `requested capital = approved one-time readiness costs + monthly fixed burn × funded months + variable pilot cost at capped volume + approved contingency − committed non-dilutive / partner contributions.` Show all amounts in ETB as primary currency; provide USD conversion only using the dated conversion rate selected by finance. No partner contribution should be netted until it is written and enforceable.

## Suggested tranche structure

| Tranche | Share / planning amount | Release condition | Use |
|---|---|---|
| 1 — readiness | 40% / ETB 13.6M | Board-approved budget, named owners, pilot partner discovery scope, procurement controls. | Validation, security and architecture closure, legal review, pilot partner setup. |
| 2 — closed pilot | 35% / ETB 11.9M | Signed pilot terms; approved provider/payment approach; P0 gates passed; trained operator staff. | Controlled pilot operating costs, support coverage, bounded acquisition and incentives. |
| 3 — expansion option | 25% / ETB 8.5M | Closed pilot reconciles and meets service/safety gates; unit economics reviewed; next route is qualified. | Route replication and measured demand expansion; release may be withheld if gate is missed. |

An investor instrument (equity, convertible instrument, grant, revenue share, or strategic commercial advance) is a separate legal and governance decision. Do not state valuation, dilution, or investor rights without an approved financing term sheet.

## Investor use of funds reporting

Provide a monthly statement with approved budget, actual cash spent, committed spend, variance, runway, deliverables completed, gate status, security/incident status, booking reconciliation, partner status, and next decisions. Maintain invoices, contracts, payroll evidence, and provider statements for due diligence.

# Milestones outcomes and investor reporting

## First 12 month milestone sequence

| Window | Milestone | Decision owner | Exit evidence |
|---|---|---|---|
| Months 0–2 | Partner discovery, scope, primary research, legal and payment model decisions. | CEO / product lead / counsel | Partner intent; market interview synthesis; approved pilot P&L inputs; route definition. |
| Months 2–5 | Production-readiness engineering and assurance. | Engineering lead / security reviewer | Verified payment callback and idempotent booking flow; RLS sign-off; staff identity; OTP; backup restore; monitoring. |
| Months 5–7 | Operator training and closed pilot rehearsal. | Operations lead / operator champion | Device matrix passed; manual fallback; support rota; manifest and boarding rehearsal. |
| Months 7–10 | Controlled live pilot (only after all safety and legal gates). | Pilot GM / safety owner | Daily reconciliation; service quality dashboard; incident log; cohort feedback. |
| Months 10–12 | Pilot economics and expansion decision. | Board / investors / management | Route-level unit economics, retention, acquisition, operator renewal / next partner decision. |

These are planning windows, not guaranteed launch dates. Provider onboarding, legal decisions, hiring, and partner availability may move them.

## Core scorecard

| Dimension | Metric | Definition / reporting rule |
|---|---|---|
| Supply | Active pilot departures | Departures with verified schedule, staffed operator owner, and saleable inventory during the reporting window. |
| Demand | Completed paid journeys | Journey where booking is confirmed by verified payment, passenger boards or is resolved under a documented exception, and cash/settlement reconciles. |
| Conversion | Search-to-paid-booking | Unique eligible trip searches that result in a reconciled paid booking; deduplicate sessions. |
| Reliability | Booking integrity | Duplicate paid seats, duplicate charge, booking/payment mismatch, and unresolved reconciliation count. Target zero critical mismatch. |
| Operations | Ticket-check success | Valid tickets correctly recognized and boarded once; report failed scans and manual lookup. |
| Service | On-time / status accuracy | Operator-reported departure / arrival against scheduled reference; define data source and tolerance before publishing. |
| Customer | Repeat booking | Riders with a subsequent completed booking within the defined 30-day observation window. |
| Economics | Contribution per completed journey | Net SholGo revenue less payment, messaging, incentives, and variable support costs; exclude operator GMV. |
| Acquisition | Cost per first completed journey | Attributable marketing and referral spend divided by first-time riders completing a paid journey. |
| Safety | Urgent response time and incidents | Time to acknowledge and resolve high-priority issues; no safety claims without auditable records. |
| Cash | Daily reconciliation | Provider, SholGo records, operator amount owed, fees, refund, and actual settlement agree or are listed as exceptions. |

Before sample size is sufficient, present counts and confidence limits rather than imply stable performance. Suppress personal data in investor reporting.

# Requirements and scope register

Priority: **P0** launch blocker; **P1** pilot-quality requirement; **P2** planned improvement. Status refers to repository evidence as of this edition.

| ID | Requirement | Priority | Current status | Acceptance evidence |
|---|---|---|---|---|
| BR-RID-01 | Rider can find a bookable city/intercity departure by origin, destination, and date. | P0 | Partial / in repository | Search returns only valid, current trips; date/time zone and empty/error states are clear. |
| BR-RID-02 | Rider can view route, departure, arrival estimate, fare, coach, capacity, and seat inventory before booking. | P0 | Partial | Data owner and freshness defined; fare and seat state match server state. |
| BR-BKG-01 | Each seat can have at most one active booking across concurrent requests. | P0 | Hold locking exists; confirmation transaction incomplete | Load/concurrency test demonstrates no duplicate active seat and safe retry. |
| BR-BKG-02 | Booking is not paid/confirmed until payment proof is verified or an explicitly approved non-payment mode is recorded. | P0 | Not met | Signed callback or verified provider query plus idempotent finalization; no client-trusted success. |
| BR-BKG-03 | Rider receives a stable booking reference and ticket state with receipt. | P0 | Partial; no payment receipt flow | Durable record and retrieval across web/mobile; state matches settlement. |
| BR-BKG-04 | Multi-passenger booking applies passenger and seat records consistently. | P1 | Product UI claims multi-passenger; schema is one booking per row | Group-booking relationship or all-or-nothing transaction; all tickets reconcile. |
| BR-AUT-01 | OTP is sent through approved provider with abuse controls. | P0 | Demo OTP documented | Real device delivery; rate limit, resend, expiry, invalid-code, and recovery tests. |
| BR-AUT-02 | Each operator staff member signs in with personal identity and assigned permissions. | P0 | Shared API key | Individual role-based accounts, revocation, audit attribution, deny-by-default tests. |
| BR-OPS-01 | Operator creates and maintains departures without losing booking history. | P0 | Create / pause API exists | Authorization and validation, conflict safeguards, versioned change record, operator training. |
| BR-OPS-02 | Operator can review manifest and search/validate only the selected departure. | P0 | API and portal exist | Ticket for another trip, cancelled ticket, replay, duplicate boarding, and offline fallback tested. |
| BR-OPS-03 | Operator can record check-in, boarded, and no-show without altering payment status. | P0 | In repository | State transition policy; actor/timestamp audit; correction path tested. |
| BR-OPS-04 | Operator can publish, update, and retire route/service alerts. | P1 | Create/public read in repository | Scope, expiry, publisher identity, rider delivery and stale alert handling verified. |
| BR-TRK-01 | Rider sees trip status, ETA and timestamp only for an eligible booking. | P0 | Booking-scoped API exists; database exposure review needed | RLS/API test proves unauthorized rider cannot query coordinates or trip detail. |
| BR-TRK-02 | Live GPS is used only during the agreed active trip and reports freshness. | P1 | API field and portal update exist | Permission, update intervals, stale warning, stop-sharing, retention and device battery tests. |
| BR-RID-03 | Rider can manage profile and preferences and access own avatar securely. | P1 | API and private bucket schema exist | Per-user policy, signed URL expiry, upload content/size test, delete process. |
| BR-RID-04 | Rider can save journeys and opt into relevant service notices. | P1 | API and schema exist | Ownership, duplicate handling, alert targeting, unsubscribe and no-leak tests. |
| BR-SUP-01 | Rider can submit a support issue and view status; operator can manage it. | P0 | API exists; some web support is local demo | One persistent workflow, case owner, response SLA, access control and resolution history. |
| BR-REF-01 | Cancellation and refund eligibility are explained before purchase and enforced consistently. | P0 | Fixed 2-hour cutoff; review request only | Approved written policy; time-zone tests; provider refund posting; reconciliation and notifications. |
| BR-NTF-01 | Critical trip changes are delivered through an approved channel or clearly shown in the app. | P1 | Database inbox; no external delivery provider | Consent, outbox/retry, dedupe, delivery metrics, quiet-hour and failed-delivery behavior. |
| BR-PRV-01 | Personal, support, ticket, payment reference, and location data are minimized and retained by policy. | P0 | No complete policy evidenced | Data inventory, purpose, access matrix, retention/deletion process, legal/privacy approval. |
| BR-SEC-01 | Supabase RLS and storage policies protect every rider and operator resource. | P0 | Partial, policies vary by table; new columns require review | Role/table/action matrix plus database-level allow/deny test results. |
| BR-AUD-01 | Consequential operator actions have reliable, actor-attributed, immutable audit records. | P0 | Append-only table; best-effort writes and shared identity | Individual actor, transaction/outbox guarantee, tested immutable access and retention. |
| BR-REL-01 | A controlled release has health checks, rollback, backups, and restore evidence. | P0 | Local instructions only | Staging rehearsal, restore test, deployment owner, rollback steps and evidence archive. |
| BR-ACC-01 | Rider and operator core flows support accessible controls and localized copy. | P1 | UI examples and preference fields exist | Keyboard/screen reader/contrast and reviewed Amharic + English journey audits. |
| BR-ANL-01 | Management can evaluate demand, reliability, service, and contribution without exposing personal data. | P1 | No analytics stack evidenced | Metric dictionary, privacy-reviewed aggregation, reconciled reporting and dashboard. |

# Operating model and governance

## Minimum launch roles

| Role | Accountable work | Minimum evidence before launch |
|---|---|---|
| Executive / pilot sponsor | Budget, partner agreement, launch boundaries, decisions, investor reporting. | Approved scope, authority matrix, monthly board report. |
| Product / business lead | Rider and operator research, service design, requirements, pricing experiment. | Approved BRD, partner journey maps, prioritized backlog. |
| Engineering owner | Architecture, implementation, data migration, release, incident coordination. | Code review, CI evidence, staging approval, rollback owner. |
| Operator implementation lead | Schedule entry, staff onboarding, boarding rehearsal, route changes. | Training record, signed runbook, pilot contact list. |
| Customer support lead | Rider inquiries, refunds, cases, escalation and response reporting. | Queue process, staffed coverage, case templates and escalation. |
| Finance / reconciliation owner | Payment-provider review, settlement, refund reconciliation, reporting. | Daily reconciliation procedure and exception owner. |
| Security / privacy reviewer | Access policy, RLS, secrets, privacy, response coordination. | Written review and closure of critical findings. |
| Local legal adviser | Transport, payment, consumer, privacy, tax, contracts and terms. | Written advice scoped to the actual model and launch location. |

Roles may be combined during a small pilot only when controls remain independent for financial approval, production access, and incident response.

## Governance cadence

- Weekly pilot readiness meeting while P0 work is open.
- Daily operational review during closed pilot, with service, support, safety, payment, and reconciliation exceptions.
- Monthly investor update with financials, milestone status, metrics, risks, runway, and material changes.
- Written approval for scope changes that affect rider promise, payment custody, privacy/location use, operator obligations, or budget.

# Risk register and mitigations

| ID | Risk | Likelihood / impact | Mitigation and gate |
|---|---|---|---|
| R-01 | Rider demand may not convert or repeat. | Unknown / high | Interviews and controlled route pilot; budget acquisition caps; measure completed and repeat journeys. |
| R-02 | Operator participation or schedule accuracy is insufficient. | Medium / high | Signed pilot terms, schedule owner, change cutoff, rehearsal, and partner exit criteria. |
| R-03 | Booking shows confirmed without verified settlement. | Present / critical | P0 payment lifecycle and booking transaction; no public paid launch until provider and reconciliation tests pass. |
| R-04 | Seat race or expired hold permits duplicate or lost booking. | Medium / high | Enforce hold ownership and expiry in an atomic database operation; concurrency and retry tests. |
| R-05 | Shared operator key is exposed or cannot be revoked by individual. | Present / high | Individual identities, MFA decision, least privilege, rate limits, rotation and access audit. |
| R-06 | GPS or passenger information is exposed beyond a ticket holder. | Medium / critical | Table-by-table RLS and API authorization audit, location minimization, precision/retention limits. |
| R-07 | Support or refund request is accepted but not resolved or settled. | Medium / high | Case ownership/SLA, approved policy, provider-backed refund flow, daily exceptions. |
| R-08 | Demo OTP or local-only support is mistaken for production behavior. | Present / high | Separate environments, production config rejection, UI labels, release gate and demo-data removal. |
| R-09 | Low network coverage prevents a boarding check. | Medium / high | Define offline ticket evidence and replay policy; tested manual fallback and reconciliation. |
| R-10 | Operator device stops GPS updates or reports stale position. | Medium / medium | Stale indicator, manual status fallback, shift instruction, no false live-accuracy claim. |
| R-11 | Regulatory, tax, payments, consumer or data rules are misunderstood. | Unknown / high | Local counsel and provider review before transactions; launch model tied to written approval. |
| R-12 | No production monitoring, backup or restore path exists at launch. | Present / high | Named SRE/ops owner, alerting, encrypted backup, restore exercise, release checklist. |
| R-13 | Unit economics fail after incentives and support. | Unknown / high | Route-level contribution model; cap incentives and paid marketing; scale only at agreed threshold. |
| R-14 | Historical AddisGo names / demo pages create brand or product confusion. | Present / medium | Brand audit, remove obsolete duplicates, align package names and public copy before store submission. |

# Assumptions and decisions required

## Planning assumptions

- SholGo is the customer-facing name; technical identifiers still include AddisGo and should be migrated deliberately.
- The first funding plan is modeled around a controlled single-city pilot, with route scope and partner not yet evidenced as committed.
- Riders and operators may need a mixed connectivity experience; exact offline assurance is not yet specified.
- The commercial model, payment provider, seller of record, fees, tax responsibilities, refund liability, and settlement schedule are open.
- Public paid booking is not considered ready based solely on current repository state.
- Pilot dates, cost, active users, booking volume, revenue, acquisition cost, and return are not forecast in this edition.

## Decisions before a formal fundraising presentation

1. Select the pilot partner, route(s), city boundary, and pilot start / end window.
2. Confirm the management-approved funding amount, runway, contingency, and primary / reporting currency.
3. Provide costed staffing plan, payroll and contractor assumptions, vendor quotes, and month-by-month cash curve.
4. Decide whether the raise is equity, a convertible instrument, grant, revenue-share, strategic advance, or a blended structure; obtain counsel review.
5. Approve the payment-provider and merchant-of-record model, commission/fee, refund policy, and tax treatment.
6. Confirm local company, operating, transport, consumer, insurance, data protection and payment obligations.
7. Agree which pilot outcomes trigger additional capital and which outcome ends or redesigns the pilot.

# Diligence and evidence index

| Diligence topic | Primary repository evidence | Evidence still required for investor verification |
|---|---|---|
| Product scope and local setup | `README.md`, `apps/api/README.md` | Live demo environment and dated product walkthrough. |
| API and booking behavior | `apps/api/app/main.py`, `schemas.py`, `security.py` | OpenAPI export, automated acceptance suite, concurrency and provider test results. |
| Current stack | Root and workspace `package.json`, `requirements.txt`, app configuration | Supported runtime matrix and version-lock / update policy. |
| Data, constraints, RLS | `supabase/migrations/*.sql`, `supabase/config.toml` | Production grants, policy dump, security review, retention and restore evidence. |
| Client journeys | `apps/web/src/app/`, `apps/mobile/src/mobile/`, Expo routes | Walkthrough on target browsers and physical iOS/Android devices. |
| Pilot schedule data | `supabase/seed.sql`, `scripts/seed_live_preview.py` | Signed operator-approved schedule source and commercial inventory. |
| Commercial case | No current operator contract or revenue ledger in repository | Primary research, signed pilot terms, provider quotes, bottom-up budget and unit economics. |
| Deployment | README local workflow and environment examples | Staging / production architecture, CI/CD, monitoring, backup, restore, support rota. |
| Legal and compliance | No complete legal/compliance pack in repository | Qualified local counsel opinions, contracts, required registrations and insurance evidence. |

# Appendix A. Stakeholder journeys

## A.1 Rider purchase journey target state

1. Rider searches by origin, destination, travel date, and service type.
2. Search results are generated from the approved operator schedule; stale or withdrawn trips are not bookable.
3. Rider reviews departure, arrival estimate, fare, coach, route, baggage/accessibility details, cancellation terms, and current seat availability.
4. Rider selects seat(s). API authenticates the rider and atomically creates a short-lived hold for every requested seat.
5. Rider confirms passenger name/contact and receives a server-calculated total; client-submitted totals are ignored.
6. API creates an idempotent payment intent with the approved provider. The rider completes provider-hosted or provider-approved checkout.
7. API validates the signed callback or provider query, amount, currency, merchant, intent, and replay controls.
8. A single database transaction consumes holds, records verified payment outcome, creates all booking rows and references, writes an outbox event, and releases unused holds.
9. Client retrieves a durable ticket and receipt; notifications are retried independently.
10. If payment outcome is unknown, ticket remains unconfirmed, hold recovery follows documented rules, and reconciliation resolves the state.

## A.2 Operator boarding journey target state

1. Staff signs in individually and is assigned operator, route, and action permissions.
2. Staff selects a departure and opens a manifest with booking and payment eligibility clearly distinguished.
3. Ticket scan or reference lookup sends reference plus trip identity to the API.
4. API verifies the ticket belongs to the selected trip, is not cancelled/refunded/expired, and has not already been boarded or used.
5. Crew confirms passenger identity per approved policy and records checked-in then boarded.
6. Each state change stores actor, timestamp, previous/new value, device/request correlation ID, and reason where a correction is made.
7. Network failure follows a defined offline policy; local scan evidence is encrypted, replay-protected, and reconciled on reconnect, or boarding uses an approved manual fallback.

## A.3 Service disruption journey target state

1. Authorized dispatcher selects audience (trip, route, or service type), severity, start and expiry, and plain-language message.
2. API validates scope and role, stores the alert, and adds delivery work to an outbox.
3. In-app notification is immediate when available; approved push/SMS is sent under rider consent and provider policy.
4. Rider sees the same current status in trip details even if an external message fails.
5. Dispatcher can update or resolve the alert; prior text and actor are retained for audit.
6. The system records delivery attempts, failures, and final status without logging unnecessary personal data.

# Appendix B. Initial metric definitions

| Metric | Numerator / value | Denominator / comparison | Owner |
|---|---|---|---|
| Seat conflict rate | Seat-hold or booking attempts rejected due to contention. | All valid seat attempts. | Engineering / product. |
| Paid-booking integrity | Confirmed bookings with verified matching provider settlement. | All bookings marked confirmed. | Finance / engineering. |
| Boarding validation success | Valid boarding tickets resolved correctly on first scan/reference entry. | All valid boarding checks. | Operator lead. |
| Refund turnaround | Elapsed time from approved request to provider settlement and rider notice. | Report median and P90; segment by provider. | Finance / support. |
| GPS freshness | Time from last location update to rider view. | Active tracking sessions; report median/P90/stale share. | Operations. |
| Support resolution | Cases resolved under policy with reason and owner. | All opened cases; report age buckets. | Support lead. |
| Contribution / booking | Recognized SholGo fee less variable cost. | Completed reconciled bookings. | Finance. |

# Appendix C. Glossary

| Term | Meaning |
|---|---|
| Booking | Durable reservation for a rider and seat on a specific trip. |
| Booking reference | Non-secret human-readable identifier used to retrieve/check a ticket. It is not a payment credential. |
| Hold | Time-bounded exclusive reservation of a seat during checkout. |
| Ticket | Rider-facing proof of a confirmed eligible booking; a QR code is a carrier for a reference/claim, not a cryptographic signature in the current baseline. |
| Boarding state | Operational status (`not_checked_in`, `checked_in`, `boarded`, `no_show`) separate from booking/payment state. |
| GMV | Total value of rider bookings transacted; not SholGo revenue. |
| Contribution | SholGo revenue after variable costs directly attributable to service. |
| RLS | PostgreSQL row-level security policies that restrict table rows by database identity / policy. |
| P0 / P1 / P2 | Launch blocker / pilot-quality requirement / planned enhancement. |

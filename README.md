# SholGo

SholGo is an Ethiopian bus-travel platform for finding city and long-distance departures, reserving seats, managing digital tickets, and monitoring live journey updates. It includes a rider website, an Expo mobile app, an operator portal, a FastAPI service, and a local Supabase database.

> The customer-facing brand is **SholGo**. Some package names and historical configuration keys still use `addisgo` while the project is being migrated.

## What the platform includes

- City-bus and long-distance departure search
- Seat selection, seat holds, multi-passenger booking, and ticket receipts
- Demo phone sign-in with OTP `1234` for local development
- Rider profile, photo upload, language preferences, saved routes, support, notifications, and accessibility preferences
- QR travel passes that remain available on the phone without an internet connection
- Rider-facing live journey status, ETA, GPS freshness, and boarding status
- Operator portal for routes, departures, passenger manifests, ticket validation, boarding, service alerts, and live GPS updates
- Supabase migrations for bookings, seat holds, notifications, boarding, and live trip coordinates

## Technology

| Area | Technology |
| --- | --- |
| Rider website and operator portal | Next.js, TypeScript |
| Rider mobile app | Expo, React Native, Expo Router |
| API | FastAPI, Python |
| Database, auth, storage | Supabase (PostgreSQL) |
| Local services | Docker and Supabase CLI |

## Project structure

```text
apps/
  api/                 FastAPI service
  mobile/              Expo rider mobile app
  web/                 Next.js rider website and operator portal
packages/
  types/               Shared TypeScript models
  ui/                  Shared UI tokens and content
supabase/
  migrations/          Versioned database changes
scripts/               Preview-schedule and development utilities
```

## Prerequisites

Install these before running the project:

- Node.js 20 or later
- Python 3.12 or later
- Docker Desktop
- Supabase CLI (`npx supabase` is also supported)
- Expo Go on an Android or iPhone for mobile testing

## Quick start

Open separate PowerShell terminals for Supabase, the API, the web app, and the mobile app.

### 1. Install project packages

```powershell
cd D:\Project-bus\addisgo-platform
npm install
```

### 2. Start local Supabase

Start Docker Desktop first, then run:

```powershell
cd D:\Project-bus\addisgo-platform
npx supabase start
npx supabase db push
```

The local Supabase stack uses ports beginning at `55321`, keeping it separate from other Supabase projects on the computer.

### 3. Start the FastAPI service

```powershell
cd D:\Project-bus\addisgo-platform
python.exe -m uvicorn app.main:app --app-dir apps\api --reload --host 0.0.0.0 --port 8000
```

Open [API documentation](http://127.0.0.1:8000/docs) to verify that the API is available.

### 4. Start the web application

```powershell
cd D:\Project-bus\addisgo-platform
npm run dev:web
```

Open these pages:

- Rider website: [http://localhost:3000](http://localhost:3000)
- Operator portal: [http://localhost:3000/operator](http://localhost:3000/operator)

### 5. Start the mobile application

> Always start Expo from `apps\mobile`. Do **not** run `npx expo start` from the repository root, because Expo will look for a root `App` entry file.

```powershell
cd D:\Project-bus\addisgo-platform\apps\mobile
npx expo start --lan --clear --port 8087
```

Scan the QR code with Expo Go. Your phone and computer must be connected to the same Wi-Fi network.

If Expo Go remains on a loading screen:

1. Stop older Expo sessions with `Ctrl+C`.
2. Start the command above again from `apps\mobile`.
3. Scan the newest QR code.
4. Allow Windows Firewall access if requested.

## Environment configuration

### API

Create `apps\api\.env` from the supplied example and configure the local Supabase URL, service key, and operator access key.

The operator access key is required for the operator portal. It is sent only to the FastAPI service and should never be placed in the web or mobile client.

### Mobile

Create `apps\mobile\.env` from `apps\mobile\.env.example`. For physical-phone testing, use your computer's active Wi-Fi address instead of `localhost`.

```text
EXPO_PUBLIC_API_URL=http://YOUR_WIFI_IP:8000/api/v1
EXPO_PUBLIC_SUPABASE_URL=http://YOUR_WIFI_IP:55321
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_LOCAL_PUBLISHABLE_KEY
EXPO_PUBLIC_DEMO_OTP=1234
```

### Web

Create `apps\web\.env.local` from `apps\web\.env.example` and configure the public API and Supabase values required by the Next.js application.

## Demo phone sign-in

Local development uses a safe demo sign-in flow while a production SMS or WhatsApp provider is not connected.

1. Enter the configured local test phone number.
2. Request a verification code.
3. Enter `1234`.

No real SMS or WhatsApp message is sent in demo mode. Replace this flow with a verified provider before production launch.

## Operator live tracking

The operator portal supports manual and automatic bus-location updates.

1. Open `/operator` and enter the `OPERATOR_ACCESS_KEY` from `apps\api\.env`.
2. Open a live departure and select **Auto-share GPS**.
3. Allow device-location permission.
4. The portal sends the active trip location approximately every 30 seconds.
5. Select **Stop GPS** to end sharing.

Only riders holding a ticket for that trip can see its tracking information. The rider app shows journey status, ETA, GPS freshness, last update time, and boarding status.

## Database migrations

Apply all local schema changes with:

```powershell
cd D:\Project-bus\addisgo-platform
npx supabase db push
```

Current migrations include the initial schema, seat holds, rider notifications, boarding control, live-trip GPS coordinates, payment-gated boarding, and restricted direct trip access. The payment-state migration marks existing booking rows `unverified`; apply migrations before using the operator manifest, and do not board them until a trusted payment process verifies settlement. Rider clients get schedules and booking-owned tracking through the API; direct table access to trip rows is disabled.

## Preview schedules

With `apps\api\.env` configured, load the current preview schedules safely:

```powershell
cd D:\Project-bus\addisgo-platform
python.exe scripts\seed_live_preview.py
```

This adds preview departures without deleting existing riders, bookings, or routes.

## Quality checks

Run these before committing changes:

```powershell
cd D:\Project-bus\addisgo-platform
npx tsc --noEmit --pretty false -p apps\mobile\tsconfig.json
npx tsc --noEmit --incremental false --pretty false -p apps\web\tsconfig.json
python.exe -c "import ast; ast.parse(open(r'apps/api/app/main.py', encoding='utf-8').read()); print('API syntax OK')"
```

## Security notes

- Never expose `SUPABASE_SERVICE_ROLE_KEY` in the web or mobile app.
- Keep `.env` files out of version control.
- Use HTTPS, real OTP delivery, payment-provider verification, and Supabase row-level security before production deployment.
- The demo OTP `1234` is for local development only and must not be used in production.

## Production readiness roadmap

Before public launch, complete these items:

1. Replace demo OTP with a verified SMS or WhatsApp provider.
2. Connect Telebirr and approved Ethiopian payment providers using signed payment callbacks.
3. Deploy Supabase with production row-level security and storage policies.
4. Add a production map provider and dedicated driver tracking workflow.
5. Configure push notifications for boarding, delay, cancellation, and arrival events.
6. Add monitoring, backups, audit logs, and operator-role management. A first append-only operator audit trail is available after applying `20261127000000_operator_audit_log.sql`; it records trip, service alert, boarding, support, refund-review, and inbox changes. Access still uses the shared operator key, so individual operator identity and transactional audit guarantees remain future work.

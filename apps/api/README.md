# AddisGo API

FastAPI service for booking operations that need a trusted server. It verifies a rider's Supabase access token before accessing their bookings, and uses the Supabase service-role key only on the server.

## Run locally

```powershell
cd D:\Project-bus\addisgo-platform\apps\api
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```

Open `http://localhost:8000/docs` to inspect the API in development. Swagger UI (`/docs`), ReDoc (`/redoc`), and the raw schema (`/openapi.json`) are disabled when `APP_ENV=production`. Add a local Supabase project URL and service-role key to `.env` for authenticated development reads. Booking creation currently returns `503` in every environment until a payment provider and verified settlement flow are implemented.

## Runtime environment and probes

Set `APP_ENV=development` explicitly for local work. The default environment is `production`, so a deployment that omits `APP_ENV` fails closed. In production, the API refuses to start unless the Supabase URL uses HTTPS, the service-role key is configured, the shared `OPERATOR_ACCESS_KEY` is unset, and every allowed CORS origin is an approved HTTPS origin without a wildcard or path. Operator endpoints remain unavailable until individual staff identity and role-based access replace the shared key. Booking creation is disabled in every environment until a payment provider can verify settlement. Mobile local ticket previews are development-only and clearly marked as invalid for boarding.

Before enabling the operator boarding workflow, apply `20261127000002_payment_gated_boarding_state.sql`. Before creating bookable departures, apply `20261127000004_trip_seat_inventory.sql`; it backfills a conventional seat map, adds protected per-trip seat inventory, and updates seat holds to reject reserved seats. Rider seat availability is an advisory snapshot; the database hold remains authoritative. Existing bookings receive `payment_status=unverified`; ticket validation and boarding updates fail closed unless a confirmed booking has `payment_status=succeeded`. Boarding updates allow only check-in, then boarded; no-show is accepted only at or after scheduled departure as a provisional rule pending operator policy approval. Reset/correction requires a future supervisor workflow.

Operators can configure row layout by entering one row per line, comma-separated seat labels, and `-` for an aisle or empty position (for example `1A, 1B, -, 1C, 1D`). They can label seats unavailable using entries such as `1C:maintenance` or `2D:company`, and flag accessible seats separately. Riders see these seats as disabled and see only the generic unavailable status. The database prevents changes that would remove, move, or block a seat with an active booking or hold.

- `GET /api/v1/health` is a liveness probe and confirms only that the API process responds.
- `GET /api/v1/ready` checks the Supabase `trips` table, the `bookings.payment_status` column, and `trip_seats` inventory. It returns `503` when the database or required schema is unavailable.

These checks do not replace production deployment, monitoring, backup/restore, or access-review evidence.

## Client authentication

After a rider signs in through Supabase, the web or mobile client sends the session access token:

```text
Authorization: Bearer <supabase-access-token>
```

The API validates it with Supabase before using its server-only database client.

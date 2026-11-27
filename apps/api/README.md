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

Open `http://localhost:8000/docs` to test the API. Add a real Supabase project URL and service-role key to `.env` before calling booking endpoints.

## Runtime environment and probes

Set `APP_ENV=development` for local work. When `APP_ENV=production`, the API refuses to start unless the Supabase URL uses HTTPS, the service-role key is configured, the shared `OPERATOR_ACCESS_KEY` is unset, and every allowed CORS origin is an approved HTTPS origin without a wildcard or path. Operator endpoints remain unavailable until individual staff identity and role-based access replace the shared key.

- `GET /api/v1/health` is a liveness probe and confirms only that the API process responds.
- `GET /api/v1/ready` checks access to the required Supabase `trips` table and returns `503` when the database is unavailable.

These checks do not replace production deployment, monitoring, backup/restore, or access-review evidence.

## Client authentication

After a rider signs in through Supabase, the web or mobile client sends the session access token:

```text
Authorization: Bearer <supabase-access-token>
```

The API validates it with Supabase before using its server-only database client.

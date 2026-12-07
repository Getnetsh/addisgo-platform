import asyncio
import json
import logging
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.analytics_tenancy import (
    ScheduleImportRow,
    compute_schedule_freshness_seconds,
    filter_and_paginate_trips,
    validate_schedule_import_rows,
)
from app.observability import JsonFormatter, RequestContextMiddleware, mask_phone, redact_dict
from app.staff_auth import (
    HTTPException,
    StaffContext,
    check_operator_scope,
    check_route_scope,
    has_permission,
    resolve_staff_context,
)


class _FakeTableQuery:
    def __init__(self, row: dict | None) -> None:
        self._row = row

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, *_args, **_kwargs):
        return self

    def maybe_single(self):
        return self

    def execute(self):
        return SimpleNamespace(data=self._row)


class _FakeSupabase:
    def __init__(self, *, user_id: str | None = "staff-1", staff_row: dict | None = None) -> None:
        self._user_id = user_id
        self._staff_row = staff_row
        self.auth = SimpleNamespace(get_user=self._get_user)

    def _get_user(self, token: str):
        if token != "valid-jwt" or not self._user_id:
            raise ValueError("Invalid token")
        return SimpleNamespace(user=SimpleNamespace(id=self._user_id))

    def table(self, name: str):
        assert name == "operator_staff"
        return _FakeTableQuery(self._staff_row)


class ObservabilityTests(unittest.TestCase):
    def test_redact_dict_masks_secrets_and_phones(self) -> None:
        raw = {
            "authorization": "Bearer super-secret-jwt",
            "x-operator-key": "dev-key",
            "token": "tok-123",
            "secret": "sec-456",
            "password": "hunter2",
            "otp": "123456",
            "service_role_key": "srk-789",
            "passenger_phone": "+251911223344",
            "nested": {"api_key": "abc", "safe": "ok"},
        }
        redacted = redact_dict(raw)
        for key in ("authorization", "x-operator-key", "token", "secret", "password", "otp", "service_role_key"):
            self.assertEqual(redacted[key], "[REDACTED]")
        self.assertEqual(redacted["nested"]["api_key"], "[REDACTED]")
        self.assertEqual(redacted["nested"]["safe"], "ok")
        self.assertNotIn("2233", redacted["passenger_phone"])
        self.assertTrue(redacted["passenger_phone"].endswith("3344"))

    def test_mask_phone_short_and_long(self) -> None:
        self.assertEqual(mask_phone("1234"), "****")
        self.assertEqual(mask_phone("+251911223344"), "+251*****3344")

    def test_json_formatter_redacts_extra_fields(self) -> None:
        formatter = JsonFormatter()
        record = logging.LogRecord(
            name="test",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="hello",
            args=(),
            exc_info=None,
        )
        record.authorization = "Bearer secret"
        parsed = json.loads(formatter.format(record))
        self.assertEqual(parsed["message"], "hello")
        self.assertEqual(parsed["authorization"], "[REDACTED]")

    def test_request_context_middleware_sets_request_id(self) -> None:
        sent_messages = []

        async def dummy_app(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"ok"})

        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(msg):
            sent_messages.append(msg)

        mw = RequestContextMiddleware(dummy_app)
        scope = {"type": "http", "method": "GET", "path": "/api/v1/health", "headers": []}
        asyncio.run(mw(scope, receive, send))

        start_headers = dict(sent_messages[0]["headers"])
        self.assertIn(b"x-request-id", start_headers)
        self.assertTrue(len(start_headers[b"x-request-id"]) >= 8)


class StaffAuthAndRbacTests(unittest.TestCase):
    def test_role_permission_matrix(self) -> None:
        self.assertTrue(has_permission("admin", "refunds:settle"))
        self.assertTrue(has_permission("finance", "refunds:settle"))
        self.assertFalse(has_permission("attendant", "refunds:settle"))
        self.assertTrue(has_permission("attendant", "boarding:verify"))
        self.assertFalse(has_permission("attendant", "boarding:override"))
        self.assertTrue(has_permission("dispatcher", "boarding:override"))
        self.assertFalse(has_permission("unknown", "trips:read"))

    def test_operator_and_route_scope(self) -> None:
        staff = StaffContext(
            user_id="u1",
            operator_id="op-1",
            role="dispatcher",
            route_scope=("route-a",),
            auth_method="bearer_jwt",
        )
        self.assertTrue(check_operator_scope(staff, "op-1"))
        self.assertFalse(check_operator_scope(staff, "op-2"))
        self.assertTrue(check_route_scope(staff, "route-a"))
        self.assertFalse(check_route_scope(staff, "route-b"))

    def test_production_rejects_operator_key(self) -> None:
        settings = SimpleNamespace(app_env="production", operator_access_key="dev-secret")
        sb = _FakeSupabase()
        with self.assertRaises(HTTPException) as ctx:
            resolve_staff_context(
                authorization=None,
                x_operator_key="dev-secret",
                settings=settings,
                supabase=sb,
            )
        self.assertEqual(ctx.exception.status_code, 401)

    def test_non_production_allows_operator_key_only_without_bearer(self) -> None:
        settings = SimpleNamespace(app_env="development", operator_access_key="dev-secret")
        sb = _FakeSupabase()
        ctx = resolve_staff_context(
            authorization=None,
            x_operator_key="dev-secret",
            settings=settings,
            supabase=sb,
        )
        self.assertEqual(ctx.auth_method, "operator_key")
        self.assertEqual(ctx.role, "admin")

    def test_revoked_staff_fails_closed(self) -> None:
        settings = SimpleNamespace(app_env="production", operator_access_key="")
        sb = _FakeSupabase(
            staff_row={
                "user_id": "staff-1",
                "operator_id": "op-1",
                "role": "dispatcher",
                "route_scope": [],
                "is_active": True,
                "revoked_at": "2026-12-01T00:00:00Z",
            }
        )
        with self.assertRaises(HTTPException) as ctx:
            resolve_staff_context(
                authorization="Bearer valid-jwt",
                x_operator_key=None,
                settings=settings,
                supabase=sb,
            )
        self.assertEqual(ctx.exception.status_code, 403)

    def test_active_staff_bearer_jwt_succeeds(self) -> None:
        settings = SimpleNamespace(app_env="production", operator_access_key="")
        sb = _FakeSupabase(
            staff_row={
                "user_id": "staff-1",
                "operator_id": "op-1",
                "role": "finance",
                "route_scope": ["r-1"],
                "is_active": True,
                "revoked_at": None,
            }
        )
        ctx = resolve_staff_context(
            authorization="Bearer valid-jwt",
            x_operator_key=None,
            settings=settings,
            supabase=sb,
        )
        self.assertEqual(ctx.user_id, "staff-1")
        self.assertEqual(ctx.operator_id, "op-1")
        self.assertEqual(ctx.role, "finance")
        self.assertEqual(ctx.route_scope, ("r-1",))


class AnalyticsAndScheduleImportTests(unittest.TestCase):
    def test_validate_schedule_import_rows(self) -> None:
        dep = datetime(2026, 12, 10, 8, 0, tzinfo=timezone.utc)
        arr = dep + timedelta(hours=3)
        row = ScheduleImportRow(
            route_id="r-1",
            coach_name="Selam 01",
            departure_at=dep,
            arrival_at=arr,
            fare_etb=Decimal("450"),
            capacity=44,
        )
        validated = validate_schedule_import_rows([row], owned_route_ids={"r-1"})
        self.assertEqual(len(validated), 1)

        with self.assertRaises(PermissionError):
            validate_schedule_import_rows([row], owned_route_ids={"r-other"})

        with self.assertRaises(ValueError):
            validate_schedule_import_rows([row, row], owned_route_ids={"r-1"})

        naive_row = ScheduleImportRow(
            route_id="r-1",
            coach_name="Selam 01",
            departure_at=datetime(2026, 12, 10, 8, 0),
            arrival_at=datetime(2026, 12, 10, 11, 0),
            fare_etb=Decimal("450"),
            capacity=44,
        )
        with self.assertRaises(ValueError):
            validate_schedule_import_rows([naive_row], owned_route_ids={"r-1"})

    def test_filter_and_paginate_trips_and_freshness(self) -> None:
        now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
        trips = [
            {"id": "1", "coach_name": "Alpha", "route": {"public_code": "AA-HW", "operator_name": "Selam"}},
            {"id": "2", "coach_name": "Beta", "route": {"public_code": "AA-BD", "operator_name": "Sky"}},
        ]
        page = filter_and_paginate_trips(trips, query="selam", offset=0, limit=10)
        self.assertEqual(page["total"], 1)
        self.assertEqual(page["items"][0]["id"], "1")

        freshness = compute_schedule_freshness_seconds(
            ["2026-12-07T11:58:00+00:00", "2026-12-07T11:59:30+00:00"],
            now=now,
        )
        self.assertEqual(freshness, 30)


if __name__ == "__main__":
    unittest.main()

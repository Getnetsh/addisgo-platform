from datetime import datetime, timezone
import sys
from pathlib import Path
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.notifications_outbox import (
    compute_backoff_seconds,
    next_outbox_failure_state,
    process_notification_outbox,
)
from app.otp_auth import (
    DevOtpAdapter,
    OtpService,
    SlidingWindowRateLimiter,
    normalize_phone,
)


class _FakeOutboxTable:
    def __init__(self, rows: list[dict]) -> None:
        self._rows = rows
        self.inserted_notifications: list[dict] = []
        self.updates: list[tuple[str, dict]] = []
        self._table_name = ""
        self._eq_id: str | None = None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, col: str, val: str):
        if col == "id":
            self._eq_id = val
        return self

    def lte(self, *_args, **_kwargs):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    def insert(self, payload: dict):
        if self._table_name == "notifications":
            self.inserted_notifications.append(payload)
        return self

    def update(self, payload: dict):
        self._pending_update = payload
        return self

    def execute(self):
        if self._table_name == "notification_outbox" and hasattr(self, "_pending_update"):
            self.updates.append((self._eq_id or "", self._pending_update))
            delattr(self, "_pending_update")
            self._eq_id = None
            return SimpleNamespace(data=[])
        return SimpleNamespace(data=self._rows)


class _FakeOutboxSupabase:
    def __init__(self, rows: list[dict]) -> None:
        self.table_impl = _FakeOutboxTable(rows)

    def table(self, name: str):
        self.table_impl._table_name = name
        return self.table_impl


class OutboxTests(unittest.TestCase):
    def test_backoff_and_dead_letter_transition(self) -> None:
        self.assertEqual(compute_backoff_seconds(1, base_seconds=30), 30)
        self.assertEqual(compute_backoff_seconds(2, base_seconds=30), 60)
        self.assertEqual(compute_backoff_seconds(3, base_seconds=30), 120)

        now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
        retry_state = next_outbox_failure_state(current_attempts=1, max_attempts=3, error_message="timeout", now=now)
        self.assertEqual(retry_state["status"], "pending")
        self.assertEqual(retry_state["attempts"], 2)

        dlq_state = next_outbox_failure_state(current_attempts=2, max_attempts=3, error_message="timeout", now=now)
        self.assertEqual(dlq_state["status"], "dead_letter")
        self.assertEqual(dlq_state["attempts"], 3)

    def test_process_notification_outbox_handles_success_retry_and_dead_letter(self) -> None:
        rows = [
            {
                "id": "out-1",
                "channel": "in_app",
                "audience": "rider",
                "recipient_id": "r-1",
                "kind": "payment_succeeded",
                "title": "Paid",
                "body": "Ticket ready",
                "attempts": 0,
                "max_attempts": 3,
            },
            {
                "id": "out-2",
                "channel": "sms",
                "audience": "rider",
                "recipient_id": "r-2",
                "kind": "payment_succeeded",
                "title": "Paid",
                "body": "Ticket ready",
                "attempts": 2,
                "max_attempts": 3,
            },
        ]
        sb = _FakeOutboxSupabase(rows)

        def failing_sms(_item):
            raise RuntimeError("SMS gateway down")

        summary = process_notification_outbox(supabase=sb, sms_sender=failing_sms)
        self.assertEqual(summary, {"processed": 2, "sent": 1, "retried": 0, "dead_lettered": 1})
        self.assertEqual(len(sb.table_impl.inserted_notifications), 1)
        self.assertEqual(sb.table_impl.updates[0][1]["status"], "sent")
        self.assertEqual(sb.table_impl.updates[1][1]["status"], "dead_letter")


class OtpAuthTests(unittest.TestCase):
    def test_dev_otp_adapter_disabled_in_production(self) -> None:
        with self.assertRaises(RuntimeError):
            DevOtpAdapter(app_env="production")

    def test_normalize_phone(self) -> None:
        self.assertEqual(normalize_phone("0911 22 33 44"), "+251911223344")
        self.assertEqual(normalize_phone("+251911223344"), "+251911223344")
        with self.assertRaises(ValueError):
            normalize_phone("123")

    def test_sliding_window_rate_limiter(self) -> None:
        limiter = SlidingWindowRateLimiter()
        self.assertTrue(limiter.allow("k1", max_requests=2, window_seconds=60, now=100.0))
        self.assertTrue(limiter.allow("k1", max_requests=2, window_seconds=60, now=110.0))
        self.assertFalse(limiter.allow("k1", max_requests=2, window_seconds=60, now=120.0))
        self.assertTrue(limiter.allow("k1", max_requests=2, window_seconds=60, now=161.0))

    def test_otp_service_request_and_verify_enumeration_safe(self) -> None:
        adapter = DevOtpAdapter(app_env="development")
        service = OtpService(secret="otp-test-secret", max_request_per_window=2, max_verify_per_window=3)

        r1 = service.request_otp(phone="0911223344", client_ip="127.0.0.1", adapter=adapter, now=1000.0)
        self.assertTrue(r1["accepted"])
        issued_code = adapter.sent_codes["+251911223344"]

        # Wrong code fails
        self.assertFalse(service.verify_otp(phone="0911223344", code="000000", client_ip="127.0.0.1", now=1005.0))
        # Correct code succeeds
        self.assertTrue(service.verify_otp(phone="0911223344", code=issued_code, client_ip="127.0.0.1", now=1010.0))
        # Replay of same code fails
        self.assertFalse(service.verify_otp(phone="0911223344", code=issued_code, client_ip="127.0.0.1", now=1015.0))


if __name__ == "__main__":
    unittest.main()

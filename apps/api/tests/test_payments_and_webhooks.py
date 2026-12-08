from decimal import Decimal
import json
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.payments import (
    HTTPException,
    SandboxPaymentAdapter,
    TelebirrPaymentAdapter,
    compute_booking_group_total,
    compute_hmac_sha256_signature,
    validate_webhook_claims,
    verify_hmac_sha256_signature,
)


class PaymentsAndWebhooksTests(unittest.TestCase):
    def test_compute_booking_group_total(self) -> None:
        self.assertEqual(compute_booking_group_total("450.50", 2), Decimal("901.00"))
        with self.assertRaises(ValueError):
            compute_booking_group_total("0", 1)
        with self.assertRaises(ValueError):
            compute_booking_group_total("100", 0)

    def test_hmac_signature_verification(self) -> None:
        secret = "super-secret-webhook-key"
        body = b'{"event_id":"evt_1","amount":"900.00"}'
        sig = compute_hmac_sha256_signature(secret, body)
        self.assertTrue(verify_hmac_sha256_signature(secret, body, sig))
        self.assertTrue(verify_hmac_sha256_signature(secret, body, f"sha256={sig}"))
        self.assertFalse(verify_hmac_sha256_signature(secret, body + b" ", sig))
        self.assertFalse(verify_hmac_sha256_signature("", body, sig))

    def test_sandbox_adapter_webhook_and_refund(self) -> None:
        adapter = SandboxPaymentAdapter(webhook_secret="sbx-secret-123456")
        init = adapter.initiate_payment(
            intent_id="intent-1",
            amount=Decimal("500.00"),
            currency="ETB",
            reference="GRP-1",
            idempotency_key="idem-12345678",
        )
        self.assertEqual(init["status"], "pending")

        raw = json.dumps({"event_id": "e1", "intent_id": "intent-1", "amount": "500.00", "currency": "ETB"}).encode()
        sig = compute_hmac_sha256_signature("sbx-secret-123456", raw)
        adapter.verify_webhook(headers={"x-webhook-signature": sig}, raw_body=raw, payload={})

        with self.assertRaises(HTTPException) as ctx:
            adapter.verify_webhook(headers={"x-webhook-signature": "bad"}, raw_body=raw, payload={})
        self.assertEqual(ctx.exception.status_code, 401)

        refund = adapter.refund_payment(
            provider_reference="sbx_123",
            amount=Decimal("500.00"),
            currency="ETB",
            reason="Cancelled",
        )
        self.assertEqual(refund["status"], "succeeded")

    def test_telebirr_adapter_merchant_and_signature_checks(self) -> None:
        adapter = TelebirrPaymentAdapter(
            merchant_id="M-1001",
            app_key="app-key-123456",
            webhook_secret="tb-webhook-secret",
        )
        payload = {
            "event_id": "tb_evt_1",
            "intent_id": "intent-1",
            "merchant_id": "M-1001",
            "amount": "900.00",
            "currency": "ETB",
        }
        raw = json.dumps(payload).encode("utf-8")
        sig = compute_hmac_sha256_signature("tb-webhook-secret", raw)
        adapter.verify_webhook(headers={"x-telebirr-signature": sig}, raw_body=raw, payload=payload)

        bad_merchant = {**payload, "merchant_id": "M-9999"}
        bad_raw = json.dumps(bad_merchant).encode("utf-8")
        bad_sig = compute_hmac_sha256_signature("tb-webhook-secret", bad_raw)
        with self.assertRaises(HTTPException) as ctx:
            adapter.verify_webhook(headers={"x-telebirr-signature": bad_sig}, raw_body=bad_raw, payload=bad_merchant)
        self.assertEqual(ctx.exception.status_code, 400)

    def test_validate_webhook_claims(self) -> None:
        intent = {"amount": "900.00", "currency": "ETB"}
        validate_webhook_claims(
            intent=intent,
            webhook_payload={"amount": "900.00", "currency": "ETB", "merchant_id": "M-1"},
            expected_merchant_id="M-1",
        )
        with self.assertRaises(ValueError):
            validate_webhook_claims(
                intent=intent,
                webhook_payload={"amount": "800.00", "currency": "ETB", "merchant_id": "M-1"},
                expected_merchant_id="M-1",
            )
        with self.assertRaises(ValueError):
            validate_webhook_claims(
                intent=intent,
                webhook_payload={"amount": "900.00", "currency": "USD", "merchant_id": "M-1"},
                expected_merchant_id="M-1",
            )


if __name__ == "__main__":
    unittest.main()

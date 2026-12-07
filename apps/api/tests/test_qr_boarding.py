import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.qr_boarding import QrVerificationError, sign_ticket_qr, verify_ticket_qr


class QrBoardingTests(unittest.TestCase):
    SECRET = "qr-signing-secret-at-least-16-chars"

    def test_sign_and_verify_roundtrip_contains_no_pii(self) -> None:
        signed = sign_ticket_qr(
            booking_id="bk-123",
            trip_id="trip-456",
            seat_number="1A",
            secret=self.SECRET,
            ttl_seconds=600,
            nonce="nonce-abc",
            now=1_700_000_000,
        )
        claims = verify_ticket_qr(
            signed["token"],
            self.SECRET,
            expected_trip_id="trip-456",
            now=1_700_000_100,
        )
        self.assertEqual(
            set(claims.keys()),
            {"booking_id", "trip_id", "seat_number", "nonce", "exp"},
        )
        self.assertEqual(claims["booking_id"], "bk-123")
        self.assertEqual(claims["nonce"], "nonce-abc")

    def test_verify_rejects_expired_tampered_and_wrong_trip(self) -> None:
        signed = sign_ticket_qr(
            booking_id="bk-123",
            trip_id="trip-456",
            seat_number="1A",
            secret=self.SECRET,
            ttl_seconds=60,
            now=1_700_000_000,
        )

        # Expired
        with self.assertRaises(QrVerificationError):
            verify_ticket_qr(signed["token"], self.SECRET, now=1_700_000_060)

        # Wrong trip
        with self.assertRaises(QrVerificationError):
            verify_ticket_qr(signed["token"], self.SECRET, expected_trip_id="trip-999", now=1_700_000_010)

        # Tampered token
        payload_part, sig_part = signed["token"].split(".")
        tampered = f"{payload_part}.{'A' if sig_part[0] != 'A' else 'B'}{sig_part[1:]}"
        with self.assertRaises(QrVerificationError):
            verify_ticket_qr(tampered, self.SECRET, now=1_700_000_010)

        # Malformed
        with self.assertRaises(QrVerificationError):
            verify_ticket_qr("not-a-valid-token", self.SECRET, now=1_700_000_010)


if __name__ == "__main__":
    unittest.main()

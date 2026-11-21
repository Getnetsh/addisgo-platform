"""Known-answer checks and JVM replay for strict Java binary64 values."""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_float64 import run_ardiff_float64


class Float64Tests(unittest.TestCase):
    @staticmethod
    def method(expression, name="check"):
        return f"public static strictfp double {name}(double x) {{ return {expression}; }}"

    def compare(self, first, second, expected):
        result = run_ardiff_float64(self.method(first), self.method(second))
        self.assertIs(result["equivalent"], expected, result["raw_output"] or result["error"])
        return result

    def replay(self, first, second, result):
        witness = re.search(r"^x=([0-9a-f]{16})$", result["raw_output"], re.MULTILINE)
        outputs = re.search(r"^RETURN=([0-9a-f]{16}),([0-9a-f]{16})$", result["raw_output"], re.MULTILINE)
        self.assertIsNotNone(witness, result["raw_output"])
        self.assertIsNotNone(outputs, result["raw_output"])
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                f"{self.method(first, 'first')}\n"
                f"{self.method(second, 'second')}\n"
                "public static void main(String[] args) {\n"
                "    double input = Double.longBitsToDouble(Long.parseUnsignedLong(args[0], 16));\n"
                "    long a = Double.doubleToLongBits(first(input));\n"
                "    long b = Double.doubleToLongBits(second(input));\n"
                "    if (a == b || a != Long.parseUnsignedLong(args[1], 16)"
                " || b != Long.parseUnsignedLong(args[2], 16)) throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay", witness.group(1), *outputs.groups()],
                           check=True, timeout=15)

    def test_negative_zero_counterexample_replays_on_java(self):
        result = self.compare("x + 0.0", "x", False)
        self.assertEqual(result["counterexample_input"], "x = -0x0.0p+0")
        self.replay("x + 0.0", "x", result)

    def test_nan_counterexample_replays_on_java(self):
        result = self.compare("x == x ? 1.0 : 0.0", "1.0", False)
        self.assertEqual(result["counterexample_input"], "x = NaN")
        self.replay("x == x ? 1.0 : 0.0", "1.0", result)

    def test_ties_to_even_at_one(self):
        self.compare("1.0 + 1.1102230246251565e-16", "1.0", True)

    def test_subnormal_half_rounds_to_zero(self):
        self.compare("Double.MIN_VALUE / 2.0", "0.0", True)

    def test_overflow_yields_infinity(self):
        self.compare("Double.MAX_VALUE * 2.0", "Double.POSITIVE_INFINITY", True)

    def test_absolute_value_handles_signed_zero(self):
        self.compare("Math.abs(x)", "x == 0.0 ? 0.0 : (x < 0.0 ? -x : x)", True)

    def test_nan_predicate_matches_unordered_equality(self):
        self.compare("Double.isNaN(x) ? 1.0 : 0.0", "x != x ? 1.0 : 0.0", True)

    def test_infinity_predicate_accepts_both_signs(self):
        self.compare("Double.isInfinite(x) ? 1.0 : 0.0",
                     "x == Double.POSITIVE_INFINITY || x == Double.NEGATIVE_INFINITY ? 1.0 : 0.0",
                     True)

    def test_methods_without_strictfp_are_unknown(self):
        result = run_ardiff_float64("double check(double x) { return x; }", self.method("x"))
        self.assertIsNone(result["equivalent"])
        self.assertIn("expected a strictfp double method", result["error"])

    def test_unsupported_remainder_is_unknown(self):
        result = self.compare("x % 2.0", "0.0", None)
        self.assertIn("unsupported binary double operator %", result["error"])


if __name__ == "__main__":
    unittest.main()

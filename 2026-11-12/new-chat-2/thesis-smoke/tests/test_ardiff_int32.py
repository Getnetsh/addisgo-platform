"""Exact Java int boundaries and a concrete JVM replay."""

import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_int32 import run_ardiff_int32


class Int32Tests(unittest.TestCase):
    def compare(self, first, second, expected):
        result = run_ardiff_int32(first, second)
        self.assertIs(result["equivalent"], expected, result["raw_output"] or result["error"])
        return result

    def test_addition_overflow_witness_replays_on_java(self):
        first = "public static int first(int x) { return x + 1 > x ? 1 : 0; }"
        second = "public static int second(int x) { return 1; }"
        result = self.compare(first, second, False)
        self.assertEqual(result["counterexample_input"], "x = 2147483647")
        self.assertEqual(result["counterexample_first_behaviour"], "returns 0")
        self.assertEqual(result["counterexample_second_behaviour"], "returns 1")

        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                f"{first}\n{second}\n"
                "public static void main(String[] args) {\n"
                "    int witness = Integer.parseInt(args[0]);\n"
                "    for (int x : new int[]{-100, -1, 0, 1, 100}) {\n"
                "        if (first(x) != second(x)) throw new AssertionError();\n"
                "    }\n"
                "    if (first(witness) != 0 || second(witness) != 1) throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            witness = result["counterexample_input"].split(" = ")[1]
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay", witness], check=True, timeout=15)

    def test_boundary_guard_is_equivalent_across_full_domain(self):
        self.compare("int check(int x) { return x + 1 > x ? 1 : 0; }",
                     "int check(int y) { return y == Integer.MAX_VALUE ? 0 : 1; }", True)

    def test_negation_overflow_at_minimum(self):
        result = self.compare("int check(int x) { return -x < 0 ? 1 : 0; }",
                              "int check(int y) { return y > 0 ? 1 : 0; }", False)
        self.assertEqual(result["counterexample_input"], "x = -2147483648")

    def test_variable_shift_distance_is_masked(self):
        self.compare("int shift(int x, int n) { return x >>> n; }",
                     "int shift(int value, int count) { return value >>> (count & 31); }", True)

    def test_multiplication_wraps(self):
        self.compare("int multiply(int x) { return x * 2; }",
                     "int multiply(int x) { return x << 1; }", True)

    def test_unsupported_division_is_unknown(self):
        result = self.compare("int check(int x) { return x / 2; }",
                              "int check(int x) { return x >> 1; }", None)
        self.assertIn("unsupported binary int operator /", result["error"])


if __name__ == "__main__":
    unittest.main()

"""Independent JVM checks for known numeric pairs and solver-generated witnesses."""

import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_float64 import run_ardiff_float64
from pipeline.ardiff_int32 import run_ardiff_int32


class NumericBoundaryPanelTests(unittest.TestCase):
    def check_panel(self, java_type, verifier, cases, inputs):
        is_double = java_type == "double"
        modifier = "strictfp " if is_double else ""
        declarations = []
        checks = [f"{java_type}[] inputs = {{{', '.join(inputs)}}};"]

        def observable(expression):
            return f"Double.doubleToLongBits({expression})" if is_double else expression

        def literal(raw):
            return f"Double.longBitsToDouble(0x{raw}L)" if is_double else raw

        def expected_bits(raw):
            return f"0x{raw}L" if is_double else raw

        for index, (name, first, second, expected) in enumerate(cases):
            a, b = f"first{index}", f"second{index}"
            prefix = f"public static {modifier}{java_type}"
            method_a = f"{prefix} {a}({java_type} x) {{ return {first}; }}"
            method_b = f"{prefix} {b}({java_type} x) {{ return {second}; }}"
            declarations.extend((method_a, method_b))
            result = verifier(method_a, method_b)
            with self.subTest(case=name):
                self.assertIs(result["equivalent"], expected, result["raw_output"] or result["error"])
                checks.append(
                    f'boolean differs{index} = false;'
                    f' for ({java_type} x : inputs) {{'
                    f' differs{index} |= {observable(a + "(x)")} != {observable(b + "(x)")}; }}'
                    f' if (differs{index} == {str(expected).lower()}) throw new AssertionError("{name} panel");'
                )
                if not expected:
                    _, input_line, return_line = result["raw_output"].splitlines()
                    witness = literal(input_line.split("=", 1)[1])
                    expected_a, expected_b = map(expected_bits, return_line.split("=", 1)[1].split(","))
                    checks.append(
                        f'if ({observable(a + "(" + witness + ")")} != {expected_a}'
                        f' || {observable(b + "(" + witness + ")")} != {expected_b})'
                        f' throw new AssertionError("{name} witness");'
                    )

        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "BoundaryPanel.java"
            path.write_text(
                "public class BoundaryPanel {\n" + "\n".join(declarations)
                + "\npublic static void main(String[] args) {\n"
                + "\n".join(checks) + "\n}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "BoundaryPanel"], check=True, timeout=15)

    def test_int32_boundary_panel(self):
        self.check_panel("int", run_ardiff_int32, (
            ("increment overflow", "x + 1 > x ? 1 : 0", "1", False),
            ("negation overflow", "-x < 0 ? 1 : 0", "x > 0 ? 1 : 0", False),
            ("wraparound multiplication", "x * 2", "x << 1", True),
            ("masked shift", "x >>> 32", "x", True),
        ), ("Integer.MIN_VALUE", "Integer.MIN_VALUE + 1", "-1", "0", "1",
            "1073741824", "Integer.MAX_VALUE - 1", "Integer.MAX_VALUE"))

    def test_float64_boundary_panel(self):
        self.check_panel("double", run_ardiff_float64, (
            ("negative zero", "x + 0.0", "x", False),
            ("NaN comparison", "x == x ? 1.0 : 0.0", "1.0", False),
            ("NaN predicate", "Double.isNaN(x) ? 1.0 : 0.0", "x != x ? 1.0 : 0.0", True),
            ("underflow tie", "Double.MIN_VALUE / 2.0", "0.0", True),
        ), ("Double.NEGATIVE_INFINITY", "-Double.MAX_VALUE", "-Double.MIN_NORMAL",
            "-Double.MIN_VALUE", "-0.0", "0.0", "Double.MIN_VALUE", "Double.MIN_NORMAL",
            "1.0", "Double.MAX_VALUE", "Double.POSITIVE_INFINITY", "Double.NaN"))


if __name__ == "__main__":
    unittest.main()

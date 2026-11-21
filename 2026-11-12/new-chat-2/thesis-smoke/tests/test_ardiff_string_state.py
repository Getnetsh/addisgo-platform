"""Known-answer cases for bounded printable-ASCII Java strings."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_runner import cleanup_ardiff_workspace
from pipeline.ardiff_string_state import run_ardiff_string


class StringStateTests(unittest.TestCase):
    def compare(self, first, second, expected):
        def method(body):
            return f"public int pick(String text) {{\n{body}\n}}"

        task_id = f"string_state_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff_string(method(first), method(second), task_id, 0)
        self.assertIs(result["equivalent"], expected, result.get("raw_output") or result.get("error"))
        return result

    def test_equal_length_order_counterexample_replays_on_java(self):
        first = "return text != null && text.length() >= 2 ? text.charAt(0) : 0;"
        second = first.replace("charAt(0)", "charAt(1)")
        result = self.compare(first, second, False)
        self.assertTrue(result["counterexample_input"].startswith("text = "))
        literal = result["counterexample_input"].removeprefix("text = ")
        witness = json.loads(literal)
        self.assertGreaterEqual(len(witness), 2)
        self.assertNotEqual(witness[0], witness[1])
        self.assertEqual(result["counterexample_first_behaviour"], f"returns {ord(witness[0])}")
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                f"static int first(String text) {{ {first} }}\n"
                f"static int second(String text) {{ {second} }}\n"
                "public static void main(String[] args) {\n"
                f"    String input = {literal};\n"
                "    if (first(input) == second(input)) throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)

    def test_equivalent_length_computations(self):
        self.compare("return text == null ? -1 : text.length();",
                     "if (null == text) { return -1; }\nreturn text.length();", True)

    def test_null_differs_from_empty(self):
        result = self.compare("return text == null ? -1 : text.length();",
                              "return text == null ? 0 : text.length();", False)
        self.assertEqual(result["counterexample_input"], "text = null")

    def test_empty_string_char_at_throws(self):
        result = self.compare("return text == null ? 0 : text.charAt(0);",
                              "return text == null || text.length() == 0 ? 0 : text.charAt(0);",
                              False)
        self.assertEqual(result["counterexample_input"], 'text = ""')
        self.assertEqual(result["counterexample_first_behaviour"], "throws StringIndexOutOfBoundsException")

    def test_unsupported_string_method_is_unknown(self):
        result = self.compare('return text != null && text.equals("ab") ? 1 : 0;',
                              "return 0;", None)
        self.assertIn("String input supports", result["error"])


if __name__ == "__main__":
    unittest.main()

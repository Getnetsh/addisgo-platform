"""Known-answer integration cases for the rebuilt ARDiff Java tool."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_runner import cleanup_ardiff_workspace, run_ardiff


class IntArrayReturnTests(unittest.TestCase):
    def compare(self, first, second, expected, params="", return_type="int[]"):
        def source(body):
            return f"class Solution {{\npublic {return_type} snippet({params}) {{\n{body}\n}}\n}}"

        task_id = f"int_array_return_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff(source(first), source(second), task_id, 0, target_method="snippet")
        self.assertIs(result["equivalent"], expected, result.get("raw_output"))
        return result

    def test_equivalent_symbolic_elements(self):
        self.compare("return new int[]{x, 0};",
                     "int[] result = new int[2];\nresult[0] = x;\nreturn result;",
                     True, "int x")

    def test_fourth_element_counterexample_replays_on_java(self):
        result = self.compare("return new int[]{0, 0, 0, x};",
                              "return new int[]{0, 0, 0, x + 1};", False, "int x")
        match = re.fullmatch(r"x = (-?\d+)", result["counterexample_input"])
        self.assertIsNotNone(match)
        self.assertIn("index 3", result["counterexample_first_behaviour"])

        witness = int(match.group(1))
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            source = Path(directory) / "Replay.java"
            source.write_text(
                "public class Replay {\n"
                "  static int[] first(int x) { return new int[]{0, 0, 0, x}; }\n"
                "  static int[] second(int x) { return new int[]{0, 0, 0, x + 1}; }\n"
                "  public static void main(String[] args) {\n"
                "    int x = Integer.parseInt(args[0]);\n"
                "    if (java.util.Arrays.equals(first(x), second(x))) throw new AssertionError();\n"
                "  }\n"
                "}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(source)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay", str(witness)],
                           check=True, timeout=15)

    def test_empty_and_nonempty_arrays_differ(self):
        result = self.compare("return new int[0];", "return new int[]{0};", False)
        self.assertEqual(result["counterexample_first_behaviour"], "returns an array of length 0")

    def test_null_and_empty_arrays_differ(self):
        result = self.compare("return null;", "return new int[0];", False)
        self.assertEqual(result["counterexample_first_behaviour"], "returns null")

    def test_reachable_length_above_bound_is_unknown(self):
        result = self.compare("if (x > 0) { return new int[5]; }\nreturn new int[0];",
                              "return new int[0];", None, "int x")
        self.assertIn("return length exceeds bound (4)", result["error"])

    def test_scalar_return_still_works(self):
        self.compare("return x + 0;", "return x;", True, "int x", "int")


if __name__ == "__main__":
    unittest.main()

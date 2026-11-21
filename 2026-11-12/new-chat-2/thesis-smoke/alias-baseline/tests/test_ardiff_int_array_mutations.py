"""Integration cases for caller-visible int[] state after normal completion."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_runner import cleanup_ardiff_workspace, run_ardiff


class IntArrayMutationTests(unittest.TestCase):
    def compare(self, first, second, expected, params="int[] arr", return_type="int"):
        def source(body):
            return f"class Solution {{\npublic {return_type} snippet({params}) {{\n{body}\n}}\n}}"

        task_id = f"int_array_mutation_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff(source(first), source(second), task_id, 0, target_method="snippet")
        self.assertIs(result["equivalent"], expected, result.get("raw_output"))
        return result

    def test_equal_returns_with_different_mutations(self):
        result = self.compare("if (arr.length > 0) { arr[0] = 17; }\nreturn 0;",
                              "return 0;", False)
        behaviour = result["counterexample_first_behaviour"]
        self.assertRegex(behaviour, r"leaves input array \w+ with value 17 at index 0")
        witness = re.fullmatch(r"\w+ = (\{[-\d, ]+\})", result["counterexample_input"])
        self.assertIsNotNone(witness)
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                "  static int first(int[] arr) { if (arr.length > 0) { arr[0] = 17; } return 0; }\n"
                "  static int second(int[] arr) { return 0; }\n"
                f"  public static void main(String[] args) {{ int[] first = {witness.group(1)};\n"
                "    int[] second = first.clone();\n"
                "    if (first(first) != second(second) || java.util.Arrays.equals(first, second))\n"
                "        throw new AssertionError();\n"
                "  }\n"
                "}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)

    def test_parameter_reassignment_is_local(self):
        self.compare("arr = new int[]{17};\nreturn 0;",
                     "return 0;", True)

    def test_scalar_return_difference_is_reported_as_scalar(self):
        result = self.compare("return 1;", "return 2;", False)
        self.assertEqual(result["counterexample_first_behaviour"], "returns 1")

    def test_mutation_of_second_input_with_array_return(self):
        result = self.compare(
            "if (second.length > 0) { second[0] = 17; }\nreturn new int[0];",
            "return new int[0];", False, "int[] first, int[] second", "int[]",
        )
        self.assertEqual(result["counterexample_first_behaviour"],
                         "leaves input array second with value 17 at index 0")


if __name__ == "__main__":
    unittest.main()

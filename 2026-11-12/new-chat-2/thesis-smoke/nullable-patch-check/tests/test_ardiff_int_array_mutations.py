"""Integration cases for caller-visible int[] state after normal completion."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_runner import cleanup_ardiff_workspace, run_ardiff


class IntArrayMutationTests(unittest.TestCase):
    def compare(self, first, second, expected, params="int[] arr", return_type="int", precondition=None):
        def source(body):
            return f"class Solution {{\npublic {return_type} snippet({params}) {{\n{body}\n}}\n}}"

        task_id = f"int_array_mutation_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff(source(first), source(second), task_id, 0, target_method="snippet",
                            precondition=precondition)
        self.assertIs(result["equivalent"], expected, result.get("raw_output"))
        return result

    def test_equal_returns_with_different_mutations(self):
        result = self.compare("if (arr != null && arr.length > 0) { arr[0] = 17; }\nreturn 0;",
                              "return 0;", False)
        behaviour = result["counterexample_first_behaviour"]
        self.assertRegex(behaviour, r"leaves input array \w+ with value 17 at index 0")
        witness = re.fullmatch(r"\w+ = (\{[-\d, ]+\})", result["counterexample_input"])
        self.assertIsNotNone(witness)
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                "  static int first(int[] arr) { if (arr != null && arr.length > 0) { arr[0] = 17; } return 0; }\n"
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

    def test_null_input_differs_from_empty_input(self):
        result = self.compare("return arr == null ? 1 : 0;", "return 0;", False)
        self.assertEqual(result["counterexample_input"], "arr = null")
        self.assertEqual(result["counterexample_first_behaviour"], "returns 1")

    def test_null_exception_counterexample_replays_on_java(self):
        first = "return arr.length;"
        second = "return arr == null ? 0 : arr.length;"
        result = self.compare(first, second, False)
        self.assertEqual(result["counterexample_input"], "arr = null")
        self.assertIn("NullPointerException", result["counterexample_first_behaviour"])
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                f"static int first(int[] arr) {{ {first} }}\n"
                f"static int second(int[] arr) {{ {second} }}\n"
                "public static void main(String[] args) {\n"
                "    if (second(null) != 0 || first(new int[0]) != second(new int[0]))"
                " throw new AssertionError();\n"
                "    try { first(null); throw new AssertionError(); }"
                " catch (NullPointerException expected) {}\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)

    def test_length_precondition_excludes_null(self):
        self.compare("return arr.length;", "return arr == null ? 0 : arr.length;",
                     True, precondition="p0.length >= 0")

    def test_two_null_arguments_are_reported_as_null(self):
        result = self.compare("return a == null && b == null ? 1 : 0;", "return 0;",
                              False, "int[] a, int[] b")
        self.assertEqual(result["counterexample_input"], "a = null, b = null")

    def test_parameter_reassignment_is_local(self):
        self.compare("arr = new int[]{17};\nreturn 0;",
                     "return 0;", True)

    def test_scalar_return_difference_is_reported_as_scalar(self):
        result = self.compare("return 1;", "return 2;", False)
        self.assertEqual(result["counterexample_first_behaviour"], "returns 1")

    def test_mutation_of_second_input_with_array_return(self):
        result = self.compare(
            "if (second != null && second.length > 0) { second[0] = 17; }\nreturn new int[0];",
            "return new int[0];", False, "int[] first, int[] second", "int[]",
        )
        observed_name = r"(?:first|second)" if "second = first (same array)" in result["counterexample_input"] else "second"
        self.assertRegex(result["counterexample_first_behaviour"],
                         rf"^leaves input array {observed_name} with value 17 at index 0$")

    def test_alias_only_difference_replays_on_java(self):
        first = (
            "if (a.length == 0 || b.length == 0) { return 0; }\n"
            "a[0] = 17;\nreturn b[0];"
        )
        second = (
            "if (a.length == 0 || b.length == 0) { return 0; }\n"
            "int saved = b[0];\na[0] = 17;\nreturn saved;"
        )
        result = self.compare(first, second, False, "int[] a, int[] b")
        witness = re.fullmatch(r"a = (\{[-\d, ]+\}), b = a \(same array\)",
                               result["counterexample_input"])
        self.assertIsNotNone(witness, result["counterexample_input"])

        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                f"static int first(int[] a, int[] b) {{ {first} }}\n"
                f"static int second(int[] a, int[] b) {{ {second} }}\n"
                "public static void main(String[] args) {\n"
                f"    int[] input = {witness.group(1)};\n"
                "    int[] a = input.clone(), b = input.clone();\n"
                "    if (first(a, a) == second(b, b)) throw new AssertionError();\n"
                "    a = input.clone(); b = input.clone();\n"
                "    int[] c = a.clone(), d = b.clone();\n"
                "    if (first(a, b) != second(c, d) || !java.util.Arrays.equals(a, c)"
                " || !java.util.Arrays.equals(b, d)) throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)


if __name__ == "__main__":
    unittest.main()

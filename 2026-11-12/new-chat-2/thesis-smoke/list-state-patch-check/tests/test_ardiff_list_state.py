"""Known-answer and Java replay tests for bounded List<Integer> semantics."""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_list_state import run_ardiff_list
from pipeline.ardiff_runner import cleanup_ardiff_workspace


class ListStateTests(unittest.TestCase):
    def compare(self, first, second, expected):
        def method(body):
            return f"public int update(List<Integer> list) {{\n{body}\n}}"

        task_id = f"list_state_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff_list(method(first), method(second), task_id, 0)
        self.assertIs(result["equivalent"], expected, result.get("raw_output"))
        return result

    def test_equal_size_order_counterexample_replays_on_java(self):
        first = "return list != null && list.size() >= 2 ? list.get(0) : 0;"
        second = "return list != null && list.size() >= 2 ? list.get(1) : 0;"
        result = self.compare(first, second, False)
        witness = re.fullmatch(r"list = \[(-?\d+(?:, -?\d+)+)\]",
                               result["counterexample_input"])
        self.assertIsNotNone(witness, result["counterexample_input"])
        values = witness.group(1)
        self.assertEqual(result["counterexample_first_behaviour"],
                         f"returns {values.split(', ')[0]}")
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "import java.util.*;\n"
                "public class Replay {\n"
                f"static int first(List<Integer> list) {{ {first} }}\n"
                f"static int second(List<Integer> list) {{ {second} }}\n"
                "public static void main(String[] args) {\n"
                f"    List<Integer> input = Arrays.asList({values});\n"
                "    List<Integer> swapped = new ArrayList<>(input);\n"
                "    Collections.swap(swapped, 0, 1);\n"
                "    if (first(input) == second(input) || input.size() != swapped.size()"
                " || first(input) == first(swapped)) throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)

    def test_equivalent_size_computations(self):
        self.compare("return list == null ? -1 : list.size();",
                     "if (list == null) { return -1; }\nreturn list.size();", True)

    def test_add_changes_caller_visible_state(self):
        result = self.compare(
            "if (list != null && list.size() < 3) { list.add(17); }\nreturn 0;",
            "return 0;", False,
        )
        self.assertRegex(result["counterexample_input"], r"^list = \[")
        self.assertIn("leaves list", result["counterexample_first_behaviour"])

    def test_reachable_post_state_above_bound_is_unknown(self):
        result = self.compare("if (list != null) { list.add(17); }\nreturn 0;",
                              "return 0;", None)
        self.assertIn("List<Integer> post-state length exceeds bound (3)", result["error"])


if __name__ == "__main__":
    unittest.main()

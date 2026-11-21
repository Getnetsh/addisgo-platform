"""Known-answer tests for ARDiff's bounded Java record model."""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from config import JAVA_PATH, JAVAC_PATH, WORKSPACE_DIR
from pipeline.ardiff_object_state import run_ardiff_object
from pipeline.ardiff_runner import cleanup_ardiff_workspace


class ObjectStateTests(unittest.TestCase):
    def compare(self, first, second, expected, fields=("value",)):
        def method(body):
            return f"public int update(State item) {{\n{body}\n}}"

        task_id = f"object_state_{self._testMethodName}"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff_object(method(first), method(second), task_id, 0,
                                   class_name="State", fields=fields)
        self.assertIs(result["equivalent"], expected, result.get("raw_output"))
        return result

    def test_field_mutation_counterexample_replays_on_java(self):
        first = "if (item != null) { item.count = 17; }\nreturn 0;"
        second = "return 0;"
        result = self.compare(first, second, False, ("value", "count"))
        witness = re.fullmatch(r"item = State\(value = (-?\d+), count = (-?\d+)\)",
                               result["counterexample_input"])
        self.assertIsNotNone(witness, result["counterexample_input"])
        self.assertEqual(result["counterexample_first_behaviour"], "leaves item.count = 17")
        value, count = witness.groups()

        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            path = Path(directory) / "Replay.java"
            path.write_text(
                "public class Replay {\n"
                "static class State { int value; int count; }\n"
                f"static int first(State item) {{ {first} }}\n"
                f"static int second(State item) {{ {second} }}\n"
                "public static void main(String[] args) {\n"
                "    State a = new State(), b = new State();\n"
                f"    a.value = b.value = {value}; a.count = b.count = {count};\n"
                "    if (first(a) != second(b) || a.value != b.value || a.count == b.count)"
                " throw new AssertionError();\n"
                "}\n}\n", encoding="utf-8",
            )
            subprocess.run([JAVAC_PATH, str(path)], check=True, timeout=30)
            subprocess.run([JAVA_PATH, "-cp", directory, "Replay"], check=True, timeout=15)

    def test_equivalent_field_updates(self):
        self.compare("if (item != null) { item.value += 1; }\nreturn 0;",
                     "if (item != null) { item.value = item.value + 1; }\nreturn 0;", True)

    def test_local_parameter_reassignment_does_not_modify_input(self):
        self.compare("item = new State();\nitem.value = 17;\nreturn 0;", "return 0;", True)

    def test_null_witness_uses_object_parameter_name(self):
        result = self.compare("return item.value;", "return item == null ? 0 : item.value;", False)
        self.assertEqual(result["counterexample_input"], "item = null")
        self.assertEqual(result["counterexample_first_behaviour"], "throws NullPointerException")


if __name__ == "__main__":
    unittest.main()

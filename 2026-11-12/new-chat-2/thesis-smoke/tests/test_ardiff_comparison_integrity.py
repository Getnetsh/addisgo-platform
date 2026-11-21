"""Regression cases for comparison verdicts and their use in clustering."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import run_pipeline
from config import WORKSPACE_DIR
from pipeline.ardiff_runner import cleanup_ardiff_workspace, run_ardiff
from pipeline.cluster_builder import build_clusters


def verdict(value):
    return {"equivalent": value, "error": "unsupported" if value is None else None,
            "raw_output": f"test verdict {value}", "counterexample": None}


class ComparisonIntegrityTests(unittest.TestCase):
    def test_fast_path_preserves_string_literal_whitespace(self):
        first = 'class Solution {\n public int snippet() { return "a b".length(); }\n}'
        second = first.replace("a b", "a  b")
        task_id = "comparison_integrity_literal"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff(first, second, task_id, 0, target_method="snippet")
        self.assertIs(result["equivalent"], False, result["raw_output"] or result["error"])

    def test_fast_path_ignores_java_layout(self):
        first = "class Solution {\n public int snippet(int x) { return x + 1; }\n}"
        second = first.replace("x + 1", "x+1")
        task_id = "comparison_integrity_layout"
        self.addCleanup(cleanup_ardiff_workspace, task_id)
        result = run_ardiff(first, second, task_id, 0, target_method="snippet")
        self.assertIs(result["equivalent"], True, result["raw_output"])
        self.assertIn("syntactically identical", result["raw_output"])

    def test_unknown_does_not_invalidate_transitive_equivalence(self):
        with patch("pipeline.cluster_builder.run_ardiff",
                   side_effect=[verdict(True), verdict(None), verdict(True)]):
            result = build_clusters(["a", "b", "c"], "comparison_integrity_transitivity")
        self.assertEqual([cluster["indices"] for cluster in result["clusters"]], [[0, 1, 2]])
        self.assertEqual(result["conflicts"], [])

    def test_conflict_keeps_evidence_and_blocks_repair(self):
        Path(WORKSPACE_DIR).mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
            with patch.object(run_pipeline, "RESULTS_DIR", directory), \
                    patch.object(run_pipeline, "LOGS_DIR", str(Path(directory) / "logs")), \
                    patch.object(run_pipeline, "generate_programs", return_value=["a", "b", "c"]), \
                    patch("pipeline.cluster_builder.run_ardiff",
                          side_effect=[verdict(True), verdict(False), verdict(True)]), \
                    patch.object(run_pipeline, "run_feedback_loop") as repair:
                summary, records = run_pipeline.run_pipeline(task_ids=["Java/1"], n_programs=3)
            repair.assert_not_called()
            self.assertEqual(summary["tasks_failed"], 1)
            self.assertEqual(records[0]["comparison_conflicts"], [{"i": 0, "j": 2}])
            self.assertEqual(len(records[0]["cluster_pairs"]), 3)
            self.assertEqual(len(list(Path(directory).rglob("pair_*.txt"))), 3)


    def test_successful_repair_preserves_initial_pair_output(self):
        repair_results = [
            {"cluster_id": 0, "size": 1, "passed": True, "iterations": 0, "final_program": "a"},
            {"cluster_id": 1, "size": 1, "passed": True, "iterations": 1, "final_program": "a",
             "final_raw_output": "repaired comparison"},
        ]
        Path(WORKSPACE_DIR).mkdir(parents=True, exist_ok=True)
        reference_report = {"validation": {"passed": True}, "repairs": {"attempted": 1}}
        for options in ({}, {"score_benchmark_reference": True}):
            enabled = bool(options)
            with self.subTest(reference_scoring=enabled):
                with tempfile.TemporaryDirectory(dir=WORKSPACE_DIR) as directory:
                    with patch.object(run_pipeline, "RESULTS_DIR", directory), \
                            patch.object(run_pipeline, "LOGS_DIR", str(Path(directory) / "logs")), \
                            patch.object(run_pipeline, "generate_programs", return_value=["a", "b"]), \
                            patch("pipeline.cluster_builder.run_ardiff", return_value=verdict(False)), \
                            patch.object(run_pipeline, "run_feedback_loop", return_value=repair_results), \
                            patch.object(run_pipeline, "evaluate_reference", return_value=reference_report) as score:
                        summary, records = run_pipeline.run_pipeline(
                            task_ids=["Java/1"], n_programs=2, **options,
                        )
                    self.assertEqual(summary["tasks_completed"], 1)
                    original, = Path(directory).rglob("pair_0_1_NON-EQUIVALENT.txt")
                    repaired, = Path(directory).rglob("pair_0_1_EQUIVALENT_fixed_iter1.txt")
                    self.assertIn("test verdict False", original.read_text(encoding="utf-8"))
                    self.assertIn("repaired comparison", repaired.read_text(encoding="utf-8"))
                    self.assertIs(summary["benchmark_reference_scoring"], enabled)
                    if enabled:
                        score.assert_called_once()
                        self.assertEqual(summary["reference_repairs"]["attempted"], 1)
                        self.assertEqual(records[0]["reference_evaluation"], reference_report)
                    else:
                        score.assert_not_called()
                        self.assertNotIn("reference_repairs", summary)
                        self.assertNotIn("reference_evaluation", records[0])


if __name__ == "__main__":
    unittest.main()

"""Reference scoring tests covering agreement with a shared wrong answer."""

import unittest
from unittest.mock import patch

from pipeline.reference_evaluation import evaluate_reference
from pipeline.task_loader import load_single_task


class ReferenceEvaluationTests(unittest.TestCase):
    def test_benchmark_reference_distinguishes_agreement_from_correction(self):
        task = load_single_task("Java/1")
        reference = task["declaration"] + "\n" + task["canonical_solution"]
        wrong = reference.replace("sum + arr[i]", "sum - arr[i]")
        self.assertNotEqual(wrong, reference)
        clusters = [{"programs": [wrong]}, {"programs": [wrong]}, {"programs": [wrong]}]
        results = [
            {"cluster_id": 0, "iterations": 0, "passed": True, "final_program": wrong},
            {"cluster_id": 1, "iterations": 1, "passed": True, "final_program": wrong},
            {"cluster_id": 2, "iterations": 1, "passed": False, "final_program": reference},
        ]

        report = evaluate_reference(task, clusters, results)
        self.assertIs(report["validation"]["passed"], True, report["validation"])
        self.assertEqual(results[0]["reference_evaluation"]["final"]["verdict"], "NON_EQUIVALENT")
        self.assertEqual(results[1]["reference_evaluation"]["final"]["verdict"], "NON_EQUIVALENT")
        self.assertEqual(results[2]["reference_evaluation"]["initial"]["verdict"], "NON_EQUIVALENT")
        self.assertEqual(results[2]["reference_evaluation"]["final"]["verdict"], "EQUIVALENT")
        self.assertEqual(report["repairs"], {
            "attempted": 2, "equivalent": 1, "non_equivalent": 1, "unknown": 0,
            "majority_agreement_reference_mismatch": 1, "corrected_against_reference": 1,
        })

    def test_reference_failing_benchmark_tests_abstains(self):
        task = load_single_task("Java/1")
        clusters = [{"programs": ["first"]}]
        results = [{"cluster_id": 0, "iterations": 1, "passed": True, "final_program": "second"}]
        with patch("pipeline.reference_evaluation.run_tests",
                   return_value={"passed": False, "error": "AssertionError"}), \
                patch("pipeline.reference_evaluation.run_ardiff") as verifier:
            report = evaluate_reference(task, clusters, results)
        verifier.assert_not_called()
        self.assertEqual(report["repairs"]["unknown"], 1)
        self.assertEqual(report["repairs"]["equivalent"], 0)
        self.assertEqual(results[0]["reference_evaluation"]["final"]["verdict"], "UNKNOWN")

    def test_precondition_reaches_reference_comparison_and_reuses_unchanged_program(self):
        task = load_single_task("Java/1")
        clusters = [{"programs": ["same"]}]
        results = [{"cluster_id": 0, "iterations": 1, "passed": True, "final_program": "same"}]
        with patch("pipeline.reference_evaluation.run_tests",
                   return_value={"passed": True, "error": None}), \
                patch("pipeline.reference_evaluation.run_ardiff",
                      return_value={"equivalent": True, "error": None}) as verifier:
            report = evaluate_reference(task, clusters, results, precondition="p0 != null")
        verifier.assert_called_once()
        self.assertEqual(verifier.call_args.kwargs["precondition"], "p0 != null")
        self.assertEqual(verifier.call_args.args[1], "same")
        self.assertEqual(report["repairs"]["equivalent"], 1)
        self.assertEqual(report["repairs"]["corrected_against_reference"], 0)


if __name__ == "__main__":
    unittest.main()

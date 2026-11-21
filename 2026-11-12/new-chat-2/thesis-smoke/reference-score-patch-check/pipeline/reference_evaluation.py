"""Score candidate behavior against the benchmark's checked Java reference."""

from pipeline.ardiff_runner import cleanup_ardiff_workspace, run_ardiff
from pipeline.spec_tester import run_tests
from pipeline.task_loader import get_target_method_name, get_task_id, get_task_solution, get_task_test

_VERDICTS = {True: "EQUIVALENT", False: "NON_EQUIVALENT", None: "UNKNOWN"}


def evaluate_reference(task: dict, clusters: list, final_results: list,
                       precondition: str | None = None) -> dict:
    """Compare initial and final representatives under the clustering precondition."""
    task_id = get_task_id(task) + "_reference"
    declaration, solution, tests = task.get("declaration"), get_task_solution(task), get_task_test(task)
    reference = (declaration + "\n" + solution) if declaration and solution else None
    if not reference or not tests:
        validation = {"passed": None, "error": "Benchmark reference or JVM tests unavailable"}
    else:
        try:
            validation = run_tests(reference, tests, task_id)
        except OSError as error:
            validation = {"passed": None, "error": f"Reference JVM check could not run: {error}"}

    scores = {}
    target_method = get_target_method_name(task)

    def compare(candidate: str) -> dict:
        if candidate not in scores:
            if validation["passed"] is True:
                try:
                    result = run_ardiff(reference, candidate, task_id, len(scores) + 1,
                                        target_method=target_method, precondition=precondition)
                except OSError as error:
                    result = {"equivalent": None, "error": f"Reference comparison could not run: {error}"}
            else:
                result = {"equivalent": None, "error": validation["error"]}
            scores[candidate] = {**result, "verdict": _VERDICTS[result["equivalent"]]}
        return scores[candidate]

    counts = {"attempted": 0, "equivalent": 0, "non_equivalent": 0, "unknown": 0,
              "majority_agreement_reference_mismatch": 0, "corrected_against_reference": 0}
    try:
        for final in final_results:
            initial = compare(clusters[final["cluster_id"]]["programs"][0])
            outcome = compare(final["final_program"])
            final["reference_evaluation"] = {"initial": initial, "final": outcome}
            if final["iterations"] > 0:
                counts["attempted"] += 1
                counts[outcome["verdict"].lower()] += 1
                if final["passed"] and outcome["equivalent"] is False:
                    counts["majority_agreement_reference_mismatch"] += 1
                if initial["equivalent"] is False and outcome["equivalent"] is True:
                    counts["corrected_against_reference"] += 1
    finally:
        cleanup_ardiff_workspace(task_id)

    return {"validation": validation, "repairs": counts}

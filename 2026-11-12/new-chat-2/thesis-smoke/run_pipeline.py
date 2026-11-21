import os
import sys
import json
import time
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pipeline.task_loader import (load_ardiff_compatible_tasks, get_task_prompt, get_target_method_name,
                                  get_task_id, infer_preconditions, precondition_java)
from pipeline.llm_generator import generate_programs
from pipeline.cluster_builder import build_clusters
from pipeline.feedback_loop import run_feedback_loop
from pipeline.reference_evaluation import evaluate_reference
from pipeline.ardiff_runner import cleanup_ardiff_workspace
from config import LLM_N_PROGRAMS, LLM_TEMPERATURE, MAX_ITERATIONS, LLM_MODEL, BASE_DIR, RESULTS_DIR, LOGS_DIR, TASK_LIMIT


def save_json(data: dict, path: str):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def write_ardiff_file(path: str, task_id: str, header: str,
                      raw: str, counterexample: str = None):
    """Write one ARDiff output text file."""
    with open(path, "w", encoding="utf-8") as f:
        f.write(f"Task:    {task_id}\n")
        f.write(header + "\n")
        if counterexample and counterexample != "Counterexample not parsed — check raw_output":
            f.write(f"Counterexample: {counterexample}\n")
        f.write("=" * 60 + "\n\n")
        f.write(raw)


def print_banner(n_programs: int, temperature: float, task_limit: int):
    print()
    print("=" * 65)
    print("  LLM Equivalence Checking Pipeline")
    print("  Thesis: Evaluating LLM Programming via Equivalence Checking")
    print("=" * 65)
    print(f"  Model:         {LLM_MODEL}")
    print(f"  Programs/task: {n_programs}")
    print(f"  Temperature:   {temperature}")
    print(f"  Max fix iter:  {MAX_ITERATIONS}")
    print(f"  Task limit:    {task_limit if task_limit is not None else 'ALL'}")
    print("=" * 65)
    print()


def run_pipeline(task_ids: list = None, n_programs: int = LLM_N_PROGRAMS,
                 temperature: float = LLM_TEMPERATURE, task_limit: int = TASK_LIMIT,
                 *, score_benchmark_reference: bool = False):
    print_banner(n_programs, temperature, task_limit)

    tasks = load_ardiff_compatible_tasks()

    if task_ids:
        tasks = [t for t in tasks if get_task_id(t) in task_ids]
        print(f"  Running subset: {len(tasks)} task(s)\n")

    if task_limit is not None and task_ids is None:
        tasks = tasks[:task_limit]
        print(f"  Task limit applied: running first {task_limit} task(s)\n")

    timestamp    = datetime.now().strftime("%Y%m%d_%H%M%S")
    results_path = os.path.join(RESULTS_DIR, f"pipeline_results_{timestamp}.json")
    log_path     = os.path.join(LOGS_DIR, f"pipeline_log_{timestamp}.txt")
    os.makedirs(RESULTS_DIR, exist_ok=True)
    os.makedirs(LOGS_DIR, exist_ok=True)

    all_results = []
    summary = {
        "timestamp":                  timestamp,
        "model":                      LLM_MODEL,
        "n_programs":                 n_programs,
        "max_iterations":             MAX_ITERATIONS,
        "task_limit":                 task_limit,
        "total_tasks":                len(tasks),
        "tasks_completed":            0,
        "tasks_failed":               0,
        "total_clusters":             0,
        "clusters_passed":            0,
        "clusters_fixed_by_feedback": 0,
        "benchmark_reference_scoring": score_benchmark_reference,
        "total_ardiff_pairs":         0,
        "ardiff_equivalent":          0,
        # Subset of ardiff_equivalent decided because the two programs are
        # syntactically identical (no symbolic execution needed).
        "ardiff_equivalent_identical": 0,
        "ardiff_nonequivalent":       0,
        "ardiff_unclear":             0,
    }

    if score_benchmark_reference:
        summary["reference_repairs"] = {
            "attempted": 0, "equivalent": 0, "non_equivalent": 0, "unknown": 0,
            "majority_agreement_reference_mismatch": 0, "corrected_against_reference": 0,
        }

    completed_ids = set()
    if os.path.exists(results_path):
        try:
            with open(results_path) as f:
                prev = json.load(f)
            completed_ids = {t["task_id"] for t in prev.get("tasks", [])
                             if t.get("status") == "done"}
            all_results = prev.get("tasks", [])
            if completed_ids:
                print(f"  Resuming — skipping {len(completed_ids)} already completed task(s)")
        except Exception:
            pass

    for task_num, task in enumerate(tasks, 1):
        task_id = get_task_id(task)
        if task_id in completed_ids:
            print(f"[{task_num}/{len(tasks)}] {task_id} — skipped (already done)")
            continue

        print(f"[{task_num}/{len(tasks)}] {task_id}")
        print("-" * 50)

        task_start  = time.time()
        task_record = {
            "task_id":          task_id,
            "status":           "pending",
            "n_programs":       n_programs,
            "clusters":         [],
            "final_results":    [],
            "error":            None,
            "duration_seconds": 0,
        }

        try:
            # ── Step 1: Generate programs ──────────────────────────
            programs = generate_programs(get_task_prompt(task), n=n_programs,
                                         temperature=temperature)

            # ── Step 2: Cluster by equivalence ─────────────────────
            print(f"  🔬 Clustering...")
            precondition = precondition_java(infer_preconditions(task))
            if precondition:
                print(f"  📐 Precondition (from the task's examples): {precondition}")
            cluster_result = build_clusters(programs, task_id, target_method=get_target_method_name(task),
                                            precondition=precondition)

            for pair in cluster_result["pairs"]:
                summary["total_ardiff_pairs"] += 1
                if pair["equivalent"] is True:
                    summary["ardiff_equivalent"] += 1
                    if "syntactically identical" in (pair.get("raw_output") or ""):
                        summary["ardiff_equivalent_identical"] += 1
                elif pair["equivalent"] is False:
                    summary["ardiff_nonequivalent"] += 1
                else:
                    summary["ardiff_unclear"] += 1

            print(f"  📊 {cluster_result['n_clusters']} cluster(s) found "
                  f"({cluster_result['n_errors']} unclear pairs)")

            # ── Step 3: Save ALL clustering ARDiff outputs ──────────
            # One file per pair — named by verdict
            #
            # Nested under the run's timestamp (same one used for
            # pipeline_results_<timestamp>.json) so that re-running the same
            # task later never overwrites or mixes with an earlier run's
            # files — pair indices are only meaningful within a single run's
            # set of generated programs, and reusing "pair_0_1_..." across
            # runs with different generated programs silently corrupted
            # earlier output directories.
            safe_task  = task_id.replace("/", "_")
            ardiff_dir = os.path.join(RESULTS_DIR, "ardiff_outputs", safe_task, timestamp)
            os.makedirs(ardiff_dir, exist_ok=True)

            for pair in cluster_result["pairs"]:
                verdict = ("EQUIVALENT"      if pair["equivalent"] is True
                           else "NON-EQUIVALENT" if pair["equivalent"] is False
                           else "UNCLEAR")
                raw = pair.get("raw_output", "")
                ce  = pair.get("counterexample", "")

                fname = f"pair_{pair['i']}_{pair['j']}_{verdict}.txt"
                write_ardiff_file(
                    path=os.path.join(ardiff_dir, fname),
                    task_id=task_id,
                    header=(f"Pair:    program_{pair['i']} vs program_{pair['j']}\n"
                            f"Verdict: {verdict}"),
                    raw=raw,
                    counterexample=ce,
                )

            # ── Step 4: Feedback loop ───────────────────────────────
            conflicts = cluster_result["conflicts"]
            if conflicts:
                task_record["comparison_conflicts"] = conflicts
                task_record["cluster_pairs"] = cluster_result["pairs"]
                raise ValueError(f"Contradictory ARDiff verdicts. Conflicting pairs: {len(conflicts)}. Repair skipped.")

            print(f"  🔁 Running feedback loop...")
            final_results = run_feedback_loop(cluster_result["clusters"], task,
                                              max_iterations=MAX_ITERATIONS,
                                              pairs=cluster_result["pairs"])

            if score_benchmark_reference:
                print("  Scoring against the benchmark reference...")
                reference_evaluation = evaluate_reference(
                    task, cluster_result["clusters"], final_results, precondition,
                )
                task_record["reference_evaluation"] = reference_evaluation
                for key, count in reference_evaluation["repairs"].items():
                    summary["reference_repairs"][key] += count

            # ── Step 5: Update ARDiff output files after feedback ───
            # Preserve the original comparisons and write successful repair verdicts separately.
            # The majority cluster's representative is NOT always program index 0 —
            # clusters are ordered by size (descending), not by original program index,
            # so we must look up the true majority index rather than assume 0.
            majority_idx = cluster_result["clusters"][0]["indices"][0]

            for r in final_results:
                if r["cluster_id"] == 0:
                    continue  # skip majority cluster

                raw    = r.get("final_raw_output", "")

                # The cluster representative is program at index cluster["indices"][0]
                prog_idx = cluster_result["clusters"][r["cluster_id"]]["indices"][0]

                # Original pair files are always named with the smaller index first
                # (cluster_builder loops i < j), so sort before building the filename.
                pair_lo, pair_hi = sorted((majority_idx, prog_idx))

                if r["passed"]:
                    new_fname = f"pair_{pair_lo}_{pair_hi}_EQUIVALENT_fixed_iter{r['iterations']}.txt"
                    write_ardiff_file(
                        path=os.path.join(ardiff_dir, new_fname),
                        task_id=task_id,
                        header=(f"Pair:    program_{majority_idx} vs program_{prog_idx}\n"
                                f"Verdict: EQUIVALENT (fixed after {r['iterations']} iteration(s))\n"
                                f"CE-guided: {r.get('counterexample_used', False)}"),
                        raw=raw,
                        counterexample=None,
                    )
                # else: still NON-EQUIVALENT or UNCLEAR — keep original file unchanged

            # ── Step 6: Collect stats ───────────────────────────────
            passed = sum(1 for r in final_results if r["passed"])
            fixed  = sum(1 for r in final_results if r["passed"] and r["iterations"] > 0)

            summary["total_clusters"]             += len(final_results)
            summary["clusters_passed"]            += passed
            summary["clusters_fixed_by_feedback"] += fixed
            summary["tasks_completed"]            += 1

            task_record.update({
                "status":           "done",
                "clusters":         cluster_result["clusters"],
                "cluster_pairs":    cluster_result["pairs"],
                "final_results":    final_results,
                "n_clusters":       cluster_result["n_clusters"],
                "n_ardiff_errors":  cluster_result["n_errors"],
                "clusters_passed":  passed,
                "clusters_fixed":   fixed,
                "precondition":     precondition or None,
                "duration_seconds": round(time.time() - task_start, 2),
            })

            # ── Step 7: Save programs to disk ───────────────────────
            # Same run-timestamp nesting as ardiff_dir above, for the same
            # reason — program_1.java etc. are positional, not content-addressed.
            programs_dir = os.path.join(RESULTS_DIR, "programs", safe_task, timestamp)

            raw_dir = os.path.join(programs_dir, "raw_generated")
            os.makedirs(raw_dir, exist_ok=True)
            for idx, prog in enumerate(programs):
                with open(os.path.join(raw_dir, f"program_{idx + 1}.java"),
                          "w", encoding="utf-8") as f:
                    f.write(prog)

            final_dir = os.path.join(programs_dir, "final_clusters")
            os.makedirs(final_dir, exist_ok=True)
            for r in final_results:
                fstatus   = "PASS" if r["passed"] else "FAIL"
                fixed_tag = "_fixed" if r["iterations"] > 0 and r["passed"] else ""
                ce_tag    = "_CE"    if r.get("counterexample_used") else ""
                fname     = (f"cluster_{r['cluster_id']}_size{r['size']}"
                             f"_{fstatus}{fixed_tag}{ce_tag}.java")
                with open(os.path.join(final_dir, fname), "w", encoding="utf-8") as f:
                    f.write(r["final_program"])

            print(f"  💾 Saved {len(programs)} raw + {len(final_results)} final programs"
                  f" → results/programs/{safe_task}/{timestamp}/")
            print(f"  ✅ Done — {passed}/{len(final_results)} clusters pass "
                  f"({fixed} fixed by feedback loop)\n")

        except Exception as e:
            summary["tasks_failed"] += 1
            task_record.update({
                "status":           "error",
                "error":            str(e),
                "duration_seconds": round(time.time() - task_start, 2),
            })
            print(f"  💥 Task failed: {e}\n")
            cleanup_ardiff_workspace(task_id)

        all_results.append(task_record)
        save_json({"summary": summary, "tasks": all_results}, results_path)

    # ── Final summary ───────────────────────────────────────────────
    print()
    print("=" * 65)
    print("  PIPELINE COMPLETE")
    print("=" * 65)
    print(f"  Tasks completed:          {summary['tasks_completed']}/{summary['total_tasks']}")
    print(f"  Tasks failed:             {summary['tasks_failed']}")
    print(f"  Total clusters:           {summary['total_clusters']}")
    print(f"  Clusters agreeing with largest cluster: {summary['clusters_passed']}")
    print(f"  Fixed by feedback loop:   {summary['clusters_fixed_by_feedback']}")
    if score_benchmark_reference:
        scored = summary["reference_repairs"]
        print(f"  Reference-scored repairs: {scored['attempted']} attempted, "
              f"{scored['equivalent']} equivalent, {scored['non_equivalent']} non-equivalent, "
              f"{scored['unknown']} unknown")
        print(f"  Majority agreement with reference mismatch: {scored['majority_agreement_reference_mismatch']}")
        print(f"  Corrections confirmed against reference: {scored['corrected_against_reference']}")
    print(f"  ARDiff pairs — equiv:     {summary['ardiff_equivalent']}")
    print(f"  ARDiff pairs — non-equiv: {summary['ardiff_nonequivalent']}")
    print(f"  ARDiff pairs — unclear:   {summary['ardiff_unclear']}")
    print(f"\n  Results saved to: {results_path}")
    print("=" * 65)

    save_json({"summary": summary, "tasks": all_results}, results_path)
    return summary, all_results


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="LLM Equivalence Checking Pipeline")
    parser.add_argument("--tasks", nargs="+",
                        help="Specific task IDs to run (e.g. Java/1 Java/2)")
    parser.add_argument("--n",     type=int,   default=LLM_N_PROGRAMS,
                        help="Programs to generate per task")
    parser.add_argument("--limit", type=int,   default=None,
                        help="Override TASK_LIMIT from config")
    parser.add_argument("--temp",  type=float, default=None,
                        help="LLM temperature (default: from config)")
    parser.add_argument("--score-benchmark-reference", action="store_true",
                        help="Optionally score initial and repaired candidates against the benchmark")
    args = parser.parse_args()

    # NOTE: both overrides below used to monkey-patch config.LLM_TEMPERATURE /
    # config.TASK_LIMIT (and llm_generator.LLM_TEMPERATURE) after the fact.
    # That never worked: `from config import X` copies the value into this
    # module's own namespace at import time, so reassigning config.X later
    # does not change the already-imported name X used inside run_pipeline().
    # Threading the override through as an explicit argument is the only way
    # it actually reaches run_pipeline()'s behavior.
    run_temperature = args.temp if args.temp is not None else LLM_TEMPERATURE
    if args.temp is not None:
        print(f"  Temperature overridden: {args.temp}")

    run_task_limit = args.limit if args.limit is not None else TASK_LIMIT
    if args.limit is not None:
        print(f"  Task limit overridden: {args.limit}")

    summary, _ = run_pipeline(task_ids=args.tasks, n_programs=args.n,
                              temperature=run_temperature, task_limit=run_task_limit,
                              score_benchmark_reference=args.score_benchmark_reference)
    sys.exit(1 if summary["tasks_failed"] else 0)

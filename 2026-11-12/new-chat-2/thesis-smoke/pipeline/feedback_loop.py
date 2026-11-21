import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import MAX_ITERATIONS, LLM_PROVIDER, LLM_MODEL, REPAIR_TEMPERATURES


def repair_temperature(iteration: int) -> float:
    """Temperature of repair attempt `iteration` (1-based); the last value repeats."""
    return REPAIR_TEMPERATURES[min(iteration, len(REPAIR_TEMPERATURES)) - 1]


def fix_program(task_prompt: str, program_code: str,
                counterexample: str = None, temperature: float = 0.3) -> str:
    """
    Ask the LLM to repair its own program. The reference implementation is
    deliberately NOT shown (the LLM would copy it); the repair is guided only
    by ARDiff's counterexample, and ARDiff then checks the result against the
    reference.
    """
    if counterexample:
        evidence = (
            "The formal equivalence checker ARDiff proved that your program is NOT equivalent "
            "to the reference implementation, and found this counterexample:\n"
            "  " + counterexample + "\n"
            "Work out why your program behaves differently on this input, fix that bug, and "
            "make sure the fix is correct for all other inputs as well."
        )
    else:
        evidence = (
            "The formal equivalence checker ARDiff could not prove your program equivalent to "
            "the reference implementation. Review it carefully against the task, especially "
            "edge cases (empty or short arrays, zero, negative numbers, boundaries), and fix "
            "any bug. If you are sure it is correct, return it unchanged."
        )

    prompt = (
        "You are an expert Java programmer.\n\n"
        "Task:\n" + task_prompt + "\n\n"
        "Your program:\n" + program_code + "\n\n"
        + evidence + "\n\n"
        "Return ONLY the corrected Java class named Solution, "
        "no explanation, no markdown, no code blocks."
    )

    if LLM_PROVIDER == "groq":
        # Same key rotation / retry handling as generation: a rate limit here
        # used to abort the whole task.
        from pipeline.llm_generator import groq_chat
        return groq_chat([
            {"role": "system",
             "content": "You are an expert Java programmer. Return ONLY valid Java code."},
            {"role": "user", "content": prompt}
        ], temperature=temperature)

    elif LLM_PROVIDER == "openai":
        from openai import OpenAI
        from config import OPENAI_API_KEY
        client = OpenAI(api_key=OPENAI_API_KEY)
        response = client.chat.completions.create(
            model=LLM_MODEL, temperature=temperature,
            messages=[
                {"role": "system",
                 "content": "You are an expert Java programmer. Return ONLY valid Java code."},
                {"role": "user", "content": prompt}
            ]
        )
        return response.choices[0].message.content.strip()

    elif LLM_PROVIDER == "anthropic":
        import anthropic
        from config import ANTHROPIC_API_KEY
        client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
        response = client.messages.create(
            model=LLM_MODEL, max_tokens=1024, temperature=temperature,
            system="You are an expert Java programmer. Return ONLY valid Java code.",
            messages=[{"role": "user", "content": prompt}]
        )
        return response.content[0].text.strip()

    elif LLM_PROVIDER == "gemini":
        import google.generativeai as genai
        from config import GEMINI_API_KEY
        genai.configure(api_key=GEMINI_API_KEY)
        model = genai.GenerativeModel(
            model_name=LLM_MODEL,
            system_instruction="You are an expert Java programmer. Return ONLY valid Java code.",
        )
        response = model.generate_content(
            prompt,
            generation_config=genai.GenerationConfig(temperature=temperature)
        )
        return response.text.strip()

    raise ValueError("Unknown provider: " + LLM_PROVIDER)


def _phrase_counterexample(ce_input: str, first_behaviour: str, first_is_candidate: bool) -> str:
    """
    first_behaviour is how ARDiff's FIRST program behaves on the input (None
    when ARDiff proved the difference without a concrete value). With the
    reference first it is the expected behaviour.
    """
    if not first_behaviour:
        return f"Input: {ce_input}. Your program gives a wrong result on this input."
    if first_is_candidate:
        return (f"Input: {ce_input}. On this input your program {first_behaviour}, "
                f"which is wrong (the reference implementation behaves differently).")
    return (f"Input: {ce_input}. Expected (reference implementation): {first_behaviour}. "
            f"Your program behaves differently on this input.")


def _clustering_counterexample(cluster: dict, majority: dict, pairs: list):
    """
    Best NOT EQUIVALENT clustering pair between this cluster and the majority
    (cluster members are pairwise equivalent, so any member pair carries
    over). Pairs with the reference first are preferred: their counterexample
    states the expected behaviour. Returns (pair, reference_first) or (None, False).
    """
    mine, ref = set(cluster["indices"]), set(majority["indices"])
    candidates = [p for p in (pairs or [])
                  if p.get("equivalent") is False and p.get("counterexample_input")
                  and ((p["i"] in mine and p["j"] in ref) or (p["j"] in mine and p["i"] in ref))]
    if not candidates:
        return None, False
    reps = {cluster["indices"][0], majority["indices"][0]}
    candidates.sort(key=lambda p: (not (p["i"] in ref and p.get("counterexample_first_behaviour")),
                                   {p["i"], p["j"]} != reps))
    p = candidates[0]
    return p, p["i"] in ref


def _same_code(a: str, b: str) -> bool:
    norm = lambda code: re.sub(r"\s+", " ", code or "").strip()
    return norm(a) == norm(b)


def run_feedback_loop(
    clusters: list,
    task: dict,
    max_iterations: int = MAX_ITERATIONS,
    pairs: list = None,
) -> list:
    """
    Counterexample-guided feedback loop.

    For every minority cluster, keep asking the LLM to fix the program
    and re-checking with ARDiff until EQUIVALENT or max_iterations reached.

    Returns list of cluster results, each containing:
      - passed, iterations, final_program
      - final_ardiff_status: EQUIVALENT / NON-EQUIVALENT / UNCLEAR
      - final_raw_output: full ARDiff text output from last iteration
      - final_counterexample: counterexample from last NON-EQUIVALENT result
      - counterexample_used: whether CE guided any fix attempt
    """
    from pipeline.task_loader import (get_task_prompt, get_target_method_name, get_task_id,
                                      infer_preconditions, precondition_java)
    from pipeline.ardiff_runner import run_ardiff

    task_prompt   = get_task_prompt(task)
    task_id       = get_task_id(task)
    target_method = get_target_method_name(task)
    precondition  = precondition_java(infer_preconditions(task))
    results       = []

    # ── Case 1: Only 1 cluster ─────────────────────────────────────
    if len(clusters) == 1:
        print(f"\n  📦 Cluster 0 (size {clusters[0]['size']})")
        print(f"    ✅ All programs equivalent — no fix needed")
        results.append({
            "cluster_id":           0,
            "size":                 clusters[0]["size"],
            "indices":              clusters[0]["indices"],
            "passed":               True,
            "iterations":           0,
            "final_program":        clusters[0]["programs"][0],
            "final_ardiff_status":  "EQUIVALENT",
            "final_raw_output":     "",
            "final_counterexample": None,
            "counterexample_used":  False,
            "error":                None,
        })
        return results

    # ── Case 2: Multiple clusters ───────────────────────────────────
    majority_cluster = clusters[0]
    majority_program = majority_cluster["programs"][0]

    print(f"\n  📦 Cluster 0 (size {majority_cluster['size']}) — MAJORITY ✅")
    results.append({
        "cluster_id":           0,
        "size":                 majority_cluster["size"],
        "indices":              majority_cluster["indices"],
        "passed":               True,
        "iterations":           0,
        "final_program":        majority_program,
        "final_ardiff_status":  "EQUIVALENT",
        "final_raw_output":     "",
        "final_counterexample": None,
        "counterexample_used":  False,
        "error":                None,
    })

    # ── Fix each minority cluster ───────────────────────────────────
    for cluster in clusters[1:]:
        cluster_id = cluster["id"]
        program    = cluster["programs"][0]
        size       = cluster["size"]

        print(f"\n  📦 Cluster {cluster_id} (size {size}) — NON-EQUIVALENT / UNCLEAR ❌")
        print(f"    🔁 Feedback loop — running all {max_iterations} iteration(s)...")

        current_program        = program
        fixed                  = False
        iteration              = 0
        final_ardiff_status    = "UNCLEAR"
        final_raw_output       = ""      # raw output from last ARDiff call
        final_counterexample   = None    # counterexample from last NON-EQUIVALENT
        # Counterexample for iteration 1, from clustering (cluster vs. majority).
        initial_counterexample = None
        ce_pair, reference_first = _clustering_counterexample(cluster, majority_cluster, pairs)
        if ce_pair is not None and not reference_first:
            # ARDiff's model describes its first program, here the candidate. One
            # check with the reference first gives the expected behaviour instead.
            pre = run_ardiff(majority_program, program, task_id,
                             pair_index=1000 + cluster_id * 10,
                             target_method=target_method, precondition=precondition)
            if pre["equivalent"] is False and pre.get("counterexample_input"):
                initial_counterexample = _phrase_counterexample(
                    pre["counterexample_input"], pre["counterexample_first_behaviour"],
                    first_is_candidate=False)
        if initial_counterexample is None and ce_pair is not None:
            initial_counterexample = _phrase_counterexample(
                ce_pair["counterexample_input"], ce_pair["counterexample_first_behaviour"],
                first_is_candidate=not reference_first)
        current_counterexample = initial_counterexample  # passed to LLM in next iteration
        counterexample_used    = False
        counterexamples_given  = []      # exact counterexample text given per iteration
        llm_failed             = False
        temperatures_used      = []      # LLM temperature per repair attempt

        for iteration in range(1, max_iterations + 1):

            temperature = repair_temperature(iteration)
            temperatures_used.append(temperature)
            counterexamples_given.append(current_counterexample)
            if current_counterexample:
                counterexample_used = True
                print(f"    🔄 Iteration {iteration}/{max_iterations} (temp={temperature}) "
                      f"— fixing with counterexample guidance...")
                print(f"    📌 Counterexample: {current_counterexample[:120]}")
            else:
                print(f"    🔄 Iteration {iteration}/{max_iterations} (temp={temperature}) "
                      f"— asking LLM to fix...")

            try:
                fixed_program = fix_program(
                    task_prompt,
                    current_program,
                    current_counterexample,
                    temperature=temperature,
                )
            except Exception as e:
                print(f"    💥 LLM error: {e}")
                llm_failed = True
                break

            print(f"    🔬 Re-checking with ARDiff...")
            # Reference first, so a counterexample states the expected behaviour.
            ardiff_result = run_ardiff(
                majority_program, fixed_program,
                task_id,
                pair_index=1000 + cluster_id * 10 + iteration,
                target_method=target_method,
                precondition=precondition,
            )

            current_program  = fixed_program
            final_raw_output = ardiff_result.get("raw_output", "")  # always update

            if ardiff_result["equivalent"] is True:
                print(f"    ✅ EQUIVALENT after {iteration} iteration(s)")
                fixed                  = True
                final_ardiff_status    = "EQUIVALENT"
                final_counterexample   = None
                current_counterexample = None
                break

            elif ardiff_result["equivalent"] is False:
                ce = None
                if ardiff_result.get("counterexample_input"):
                    ce = _phrase_counterexample(ardiff_result["counterexample_input"],
                                                ardiff_result["counterexample_first_behaviour"],
                                                first_is_candidate=False)
                final_counterexample = ce  # save for output file

                if ce:
                    print(f"    ❌ NON-EQUIVALENT after iteration {iteration} "
                          f"— counterexample captured for next fix...")
                    current_counterexample = ce
                else:
                    print(f"    ❌ NON-EQUIVALENT after iteration {iteration} — continuing...")
                    current_counterexample = None

                final_ardiff_status = "NON-EQUIVALENT"

            else:
                print(f"    ⚠️  UNCLEAR after iteration {iteration} — continuing...")
                current_counterexample = None
                final_counterexample   = None
                final_ardiff_status    = "UNCLEAR"

        # FIXED: ARDiff proved the repair equivalent to the reference.
        # TIMEOUT: the repair budget (max_iterations attempts) ran out first.
        repair_outcome = "FIXED" if fixed else ("LLM_ERROR" if llm_failed else "TIMEOUT")
        if repair_outcome == "TIMEOUT":
            print(f"    ⏱️  TIMEOUT — not equivalent after {max_iterations} repair attempt(s) "
                  f"[final ARDiff status: {final_ardiff_status}]")

        results.append({
            "cluster_id":           cluster_id,
            "size":                 size,
            "indices":              cluster["indices"],
            "passed":               fixed,
            "repair_outcome":       repair_outcome,
            "iterations":           iteration,
            "final_program":        current_program,
            "final_ardiff_status":  final_ardiff_status,
            "final_raw_output":     final_raw_output,
            "final_counterexample": final_counterexample,
            "counterexample_used":  counterexample_used,
            "initial_counterexample": initial_counterexample,
            "counterexamples_given":  counterexamples_given,
            "temperatures_used":      temperatures_used,
            # The reference is never shown to the LLM; recorded to verify that.
            "copied_reference":       _same_code(current_program, majority_program),
            "error":                None if fixed else (
                "LLM error during repair" if llm_failed else
                f"TIMEOUT: still {final_ardiff_status} after {max_iterations} repair attempts"
            ),
        })

    return results


# ──────────────────────────────────────────
#  QUICK TEST
# ──────────────────────────────────────────
if __name__ == "__main__":
    from pipeline.task_loader import load_single_task, get_task_prompt, get_task_id
    from pipeline.llm_generator import generate_programs
    from pipeline.cluster_builder import build_clusters, print_cluster_summary

    task    = load_single_task("Java/1")
    task_id = get_task_id(task)
    print("📋 Task: " + task_id)

    programs = generate_programs(get_task_prompt(task), n=5)
    cluster_result = build_clusters(programs, task_id)
    print_cluster_summary(cluster_result, task_id)

    print("🔁 Running feedback loop...\n")
    final_results = run_feedback_loop(cluster_result["clusters"], task,
                                      pairs=cluster_result["pairs"])

    print("\n" + "=" * 60)
    print("  FINAL RESULTS")
    print("=" * 60)
    for r in final_results:
        status = "✅ EQUIV" if r["passed"] else f"❌ {r['final_ardiff_status']}"
        ce     = " [CE-guided]" if r["counterexample_used"] else ""
        iters  = f"({r['iterations']} iter)" if r["iterations"] > 0 else "(majority)"
        print(f"  Cluster {r['cluster_id']} size={r['size']}: {status} {iters}{ce}")
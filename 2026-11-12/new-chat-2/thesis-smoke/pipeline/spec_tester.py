import os
import sys
import subprocess
import shutil
import tempfile

# MUST be before any local imports
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import JAVA_PATH, JAVAC_PATH, COMPILE_TIMEOUT, RUN_TIMEOUT, WORKSPACE_DIR


def build_test_source(program_code: str, test_code: str) -> str:
    """
    Combine solution + test into a single compilable Java source.
    The benchmark test expects a class called Solution with instance methods.
    """
    # strip any package declarations from the program
    import re
    code = re.sub(r'^package\s+[\w.]+;\s*\n?', '', program_code, flags=re.MULTILINE)

    # ensure Solution class is NOT static (test calls: new Solution())
    # undo any static-ification from ardiff_runner if present
    code = re.sub(r'public static (?!void main|class )(\w[\w<>\[\],\s]* \w+\s*\()',
                  r'public \1', code)

    # add imports if missing
    if "import java.util" not in code:
        code = "import java.util.*;\nimport java.lang.*;\n\n" + code

    return code + "\n\n" + test_code


def run_tests(program_code: str, test_code: str, task_id: str) -> dict:
    """
    Compile and run the test harness against the given program.

    Returns:
    {
        "passed": True/False,
        "error": None or str (compile error, runtime error, etc.)
        "compile_error": bool,
        "runtime_error": bool,
        "assertion_error": bool,
    }
    """
    safe_task = task_id.replace("/", "_")
    work_dir = os.path.join(WORKSPACE_DIR, safe_task + "_spectest_" + str(os.getpid()))
    os.makedirs(work_dir, exist_ok=True)

    try:
        source = build_test_source(program_code, test_code)
        src_path = os.path.join(work_dir, "Solution.java")
        main_path = os.path.join(work_dir, "Main.java")

        # write combined source — Solution + Main in same directory
        with open(src_path, "w", encoding="utf-8") as f:
            # write only the Solution class
            f.write(_extract_solution_class(source))

        with open(main_path, "w", encoding="utf-8") as f:
            # write only the Main class + imports
            f.write(_extract_main_class(source))

        # compile
        compile_result = subprocess.run(
            [JAVAC_PATH, src_path, main_path],
            capture_output=True, text=True, timeout=COMPILE_TIMEOUT,
            cwd=work_dir
        )

        if compile_result.returncode != 0:
            return {
                "passed": False,
                "error": "Compile error: " + compile_result.stderr.strip(),
                "compile_error": True,
                "runtime_error": False,
                "assertion_error": False,
            }

        # run
        # -ea is required: the test harnesses use `assert` statements, and the
        # JVM silently SKIPS all assertions by default (no exception, exit
        # code 0) unless assertions are explicitly enabled. Without -ea this
        # function reports every program as passing regardless of correctness.
        run_result = subprocess.run(
            [JAVA_PATH, "-ea", "-cp", work_dir, "Main"],
            capture_output=True, text=True, timeout=RUN_TIMEOUT,
            cwd=work_dir
        )

        if run_result.returncode == 0:
            return {
                "passed": True,
                "error": None,
                "compile_error": False,
                "runtime_error": False,
                "assertion_error": False,
            }
        else:
            stderr = run_result.stderr.strip()
            is_assertion = "AssertionError" in stderr
            return {
                "passed": False,
                "error": stderr[:500] if stderr else "Non-zero exit code",
                "compile_error": False,
                "runtime_error": not is_assertion,
                "assertion_error": is_assertion,
            }

    except subprocess.TimeoutExpired:
        return {
            "passed": False,
            "error": "Timeout during execution",
            "compile_error": False,
            "runtime_error": True,
            "assertion_error": False,
        }
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def test_clusters(clusters: list, task: dict) -> list:
    """
    Run spec tests on the representative program of each cluster.
    Uses the first program in each cluster as the representative.

    Returns list of cluster results:
    [
        {
            "cluster_id": 0,
            "size": 3,
            "passed": True,
            "error": None,
            ...
        },
        ...
    ]
    """
    from pipeline.task_loader import get_task_test, get_task_id
    test_code = get_task_test(task)
    task_id = get_task_id(task)
    results = []

    for cluster in clusters:
        representative = cluster["programs"][0]
        test_result = run_tests(representative, test_code, task_id)
        results.append({
            "cluster_id": cluster["id"],
            "size": cluster["size"],
            "indices": cluster["indices"],
            **test_result,
        })

    return results


def _extract_solution_class(source: str) -> str:
    """Extract just the imports + Solution class from combined source."""
    import re
    lines = source.splitlines()
    result = []
    in_main = False
    brace_depth = 0
    found_main_class = False

    for line in lines:
        if re.match(r'\s*public\s+class\s+Main\b', line):
            found_main_class = True
            in_main = True
            brace_depth = 0

        if in_main:
            brace_depth += line.count("{") - line.count("}")
            if brace_depth <= 0 and found_main_class:
                in_main = False
            continue

        result.append(line)

    return "\n".join(result)


def _extract_main_class(source: str) -> str:
    """Extract just the imports + Main class from combined source."""
    import re
    lines = source.splitlines()
    result = []
    in_solution = False
    brace_depth = 0
    found_solution_class = False
    imports = []

    for line in lines:
        if line.strip().startswith("import "):
            imports.append(line)
            continue

        if re.match(r'\s*(?:public\s+)?class\s+Solution\b', line):
            found_solution_class = True
            in_solution = True
            brace_depth = 0

        if in_solution:
            brace_depth += line.count("{") - line.count("}")
            if brace_depth <= 0 and found_solution_class:
                in_solution = False
            continue

        result.append(line)

    return "\n".join(imports) + "\n\n" + "\n".join(result)


# ──────────────────────────────────────────
#  QUICK TEST — python.exe pipeline/spec_tester.py
# ──────────────────────────────────────────
if __name__ == "__main__":
    from pipeline.task_loader import load_single_task, get_task_prompt, get_task_id, get_task_test
    from pipeline.llm_generator import generate_programs
    from pipeline.cluster_builder import build_clusters, print_cluster_summary

    task = load_single_task("Java/59")
    task_id = get_task_id(task)
    print("📋 Task: " + task_id)

    programs = generate_programs(get_task_prompt(task), n=5)
    print()

    cluster_result = build_clusters(programs, task_id)
    print_cluster_summary(cluster_result, task_id)

    print("🧪 Running spec tests on cluster representatives...\n")
    test_results = test_clusters(cluster_result["clusters"], task)

    for r in test_results:
        status = "✅ PASS" if r["passed"] else "❌ FAIL"
        print(f"  Cluster {r['cluster_id']} (size {r['size']}): {status}")
        if r["error"]:
            print(f"    Error: {r['error'][:200]}")
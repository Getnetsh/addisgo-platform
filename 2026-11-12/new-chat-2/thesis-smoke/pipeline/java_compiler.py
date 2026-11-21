import os
import sys
import subprocess
import tempfile
import shutil

# MUST be before any local imports
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import JAVAC_PATH, JAVA_PATH, COMPILE_TIMEOUT, RUN_TIMEOUT, WORKSPACE_DIR


def build_full_java(program_code: str, test_code: str) -> str:
    """
    Combine the generated Solution class + test harness into one runnable file.
    """
    return f"""import java.util.*;
import java.lang.*;

{program_code}

{test_code}
"""


def compile_java(java_code: str, task_id: str, program_index: int) -> dict:
    """
    Write java code to a temp folder and compile it.
    Returns:
        {
            "success": True/False,
            "error": "error message if failed",
            "class_dir": "path to compiled classes if success"
        }
    """
    # create a unique folder for this program
    safe_task = task_id.replace("/", "_")
    work_dir = os.path.join(WORKSPACE_DIR, f"{safe_task}_prog{program_index}")
    os.makedirs(work_dir, exist_ok=True)

    java_file = os.path.join(work_dir, "Main.java")

    # write java code to file
    with open(java_file, "w", encoding="utf-8") as f:
        f.write(java_code)

    # compile
    try:
        result = subprocess.run(
            [JAVAC_PATH, java_file],
            capture_output=True,
            text=True,
            timeout=COMPILE_TIMEOUT
        )

        if result.returncode == 0:
            return {
                "success": True,
                "error": None,
                "class_dir": work_dir,
                "java_file": java_file
            }
        else:
            return {
                "success": False,
                "error": result.stderr.strip(),
                "class_dir": None,
                "java_file": java_file
            }

    except subprocess.TimeoutExpired:
        return {
            "success": False,
            "error": "Compilation timed out",
            "class_dir": None,
            "java_file": java_file
        }


def run_java(class_dir: str) -> dict:
    """
    Run the compiled Main class.
    Returns:
        {
            "success": True/False,
            "output": "stdout output",
            "error": "stderr if failed"
        }
    """
    try:
        # -ea is required: without it the JVM silently skips every `assert`
        # statement (no exception, exit code 0), so a test harness built on
        # asserts would report every program as passing regardless of
        # correctness. See the identical fix in spec_tester.py.
        result = subprocess.run(
            [JAVA_PATH, "-ea", "-cp", class_dir, "Main"],
            capture_output=True,
            text=True,
            timeout=RUN_TIMEOUT
        )

        if result.returncode == 0:
            return {
                "success": True,
                "output": result.stdout.strip(),
                "error": None
            }
        else:
            return {
                "success": False,
                "output": result.stdout.strip(),
                "error": result.stderr.strip()
            }

    except subprocess.TimeoutExpired:
        return {
            "success": False,
            "output": None,
            "error": "Execution timed out"
        }


def compile_and_run(program_code: str, test_code: str, task_id: str, program_index: int) -> dict:
    """
    Full pipeline — combine, compile and run a program against test harness.
    Returns:
        {
            "success": True/False,
            "compile_error": "...",
            "run_error": "...",
            "output": "..."
        }
    """
    full_code = build_full_java(program_code, test_code)

    # compile
    compile_result = compile_java(full_code, task_id, program_index)
    if not compile_result["success"]:
        return {
            "success": False,
            "compile_error": compile_result["error"],
            "run_error": None,
            "output": None
        }

    # run
    run_result = run_java(compile_result["class_dir"])
    return {
        "success": run_result["success"],
        "compile_error": None,
        "run_error": run_result["error"],
        "output": run_result["output"]
    }


def cleanup_workspace(task_id: str):
    """
    Delete all temp folders for a task after we're done with it.
    """
    safe_task = task_id.replace("/", "_")
    for folder in os.listdir(WORKSPACE_DIR):
        if folder.startswith(safe_task):
            shutil.rmtree(os.path.join(WORKSPACE_DIR, folder), ignore_errors=True)


# ──────────────────────────────────────────
#  QUICK TEST — python.exe pipeline/java_compiler.py
# ──────────────────────────────────────────
if __name__ == "__main__":
    from task_loader import load_single_task, get_task_prompt, get_task_test, get_task_id
    from llm_generator import generate_programs

    task = load_single_task("Java/0")
    task_id = get_task_id(task)
    print(f"📋 Task: {task_id}")

    # generate 2 programs
    programs = generate_programs(get_task_prompt(task), n=2)

    # compile and run each
    test_code = get_task_test(task)
    for i, prog in enumerate(programs):
        print(f"\n🔨 Compiling program {i + 1}...")
        result = compile_and_run(prog, test_code, task_id, i)

        if result["success"]:
            print(f"  ✅ Program {i + 1} passed tests!")
        else:
            if result["compile_error"]:
                print(f"  ❌ Compile error: {result['compile_error'][:200]}")
            else:
                print(f"  ❌ Runtime error: {result['run_error'][:200]}")

    cleanup_workspace(task_id)
    print("\n🧹 Workspace cleaned.")
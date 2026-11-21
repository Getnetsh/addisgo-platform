"""Opt-in comparison of Java int expressions across their full 32-bit domain."""

import os
import re
import subprocess
import tempfile
from pathlib import Path

from config import ARDIFF_DEPS_DIR, ARDIFF_Z3_LIB_DIR, JAVA_PATH, WORKSPACE_DIR

_TOOL = "ARDiff int32"


def _unknown(reason: str, raw_output: str = "") -> dict:
    return {"equivalent": None, "counterexample": None, "tool_used": _TOOL,
            "error": reason, "raw_output": raw_output}


def run_ardiff_int32(method_a: str, method_b: str) -> dict:
    """Compare single-return Java int methods, with arguments aligned by position."""
    workspace = Path(WORKSPACE_DIR)
    workspace.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["PATH"] = ARDIFF_Z3_LIB_DIR + os.pathsep + env.get("PATH", "")
    with tempfile.TemporaryDirectory(dir=workspace) as directory:
        first, second = (Path(directory) / name for name in ("first.java", "second.java"))
        first.write_text(method_a, encoding="utf-8")
        second.write_text(method_b, encoding="utf-8")
        try:
            process = subprocess.run(
                [JAVA_PATH, f"-Djava.library.path={ARDIFF_Z3_LIB_DIR}", "-cp",
                 str(Path(ARDIFF_DEPS_DIR) / "*"), "equiv.checking.Int32Equivalence",
                 str(first), str(second)],
                env=env, capture_output=True, text=True, encoding="utf-8",
                errors="replace", timeout=45,
            )
        except subprocess.TimeoutExpired:
            return _unknown("Int32 comparison timed out")
        except OSError as error:
            return _unknown(f"Could not launch Java: {error}")

    raw_output = process.stdout + process.stderr
    lines = process.stdout.splitlines()
    if process.returncode != 0 or not lines:
        return _unknown("Int32 verifier failed. Check the rebuilt ARDiff JAR and Java configuration.",
                        raw_output)
    if lines[0] == "UNKNOWN":
        return _unknown("\n".join(lines[1:]) or "Z3 could not decide", raw_output)

    result = {"equivalent": lines[0] == "EQUIVALENT", "counterexample": None,
              "tool_used": _TOOL, "error": None, "raw_output": raw_output}
    if result["equivalent"]:
        return result
    returns = re.fullmatch(r"RETURN=(-?\d+),(-?\d+)", lines[-1])
    if lines[0] != "NOT_EQUIVALENT" or returns is None:
        return _unknown("Int32 verifier emitted an invalid verdict", raw_output)

    arguments = [re.fullmatch(r"([^=]+)=(-?\d+)", line) for line in lines[1:-1]]
    if any(argument is None for argument in arguments):
        return _unknown("Int32 verifier emitted an invalid input witness", raw_output)
    first_return, second_return = map(int, returns.groups())
    concrete_input = ", ".join(f"{argument.group(1)} = {argument.group(2)}" for argument in arguments) or "(no parameters)"
    result.update(
        counterexample_input=concrete_input,
        counterexample_first_behaviour=f"returns {first_return}",
        counterexample_second_behaviour=f"returns {second_return}",
        counterexample=f"Input: {concrete_input}. First returns {first_return}. Second returns {second_return}.",
    )
    return result

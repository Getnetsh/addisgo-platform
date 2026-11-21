"""Invoke an ARDiff numeric verifier and decode its result protocol."""

import os
import re
import subprocess
import tempfile
from pathlib import Path

from config import ARDIFF_DEPS_DIR, ARDIFF_Z3_LIB_DIR, JAVA_PATH, WORKSPACE_DIR

def run_numeric_verifier(method_a: str, method_b: str, *, tool: str, java_class: str,
                         value_pattern: str, display_value=str) -> dict:
    def unknown(reason: str, raw_output: str = "") -> dict:
        return {"equivalent": None, "counterexample": None, "tool_used": tool,
                "error": reason, "raw_output": raw_output}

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
                 str(Path(ARDIFF_DEPS_DIR) / "*"), f"equiv.checking.{java_class}",
                 str(first), str(second)],
                env=env, capture_output=True, text=True, encoding="utf-8",
                errors="replace", timeout=45,
            )
        except subprocess.TimeoutExpired:
            return unknown("Numeric comparison timed out")
        except OSError as error:
            return unknown(f"Could not launch Java: {error}")

    raw_output = process.stdout + process.stderr
    lines = process.stdout.splitlines()
    if process.returncode != 0 or not lines:
        return unknown("Numeric verifier failed. Check the rebuilt ARDiff JAR and Java configuration.",
                        raw_output)
    if lines[0] == "UNKNOWN":
        return unknown("\n".join(lines[1:]) or "Z3 could not decide", raw_output)

    result = {"equivalent": lines[0] == "EQUIVALENT", "counterexample": None,
              "tool_used": tool, "error": None, "raw_output": raw_output}
    if result["equivalent"]:
        return result
    returns = re.fullmatch(rf"RETURN=({value_pattern}),({value_pattern})", lines[-1])
    if lines[0] != "NOT_EQUIVALENT" or returns is None:
        return unknown("Numeric verifier emitted an invalid verdict", raw_output)

    arguments = [re.fullmatch(rf"([^=]+)=({value_pattern})", line) for line in lines[1:-1]]
    if any(argument is None for argument in arguments):
        return unknown("Numeric verifier emitted an invalid input witness", raw_output)
    first_return, second_return = map(display_value, returns.groups())
    concrete_input = ", ".join(
        f"{argument.group(1)} = {display_value(argument.group(2))}" for argument in arguments
    ) or "(no parameters)"
    result.update(
        counterexample_input=concrete_input,
        counterexample_first_behaviour=f"returns {first_return}",
        counterexample_second_behaviour=f"returns {second_return}",
        counterexample=f"Input: {concrete_input}. First returns {first_return}. Second returns {second_return}.",
    )
    return result

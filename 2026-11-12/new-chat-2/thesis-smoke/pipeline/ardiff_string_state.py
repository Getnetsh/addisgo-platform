"""Compare Java methods over a bounded printable-ASCII String input."""

import json
import re

from pipeline.ardiff_runner import _INPUT_ARRAY_LENGTH, run_ardiff

_ASCII_START = 32
_ASCII_MAX_OFFSET = 94
_IDENTIFIER = r"[A-Za-z_$][A-Za-z0-9_$]*"
_OBSERVATION_METHOD = "ardiffObserveString"
_OBSERVATION_PARAMETER = "ardiffCodeUnits"
_SIGNATURE = re.compile(
    rf"\s*public\s+(?:static\s+)?int\s+({_IDENTIFIER})\s*"
    rf"\(\s*(?:java\.lang\.)?String\s+({_IDENTIFIER})\s*\)\s*\{{"
)


def _supported_parameter_uses(body: str, parameter: str) -> bool:
    body = re.sub(r"""//[^\n]*|/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'""", " ", body)
    name = rf"(?<![\w$]){re.escape(parameter)}(?![\w$])"
    allowed = (
        rf"{name}\s*\.\s*(?:length\s*\(\s*\)|charAt\s*\(\s*-?\d+\s*\))"
        rf"|{name}\s*(?:==|!=)\s*null\b|\bnull\s*(?:==|!=)\s*{name}"
    )
    return re.search(name, re.sub(allowed, "", body)) is None


def _string_program(method_source: str) -> tuple[str, str] | None:
    signature = _SIGNATURE.match(method_source)
    if signature is None:
        raise ValueError("Expected one public int method taking a single String parameter")
    method, parameter = signature.groups()
    if method == _OBSERVATION_METHOD:
        raise ValueError(f"{_OBSERVATION_METHOD} is reserved for string observation")
    if not _supported_parameter_uses(method_source[signature.end():], parameter):
        return None
    return f"""class Solution {{
    public int {_OBSERVATION_METHOD}(int[] {_OBSERVATION_PARAMETER}) {{
        String ardiffText = null;
        if ({_OBSERVATION_PARAMETER} != null) {{
            char[] units = new char[{_OBSERVATION_PARAMETER}.length];
            for (int i = 0; i < units.length; i++) {{
                units[i] = (char) ({_OBSERVATION_PARAMETER}[i] + {_ASCII_START});
            }}
            ardiffText = new String(units, 0, units.length);
        }}
        return {method}(ardiffText);
    }}
    {method_source.strip()}
}}
""", parameter


def run_ardiff_string(method_a: str, method_b: str, task_id: str, pair_index: int) -> dict:
    """Compare one nullable printable-ASCII string within the input length bound."""
    first = _string_program(method_a)
    second = _string_program(method_b)
    if first is None or second is None:
        return {
            "equivalent": None, "counterexample": None, "tool_used": None, "raw_output": "",
            "error": "String input supports null checks, length(), and charAt() with a fixed index",
        }
    first_source, parameter = first
    second_source, _ = second
    character_domain = " && ".join(
        f"(p0.length <= {i} || (p0[{i}] >= 0 && p0[{i}] <= {_ASCII_MAX_OFFSET}))"
        for i in range(_INPUT_ARRAY_LENGTH)
    )
    result = run_ardiff(first_source, second_source, task_id, pair_index, target_method=_OBSERVATION_METHOD,
                        precondition=f"p0 == null || ({character_domain})")

    witness = result.get("counterexample_input")
    if witness == f"{_OBSERVATION_PARAMETER} = null":
        value = "null"
    else:
        match = re.fullmatch(rf"{_OBSERVATION_PARAMETER} = \{{(\d+(?:, \d+)*)?\}}", witness or "")
        if match is None:
            return result
        offsets = [int(offset) for offset in match.group(1).split(", ")] if match.group(1) else []
        if any(offset > _ASCII_MAX_OFFSET for offset in offsets):
            return result
        value = json.dumps("".join(chr(offset + _ASCII_START) for offset in offsets))

    result["counterexample_input"] = f"{parameter} = {value}"
    behaviour = result.get("counterexample_first_behaviour")
    result["counterexample"] = (
        f"Input: {result['counterexample_input']}. "
        + (f"On this input the first program {behaviour}, and the second program does not."
           if behaviour else "On this input the two programs behave differently.")
    )
    return result

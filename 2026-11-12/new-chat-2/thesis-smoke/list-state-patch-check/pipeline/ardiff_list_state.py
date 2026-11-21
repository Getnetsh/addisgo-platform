"""Compare Java methods over a bounded List<Integer> input and post-state."""

import re

from pipeline.ardiff_runner import _INPUT_ARRAY_LENGTH, run_ardiff

_IDENTIFIER = r"[A-Za-z_$][A-Za-z0-9_$]*"
_OBSERVATION_METHOD = "ardiffObserveList"
_OBSERVATION_PARAMETER = "ardiffElements"
_SIGNATURE = re.compile(
    rf"\s*public\s+(?:static\s+)?int\s+({_IDENTIFIER})\s*"
    rf"\(\s*(?:java\.util\.)?List\s*<\s*Integer\s*>\s+({_IDENTIFIER})\s*\)\s*\{{"
)


def _list_program(method_source: str) -> tuple[str, str]:
    signature = _SIGNATURE.match(method_source)
    if signature is None:
        raise ValueError("Expected one public int method taking a single List<Integer> parameter")
    method, parameter = signature.groups()
    if method == _OBSERVATION_METHOD:
        raise ValueError(f"{_OBSERVATION_METHOD} is reserved for list observation")

    return f"""class Solution {{
    public int[] {_OBSERVATION_METHOD}(int[] {_OBSERVATION_PARAMETER}) {{
        java.util.List<Integer> ardiffList = null;
        if ({_OBSERVATION_PARAMETER} != null) {{
            ardiffList = new java.util.ArrayList<Integer>({_INPUT_ARRAY_LENGTH + 1});
            for (int i = 0; i < {_OBSERVATION_PARAMETER}.length; i++) {{
                ardiffList.add(new Integer({_OBSERVATION_PARAMETER}[i]));
            }}
        }}
        int ardiffReturn = {method}(ardiffList);
        int ardiffSize = ardiffList == null ? 0 : ardiffList.size();
        if (ardiffSize > {_INPUT_ARRAY_LENGTH}) {{
            return new int[{_INPUT_ARRAY_LENGTH + 2}];
        }}
        int[] ardiffObservation = new int[ardiffSize + 1];
        ardiffObservation[0] = ardiffReturn;
        for (int i = 0; i < ardiffSize; i++) {{
            ardiffObservation[i + 1] = ardiffList.get(i);
        }}
        return ardiffObservation;
    }}
    {method_source.strip()}
}}
""", parameter


def run_ardiff_list(method_a: str, method_b: str, task_id: str, pair_index: int) -> dict:
    """Compare one nullable list of bounded, non-null integer elements."""
    first, parameter = _list_program(method_a)
    second, _ = _list_program(method_b)
    result = run_ardiff(first, second, task_id, pair_index, target_method=_OBSERVATION_METHOD)
    error = result.get("error") or ""
    if "int[] return length exceeds bound" in error:
        result["error"] = f"List<Integer> post-state length exceeds bound ({_INPUT_ARRAY_LENGTH})"

    witness = result.get("counterexample_input")
    if witness is None:
        return result
    if witness == f"{_OBSERVATION_PARAMETER} = null":
        list_value = "null"
    else:
        match = re.fullmatch(rf"{_OBSERVATION_PARAMETER} = \{{(-?\d+(?:, -?\d+)*)?\}}", witness)
        if match is None:
            return result
        list_value = f"[{match.group(1) or ''}]"

    behaviour = result.get("counterexample_first_behaviour")
    length = re.fullmatch(r"returns an array of length (\d+)", behaviour or "")
    element = re.fullmatch(r"returns an array with element (-?\d+) at index (\d+)", behaviour or "")
    zero = re.fullmatch(r"has a zero or missing element at index (\d+) in the returned array",
                        behaviour or "")
    if length:
        behaviour = f"leaves {parameter} with size {int(length.group(1)) - 1}"
    elif element or zero:
        value, index = element.groups() if element else ("0", zero.group(1))
        if index == "0":
            behaviour = f"returns {value}"
        elif zero:
            behaviour = f"leaves {parameter} with a zero or missing element at index {int(index) - 1}"
        else:
            behaviour = f"leaves {parameter} with value {value} at index {int(index) - 1}"

    result["counterexample_input"] = f"{parameter} = {list_value}"
    result["counterexample_first_behaviour"] = behaviour
    result["counterexample"] = (
        f"Input: {result['counterexample_input']}. "
        + (f"On this input the first program {behaviour}, and the second program does not."
           if behaviour else "On this input the two programs behave differently.")
    )
    return result

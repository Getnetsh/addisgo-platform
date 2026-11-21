"""Lower a bounded Java object input to ARDiff's observable int[] model."""

import re

from pipeline.ardiff_runner import _INPUT_ARRAY_LENGTH, run_ardiff

_IDENTIFIER = r"[A-Za-z_$][A-Za-z0-9_$]*"
_OBSERVATION_METHOD = "ardiffObserveObject"
_OBSERVATION_PARAMETER = "ardiffFields"
_MUTATION = re.compile(r"leaves input array ardiffFields with value (-?\d+) at index (\d+)")


def _object_program(method_source: str, class_name: str, fields: tuple[str, ...]) -> tuple[str, str]:
    signature = re.match(
        rf"\s*public\s+(?:static\s+)?int\s+({_IDENTIFIER})\s*"
        rf"\(\s*{re.escape(class_name)}\s+({_IDENTIFIER})\s*\)\s*\{{",
        method_source,
    )
    if signature is None:
        raise ValueError(f"Expected one public int method taking a single {class_name} parameter")
    method_name, parameter_name = signature.groups()
    if method_name == _OBSERVATION_METHOD:
        raise ValueError(f"{_OBSERVATION_METHOD} is reserved for object observation")

    declarations = "\n".join(f"        int {field};" for field in fields)
    load_fields = "\n".join(
        f"            ardiffObject.{field} = {_OBSERVATION_PARAMETER}[{index}];"
        for index, field in enumerate(fields)
    )
    save_fields = "\n".join(
        f"            {_OBSERVATION_PARAMETER}[{index}] = ardiffObject.{field};"
        for index, field in enumerate(fields)
    )
    return f"""class Solution {{
    public int {_OBSERVATION_METHOD}(int[] {_OBSERVATION_PARAMETER}) {{
        {class_name} ardiffObject = null;
        if ({_OBSERVATION_PARAMETER} != null) {{
            ardiffObject = new {class_name}();
{load_fields}
        }}
        int ardiffReturn = {method_name}(ardiffObject);
        if (ardiffObject != null) {{
{save_fields}
        }}
        return ardiffReturn;
    }}
    {method_source.strip()}
    static class {class_name} {{
{declarations}
    }}
}}
""", parameter_name


def run_ardiff_object(method_a: str, method_b: str, task_id: str, pair_index: int, *,
                      class_name: str, fields: tuple[str, ...]) -> dict:
    """Compare methods on one nullable record with ordered mutable int fields."""
    if not re.fullmatch(_IDENTIFIER, class_name) or class_name == "Solution":
        raise ValueError("Specify a simple Java record class name distinct from Solution")
    if (not 1 <= len(fields) <= _INPUT_ARRAY_LENGTH
            or any(not re.fullmatch(_IDENTIFIER, field) for field in fields)
            or len(set(fields)) != len(fields)):
        raise ValueError(f"Specify 1..{_INPUT_ARRAY_LENGTH} distinct Java field names")

    first, parameter = _object_program(method_a, class_name, fields)
    second, _ = _object_program(method_b, class_name, fields)
    result = run_ardiff(first, second, task_id, pair_index, target_method=_OBSERVATION_METHOD,
                        precondition=f"p0 == null || p0.length == {len(fields)}")
    witness = result.get("counterexample_input")
    if witness is None:
        return result

    if witness == f"{_OBSERVATION_PARAMETER} = null":
        object_value = "null"
    else:
        match = re.fullmatch(rf"{_OBSERVATION_PARAMETER} = \{{(-?\d+(?:, -?\d+)*)\}}", witness)
        if match is None:
            return result
        values = match.group(1).split(", ")
        if len(values) != len(fields):
            return result
        assignments = ", ".join(f"{field} = {value}" for field, value in zip(fields, values))
        object_value = f"{class_name}({assignments})"

    behaviour = result.get("counterexample_first_behaviour")
    mutation = _MUTATION.fullmatch(behaviour or "")
    if mutation:
        value, index = mutation.groups()
        field_index = int(index)
        behaviour = (f"leaves {parameter}.{fields[field_index]} = {value}"
                     if field_index < len(fields) else None)
    result["counterexample_input"] = f"{parameter} = {object_value}"
    result["counterexample_first_behaviour"] = behaviour
    result["counterexample"] = (
        f"Input: {result['counterexample_input']}. "
        + (f"On this input the first program {behaviour}, and the second program does not."
           if behaviour else "On this input the two programs behave differently.")
    )
    return result

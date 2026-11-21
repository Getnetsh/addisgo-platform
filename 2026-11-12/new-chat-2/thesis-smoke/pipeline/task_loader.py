import json
import os
import re
import sys
from typing import Generator

# ⚠️ MUST be before any local imports
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import BENCHMARK_FILE, ARDIFF_SUPPORTED_TYPES


def _split_params(params_str: str) -> list[str]:
    """
    Split a parameter string on commas that are OUTSIDE angle brackets.
    Naive split(",") breaks on generics like Map<String, Integer>.
    """
    params, depth, current = [], 0, []
    for ch in params_str:
        if ch == "<":
            depth += 1
            current.append(ch)
        elif ch == ">":
            depth -= 1
            current.append(ch)
        elif ch == "," and depth == 0:
            params.append("".join(current))
            current = []
        else:
            current.append(ch)
    if current:
        params.append("".join(current))
    return params


def is_ardiff_compatible(task: dict) -> bool:
    """
    Returns True if the task's method signature uses only types supported by
    our extended ARDiff. Dynamically checks the prompt — no hardcoded task IDs.
    """
    prompt = task.get("prompt", "")
    match = re.search(r'public\s+[\w<>\[\]]+\s+\w+\s*\(([^)]*)\)', prompt)
    if not match:
        return False
    params_str = match.group(1).strip()
    if not params_str:
        return True  # no params — fine
    for param in _split_params(params_str):
        param = param.strip()
        if not param:
            continue
        # last token is the variable name — everything before it is the type
        # (handles generics with spaces e.g. "Map<String, Integer> m")
        tokens = param.split()
        raw_type = " ".join(tokens[:-1]) if len(tokens) > 1 else tokens[0]
        # normalise varargs: int... → int[]
        raw_type = raw_type.replace("...", "[]")
        # strip generic portion: List<Integer> → List, Map<K,V> → Map
        base_type = re.sub(r"<.*>", "", raw_type, flags=re.DOTALL).strip()
        if base_type not in ARDIFF_SUPPORTED_TYPES:
            return False
    return True


def load_ardiff_compatible_tasks(filepath: str = BENCHMARK_FILE) -> list:
    """
    Dynamically load only tasks whose method signatures are compatible with ARDiff.
    No hardcoded task IDs — compatibility is determined by param type inspection.
    """
    all_tasks = load_tasks(filepath)
    compatible = [t for t in all_tasks if is_ardiff_compatible(t)]
    print(f"🔍 ARDiff-compatible tasks: {len(compatible)}/{len(all_tasks)}")
    return compatible


def load_tasks(filepath: str = BENCHMARK_FILE) -> list[dict]:
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"Benchmark file not found: {filepath}")

    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read().strip()

    # Support pretty-printed format: objects separated by commas across multiple lines
    # Wrap in [] if not already a JSON array, remove trailing comma if present
    if not content.startswith("["):
        content = content.rstrip().rstrip(",")
        content = "[" + content + "]"

    try:
        tasks = json.loads(content)
        print(f"✅ Loaded {len(tasks)} tasks from benchmark.")
        return tasks
    except json.JSONDecodeError as e:
        raise ValueError(f"Failed to parse benchmark file: {e}")


def load_single_task(task_id: str, filepath: str = BENCHMARK_FILE) -> dict:
    tasks = load_tasks(filepath)
    for task in tasks:
        if task.get("task_id") == task_id:
            return task
    raise ValueError(f"Task '{task_id}' not found in benchmark.")


def iter_tasks(filepath: str = BENCHMARK_FILE) -> Generator[dict, None, None]:
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"Benchmark file not found: {filepath}")

    # Reuse load_tasks so both functions support the same format
    for task in load_tasks(filepath):
        yield task


def get_task_prompt(task: dict) -> str:
    return task.get("prompt", "")

def get_task_solution(task: dict) -> str:
    return task.get("canonical_solution", "")

def get_task_test(task: dict) -> str:
    return task.get("test", "")

def get_task_id(task: dict) -> str:
    return task.get("task_id", "unknown")


def get_target_method_name(task: dict) -> str:
    """
    Determine the class's PRIMARY/target method — the one whose behavior
    actually matters for equivalence checking — as opposed to any helper
    method the LLM may additionally declare alongside it.

    This matters because ARDiff only ever symbolically compares ONE
    method (whichever is declared first in the class); an LLM-added
    helper declared before the real target silently causes ARDiff to
    compare the wrong thing.

    Preferred signal: the task prompt's "Examples:" section, which names
    the actual overall function being demonstrated, e.g.
    "sortedSum(new int[]{3, 1, 2}, 3) -> ...". This is reliable even when
    the prompt's own left-open method stub is itself a HELPER rather than
    the primary target — this happens (see Java/4, whose stub left open
    for completion is `shouldSwap`, a helper, while the task's actual
    target is `sortedSum`).

    Fallback: the method name from the prompt's own incomplete stub (the
    trailing "public ... name(...) {" the LLM is asked to complete) —
    correct whenever the class ends up with only one method, the common
    case, and the only case where this fallback is ever reached (tasks
    without an "Examples:" section in this benchmark are all
    single-method).
    """
    prompt = get_task_prompt(task)

    for m in re.finditer(r'(\w+)\s*\(', prompt):
        name, i = m.group(1), m.end() - 1
        depth = 0
        while i < len(prompt):
            if prompt[i] == '(':
                depth += 1
            elif prompt[i] == ')':
                depth -= 1
                if depth == 0:
                    break
            i += 1
        else:
            continue  # unbalanced parens — not a real call, skip
        rest = prompt[i + 1:i + 8]
        if re.match(r'\s*(->|returns?\b)', rest):
            return name

    m = re.search(r'public\s+[\w<>\[\]]+\s+(\w+)\s*\([^)]*\)\s*\{?\s*$', prompt.rstrip())
    return m.group(1) if m else None


def _split_top_level(s: str) -> list[str]:
    parts, depth, cur, quote = [], 0, [], None
    for ch in s:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = None
            continue
        if ch in "\"'":
            quote = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif ch == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
            continue
        cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())
    return parts


def _example_value(arg: str):
    """('array', length) | ('int', value) | ('other', None) for one example argument."""
    m = re.fullmatch(r'new\s+\w+\s*(\[\s*\])+\s*\{(.*)\}', arg, re.S)
    if m:
        body = m.group(2).strip()
        return ("array", len(_split_top_level(body)) if body else 0)
    m = re.fullmatch(r'new\s+\w+\s*\[\s*(\d+)\s*\](\s*\[\s*\d*\s*\])*', arg)
    if m:
        return ("array", int(m.group(1)))
    if re.fullmatch(r'-?\d+', arg):
        return ("int", int(arg))
    return ("other", None)


def get_example_calls(task: dict) -> list[list]:
    """Arguments of every "target(...) -> result" example in the prompt, parsed."""
    target, prompt, calls = get_target_method_name(task), get_task_prompt(task), []
    if not target:
        return calls
    for m in re.finditer(r'\b' + re.escape(target) + r'\s*\(', prompt):
        i, depth = m.end() - 1, 0
        while i < len(prompt):
            depth += {"(": 1, ")": -1}.get(prompt[i], 0)
            if depth == 0:
                break
            i += 1
        if i < len(prompt) and re.match(r'\s*(->|returns?\b)', prompt[i + 1:i + 8]):
            calls.append([_example_value(a) for a in _split_top_level(prompt[m.end():i])])
    return calls


_SIZE_NAMES = {"n", "m", "len", "length", "size", "count", "cnt", "num", "total"}
_INDEX_NAMES = {"low", "high", "lo", "hi", "left", "right", "start", "end", "begin", "from",
                "to", "idx", "index", "pos", "i", "j", "k", "mid", "l", "r"}


def _stub_param_names(task: dict) -> list:
    target = get_target_method_name(task)
    m = re.search(r'\b' + re.escape(target or "") + r'\s*\(([^)]*)\)\s*\{', get_task_prompt(task))
    if not m or not m.group(1).strip():
        return []
    return [p.strip().split()[-1] for p in _split_params(m.group(1))]


def infer_preconditions(task: dict) -> list[tuple]:
    """
    Relations between the target's integer and array parameters that hold in
    every example (at least two), e.g. ("eq_len", 2, 0) for p2 == p0.length.
    Each relation also needs evidence beyond coincidence: varying array lengths
    or a size-like parameter name for length equalities, and an index-like
    name for index ranges, so that an unrelated small parameter (a search key,
    a weight) is never restricted.
    """
    calls = get_example_calls(task)
    if len(calls) < 2 or len({len(c) for c in calls}) != 1:
        return []
    names = _stub_param_names(task)
    name = lambda p: names[p].lower() if p < len(names) else ""
    arity = len(calls[0])
    arrays = [a for a in range(arity) if all(c[a][0] == "array" for c in calls)]
    scalars = [p for p in range(arity) if all(c[p][0] == "int" for c in calls)]
    rels, index_like = [], {}
    for p in scalars:
        vals = [c[p][1] for c in calls]
        for a in arrays:
            lens = [c[a][1] for c in calls]
            varying = len(set(lens)) > 1
            if vals == lens and (varying or name(p) in _SIZE_NAMES):
                rels.append(("eq_len", p, a))
                break
            if vals == [n - 1 for n in lens] and (varying or name(p) in _INDEX_NAMES | _SIZE_NAMES):
                rels.append(("eq_len_minus1", p, a))
                index_like[p] = a
                break
            if all(0 <= v < n for v, n in zip(vals, lens)) and name(p) in _INDEX_NAMES:
                rels.append(("index", p, a))
                index_like[p] = a
                break
    for p in index_like:
        for q in index_like:
            if p < q and index_like[p] == index_like[q] and all(c[p][1] <= c[q][1] for c in calls):
                rels.append(("le", p, q))
    return rels


def precondition_java(rels: list[tuple]) -> str:
    """Render relations as a Java expression over p0, p1, ... (ARDiff --pre)."""
    parts = []
    for kind, p, a in rels:
        if kind == "eq_len":
            parts.append(f"p{p} == p{a}.length")
        elif kind == "eq_len_minus1":
            parts.append(f"p{p} == p{a}.length - 1")
        elif kind == "index":
            parts.append(f"(0 <= p{p} && p{p} < p{a}.length)")
        elif kind == "le":
            parts.append(f"p{p} <= p{a}")
    return " && ".join(parts)


# ──────────────────────────────────────────
#  QUICK TEST — python.exe pipeline/task_loader.py
# ──────────────────────────────────────────
if __name__ == "__main__":
    all_tasks = load_tasks()
    compatible = load_ardiff_compatible_tasks()

    print(f"\n--- Compatible Task IDs ---")
    for t in compatible:
        print(f"  {get_task_id(t)}")

    if all_tasks:
        first = all_tasks[0]
        print(f"\n--- First Task ---")
        print(f"ID       : {get_task_id(first)}")
        print(f"Prompt   :\n{get_task_prompt(first)}")
        print(f"Solution :\n{get_task_solution(first)}")
        print(f"Test     :\n{get_task_test(first)}")
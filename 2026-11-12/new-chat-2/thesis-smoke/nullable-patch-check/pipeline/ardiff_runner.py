import os
import sys
import subprocess
import shutil
import glob
import re

# MUST be before any local imports
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import (
    JAVA_PATH, JAVAC_PATH,
    ARDIFF_JAR, ARDIFF_DEPS_DIR,
    ARDIFF_IMPLEMENTATION_DIR, ARDIFF_Z3_LIB_DIR,
    WORKSPACE_DIR, COMPILE_TIMEOUT, BASE_DIR
)

_INPUT_ARRAY_LENGTH = 3
_FIRST_MUTATION_SELECTOR = 5  # Instrumentation.FIRST_INT_ARRAY_MUTATION_SELECTOR
_TARGET_SIGNATURE = re.compile(r'\bstatic\s+([\w<>\[\],.\s]+?)\s+\w+\s*\(([^)]*)\)')

# Collection types that require java.util.* to compile
_JAVA_UTIL_TYPES = {
    "List", "ArrayList", "LinkedList",
    "Map", "HashMap", "LinkedHashMap", "TreeMap",
    "Set", "HashSet", "LinkedHashSet", "TreeSet","Arrays", "Collections",
}


def _needs_java_util(code: str) -> bool:
    return any(re.search(r'\b' + t + r'\b', code) for t in _JAVA_UTIL_TYPES)


def _normalize_braces(code: str) -> str:
    """
    Wrap braceless if/else if/else/for/while bodies in {}.
    """
    lines = code.splitlines()
    result = []
    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.rstrip()

        is_control = bool(re.match(
            r'^\s*(if\s*\(.*\)|else\s+if\s*\(.*\)|else|for\s*\(.*\)|while\s*\(.*\))\s*$',
            stripped
        ))

        if is_control:
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1

            if j < len(lines):
                body_line = lines[j].rstrip()
                indent = len(line) - len(line.lstrip())
                ind = ' ' * indent

                if not body_line.strip().startswith('{'):
                    result.append(stripped + ' {')
                    for k in range(i + 1, j):
                        result.append(lines[k])
                    result.append(body_line)
                    result.append(ind + '}')
                    i = j + 1
                    continue

        result.append(line)
        i += 1

    return '\n'.join(result)


def _wrap_same_line_control_body(code: str) -> str:
    """
    Wrap the body of a same-line control statement in braces, e.g.
    "if (cond) stmt;" -> "if (cond) { stmt; }", and "else stmt;" ->
    "else { stmt; }".

    _normalize_braces() only handles the case where the body sits on a
    SEPARATE line from the control header; this handles the equally
    common single-line form. Left unbraced, a single-line "if (cond)
    return x;" reaches ARDiff as a structurally different AST shape from
    an otherwise-identical braced version elsewhere in the same
    comparison, which can trip up its GumTree-based diffing (observed:
    "'else' without 'if'" / "reached end of file while parsing" crashes
    whenever one candidate program happened to use this shorthand and the
    other didn't).
    """
    lines = code.splitlines()
    result = []
    keyword_re = re.compile(r'^(\s*)(if|else\s+if|while)\s*\(')

    for line in lines:
        m = keyword_re.match(line)
        if not m:
            m2 = re.match(r'^(\s*)else(?!\s+if)\s+(\S.*)$', line)
            if m2 and not m2.group(2).lstrip().startswith('{'):
                indent, rest = m2.group(1), m2.group(2).rstrip()
                result.append(f"{indent}else {{ {rest} }}")
                continue
            result.append(line)
            continue

        # Walk from the condition's opening '(' to its matching ')',
        # so a condition containing its own parens (e.g. "if (f(a,b))")
        # doesn't get split at the wrong point.
        depth = 0
        i = line.index('(', m.end() - 1)
        close = -1
        while i < len(line):
            if line[i] == '(':
                depth += 1
            elif line[i] == ')':
                depth -= 1
                if depth == 0:
                    close = i
                    break
            i += 1

        if close == -1:
            result.append(line)  # condition spans multiple lines — leave alone
            continue

        header = line[:close + 1]
        rest   = line[close + 1:].strip()
        if not rest or rest.startswith('{'):
            result.append(line)  # nothing follows on this line, or already braced
            continue

        result.append(f"{header} {{ {rest} }}")

    return '\n'.join(result)


_FOREACH_RE = re.compile(
    r'^(?P<indent>\s*)for\s*\(\s*(?:final\s+)?(?P<type>[\w.]+(?:\s*\[\s*\])*)\s+(?P<var>\w+)'
    r'\s*:\s*(?P<expr>.+?)\s*\)\s*\{(?P<rest>.*)$'
)


def _is_reassigned(name: str, code: str) -> bool:
    # A plain assignment statement, not the declaration "T[] name = ...".
    return re.search(r'(?:^|[;{}(])\s*' + re.escape(name) + r'\s*=(?!=)', code, re.MULTILINE) is not None


def _desugar_foreach(code: str) -> str:
    """
    Rewrite enhanced for-loops over arrays (and String.toCharArray()) into the
    equivalent indexed loop (JLS 14.14.2). ARDiff's GumTree-based change
    extraction cannot align an enhanced for-loop with an indexed one, so a pair
    differing only in loop style otherwise fails before any verification.
    Only applied when the iterable is never reassigned, so evaluating it on
    each iteration is identical to the JLS single evaluation.
    """
    arrays = set(re.findall(r'\b[\w.]+\s*(?:\[\s*\]\s*)+(\w+)\b', code))
    lines, out, n = code.splitlines(), [], 0
    for line in lines:
        m = _FOREACH_RE.match(line)
        if m:
            expr, idx = m['expr'].strip(), f'_fe{n}'
            chars = re.fullmatch(r'(\w+)\.toCharArray\(\)', expr)
            if chars and not _is_reassigned(chars.group(1), code):
                s = chars.group(1)
                out.append(f"{m['indent']}for (int {idx} = 0; {idx} < {s}.length(); {idx}++) {{ "
                           f"{m['type']} {m['var']} = {s}.charAt({idx});{m['rest']}")
                n += 1
                continue
            if expr in arrays and not _is_reassigned(expr, code):
                out.append(f"{m['indent']}for (int {idx} = 0; {idx} < {expr}.length; {idx}++) {{ "
                           f"{m['type']} {m['var']} = {expr}[{idx}];{m['rest']}")
                n += 1
                continue
        out.append(line)
    return '\n'.join(out)


def _fix_boolean_bitwise_return(code: str) -> str:
    """
    Rewrite direct bitwise returns in boolean methods to use an explicit
    boolean variable.
    """
    lines = code.splitlines()
    result = []
    in_bool_method = False

    for line in lines:
        stripped = line.rstrip()
        indent   = len(line) - len(line.lstrip())
        ind      = " " * indent

        if re.search(r"\bpublic\s+(?:static\s+)?boolean\b", stripped):
            in_bool_method = True

        if stripped.strip() == "}" and indent == 0:
            in_bool_method = False

        if in_bool_method:
            m = re.match(r"^(\s*)return\s+(.+);$", stripped)
            if m:
                expr = m.group(2).strip()
                if re.search(r"[&|^]", expr) and re.search(r"==|!=", expr):
                    result.append(f"{ind}boolean _boolResult = {expr};")
                    result.append(f"{ind}return _boolResult;")
                    continue

        result.append(line)

    return "\n".join(result)


_FIELD_DECL_RE = re.compile(
    r'^(\s*)((?:(?:protected|final|transient|volatile)\s+)*)'
    r'([\w<>\[\],.?\s]+?\s+\w+\s*(?:=[^;]*)?;\s*)$')


def _make_fields_static(code: str) -> str:
    """Add `static` to field declarations directly in the class body (brace depth 1)."""
    out, depth = [], 0
    for line in code.split('\n'):
        if depth == 1 and 'static' not in line and '(' not in line.split('=')[0]:
            m = _FIELD_DECL_RE.match(line)
            if m and not re.match(r'\s*(return|throw|import|package)\b', line):
                line = f"{m.group(1)}static {m.group(2)}{m.group(3)}"
        depth += line.count('{') - line.count('}')
        out.append(line)
    return '\n'.join(out)


def _rename_local_arr(code: str) -> str:
    code = re.sub(r'(?<!\w)arr(?!\w)', '_localArr', code)
    return code


_METHOD_SIG_RE = re.compile(
    r'(?:public|private)\s+static\s+[\w<>\[\],\s]+?\s+(\w+)\s*\([^)]*\)\s*\{'
)


def _reorder_target_method_first(code: str, target_method: str) -> str:
    """
    Move the target method's full declaration to the front of the class
    body, ahead of any other (helper) methods.

    ARDiff always symbolically analyzes whichever method is declared
    FIRST in the class — it has no name-based method selection at all.
    That's invisible for single-method classes (the common case), but
    when the LLM adds a helper method and happens to declare it before
    the actual target (e.g. a task that asks for a `shouldSwap` helper
    used by the real target `sortedSum` — the LLM often writes the
    helper first, as it's naturally defined before its use), ARDiff
    silently compares the wrong method and can report a confident,
    wrong verdict instead of an honest failure to determine one.
    """
    if not target_method:
        return code

    methods = []  # (name, start, end) spans, in original source order
    for m in _METHOD_SIG_RE.finditer(code):
        brace_start = code.index('{', m.end() - 1)
        depth, i = 0, brace_start
        while i < len(code):
            if code[i] == '{':
                depth += 1
            elif code[i] == '}':
                depth -= 1
                if depth == 0:
                    break
            i += 1
        methods.append((m.group(1), m.start(), i + 1))

    if len(methods) <= 1:
        return code  # nothing to reorder

    target_idx = next((k for k, entry in enumerate(methods) if entry[0] == target_method), None)
    if target_idx is None or target_idx == 0:
        return code  # target not found by name, or already first

    pre  = code[:methods[0][1]]
    post = code[methods[-1][2]:]
    ordered = [methods[target_idx]] + [entry for k, entry in enumerate(methods) if k != target_idx]
    body = "\n".join(code[start:end] for _, start, end in ordered)
    return pre + body + post


def clean_for_ardiff(program_code: str, class_name: str, target_method: str = None) -> str:
    """
    Strip a raw LLM-generated Java program down to the bare minimum
    that ARDiff needs: just the class with one static method.
    """
    code = program_code

    # 1. Strip package declaration
    code = re.sub(r'^\s*package\s+[\w.]+;\s*\n?', '', code, flags=re.MULTILINE)

    # 2. Strip ALL imports — re-injected selectively below
    code = re.sub(r'^\s*import\s+[\w.*]+;\s*\n?', '', code, flags=re.MULTILINE)

    # 3. Strip block comments and Javadoc
    code = re.sub(r'/\*[\s\S]*?\*/', '', code)

    # 4. Strip single-line comments
    code = re.sub(r'(?<!:)//[^\n]*', '', code)

    # 4.5 Clean up blank lines left by comment removal
    code = re.sub(r'^\s*\n', '', code, flags=re.MULTILINE)

    # 4.6 Rename local 'arr' to '_localArr' — prevents ARDiff instrumentation clash
    code = _rename_local_arr(code)

    # 5. Strip main() method
    code = _strip_method(code, r'public\s+static\s+void\s+main\s*\(\s*String')

    # 6. Normalize braceless control flow
    code = _normalize_braces(code)

    # 6.25 Also brace a same-line control body ("if (cond) stmt;"), which
    # _normalize_braces() above doesn't cover (it only handles the body
    # sitting on its own following line).
    code = _wrap_same_line_control_body(code)

    # 6.3 Enhanced for-loops over arrays -> equivalent indexed loops
    code = _desugar_foreach(code)

    # 6.5 Fix boolean methods returning bitwise expressions directly
    code = _fix_boolean_bitwise_return(code)

    # 7. Make all public/private instance methods static
    code = re.sub(
        r'\bpublic(?!\s+static)(?!\s+class)\s+(?!void\s+main)',
        'public static ',
        code
    )
    code = re.sub(
        r'\bprivate(?!\s+static)\s+(\w)',
        r'private static \1',
        code
    )
    # 7.1 ...and package-private fields, which the static methods still read
    code = _make_fields_static(code)

    # 7.5 Ensure ARDiff analyzes the intended target method, not an
    # LLM-added helper that happens to be declared first (see docstring
    # of _reorder_target_method_first).
    code = _reorder_target_method_first(code, target_method)

    # 8. Rename class to class_name
    code = re.sub(r'(?:public\s+)?class\s+Solution\b', 'public class ' + class_name, code)

    # 9. Remove Solution self-instantiation lines ONLY
    code = re.sub(
        r'^\s*Solution\s+\w+\s*=\s*new\s+Solution\s*\(.*?\)\s*;\s*\n?',
        '',
        code,
        flags=re.MULTILINE
    )

    # 10. Clean up excessive blank lines
    code = re.sub(r'\n{3,}', '\n\n', code)

    code = code.strip()

    # 11. Re-inject java.util.* if the code uses any collection type
    if _needs_java_util(code):
        code = "import java.util.*;\n\n" + code

    return code


def _strip_method(code: str, signature_pattern: str) -> str:
    """Remove a method by brace-depth tracking."""
    pattern = re.compile(signature_pattern, re.MULTILINE)
    match = pattern.search(code)
    if not match:
        return code
    idx = match.start()
    brace_start = code.find('{', idx)
    if brace_start == -1:
        return code
    depth = 0
    i = brace_start
    while i < len(code):
        if code[i] == '{':
            depth += 1
        elif code[i] == '}':
            depth -= 1
            if depth == 0:
                return code[:idx].rstrip() + '\n' + code[i + 1:]
        i += 1
    return code


def write_java_file(code: str, folder: str, filename: str) -> str:
    os.makedirs(folder, exist_ok=True)
    filepath = os.path.join(folder, filename)
    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(code)
    return filepath


def build_classpath() -> str:
    jars = glob.glob(os.path.join(ARDIFF_DEPS_DIR, '*.jar'))
    return os.pathsep.join(jars)


def compile_java(java_file: str) -> dict:
    """Compile a single Java file. Returns success/error."""
    try:
        result = subprocess.run(
            [JAVAC_PATH, '-cp', build_classpath(), java_file],
            capture_output=True, text=True, timeout=COMPILE_TIMEOUT
        )
    except subprocess.TimeoutExpired:
        # A transient, single-file compile timeout (system load, antivirus
        # scanning the large multi-jar classpath, etc.) used to propagate
        # uncaught all the way up through run_ardiff() -> build_clusters()
        # -> run_pipeline()'s task-level exception handler, aborting the
        # ENTIRE task (all its pairs, the feedback loop, everything) over
        # what is really just one pair's compile hiccup. Report it as an
        # ordinary compile failure instead, exactly like run_ardiff() already
        # does for its own timeout — the pair becomes UNCLEAR (and, since
        # this is a genuine transient condition, is retried) rather than
        # taking the whole task down with it.
        return {'success': False,
                'error': f'Compilation timed out after {COMPILE_TIMEOUT}s'}
    if result.returncode == 0:
        return {'success': True, 'error': None}
    return {'success': False, 'error': result.stderr.strip()}


def _run_ardiff(v1_path: str, v2_path: str, tool: str, env: dict, timeout: int = 90,
                precondition: str = None, concrete: bool = False) -> str:
    """Run ARDiff using -cp instead of -jar to include all dependency JARs."""
    classpath = os.path.join(ARDIFF_DEPS_DIR, '*') + os.pathsep + ARDIFF_JAR
    cmd = [
        JAVA_PATH,
        '-Djava.library.path=' + ARDIFF_Z3_LIB_DIR,
        '-cp', classpath,
        'Runner.Runner',
        '--path1', v1_path,
        '--path2', v2_path,
        '--tool', tool,
        '--s', 'z3',
        '--t', '30000',
        # JPF search depth. Loop trip counts are bounded by the symbolic int
        # range [-100, 100]; a bound below that cuts paths, which ARDiff now
        # reports as UNKNOWN instead of using an incomplete summary.
        '--b', '120',
        '--len', str(_INPUT_ARRAY_LENGTH),
    ]
    if precondition:
        cmd += ['--pre', precondition]
    if concrete:
        cmd += ['--concrete', 'true']
    # ARDiff launches JPF as a child JVM (Runtime.exec). On timeout,
    # subprocess.run would kill only the ARDiff JVM and leave JPF running
    # forever; the orphans pile up across a benchmark and slow every later
    # pair into further timeouts. Kill the whole process tree instead.
    proc = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        cwd=ARDIFF_IMPLEMENTATION_DIR, env=env,
        start_new_session=(os.name != 'nt'),
    )
    try:
        out, err = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill_process_tree(proc)
        raise
    return out + err


def _kill_process_tree(proc: subprocess.Popen):
    if os.name == 'nt':
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(proc.pid)],
                       capture_output=True)
    else:
        import signal
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    proc.communicate()


def _extract_counterexample(raw: str) -> str:
    """
    Extract counterexample or useful diagnostic from ARDiff NON-EQUIVALENT output.

    ARDiff has two NON-EQUIVALENT modes:
      A) Provides a concrete counterexample (specific input values that differ)
      B) Proves non-equivalence symbolically but says "NOTHING To REFINE"
         — no concrete witness, but we extract variable/formula info as guidance

    Returns a human-readable string passed to the LLM fix prompt.
    """
    if not raw:
        return None

    lines = raw.splitlines()

    # ── Mode A: concrete counterexample keyword found ──────────────
    for i, line in enumerate(lines):
        l = line.strip().lower()
        if "counterexample" in l and "not parsed" not in l:
            result = line.strip()
            # grab next lines that look like variable assignments
            for j in range(i + 1, min(i + 5, len(lines))):
                nxt = lines[j].strip()
                if nxt and not nxt.startswith("-") and "END" not in nxt:
                    result += ", " + nxt
                else:
                    break
            return result

    # ── Mode B: NOTHING To REFINE — symbolic proof, no witness ─────
    if "NOTHING To REFINE" in raw:
        # Extract variable names from [DEBUG decls]
        declares  = re.findall(r'\(declare-fun (\w+)', raw)
        unique_v  = list(dict.fromkeys(declares))  # preserve order, deduplicate

        # Extract parsed formulas (symbolic representation of each program)
        formulas  = re.findall(r'Parsed formula:\s*(.+)', raw)

        msg_parts = [
            "ARDiff proved NON-EQUIVALENT symbolically (no concrete witness input)."
        ]
        if unique_v:
            msg_parts.append(f"Variables in symbolic model: {', '.join(unique_v)}")
        if formulas:
            msg_parts.append("Symbolic formula differences detected:")
            for f in formulas[:4]:
                msg_parts.append(f"  {f.strip()}")

        return " | ".join(msg_parts)

    # ── Mode C: variable assignments near NOT EQUIVALENT line ──────
    for i, line in enumerate(lines):
        if "not equivalent" in line.lower():
            assignments = []
            for j in range(i + 1, min(i + 8, len(lines))):
                nxt = lines[j].strip()
                if re.match(r'\w+\s*=\s*.+', nxt) and "END" not in nxt:
                    assignments.append(nxt)
                elif nxt.startswith("-") or "END" in nxt or not nxt:
                    break
            if assignments:
                return "Counterexample: " + ", ".join(assignments)

    # ── Fallback: timing summary ───────────────────────────────────
    timing = re.findall(r'-([\w\s]+)\s*:\s*([\d.]+)\s*ms', raw)
    if timing:
        total_ms = sum(float(v) for _, v in timing)
        return f"NON-EQUIVALENT (proved in {total_ms:.0f}ms, no witness generated)"

    return "NON-EQUIVALENT (no counterexample available)"


_EXCEPTION_NAMES = {1: "ArrayIndexOutOfBoundsException", 2: "ArithmeticException",
                    3: "NegativeArraySizeException", 4: "NullPointerException",
                    5: "StringIndexOutOfBoundsException", 6: "IllegalArgumentException"}


def _smt_value(text: str):
    """Value of an SMT-LIB numeral such as 3, (- 1), 0.5, (/ 1.0 2.0), (- (/ 1.0 2.0))."""
    t = text.strip()
    if t.startswith("(- ") and t.endswith(")"):
        v = _smt_value(t[3:-1])
        return None if v is None else -v
    m = re.fullmatch(r"\(/\s+(\S+)\s+(\S+)\)", t)
    if m:
        a, b = _smt_value(m.group(1)), _smt_value(m.group(2))
        return None if a is None or not b else a / b
    try:
        return int(t)
    except ValueError:
        try:
            return float(t)
        except ValueError:
            return None


def _target_parameters(java_code: str) -> list:
    """(type, name) pairs of the first method (the analyzed target, see clean_for_ardiff)."""
    m = _TARGET_SIGNATURE.search(java_code)
    if not m or not m.group(2).strip():
        return []
    params, depth, cur = [], 0, ""
    for ch in m.group(2):
        depth += {"<": 1, ">": -1}.get(ch, 0)
        if ch == "," and depth == 0:
            params.append(cur); cur = ""
        else:
            cur += ch
    params.append(cur)
    out = []
    for p in params:
        p = re.sub(r'\bfinal\s+', '', p.strip())
        typ, name = p.rsplit(None, 1) if ' ' in p else ("int", p)
        out.append((typ.replace(' ', ''), name))
    return out


def _model_has_ufs(model_text: str) -> bool:
    return re.search(r'\(declare-fun\s+UF_', model_text) is not None


def _concrete_model_file(work_dir: str, v1_code: str, v2_code: str, env: dict,
                         precondition: str = None) -> str | None:
    """
    Re-run ARDiff with --concrete (no abstracted blocks) in a separate
    directory, only to obtain a UF-free model for the counterexample. The
    verdict of the normal run is kept whatever happens here.
    """
    ce_dir = work_dir + '_ce'
    shutil.rmtree(ce_dir, ignore_errors=True)
    v1_file = write_java_file(v1_code, os.path.join(ce_dir, 'v1'), 'SolutionV1.java')
    v2_file = write_java_file(v2_code, os.path.join(ce_dir, 'v2'), 'SolutionV2.java')
    for java_file in (v1_file, v2_file):
        if not compile_java(java_file)['success']:
            return None
    try:
        raw = _run_ardiff(v1_file, v2_file, 'A', env, timeout=60,
                          precondition=precondition, concrete=True)
    except subprocess.TimeoutExpired:
        return None
    parsed = _parse_output(raw, 'A')
    model_file = os.path.join(ce_dir, 'v1', 'z3models', 'ARDiff.txt')
    if parsed is None or parsed['equivalent'] is not False or not os.path.exists(model_file):
        return None
    return model_file


def _concrete_counterexample(model_file: str, java_code: str) -> dict | None:
    """
    The concrete input of ARDiff's Z3 model (its symbolic inputs are named by
    position: Unp0, Unp1, ...; arrays as Unp<i>_<k> plus the length selector
    Unp<i>_len, 2D arrays as Unp<i>_<r>_<c>), mapped back to the program's
    parameters, plus how the FIRST program behaves on it (Ret / Exc).

    If the final query still contains uninterpreted functions (UF_*), ARDiff
    proved the difference for every interpretation, so the input is genuine,
    but Ret/Exc were computed under an arbitrary one: the behaviour is then
    None rather than a value the program does not produce.
    """
    try:
        with open(model_file, encoding='utf-8', errors='replace') as model:
            text = model.read()
    except OSError:
        return None
    abstract = _model_has_ufs(text)
    values = {}
    for m in re.finditer(r'\(define-fun\s+(\S+)\s+\(\)\s+\w+\s+((?:\([^()]*(?:\([^()]*\))*[^()]*\))|[^\s()]+)\s*\)', text):
        values[m.group(1)] = _smt_value(m.group(2))
    if not values:
        return None

    def fmt(v, typ):
        if v is None:
            v = 0
        base = typ.replace('[]', '')
        if base == 'boolean':
            return 'true' if v else 'false'
        if base == 'char':
            return repr(chr(int(v))) if 0 <= int(v) < 0x110000 else str(v)
        if base in ('double', 'float', 'Double', 'Float'):
            return repr(float(v))
        return str(int(v)) if isinstance(v, (int, float)) and float(v).is_integer() else str(v)

    parts = []
    array_names = []
    parameters = _target_parameters(java_code)
    signature = _TARGET_SIGNATURE.search(java_code)
    return_type = re.sub(r'\s+', '', signature.group(1)) if signature else None
    nullable_arrays = return_type in ('int', 'int[]')
    first_array_is_null = False
    for i, (typ, name) in enumerate(parameters):
        name = re.sub(r'(?<!\w)_localArr(?!\w)', 'arr', name)  # undo _rename_local_arr
        if typ == 'int[]':
            array_names.append(name)
            if len(array_names) == 2 and (values.get('UnpArrayAlias') or 0) > 0:
                parts.append(f"{name} = null" if first_array_is_null else f"{name} = {array_names[0]} (same array)")
                continue
            if nullable_arrays and (values.get(f'Unp{i}_len') or 0) < 0:
                first_array_is_null = len(array_names) == 1
                parts.append(f"{name} = null")
                continue
        if typ.endswith('[][]'):
            rows = [[fmt(values.get(f'Unp{i}_{r}_{c}'), typ) for c in range(2)] for r in range(2)]
            parts.append(f"{name} = {{{', '.join('{' + ', '.join(r) + '}' for r in rows)}}}")
        elif typ.endswith('[]'):
            sel = values.get(f'Unp{i}_len') or 0
            length = max(0, min(int(sel), _INPUT_ARRAY_LENGTH))
            elems = [fmt(values.get(f'Unp{i}_{k}'), typ) for k in range(length)]
            parts.append(f"{name} = {{{', '.join(elems)}}}")
        else:
            parts.append(f"{name} = {fmt(values.get(f'Unp{i}'), typ)}")
    exc = values.get('Exc') or 0
    if abstract:
        behaviour = None
    elif exc:
        behaviour = f"throws {_EXCEPTION_NAMES.get(int(exc), 'an exception')}"
    elif 'UnpArrayResult' in values and 'Ret' in values:
        selector, projected_value = int(values['UnpArrayResult']), int(values['Ret'])
        if selector >= _FIRST_MUTATION_SELECTOR:
            array_slot, index = divmod(selector - _FIRST_MUTATION_SELECTOR, _INPUT_ARRAY_LENGTH)
            behaviour = (f'leaves input array {array_names[array_slot]} with value '
                         f'{projected_value} at index {index}' if array_slot < len(array_names) else None)
        elif selector <= 0 and return_type == 'int':
            behaviour = f'returns {projected_value}'
        elif selector <= 0 and return_type == 'int[]':
            behaviour = ('returns null' if projected_value == -1
                         else f'returns an array of length {projected_value}')
        elif 0 < selector < _FIRST_MUTATION_SELECTOR and projected_value == 0:
            behaviour = (f'has a zero or missing element at index {selector - 1} '
                         'in the returned array')
        elif 0 < selector < _FIRST_MUTATION_SELECTOR:
            behaviour = f'returns an array with element {projected_value} at index {selector - 1}'
        else:
            behaviour = None
    else:
        behaviour = f"returns {fmt(values.get('Ret'), 'double' if isinstance(values.get('Ret'), float) else 'int')}"
    return {"counterexample_input": ", ".join(parts) if parts else "(no parameters)",
            "counterexample_first_behaviour": behaviour}


def _parse_output(raw: str, tool: str) -> dict | None:
    """
    Parse ARDiff output by reading the 'Output :' line directly.

    ARDiff actual output values:
      Output : EQUIVALENT      → programs are equivalent
      Output : NOT EQUIVALENT  → programs differ
      Output : UNKNOWN         → unclear / bound too low

    Returns result dict or None if no Output line found.
    """
    for line in raw.splitlines():
        stripped = line.strip()
        if stripped.startswith("Output :"):
            val = stripped.replace("Output :", "").strip()
            if val == "EQUIVALENT":
                return {"equivalent": True,  "counterexample": None,
                        "tool_used": tool,   "error": None, "raw_output": raw}
            if val == "NOT EQUIVALENT":
                return {"equivalent": False,
                        "counterexample": _extract_counterexample(raw),
                        "tool_used": tool,   "error": None, "raw_output": raw}
            # UNKNOWN or anything else → treat as unclear
            return None
    return None


def run_ardiff(program_a: str, program_b: str, task_id: str, pair_index: int,
               target_method: str = None, precondition: str = None) -> dict:
    """
    Compare two raw LLM-generated Java programs using ARDiff.
    Uses Tool A (ARDiff symbolic) only.

    `target_method`: the task's actual primary method name (see
    pipeline.task_loader.get_target_method_name). Passed through to
    clean_for_ardiff() so that, when the class has more than one method,
    ARDiff analyzes the one that actually matters rather than an
    LLM-added helper that happens to be declared first.

    `precondition`: Java expression over the parameters p0, p1, ... (see
    pipeline.task_loader.infer_preconditions); equivalence is then decided on
    the inputs that satisfy it.
    """
    if not os.path.exists(ARDIFF_JAR):
        return {'equivalent': None, 'counterexample': None, 'tool_used': None,
                'error': 'ARDiff JAR not found: ' + ARDIFF_JAR, 'raw_output': ''}

    safe_task = task_id.replace('/', '_')
    work_dir  = os.path.join(WORKSPACE_DIR, f'{safe_task}_ardiff_{pair_index}')
    v1_dir    = os.path.join(work_dir, 'v1')
    v2_dir    = os.path.join(work_dir, 'v2')

    v1_code = clean_for_ardiff(program_a, 'SolutionV1', target_method)
    v2_code = clean_for_ardiff(program_b, 'SolutionV2', target_method)

    v1_file = write_java_file(v1_code, v1_dir, 'SolutionV1.java')
    v2_file = write_java_file(v2_code, v2_dir, 'SolutionV2.java')

    # Pre-compile check — catch broken LLM code before ARDiff sees it
    for java_file, label in [(v1_file, 'v1'), (v2_file, 'v2')]:
        result = compile_java(java_file)
        if not result['success']:
            return {'equivalent': None, 'counterexample': None, 'tool_used': None,
                    'error': f'Compile error ({label}): ' + result['error'],
                    'raw_output': ''}

    env = os.environ.copy()
    env['JAVA_TOOL_OPTIONS'] = ''
    env['PATH'] = ARDIFF_Z3_LIB_DIR + os.pathsep + env.get('PATH', '')
    model_file = os.path.join(v1_dir, 'z3models', 'ARDiff.txt')
    if os.path.exists(model_file):
        os.remove(model_file)  # never read a model left over from an earlier run

    try:
        raw    = _run_ardiff(v1_file, v2_file, 'A', env, timeout=90, precondition=precondition)
        parsed = _parse_output(raw, 'A')
        if parsed is not None:
            if parsed['equivalent'] is False:
                concrete = _concrete_counterexample(model_file, v1_code)
                if concrete and concrete['counterexample_first_behaviour'] is None:
                    # Proven with UFs left: ask ARDiff for a concrete model.
                    ce_model = _concrete_model_file(work_dir, v1_code, v2_code, env, precondition)
                    better = ce_model and _concrete_counterexample(ce_model, v1_code)
                    if better and better['counterexample_first_behaviour'] is not None:
                        concrete = better
                if concrete:
                    parsed.update(concrete)
                    behaviour = concrete['counterexample_first_behaviour']
                    parsed['counterexample'] = (
                        f"Input: {concrete['counterexample_input']}. " +
                        (f"On this input the first program {behaviour}, and the second program does not."
                         if behaviour else "On this input the two programs behave differently."))
            return parsed
    except subprocess.TimeoutExpired:
        return {'equivalent': None, 'counterexample': None, 'tool_used': None,
                'error': 'ARDiff timed out after 90s', 'raw_output': 'timeout'}

    # _parse_output() returned None. That covers two very different
    # situations, and the diagnosis below distinguishes them instead of
    # blaming a generic "timeout" for both:
    #
    #  (a) ARDiff DID run and printed "Output : UNKNOWN" with its own
    #      "Reason:" line (e.g. an internal Z3 solving error, or the bound
    #      being too low). This is an expected, documented ARDiff outcome —
    #      surface the tool's own reason rather than call it a crash.
    #  (b) ARDiff never reached an Output line at all, most commonly because
    #      its GumTree-based change extractor can't structurally align the
    #      two method bodies (e.g. one candidate uses a single return and the
    #      other an if/else with a different statement count) and throws
    #      before any solving starts. This is expected here because the two
    #      inputs are independently-generated candidate solutions, not a
    #      before/after patch pair — the setting ARDiff's diff step was
    #      designed for.
    unknown_match = re.search(r'Output\s*:\s*UNKNOWN\b.*?(?:\n\s*Reason:\s*(.+))?$',
                              raw, re.MULTILINE)
    if unknown_match and 'Output :' in raw:
        reason = unknown_match.group(1)
        error_msg = ('ARDiff returned UNKNOWN — ' + reason.strip()
                    if reason else 'ARDiff returned UNKNOWN (no reason given)')
    elif 'GumTree' in raw or 'ChangeExtractor' in raw or 'identifying the changes' in raw:
        error_msg = ('ARDiff change-extraction (GumTree) could not structurally '
                     'align the two candidate programs — see raw_output')
    elif 'Exception' in raw or re.search(r'\bError\b', raw):
        error_msg = 'ARDiff crashed before producing a verdict — see raw_output'
    else:
        error_msg = 'ARDiff produced no parseable Output line (result UNKNOWN or bound too low)'

    return {'equivalent': None, 'counterexample': None, 'tool_used': None,
            'error': error_msg, 'raw_output': raw}


def cleanup_ardiff_workspace(task_id: str):
    safe_task = task_id.replace('/', '_')
    if not os.path.exists(WORKSPACE_DIR):
        return
    for folder in os.listdir(WORKSPACE_DIR):
        if folder.startswith(safe_task) and 'ardiff' in folder:
            shutil.rmtree(os.path.join(WORKSPACE_DIR, folder), ignore_errors=True)


# ──────────────────────────────────────────
#  QUICK TEST — python.exe pipeline/ardiff_runner.py
# ──────────────────────────────────────────
if __name__ == '__main__':
    from pipeline.task_loader import load_single_task, get_task_prompt, get_task_id
    from pipeline.llm_generator import generate_programs

    task    = load_single_task('Java/1')
    task_id = get_task_id(task)
    print('📋 Task: ' + task_id)

    programs = generate_programs(get_task_prompt(task), n=2)

    print('\n--- Cleaned V1 (fed to ARDiff) ---')
    print(clean_for_ardiff(programs[0], 'SolutionV1'))
    print('\n--- Cleaned V2 (fed to ARDiff) ---')
    print(clean_for_ardiff(programs[1], 'SolutionV2'))

    print('\n🔍 Running ARDiff...')
    result = run_ardiff(programs[0], programs[1], task_id, 0)

    if result['error']:
        print('  ⚠️  Error: ' + result['error'])
    elif result['equivalent']:
        print('  ✅ EQUIVALENT')
    else:
        print('  ❌ NOT EQUIVALENT — ' + str(result['counterexample']))

    cleanup_ardiff_workspace(task_id)
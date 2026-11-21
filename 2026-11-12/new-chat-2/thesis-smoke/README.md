# LLM Code Equivalence Checking with ARDiff

Master's thesis project. A large language model generates several candidate
Java solutions for the same programming task; the candidates are grouped by
**formal equivalence**, decided by the symbolic equivalence checker
[ARDiff](https://github.com/resess/ARDiff), and candidates that disagree with
the majority are repaired with the help of ARDiff's counterexamples.

The default pipeline uses ARDiff's bounded symbolic execution and SMT
solving. The opt-in numeric verifiers encode supported expressions directly
in Z3. JVM executions independently replay counterexamples and check selected
inputs. See [Validation](#validation) and [Thesis evaluation](#thesis-evaluation).

A substantial part of the work was correcting identified sources of
false equivalence on LLM-generated code: the original tool, applied to independently written programs, could
report `EQUIVALENT` for programs that are not equivalent. The fixes are
described in [Changes to ARDiff](#changes-to-ardiff-jpf-core-and-jpf-symbc).

---

## Contents

- [How the pipeline works](#how-the-pipeline-works)
- [Repository layout](#repository-layout)
- [Requirements](#requirements)
- [Setup](#setup)
- [Running the pipeline](#running-the-pipeline)
- [Output](#output)
- [What a verdict means](#what-a-verdict-means)
- [Changes to ARDiff, jpf-core and jpf-symbc](#changes-to-ardiff-jpf-core-and-jpf-symbc)
- [Verification scope](#verification-scope)
- [Validation](#validation)
- [Thesis evaluation](#thesis-evaluation)
- [Latest results](#latest-results)
- [Known limitations](#known-limitations)
- [Rebuilding ARDiff after source changes](#rebuilding-ardiff-after-source-changes)
- [Credits](#credits)

---

## How the pipeline works

```
 benchmark task (Java method stub + examples)
        │
        ▼
 1. Generate      LLM writes N candidate programs (default N = 4)
        │
        ▼
 2. Normalize     strip comments/imports/main, brace control flow, desugar
                  for-each over arrays, put the target method first, ...
        │         (semantics-preserving source rewrites only)
        ▼
 3. Compare       ARDiff checks every pair of candidates
        │           EQUIVALENT / NOT EQUIVALENT / UNKNOWN (with a reason)
        ▼
 4. Cluster       union-find over EQUIVALENT pairs → clusters, largest first
        │
        ▼
 5. Repair        each minority cluster is sent back to the LLM together with
        │         ARDiff's counterexample and re-checked against the majority
        │         (up to MAX_ITERATIONS = 3 rounds)
        ▼
 6. Report        results JSON, per-pair ARDiff output, generated programs,
                  HTML dashboard and thesis charts
```

Preconditions: for tasks whose parameters describe the arrays (for example
`n == arr.length`), the relation is inferred from the task's own examples and
passed to ARDiff, so equivalence is checked on valid inputs only
(see [What a verdict means](#what-a-verdict-means)).

---

## Repository layout

```
run_pipeline.py          entry point: generate → cluster → repair → save
config.py                provider/model, paths, timeouts, JDK location
dashboard.py             HTML dashboard from a results file
analyze_results.py       thesis charts (results/charts/*.png)

pipeline/
  task_loader.py         benchmark loading, target-method detection,
                         precondition inference from task examples
  llm_generator.py       candidate generation (Groq / OpenAI / Anthropic / Gemini)
  ardiff_runner.py       source normalization, running ARDiff, parsing verdicts
  cluster_builder.py     pairwise ARDiff checks and union-find clustering
  feedback_loop.py       counterexample-guided repair of minority clusters
  spec_tester.py, java_compiler.py   helpers (not used for verdicts)

benchmark/
  ardiff_benchmark_v2.jsonl   the benchmark used by the pipeline (66 tasks)
  ...                         other benchmark versions

results/
  pipeline_results_<timestamp>.json   one file per pipeline run
  programs/<task>/<timestamp>/        generated and final programs
  ardiff_outputs/<task>/<timestamp>/  raw ARDiff output per pair
  charts/, dashboard_*.html

ARDiff/                  ARDiff (vendored from resess/ARDiff) with fixes
  Implementation/src/main/java/        ARDiff sources
  Implementation/target/artifacts/Implementation_jar/
                                       Implementation.jar + dependency jars
  Implementation/jpf-git/jpf-core      Java PathFinder core (with fixes)
  Implementation/jpf-git/jpf-symbc     Symbolic PathFinder (with fixes)
```

---

## Requirements

- **Windows** (paths and the bundled Z3 native libraries are set up for Windows)
- **JDK 8** (ARDiff and JPF require Java 8). Default location in `config.py`:
  `C:\Program Files\Java\jdk1.8.0_202`, or set the `JAVA_HOME` environment variable.
- **Python 3.10+** (developed with 3.12)
- Python packages:

  ```bash
  pip install groq python-dotenv matplotlib numpy
  ```

  Optional, only for the other LLM providers: `openai`, `anthropic`,
  `google-generativeai`.
- An API key for the LLM provider (Groq by default).

---

## Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/Getnetsh/llm-equivalence-thesis.git
   cd llm-equivalence-thesis
   ```

2. Create a file named `.env` in the project root with your API key. It is
   listed in `.gitignore` and must never be committed:

   ```
   GROQ_API_KEY=your_key_here
   ```

   Other providers read `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`.

3. Choose the provider in `config.py` (default):

   ```python
   ACTIVE_PROVIDER = "groq"      # model: openai/gpt-oss-120b
   ```

4. Make sure the JDK 8 path in `config.py` (`JAVA_HOME`) is correct.

ARDiff is used as prebuilt jars from `ARDiff/Implementation/target/artifacts/`
and `ARDiff/Implementation/jpf-git/*/build/`; no build step is needed to run
the pipeline.

---

## Running the pipeline

```bash
python run_pipeline.py --limit 15          # first 15 benchmark tasks
python run_pipeline.py                     # TASK_LIMIT from config.py
python run_pipeline.py --tasks Java/6 Java/8
python run_pipeline.py --limit 15 --n 4 --temp 0.5
```

| Option    | Meaning                                         | Default (config.py) |
|-----------|-------------------------------------------------|---------------------|
| `--limit` | number of benchmark tasks to run                | `TASK_LIMIT = 20`   |
| `--tasks` | run specific task IDs instead                   | all                 |
| `--n`     | candidate programs generated per task           | `LLM_N_PROGRAMS = 4`|
| `--temp`  | LLM sampling temperature                        | `0.5`               |

Runtime is dominated by ARDiff (a few seconds to 90 s per pair) and by the
LLM provider's rate limits. On the Groq free tier a 15-task run takes roughly
30–60 minutes; generation pauses automatically when a rate limit is hit.

Dashboard and charts from the latest (or a given) results file:

```bash
python dashboard.py                                   # latest results file
python dashboard.py results/pipeline_results_XXXX.json
python analyze_results.py                             # charts → results/charts/
python analyze_results.py --all                       # combine all runs
```

---

## Output

Each run writes `results/pipeline_results_<timestamp>.json`. Per task it
records the generated programs, the clusters, every ARDiff pair verdict with
its raw output and counterexample, the feedback-loop outcome, and the
precondition used (if any). The console summary looks like:

```
Tasks completed:          15/15
Total clusters:           19
Clusters agreeing with largest cluster: 19
Fixed by feedback loop:   4
ARDiff pairs — equiv:     77
ARDiff pairs — non-equiv: 6
ARDiff pairs — unclear:   7
```

`unclear` counts pairs where ARDiff returned `UNKNOWN`; the reason is stored
with each pair (for example a solver timeout or an unsupported operation).

---

## What a verdict means

The default JPF-based ARDiff comparison uses the following bounded input
domain. The opt-in numeric entry points have the domains in [Verification scope](#verification-scope).

| Aspect             | Bound                                                          |
|--------------------|----------------------------------------------------------------|
| integer inputs     | `[-100, 100]` (doubles `[-100.0, 100.0]`)                      |
| 1D array inputs    | every length `0..3`, elements in the integer range             |
| 2D array inputs    | fixed `2 x 2`                                                  |
| arrays created with a symbolic size | sizes `0..4` (larger sizes → `UNKNOWN`)       |
| loops              | JPF search depth 120 (deeper paths → `UNKNOWN`)                |
| preconditions      | relations inferred from the task's examples, e.g. `n == arr.length`, `0 <= low < arr.length` |
| integer overflow   | not modelled (integers are mathematical, as in JPF-symbc)      |

- **EQUIVALENT**: both programs return the same result on every input of this
  domain (that satisfies the precondition).
- **NOT EQUIVALENT**: ARDiff found an input in the domain on which the results
  differ (reported as a counterexample).
- **UNKNOWN**: ARDiff could not decide; the reason is always given. ARDiff
  never turns an incomplete analysis into a verdict.

Preconditions are inferred only when a relation holds in every example of
the task (at least two) **and** there is supporting evidence (varying array
lengths or a size/index-like parameter name), so an unrelated small parameter
is never restricted by accident.

---

## Changes to ARDiff, jpf-core and jpf-symbc

ARDiff was designed for comparing two versions of the same program. Applied
to independently written LLM candidates, the original tool reported
`EQUIVALENT` for non-equivalent programs in several ways. All fixes follow one
rule: **a verdict must be justified; otherwise the result is `UNKNOWN`.**

### Soundness fixes (wrong `EQUIVALENT` verdicts)

| Problem in the original tool | Fix | Where |
|---|---|---|
| Line alignment copied `return` statements and declarations from one program into the other, changing what was verified | inert placeholders (`{}`, default-initialised declarations); every padded line is tracked as own/foreign and the padded program must equal the original plus inert padding (including brace structure), otherwise the unpadded programs are compared | `ChangeExtractor.java` |
| Missing summaries for both programs were reported as `EQUIVALENT` | reported as `UNKNOWN` | `SymbolicExecutionRunner.java` |
| Uninterpreted-function abstraction dropped array writes, zeroed 2D tables, reduced strings to their length and lost loop-carried variables | a block is abstracted only if the abstraction is faithful; otherwise it stays concrete | `Instrumentation.java` |
| Helper methods were treated as identical uninterpreted functions by name | only identical, total, side-effect-free helpers stay uninterpreted | `Instrumentation.java`, `DSE.java` |
| Untranslatable path constraints were silently dropped | the summary is invalidated (`UNKNOWN`) | `SymbolicExecutionRunner.java` |
| Java `/` and `%` encoded with SMT floor semantics (wrong for negative values) | exact Java truncation semantics | `SymParserSMTLib.java`, `ProblemZ3.java` |
| Java `^` (XOR) translated as exponentiation | exact encoding (constant operand) or `UNKNOWN` | `SymParserSMTLib.java` |
| Inputs matched by parameter name between the two programs | positional input names in a shared JPF wrapper | `Instrumentation.java` |
| Paths cut by the JPF depth limit silently missing from summaries | depth-limit marker → `UNKNOWN` | `CustomSearch.java` (jpf-core) |
| Equivalence query ranged over all integers while JPF explored `[-100, 100]` | query restricted to the explored domain | `SymbolicExecutionRunner.java` |
| `LCMP` pushed the comparison result before the branch choice (path and constraints disagreed) | push after the choice | `LCMP.java` (jpf-symbc) |
| Array-theory mode lost symbolic element values and emitted store terms the parser mistranslated | concrete-length arrays with exact index case-splits | `SymbolicExecutionRunner.java` |

### Comparison integrity

The identical-source shortcut compares Java tokens and ignores formatting
and the generated top-level declaration name. Literal contents and uses of
the class name inside method bodies remain part of the comparison.

Clustering treats an equivalent path and a direct non-equivalent verdict for
the same candidates as contradictory evidence. The pipeline records the
conflicting pair indices and the original pair outputs, then skips repair for
that task. A pair with an `UNKNOWN` verdict can still be connected by a chain
of equivalence proofs on the same modeled domain. Successful repairs produce
separate output files alongside the original pair verdicts.

```powershell
python -m unittest discover -s tests -p test_ardiff_comparison_integrity.py -v
```

### Coverage improvements (fewer `UNKNOWN` / crashes)

- Shifts `<<`, `>>`, `>>>` and bitwise `&`, `|`, `^` with a constant operand,
  encoded exactly (`ProblemZ3.java`, `SymParserSMTLib.java`).
- Symbolic array sizes (`new int[n + 1][m + 1]`) case-split into concrete sizes
  (`SymbolicArraySize.java`, `NEWARRAY.java`, `MULTIANEWARRAY.java`).
- Arrays of every length `0..3` instead of exactly 3; `boolean`/`String`
  return types in the JPF wrapper.
- Division/remainder by a symbolic divisor whose concrete placeholder is 0
  no longer aborts the path (`IREM.java`, `LDIV.java`, `LREM.java`); missing
  `%` case in `solution()`.
- Enhanced for-loops, method-body replacement and misaligned GumTree edits no
  longer crash: if alignment fails, the original programs are compared
  without abstraction (`ChangeExtractor.java`, `CustomSerializer.java`).
- Abstraction is restricted to loop-free code or whole loops, which removes
  path explosions (e.g. binary search) (`Instrumentation.java`).
- Syntactically identical programs are proven equivalent directly; programs
  with different method signatures get an explicit `UNKNOWN` (`GradDiff.java`).
- Preconditions (`--pre`) supported by `Runner.java` and the JPF wrapper.

### Pipeline robustness

- ARDiff timeouts kill the whole process tree (orphaned JPF processes used to
  pile up and slow everything down).
- Only time-bounded failures are retried, once.
- Groq connection errors and server errors are retried with backoff.

---

## Validation

Two independent checks were used while fixing ARDiff. Neither is part of the
pipeline or influences any verdict.

1. **Known-answer suite**: 27 small program pairs, one per bug class, with
   known ground truth (equivalent and non-equivalent). The original ARDiff
   answered 3 of the first 12 correctly and reported 5 non-equivalent pairs
   as `EQUIVALENT`; the fixed version answers all 27 correctly.
2. **Differential oracle**: both programs of every decided pair are executed
   on 20,000 random inputs from the same domain and preconditions ARDiff
   uses. An `EQUIVALENT` verdict is wrong if any input gives different
   results; a `NOT EQUIVALENT` verdict is confirmed by a differing input.

---

## Latest results

15-task run on the fixed toolchain
(`results/pipeline_results_20261003_172055.json`):

| Metric                                  | Value |
|-----------------------------------------|-------|
| tasks completed                         | 15 / 15 |
| ARDiff pairs EQUIVALENT                 | 77 |
| ARDiff pairs NOT EQUIVALENT             | 6 |
| ARDiff pairs UNKNOWN                    | 7 |
| decided verdicts checked against the oracle | 83 / 83 |
| wrong verdicts found                    | 0 |

The 7 `UNKNOWN` pairs: 4 solver timeouts on non-linear arithmetic (Java/14,
`n % i` with a symbolic divisor) and 3 pairs where one candidate dropped a
parameter required by the task (different method signatures).

---

## Known limitations

- **Bounded checking**: see [What a verdict means](#what-a-verdict-means).
  Programs that differ only outside the domain (for example on arrays longer
  than 3 or on integer overflow) are reported `EQUIVALENT`.
- **Non-linear integer arithmetic** (multiplication/division/modulo between
  symbolic values) can exceed the 90 s timeout → `UNKNOWN`.
- **Floating-point math** such as `Math.sqrt` is not supported → `UNKNOWN`.
- **Bitwise operations on two symbolic operands** are not supported → `UNKNOWN`.
- **Collections** (`List`, `Map`, `Set`) are modelled only by their size.
- ARDiff and DSE compare `int[]` return values by nullness, length and ordered
  element values, for lengths up to 4. The comparison uses concrete
  symbolic execution of the method body and the existing bounded input model.
  A reachable longer result yields `UNKNOWN`. Other array return types and
  `void` remain unsupported.
- For methods returning `int` or `int[]`, ARDiff and DSE also compare the
  elements of caller-visible `int[]` arguments after normal completion.
  The wrapper explores null and non-null `int[]` inputs within the existing
  length bound (0 through 3 by default). It explores both distinct arrays
  and a shared array for the first two `int[]` arguments. Additional non-null
  array arguments use distinct references. A precondition that dereferences
  null is treated as false. Return-object identity and mutations on
  exceptional exits are outside this observation model.

---

## Rebuilding ARDiff after source changes

The pipeline runs the jars, so source changes must be compiled into them.
From `ARDiff/Implementation` (JDK 8):

```bash
# ARDiff
javac -encoding UTF-8 -d target/classes -cp "target/classes;target/artifacts/Implementation_jar/*" \
      src/main/java/equiv/checking/SymbolicExecutionRunner.java      # changed files
cd target/classes
jar uf ../artifacts/Implementation_jar/Implementation.jar equiv/checking/SymbolicExecutionRunner*.class
```

```bash
# jpf-symbc (from ARDiff/Implementation/jpf-git/jpf-symbc)
javac -encoding UTF-8 -d build/main -cp "build/main;build/annotations;../jpf-core/build/*;lib/*" \
      src/main/gov/nasa/jpf/symbc/numeric/solvers/ProblemZ3.java
cd build/main
jar uf ../jpf-symbc.jar gov/nasa/jpf/symbc/numeric/solvers/ProblemZ3*.class
```

jpf-core is rebuilt the same way into `jpf-git/jpf-core/build/jpf.jar`.
Do not run two ARDiff processes at the same time: JPF compiles the
instrumented classes into the shared `target/classes/instrumented` folder.

---

### Verifying bounded `int[]` returns and input mutations on Windows

Run from the repository root in PowerShell after setting `JAVA_HOME` to JDK 8.

```powershell
Push-Location ARDiff/Implementation
try {
    & "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 -d target/classes `
        -cp 'target/artifacts/Implementation_jar/*;target/classes' `
        src/main/java/DSE/DSE.java `
        src/main/java/equiv/checking/DefUseExtractor.java `
        src/main/java/equiv/checking/Instrumentation.java `
        src/main/java/equiv/checking/SymbolicExecutionRunner.java
    if ($LASTEXITCODE -ne 0) { throw 'ARDiff compilation failed' }
    & "$env:JAVA_HOME/bin/jar.exe" uf target/artifacts/Implementation_jar/Implementation.jar `
        -C target/classes DSE/DSE.class `
        -C target/classes equiv/checking/DefUseExtractor.class `
        -C target/classes equiv/checking/Instrumentation.class `
        -C target/classes equiv/checking/SymbolicExecutionRunner.class `
        -C target/classes 'equiv/checking/SymbolicExecutionRunner$SMTSummary.class'
    if ($LASTEXITCODE -ne 0) { throw 'ARDiff jar update failed' }
} finally {
    Pop-Location
}
python -m unittest discover -s tests -p 'test_ardiff_int_array*.py' -v
```

### Comparing observable fields on a bounded object

The opt-in `run_ardiff_object` API takes two Java method declarations with
one nullable record parameter and an `int` return value. Supply the record
class name and 1 through 3 distinct mutable `int` fields. The API generates
the record class and a Java adapter. It maps the initial field values to
the existing bounded symbolic inputs, calls the method with a real Java
object or null, and observes the original object's field values after a
normal return. Counterexamples use the object parameter and field names.

```python
from pipeline.ardiff_object_state import run_ardiff_object

result = run_ardiff_object(
    "public int update(State item) { if (item != null) { item.value = 17; } return 0; }",
    "public int update(State item) { return 0; }",
    "object_example", 0, class_name="State", fields=("value",),
)
print(result["counterexample"])
```

The record has a default constructor. Nested reference fields, inheritance,
multiple object arguments, and post-state on exceptional exits are outside
this model. The integration tests replay a field-difference counterexample
on Java and cover equivalent updates, local parameter reassignment, and null.

```powershell
python -m unittest discover -s tests -p 'test_ardiff_*.py' -v
```

### Comparing bounded ordered lists

The opt-in `run_ardiff_list` API accepts two Java method declarations
returning `int` and taking a single `List<Integer>`. It constructs a real
`ArrayList<Integer>` for each non-null input and observes the method result
and the caller's list contents in order after normal completion. It explores
input lengths 0 through 3, with non-null integer elements in the existing
symbolic domain. A reachable post-state length above 3 yields `UNKNOWN`.

```python
from pipeline.ardiff_list_state import run_ardiff_list

result = run_ardiff_list(
    "public int pick(List<Integer> xs) { return xs != null && xs.size() >= 2 ? xs.get(0) : 0; }",
    "public int pick(List<Integer> xs) { return xs != null && xs.size() >= 2 ? xs.get(1) : 0; }",
    "list_example", 0,
)
print(result["counterexample"])
```

The validated operation set covers `size()`, `get()` at fixed indices,
and `add(Integer)`. Null elements, boxed reference identity, other list
implementations, and post-state on exceptional exits are outside this
model. Rebuild ARDiff with the Windows instructions above before running
the integration suite.

### Comparing bounded string contents

The opt-in `run_ardiff_string` API compares two Java method declarations
returning `int` and taking one `String`. Inputs are null or strings of
length 0 through 3 over printable ASCII (code units 32 through 126).
The adapter constructs real Java strings. The JPF peer preserves symbolic
character attributes when it constructs a string slice and reads a
character. ARDiff uses the JPF installation bundled with its checkout.

```python
from pipeline.ardiff_string_state import run_ardiff_string

first = "public int pick(String s) { return s != null && s.length() >= 2 ? s.charAt(0) : 0; }"
second = first.replace("charAt(0)", "charAt(1)")
print(run_ardiff_string(first, second, "string_example", 0)["counterexample"])
```

Supported operations on the input are null checks, `length()`, and
`charAt()` with a fixed integer index, including out-of-bounds exceptions.
Other uses of the string parameter yield `UNKNOWN`.

Rebuild ARDiff with the Windows instructions above. From the repository root,
also rebuild the updated JPF peer using JDK 8:

```powershell
Push-Location ARDiff/Implementation/jpf-git/jpf-core
try {
    & "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 `
        -cp 'build/main;build/annotations;build/peers' -d build/peers `
        src/peers/gov/nasa/jpf/vm/JPF_java_lang_String.java
    if ($LASTEXITCODE -ne 0) { throw 'JPF string peer compilation failed' }
    & "$env:JAVA_HOME/bin/jar.exe" uf build/jpf.jar `
        -C build/peers gov/nasa/jpf/vm/JPF_java_lang_String.class
    if ($LASTEXITCODE -ne 0) { throw 'JPF jar update failed' }
} finally {
    Pop-Location
}
python -m unittest discover -s tests -p test_ardiff_string_state.py -v
```

### Checking exact Java int arithmetic

The opt-in `run_ardiff_int32` API compares side-effect-free methods whose
body is a single `return` expression, with scalar `int` parameters and
an `int` return type. Z3 uses 32-bit bit vectors for every input and
intermediate value. The verifier compares outputs over the full signed
`int` domain, with arguments aligned by position.

Supported expressions include decimal int literals, `Integer.MIN_VALUE`
and `Integer.MAX_VALUE`, addition, subtraction, multiplication, unary sign,
bitwise operations, Java shifts, signed comparisons, and conditional
expressions. Division, remainder, calls, floating-point operations, and
multi-statement bodies yield `UNKNOWN`. This entry point is separate from
the existing bounded JPF pipeline.

```python
from pipeline.ardiff_int32 import run_ardiff_int32

result = run_ardiff_int32(
    "int check(int x) { return x + 1 > x ? 1 : 0; }",
    "int check(int x) { return 1; }",
)
print(result["counterexample"])
```

From the repository root, build the verifier using JDK 8 and run the
overflow-boundary tests:

```powershell
Push-Location ARDiff/Implementation
try {
    & "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 `
        -cp 'target/artifacts/Implementation_jar/*;target/classes' -d target/classes `
        src/main/java/equiv/checking/Int32Equivalence.java
    if ($LASTEXITCODE -ne 0) { throw 'Int32 verifier compilation failed' }
    & "$env:JAVA_HOME/bin/jar.exe" uf target/artifacts/Implementation_jar/Implementation.jar `
        -C target/classes equiv/checking/Int32Equivalence.class `
        -C target/classes 'equiv/checking/Int32Equivalence$1.class'
    if ($LASTEXITCODE -ne 0) { throw 'ARDiff jar update failed' }
} finally {
    Pop-Location
}
python -m unittest discover -s tests -p test_ardiff_int32.py -v
```

### Checking strict Java double arithmetic

The opt-in `run_ardiff_float64` API accepts `strictfp` methods with one
return expression, scalar `double` parameters, and a `double` return
value. Z3 models binary64 arithmetic using round-to-nearest, ties-to-even.
The input domain includes signed zeros, subnormal numbers, infinities,
and NaN. Output comparison follows Java's `Double.doubleToLongBits`:
signed zeros are distinct and NaN payloads are canonicalized. Java's
`==` and relational operators inside the method retain their numerical
semantics. Counterexamples print exact hexadecimal values for finite
numbers and include the solver's input and output bits in `raw_output`.

The supported subset includes decimal double literals, standard `Double`
constants, unary sign, addition, subtraction, multiplication, division,
comparisons, conditional expressions, `Math.abs(double)`,
`Double.isNaN(double)`, and `Double.isInfinite(double)`. Remainder,
raw-bit operations, other library calls, and multi-statement bodies yield
`UNKNOWN`.

```python
from pipeline.ardiff_float64 import run_ardiff_float64

result = run_ardiff_float64(
    "strictfp double check(double x) { return x + 0.0; }",
    "strictfp double check(double x) { return x; }",
)
print(result["counterexample"])
```

From the repository root, build the verifier using JDK 8:

```powershell
Push-Location ARDiff/Implementation
try {
    & "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 `
        -cp 'target/artifacts/Implementation_jar/*;target/classes' -d target/classes `
        src/main/java/equiv/checking/Float64Equivalence.java
    if ($LASTEXITCODE -ne 0) { throw 'Float64 verifier compilation failed' }
    & "$env:JAVA_HOME/bin/jar.exe" uf target/artifacts/Implementation_jar/Implementation.jar `
        -C target/classes equiv/checking/Float64Equivalence.class `
        -C target/classes 'equiv/checking/Float64Equivalence$1.class'
    if ($LASTEXITCODE -ne 0) { throw 'ARDiff jar update failed' }
} finally {
    Pop-Location
}
python -m unittest discover -s tests -p test_ardiff_float64.py -v
```

## Verification scope

| Task | Implemented observation | Domain and limits |
|---|---|---|
| 1. Array results | Nullness, length, and ordered elements of returned `int[]` | Returned lengths 0–4. A reachable longer result yields `UNKNOWN`. |
| 2. Reference state | Caller-visible `int[]` elements after normal completion and explicitly named fields on a generated record-shaped Java class | Nullable arrays of length 0–3 by default. The first two array arguments may share a reference. The opt-in object API models one nullable input with 1–3 mutable `int` fields. |
| 3. Collections and strings | Ordered list post-state and a method's integer return. String character observations and integer return | Opt-in APIs. Nullable `ArrayList<Integer>` inputs of length 0–3 with non-null elements. Nullable printable-ASCII strings of length 0–3 support null checks, `length()`, and fixed-index `charAt()`. |
| 4. Numeric semantics | Exact Java `int` wraparound and strict binary64 results under `Double.doubleToLongBits` | Opt-in numeric APIs cover the full input value domain for the supported single-return expression fragments. The floating-point observation distinguishes signed zero and canonicalizes NaN payloads. |

A verdict is relative to its input domain, supported operations, and observable
outputs. The JPF-based checks also depend on their search bounds and modeled
library behavior. For reference-state comparisons, the observation currently
covers normal completion. Aliasing beyond the modeled array pair, nested object
graphs, and mutations on exceptional exits remain open.

The repository contains the focused tests under `tests/test_ardiff_*.py`.
Build both numeric verifiers and the modified JPF peer using the instructions
above before running the full suite:

```powershell
python -m unittest discover -s tests -p 'test_ardiff_*.py' -v
```

## Thesis evaluation

### Optional benchmark-reference evaluation

The default thesis workflow generates independent Java candidates from the
same natural-language prompt, compares the candidates pairwise with ARDiff,
and uses their behavioral differences as repair feedback. The benchmark
supplies programming tasks. Default runs use generated candidates for
comparison and repair.

An optional evaluation condition scores candidates against the supplied
benchmark solution after repair. Enable it explicitly:

```powershell
python run_pipeline.py --tasks Java/1 --score-benchmark-reference
```

In that evaluation condition, the pipeline reconstructs the benchmark's canonical Java method from its
declaration and solution body. It compiles and runs the supplied JVM tests
with assertions enabled before accepting that method as a reference. ARDiff
then compares each initial and final cluster representative with the checked
reference using the same target method and precondition as clustering.
Repeated source text is scored once per task. Reference scoring runs after
the repair loop, and the canonical solution is never sent to the model.

The results JSON records the JVM check at
`tasks[].reference_evaluation.validation` and the bounded verdicts at
`tasks[].final_results[].reference_evaluation.initial` and `.final`.
Each comparison retains its solver output and any counterexample. A missing
or failed reference check, or an inconclusive solver comparison, gives an
`UNKNOWN` score. Passing the supplied tests qualifies the reference for
this experiment. The strength of the result still depends on the reference,
the modeled input domain, and the verifier's observable behavior.

In both modes, the `passed` and `clusters_fixed_by_feedback` fields describe
agreement with the largest generated cluster. The independent
`summary.reference_repairs` counters use attempted repairs as the
denominator. They report equivalent, non-equivalent, and unknown outcomes,
along with repairs that matched the cluster while disagreeing with the
reference. A correction against the reference requires an initial
non-equivalence verdict and a final equivalence verdict.

```powershell
python -m unittest discover -s tests -p test_ardiff_reference_evaluation.py -v
```

### Reproducible numeric pilot

The numeric boundary panel compares solver verdicts with an independently
compiled Java program on eight known-answer pairs. It evaluates four
`int` pairs on eight inputs and four `double` pairs on twelve inputs.
It also checks both JVM outputs for every solver-generated witness. The
panel yielded four equivalent and four non-equivalent verdicts, and all four
witnesses reproduced. A finite panel can refute an equivalence claim or
check a witness. Agreement on the panel alone gives evidence limited to the
sampled inputs.

```powershell
python -m unittest discover -s tests -p test_ardiff_numeric_boundary_panel.py -v
```

### Next research improvements

| Priority | Improvement | Evidence to collect |
|---|---|---|
| 1 | Build a versioned, held-out corpus of equivalent pairs and semantic mutants, grouped by Java feature and task. Include hard cases that exercise overflow, exceptions, null, aliasing, ordering, and rounding. | Publish task IDs, pair labels and how they were established, input domains, observation rules, seeds, and exact replay commands. |
| 2 | Compare the upstream verifier, the current verifier, and feature-disabled variants on matched pairs. Use common bounds and observables for head-to-head results. Report newly covered semantics separately. | Record decisions, false equivalences, false non-equivalences, `UNKNOWN` reasons, witness replay outcomes, and wall-clock time under a fixed budget. |
| 3 | Measure whether formal feedback helps repair. Assign the same faulty candidates to no-feedback, raw-counterexample, and structured-counterexample conditions. Hold the model, prompt budget, and repair attempts fixed. | Evaluate repairs against independently checked references. Report paired repair-rate differences and confidence intervals resampled by task, with `UNKNOWN` and timeouts visible in the denominators. |
| 4 | Extend the observation model only after measuring where it abstains or disagrees. Start with caller-visible state on exceptional exits and numeric operations that can throw. | Add paired known-answer cases for every new rule, validate counterexamples on the JVM, and compare the increase in decision coverage with the change in incorrect-verdict rate. |

The smoke and regression suites establish known-answer behavior for their
fixtures. A thesis-level comparison needs the held-out corpus, reproducible
baseline runs, and independent repair scoring described above.

## Credits

- **ARDiff**: S. Badihi, F. Akinotcho, Y. Li, J. Rubin. *ARDiff: Scaling
  Program Equivalence Checking via Iterative Abstraction and Refinement of
  Common Code.* ESEC/FSE 2020. Source: <https://github.com/resess/ARDiff>
  (MIT license, see `ARDiff/LICENSE`).
- **Java PathFinder** and **Symbolic PathFinder** (NASA), **GumTree**,
  **JavaParser**, **Z3** (Microsoft Research), used through ARDiff.

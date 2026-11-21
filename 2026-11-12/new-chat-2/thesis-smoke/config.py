import os
import sys
from dotenv import load_dotenv

# Every module in this pipeline prints emoji status markers (✅, 🔬, 📊, ...).
# On Windows the default console codepage is cp1252, which cannot encode
# them, so the very first such print() crashes the whole run with a
# UnicodeEncodeError. Force UTF-8 stdout/stderr here — config.py is the
# first local import of every pipeline module, so this runs before any
# emoji reaches the console.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

load_dotenv()

# ──────────────────────────────────────────
#  ✅ CHANGE ONLY THIS LINE TO SWITCH MODEL
# ──────────────────────────────────────────
ACTIVE_PROVIDER = "groq"   # options: "groq" | "openai" | "anthropic" | "gemini"

# ──────────────────────────────────────────
#  LLM SETTINGS — auto-set based on ACTIVE_PROVIDER
# ──────────────────────────────────────────
if ACTIVE_PROVIDER == "groq":
    LLM_PROVIDER = "groq"
    # llama-3.3-70b-versatile was decommissioned by Groq on 2026-08-16.
    # openai/gpt-oss-120b is Groq's own recommended migration target for it.
    LLM_MODEL    = "openai/gpt-oss-120b"

elif ACTIVE_PROVIDER == "openai":
    LLM_PROVIDER = "openai"
    LLM_MODEL    = "gpt-4o"

elif ACTIVE_PROVIDER == "anthropic":
    LLM_PROVIDER = "anthropic"
    LLM_MODEL    = "claude-sonnet-4-6"

elif ACTIVE_PROVIDER == "gemini":
    LLM_PROVIDER = "gemini"
    LLM_MODEL    = "models/gemini-2.5-flash"

else:
    raise ValueError(f"Unknown ACTIVE_PROVIDER: '{ACTIVE_PROVIDER}'. Choose: groq | openai | anthropic | gemini")

LLM_TEMPERATURE     = 0.8
LLM_N_PROGRAMS      = 4

# API KEYS — loaded from .env
OPENAI_API_KEY      = os.getenv("OPENAI_API_KEY")
ANTHROPIC_API_KEY   = os.getenv("ANTHROPIC_API_KEY")
GROQ_API_KEY        = os.getenv("GROQ_API_KEY")
GEMINI_API_KEY      = os.getenv("GEMINI_API_KEY")

# ──────────────────────────────────────────
#  PIPELINE SETTINGS
# ──────────────────────────────────────────
MAX_ITERATIONS      = 3
# LLM temperature of repair attempt 1, 2, 3: the first attempt applies the
# counterexample conservatively; each failed attempt explores more freely.
REPAIR_TEMPERATURES = [0.3, 0.5, 0.8]
MIN_CLUSTER_AGREE   = 2

TASK_LIMIT          = 20  # Set to None to run ALL compatible tasks

# ──────────────────────────────────────────
#  ARDIFF EXTENDED TYPE SUPPORT
# ──────────────────────────────────────────
ARDIFF_SUPPORTED_TYPES = {
    # primitive scalars
    "int", "long", "double", "float", "boolean", "char", "byte", "short",
    # boxed types
    "Integer", "Long", "Double", "Float", "Boolean", "Character", "Byte", "Short",
    # String
    "String",
    # 1D arrays
    "int[]", "long[]", "double[]", "float[]", "boolean[]", "char[]", "byte[]", "short[]",
    # 2D arrays
    "int[][]", "long[][]", "double[][]", "float[][]", "char[][]", "byte[][]", "short[][]",
    # object arrays
    "String[]",
    # collections
    "List", "ArrayList", "LinkedList",
    "Map", "HashMap", "LinkedHashMap", "TreeMap",
    "Set", "HashSet", "LinkedHashSet", "TreeSet",
}

# ──────────────────────────────────────────
#  PATHS
# ──────────────────────────────────────────
BASE_DIR                  = os.path.dirname(os.path.abspath(__file__))
BENCHMARK_FILE            = os.path.join(BASE_DIR, "benchmark", "ardiff_benchmark_v2.jsonl")
RESULTS_DIR               = os.path.join(BASE_DIR, "results")
LOGS_DIR                  = os.path.join(RESULTS_DIR, "logs")
METRICS_FILE              = os.path.join(RESULTS_DIR, "metrics.json")
WORKSPACE_DIR             = os.path.join(BASE_DIR, "workspace")

# ARDiff paths
ARDIFF_DIR                = os.path.join(BASE_DIR, "ARDiff")
ARDIFF_IMPLEMENTATION_DIR = os.path.join(BASE_DIR, "ARDiff", "Implementation")
ARDIFF_JAR                = os.path.join(BASE_DIR, "ARDiff", "Implementation", "target", "artifacts", "Implementation_jar", "Implementation.jar")
ARDIFF_DEPS_DIR           = os.path.join(BASE_DIR, "ARDiff", "Implementation", "target", "artifacts", "Implementation_jar")
ARDIFF_JPF_DIR            = os.path.join(BASE_DIR, "ARDiff", "Implementation", "jpf-git")
ARDIFF_Z3_LIB_DIR         = os.path.join(BASE_DIR, "ARDiff", "Implementation", "jpf-git", "jpf-symbc", "lib")

# ──────────────────────────────────────────
#  JAVA SETTINGS
# ──────────────────────────────────────────
JAVA_HOME           = os.getenv("JAVA_HOME", r"C:\Program Files\Java\jdk1.8.0_202")
JAVAC_PATH          = os.path.join(JAVA_HOME, "bin", "javac")
JAVA_PATH           = os.path.join(JAVA_HOME, "bin", "java")
COMPILE_TIMEOUT     = 60  # was 30s — observed spurious timeouts under system
                          # load; compile_java() now also handles a timeout
                          # gracefully (returns an error instead of crashing
                          # the whole task) and cluster_builder.py correctly
                          # retries it as transient rather than deterministic.
RUN_TIMEOUT         = 15

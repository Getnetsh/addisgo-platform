import os
import sys
import re

# MUST be before any local imports
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from config import (
    LLM_PROVIDER,
    LLM_MODEL,
    LLM_TEMPERATURE,
    LLM_N_PROGRAMS,
    OPENAI_API_KEY,
    ANTHROPIC_API_KEY,
    GEMINI_API_KEY,
)


def build_prompt(task_prompt: str) -> str:
    instruction = (
        "Complete the following Java method. "
        "Return ONLY the fully completed Java class. "
        "No explanation, no markdown, no code blocks. "
        "The class must be named Solution and be complete and compilable. "
        "Do NOT include any comments, Javadoc, or inline comments in the code. "
        "Use only index-based for loops (for (int i=0; i<arr.length; i++)), "
        "never enhanced for-each loops (for (int x : arr)). "
        "Do NOT declare a local variable to store array length — use arr.length inline. "
        "IMPORTANT: Always use exactly these parameter names: "
        "name 1D array parameters 'arr', 2D array parameters 'matrix', "
        "and any scalar (non-array) integer parameter 'weight'. "
        "Never use other names for method parameters."
    )
    return instruction + "\n\n" + task_prompt


def clean_program(code: str) -> str:
    """
    Normalize LLM-generated Java code so ARDiff can always compile it.

    Fixes:
      1. Strip markdown code fences (```java ... ``` or ``` ... ```)
      2. Normalize 'public class Solution' -> 'class Solution'
      3. Remove any main() method the LLM added (ARDiff does not want it)
      4. Strip any leading/trailing blank lines
    """
    # 1. Remove markdown code fences
    code = re.sub(r"```(?:java)?\s*", "", code)
    code = re.sub(r"```", "", code)

    # 2. Normalize class declaration — ARDiff requires exactly 'class Solution'
    code = re.sub(r"\bpublic\s+class\s+Solution\b", "class Solution", code)

    # 3. Remove main() method block — find it and strip the whole brace-balanced block
    code = _remove_main_method(code)

    # 4. Clean up whitespace
    code = code.strip()

    return code


def _remove_main_method(code: str) -> str:
    """
    Remove the public static void main(String[] args) { ... } block
    from a Java class body, handling nested braces correctly.
    """
    # Find the start of the main method signature
    pattern = re.compile(
        r'[ \t]*public\s+static\s+void\s+main\s*\(\s*String\s*\[\s*\]\s*\w+\s*\)\s*\{'
    )
    match = pattern.search(code)
    if not match:
        return code

    start = match.start()
    # Find the opening brace position
    brace_pos = code.index('{', match.start() + len(match.group()) - 1)

    # Walk forward counting braces to find the matching closing brace
    depth = 0
    end = brace_pos
    for i in range(brace_pos, len(code)):
        if code[i] == '{':
            depth += 1
        elif code[i] == '}':
            depth -= 1
            if depth == 0:
                end = i + 1
                break

    # Remove the entire main method block
    code = code[:start] + code[end:]
    return code


# Groq API keys: GROQ_API_KEY plus optional GROQ_API_KEY_2 .. GROQ_API_KEY_9
# from .env. On a rate limit the call moves to the next key that is not
# limited, and only waits when every key is. Keys are never printed.
_groq_blocked_until = {}
_groq_current = [0]


def _groq_api_keys() -> list:
    names = ["GROQ_API_KEY"] + [f"GROQ_API_KEY_{i}" for i in range(2, 10)]
    return [os.getenv(n) for n in names if os.getenv(n)]


def _retry_after_seconds(msg: str) -> float:
    m = re.search(r"try again in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s", msg)
    if not m:
        return 60.0
    h, mins, s = m.group(1), m.group(2), m.group(3)
    return int(h or 0) * 3600 + int(mins or 0) * 60 + float(s) + 5


def groq_chat(messages: list, temperature: float) -> str:
    """One Groq chat completion with key rotation on rate limits and
    exponential backoff on transient network/server errors."""
    from groq import Groq, APIConnectionError, APITimeoutError, InternalServerError
    import time

    keys = _groq_api_keys()
    if not keys:
        raise RuntimeError("No Groq API key: set GROQ_API_KEY in .env")
    transient = 0
    while True:
        now = time.time()
        usable = [i for i in range(len(keys)) if _groq_blocked_until.get(i, 0) <= now]
        if not usable:
            wait = min(_groq_blocked_until.values()) - now + 1
            print(f"  ⏳ All {len(keys)} Groq key(s) rate-limited — waiting {wait:.0f}s...", flush=True)
            time.sleep(wait)
            continue
        if _groq_current[0] not in usable:
            _groq_current[0] = usable[0]
        idx = _groq_current[0]
        try:
            response = Groq(api_key=keys[idx]).chat.completions.create(
                model=LLM_MODEL, temperature=temperature, messages=messages)
            return (response.choices[0].message.content or "").strip()
        except (APIConnectionError, APITimeoutError, InternalServerError) as e:
            transient += 1
            if transient > 5:
                raise
            wait = min(5 * (2 ** (transient - 1)), 60)
            print(f"  ⏳ {type(e).__name__} — retrying in {wait}s ({transient}/5)...", flush=True)
            time.sleep(wait)
        except Exception as e:
            msg = str(e)
            if "rate_limit_exceeded" not in msg and "429" not in msg:
                raise
            wait = _retry_after_seconds(msg)
            _groq_blocked_until[idx] = time.time() + wait
            others = [i for i in range(len(keys))
                      if i != idx and _groq_blocked_until.get(i, 0) <= time.time()]
            if others:
                _groq_current[0] = others[0]
                print(f"  🔑 Groq key {idx + 1}/{len(keys)} rate-limited ({wait:.0f}s) — "
                      f"switching to key {others[0] + 1}", flush=True)


def generate_with_groq(prompt: str, n: int, temperature: float) -> list[str]:
    messages = [
        {"role": "system",
         "content": "You are an expert Java programmer. Complete the given Java method. "
                    "Return ONLY valid Java code, nothing else."},
        {"role": "user", "content": prompt},
    ]
    programs = []
    for i in range(n):
        programs.append(clean_program(groq_chat(messages, temperature)))
        print(f"  ✅ Generated program {i + 1}/{n}")
    return programs


def generate_with_openai(prompt: str, n: int, temperature: float) -> list[str]:
    from openai import OpenAI

    client = OpenAI(api_key=OPENAI_API_KEY)

    programs = []
    for i in range(n):
        response = client.chat.completions.create(
            model=LLM_MODEL,
            temperature=temperature,
            messages=[
                {
                    "role": "system",
                    "content": "You are an expert Java programmer. Complete the given Java method. Return ONLY valid Java code, nothing else."
                },
                {
                    "role": "user",
                    "content": prompt
                }
            ]
        )
        raw = response.choices[0].message.content.strip()
        programs.append(clean_program(raw))
        print(f"  ✅ Generated program {i + 1}/{n}")

    return programs


def generate_with_anthropic(prompt: str, n: int, temperature: float) -> list[str]:
    import anthropic

    client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)

    programs = []
    for i in range(n):
        response = client.messages.create(
            model=LLM_MODEL,
            max_tokens=1024,
            temperature=temperature,
            system="You are an expert Java programmer. Complete the given Java method. Return ONLY valid Java code, nothing else.",
            messages=[
                {"role": "user", "content": prompt}
            ]
        )
        raw = response.content[0].text.strip()
        programs.append(clean_program(raw))
        print(f"  ✅ Generated program {i + 1}/{n}")

    return programs


def generate_with_gemini(prompt: str, n: int, temperature: float) -> list[str]:
    import google.generativeai as genai

    genai.configure(api_key=GEMINI_API_KEY)
    model = genai.GenerativeModel(
        model_name=LLM_MODEL,
        system_instruction=(
            "You are an expert Java programmer. "
            "Complete the given Java method. Return ONLY valid Java code, nothing else."
        )
    )

    programs = []
    for i in range(n):
        response = model.generate_content(
            prompt,
            generation_config=genai.GenerationConfig(temperature=temperature)
        )
        raw = response.text.strip()
        programs.append(clean_program(raw))
        print(f"  ✅ Generated program {i + 1}/{n}")

    return programs


def generate_programs(
    task_prompt: str,
    n: int = LLM_N_PROGRAMS,
    temperature: float = LLM_TEMPERATURE,
    provider: str = LLM_PROVIDER,
) -> list[str]:
    """
    Main function — generate n Java programs for a given task prompt.
    """
    prompt = build_prompt(task_prompt)
    print(f"  🤖 Generating {n} programs [{provider} / {LLM_MODEL} / temp={temperature}]...")

    if provider == "groq":
        return generate_with_groq(prompt, n, temperature)
    elif provider == "openai":
        return generate_with_openai(prompt, n, temperature)
    elif provider == "anthropic":
        return generate_with_anthropic(prompt, n, temperature)
    elif provider == "gemini":
        return generate_with_gemini(prompt, n, temperature)
    else:
        raise ValueError(f"Unknown provider: {provider}. Use 'groq', 'openai', 'anthropic' or 'gemini'.")


# ──────────────────────────────────────────────────────────────
#  QUICK TEST — python.exe pipeline/llm_generator.py
# ──────────────────────────────────────────────────────────────
if __name__ == "__main__":
    from task_loader import load_single_task, get_task_prompt, get_task_id

    task = load_single_task("Java/0")
    print(f"📋 Task: {get_task_id(task)}")

    programs = generate_programs(
        task_prompt=get_task_prompt(task),
        n=2,
        temperature=0.8
    )

    print(f"\n✅ Got {len(programs)} programs\n")
    for i, prog in enumerate(programs):
        print(f"--- Program {i + 1} ---")
        print(prog)
        print()
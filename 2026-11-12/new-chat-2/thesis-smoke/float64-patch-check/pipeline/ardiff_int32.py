"""Opt-in comparison of Java int expressions across their full 32-bit domain."""

from pipeline.ardiff_numeric import run_numeric_verifier


def run_ardiff_int32(method_a: str, method_b: str) -> dict:
    """Compare single-return Java int methods, with arguments aligned by position."""
    return run_numeric_verifier(method_a, method_b, tool="ARDiff int32",
                                java_class="Int32Equivalence", value_pattern=r"-?\d+")

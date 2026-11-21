"""Opt-in comparison of strict Java double expressions."""

import math
import struct

from pipeline.ardiff_numeric import run_numeric_verifier


def _display_double(bits: str) -> str:
    value, = struct.unpack(">d", bytes.fromhex(bits))
    if math.isnan(value):
        return "NaN"
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    return value.hex()


def run_ardiff_float64(method_a: str, method_b: str) -> dict:
    """Compare strictfp single-return methods over the binary64 value domain."""
    return run_numeric_verifier(method_a, method_b, tool="ARDiff float64",
                                java_class="Float64Equivalence", value_pattern="[0-9a-f]{16}",
                                display_value=_display_double)

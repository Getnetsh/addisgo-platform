package gov.nasa.jpf.symbc.bytecode;

import gov.nasa.jpf.symbc.numeric.*;
import gov.nasa.jpf.vm.ChoiceGenerator;
import gov.nasa.jpf.vm.Instruction;
import gov.nasa.jpf.vm.StackFrame;
import gov.nasa.jpf.vm.ThreadInfo;

/**
 * Symbolic D2I / D2L / F2I / F2L: a cast truncates toward zero.
 *
 * The original bytecodes posted "x == i", which only admits inputs on which
 * x happens to be integral: every other input silently lost its path, so a
 * summary could miss behaviour and two different programs looked equivalent
 * (e.g. (int)(a * 0.5) vs. (a + 1) / 2 for odd a). Here the result i is
 * constrained exactly, split on the sign of x:
 *   x >= 0:  i <= x < i + 1
 *   x <  0:  i - 1 < x <= i
 * with r == i an exact real copy of i (a "mixed" constraint).
 * NaN and values outside the int/long range are not modelled.
 */
final class SymbolicTruncation {

    private SymbolicTruncation() {}

    static Instruction execute(Instruction insn, ThreadInfo th, RealExpression x,
                               boolean wideInput, boolean wideResult) {
        if (!th.isFirstStepInsn()) { // first time around: branch on the sign of x
            PCChoiceGenerator cg = new PCChoiceGenerator(2);
            cg.setOffset(insn.getPosition());
            cg.setMethodName(insn.getMethodInfo().getFullName());
            th.getVM().getSystemState().setNextChoiceGenerator(cg);
            return insn;
        }
        ChoiceGenerator<?> curCg = th.getVM().getSystemState().getChoiceGenerator();
        assert (curCg instanceof PCChoiceGenerator) : "expected PCChoiceGenerator, got: " + curCg;
        PCChoiceGenerator cg = (PCChoiceGenerator) curCg;
        boolean negative = cg.getNextChoice() == 1;

        ChoiceGenerator<?> prevCg = cg.getPreviousChoiceGeneratorOfType(PCChoiceGenerator.class);
        PathCondition pc = (prevCg == null) ? new PathCondition()
                                            : ((PCChoiceGenerator) prevCg).getCurrentPC();
        pc.setLineNumber(insn.getLineNumber());

        StackFrame sf = th.getModifiableTopFrame();
        double v = wideInput ? sf.popDouble() : sf.popFloat();

        long lo = wideResult ? Long.MIN_VALUE : Integer.MIN_VALUE;
        long hi = wideResult ? Long.MAX_VALUE : Integer.MAX_VALUE;
        SymbolicInteger i = new SymbolicInteger(lo, hi);
        SymbolicReal r = new SymbolicReal((double) lo, (double) hi);

        pc._addDet(Comparator.EQ, r, i);
        if (!negative) {
            pc._addDet(Comparator.GE, x, 0.0);
            pc._addDet(Comparator.LE, r, x);
            pc._addDet(Comparator.LT, x, r._plus(1.0));
        } else {
            pc._addDet(Comparator.LT, x, 0.0);
            pc._addDet(Comparator.LT, r._minus(1.0), x);
            pc._addDet(Comparator.LE, x, r);
        }

        if (wideResult) {
            sf.pushLong((long) v);
            sf.setLongOperandAttr(i);
        } else {
            sf.push((int) v);
            sf.setOperandAttr(i);
        }

        if (!pc.simplify()) { // not satisfiable
            th.getVM().getSystemState().setIgnored(true);
        } else {
            cg.setCurrentPC(pc);
        }
        return insn.getNext(th);
    }
}

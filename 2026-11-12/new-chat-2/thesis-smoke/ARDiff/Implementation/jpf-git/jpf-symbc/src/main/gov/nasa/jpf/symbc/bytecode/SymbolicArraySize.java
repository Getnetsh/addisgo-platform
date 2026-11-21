package gov.nasa.jpf.symbc.bytecode;

import gov.nasa.jpf.symbc.numeric.Comparator;
import gov.nasa.jpf.symbc.numeric.IntegerExpression;
import gov.nasa.jpf.symbc.numeric.PCChoiceGenerator;
import gov.nasa.jpf.symbc.numeric.PathCondition;
import gov.nasa.jpf.symbc.string.SymbolicLengthInteger;
import gov.nasa.jpf.vm.ChoiceGenerator;
import gov.nasa.jpf.vm.Instruction;
import gov.nasa.jpf.vm.StackFrame;
import gov.nasa.jpf.vm.ThreadInfo;

/**
 * Array allocation with symbolic dimensions (NEWARRAY / MULTIANEWARRAY).
 *
 * Each symbolic dimension d is split into the cases d < 0 (Java throws
 * NegativeArraySizeException), d == 0 .. maxSize, and d > maxSize. The last
 * case is beyond the exploration bound: the path is not explored, and a marker
 * is printed so ARDiff reports UNKNOWN rather than treating the summary as
 * complete. maxSize comes from the JPF property symbolic.max_array_size.
 */
final class SymbolicArraySize {
    static final String BOUND_MARKER = "[ARDIFF] symbolic array size exceeds bound";

    /** Outcome of resolving the dimensions on the current path. */
    static final class Resolution {
        Instruction next;      // non-null: return this from execute() as is
        int[] lengths;         // concrete dimensions to allocate otherwise
    }

    private SymbolicArraySize() {}

    static boolean anySymbolic(StackFrame sf, int dims) {
        for (int i = 0; i < dims; i++) {
            Object attr = sf.getOperandAttr(i);
            if (attr instanceof IntegerExpression && !(attr instanceof SymbolicLengthInteger)) return true;
        }
        return false;
    }

    /**
     * Pops the dimension operands (dimension 0 is deepest on the stack) once a
     * case has been chosen; on the first visit registers the choice generator.
     */
    static Resolution resolve(Instruction insn, ThreadInfo ti, int dims, String exceptionIfNegative) {
        StackFrame sf = ti.getModifiableTopFrame();
        int maxSize = ti.getVM().getConfig().getInt("symbolic.max_array_size", 4);
        int perDim = maxSize + 3;
        Resolution res = new Resolution();

        int symbolicDims = 0;
        for (int i = 0; i < dims; i++) {
            Object attr = sf.getOperandAttr(i);
            if (attr instanceof IntegerExpression && !(attr instanceof SymbolicLengthInteger)) symbolicDims++;
        }

        if (!ti.isFirstStepInsn()) {
            int choices = 1;
            for (int i = 0; i < symbolicDims; i++) choices *= perDim;
            PCChoiceGenerator cg = new PCChoiceGenerator(choices);
            cg.setOffset(insn.getPosition());
            cg.setMethodName(insn.getMethodInfo().getFullName());
            ti.getVM().getSystemState().setNextChoiceGenerator(cg);
            res.next = insn;
            return res;
        }

        ChoiceGenerator<?> current = ti.getVM().getSystemState().getChoiceGenerator();
        assert current instanceof PCChoiceGenerator : "expected PCChoiceGenerator, got: " + current;
        PCChoiceGenerator cg = (PCChoiceGenerator) current;
        int choice = (Integer) cg.getNextChoice();
        ChoiceGenerator<?> prev = cg.getPreviousChoiceGeneratorOfType(PCChoiceGenerator.class);
        PathCondition pc = (prev == null) ? new PathCondition() : ((PCChoiceGenerator) prev).getCurrentPC();

        boolean negative = false, tooLarge = false;
        int[] lengths = new int[dims];
        for (int i = 0; i < dims; i++) {
            int offset = dims - 1 - i;
            Object attr = sf.getOperandAttr(offset);
            if (attr instanceof SymbolicLengthInteger) {
                lengths[i] = (int) ((SymbolicLengthInteger) attr).solution;
            } else if (attr instanceof IntegerExpression) {
                IntegerExpression d = (IntegerExpression) attr;
                int c = choice % perDim;
                choice /= perDim;
                if (c == 0) {
                    pc._addDet(Comparator.LT, d, 0);
                    negative = true;
                } else if (c <= maxSize + 1) {
                    pc._addDet(Comparator.EQ, d, c - 1);
                    lengths[i] = c - 1;
                } else {
                    pc._addDet(Comparator.GT, d, maxSize);
                    tooLarge = true;
                }
            } else {
                lengths[i] = sf.peek(offset);
                if (lengths[i] < 0) negative = true;
            }
        }
        for (int i = 0; i < dims; i++) sf.pop();

        if (!pc.simplify()) {
            ti.getVM().getSystemState().setIgnored(true);
            sf.pushRef(0);
            res.next = insn.getNext(ti);
            return res;
        }
        cg.setCurrentPC(pc);

        // Java checks every dimension for a negative value before allocating.
        if (negative) {
            res.next = ti.createAndThrowException(exceptionIfNegative);
            return res;
        }
        if (tooLarge) {
            System.out.println(BOUND_MARKER + " " + maxSize);
            ti.getVM().getSystemState().setIgnored(true);
            sf.pushRef(0);
            res.next = insn.getNext(ti);
            return res;
        }
        res.lengths = lengths;
        return res;
    }
}

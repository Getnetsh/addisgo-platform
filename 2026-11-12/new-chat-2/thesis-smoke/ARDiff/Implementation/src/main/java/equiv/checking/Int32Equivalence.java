package equiv.checking;

import com.github.javaparser.ParseProblemException;
import com.github.javaparser.StaticJavaParser;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.Parameter;
import com.github.javaparser.ast.expr.*;
import com.github.javaparser.ast.stmt.ReturnStmt;
import com.microsoft.z3.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

/** Exact Java int equivalence for side-effect-free single-return methods. */
public final class Int32Equivalence {
    private static final int WIDTH = 32;

    private final Context context;
    private final Map<String, BitVecExpr> parameters = new HashMap<>();

    private Int32Equivalence(Context context, MethodDeclaration method, BitVecExpr[] inputs) {
        this.context = context;
        for (int i = 0; i < inputs.length; i++) {
            Parameter parameter = method.getParameter(i);
            if (!parameter.getType().asString().equals("int") || parameter.isVarArgs()
                    || parameters.put(parameter.getNameAsString(), inputs[i]) != null) {
                throw unsupported("expected distinct scalar int parameters");
            }
        }
    }

    private static IllegalArgumentException unsupported(String reason) {
        return new IllegalArgumentException(reason);
    }

    private BitVecExpr value(Expression expression) {
        if (expression.isEnclosedExpr()) return value(expression.asEnclosedExpr().getInner());
        if (expression.isNameExpr()) {
            BitVecExpr input = parameters.get(expression.asNameExpr().getNameAsString());
            if (input == null) throw unsupported("unknown int variable");
            return input;
        }
        if (expression.isIntegerLiteralExpr()) {
            String literal = expression.asIntegerLiteralExpr().getValue();
            if (!literal.matches("0|[1-9][0-9]*")) {
                throw unsupported("expected a decimal int literal");
            }
            return context.mkBV(Integer.parseInt(literal), WIDTH);
        }
        if (expression.isFieldAccessExpr()) {
            String constant = expression.toString();
            if (parameters.containsKey("Integer")) throw unsupported("Integer is shadowed by a parameter");
            if ("Integer.MAX_VALUE".equals(constant)) return context.mkBV(Integer.MAX_VALUE, WIDTH);
            if ("Integer.MIN_VALUE".equals(constant)) return context.mkBV(Integer.MIN_VALUE, WIDTH);
            throw unsupported("unsupported int constant");
        }
        if (expression.isUnaryExpr()) {
            UnaryExpr unary = expression.asUnaryExpr();
            if (unary.getOperator() == UnaryExpr.Operator.MINUS
                    && unary.getExpression().isIntegerLiteralExpr()
                    && "2147483648".equals(unary.getExpression().asIntegerLiteralExpr().getValue())) {
                return context.mkBV(Integer.MIN_VALUE, WIDTH);
            }
            switch (unary.getOperator()) {
                case PLUS: return value(unary.getExpression());
                case MINUS: return context.mkBVNeg(value(unary.getExpression()));
                case BITWISE_COMPLEMENT: return context.mkBVNot(value(unary.getExpression()));
                default: throw unsupported("unsupported unary int operator");
            }
        }
        if (expression.isConditionalExpr()) {
            ConditionalExpr ternary = expression.asConditionalExpr();
            return (BitVecExpr) context.mkITE(condition(ternary.getCondition()),
                    value(ternary.getThenExpr()), value(ternary.getElseExpr()));
        }
        if (expression.isBinaryExpr()) {
            BinaryExpr binary = expression.asBinaryExpr();
            BitVecExpr a = value(binary.getLeft());
            BitVecExpr b = value(binary.getRight());
            switch (binary.getOperator()) {
                case PLUS: return context.mkBVAdd(a, b);
                case MINUS: return context.mkBVSub(a, b);
                case MULTIPLY: return context.mkBVMul(a, b);
                case BINARY_AND: return context.mkBVAND(a, b);
                case BINARY_OR: return context.mkBVOR(a, b);
                case XOR: return context.mkBVXOR(a, b);
                case LEFT_SHIFT: return context.mkBVSHL(a, shiftDistance(b));
                case SIGNED_RIGHT_SHIFT: return context.mkBVASHR(a, shiftDistance(b));
                case UNSIGNED_RIGHT_SHIFT: return context.mkBVLSHR(a, shiftDistance(b));
                default: throw unsupported("unsupported binary int operator " + binary.getOperator().asString());
            }
        }
        throw unsupported("unsupported int expression " + expression.getClass().getSimpleName());
    }

    private BitVecExpr shiftDistance(BitVecExpr value) {
        return context.mkBVAND(value, context.mkBV(WIDTH - 1, WIDTH));
    }

    private BoolExpr condition(Expression expression) {
        if (expression.isEnclosedExpr()) return condition(expression.asEnclosedExpr().getInner());
        if (expression.isBooleanLiteralExpr()) {
            return context.mkBool(expression.asBooleanLiteralExpr().getValue());
        }
        if (expression.isUnaryExpr()
                && expression.asUnaryExpr().getOperator() == UnaryExpr.Operator.LOGICAL_COMPLEMENT) {
            return context.mkNot(condition(expression.asUnaryExpr().getExpression()));
        }
        if (!expression.isBinaryExpr()) throw unsupported("expected an int comparison");
        BinaryExpr binary = expression.asBinaryExpr();
        switch (binary.getOperator()) {
            case AND: return context.mkAnd(condition(binary.getLeft()), condition(binary.getRight()));
            case OR: return context.mkOr(condition(binary.getLeft()), condition(binary.getRight()));
            default:
                BitVecExpr a = value(binary.getLeft());
                BitVecExpr b = value(binary.getRight());
                switch (binary.getOperator()) {
                    case EQUALS: return context.mkEq(a, b);
                    case NOT_EQUALS: return context.mkNot(context.mkEq(a, b));
                    case LESS: return context.mkBVSLT(a, b);
                    case LESS_EQUALS: return context.mkBVSLE(a, b);
                    case GREATER: return context.mkBVSGT(a, b);
                    case GREATER_EQUALS: return context.mkBVSGE(a, b);
                    default: throw unsupported("unsupported comparison operator");
                }
        }
    }

    private BitVecExpr output(MethodDeclaration method) {
        if (!method.getType().asString().equals("int") || !method.getTypeParameters().isEmpty()
                || !method.getBody().isPresent() || method.getBody().get().getStatements().size() != 1
                || !method.getBody().get().getStatement(0).isReturnStmt()) {
            throw unsupported("expected an int method with a single return expression");
        }
        ReturnStmt statement = method.getBody().get().getStatement(0).asReturnStmt();
        return value(statement.getExpression().orElseThrow(() -> unsupported("missing return expression")));
    }

    private static MethodDeclaration readMethod(String file) throws IOException {
        return StaticJavaParser.parseMethodDeclaration(
                new String(Files.readAllBytes(Paths.get(file)), StandardCharsets.UTF_8));
    }

    private static int signed(Model model, BitVecExpr value) {
        return ((BitVecNum) model.eval(value, true)).getBigInteger().intValue();
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 2) throw new IllegalArgumentException("Expected two Java method files");
        try (Context context = new Context()) {
            MethodDeclaration first = readMethod(args[0]);
            MethodDeclaration second = readMethod(args[1]);
            int arity = first.getParameters().size();
            if (arity != second.getParameters().size()) throw unsupported("different parameter counts");

            BitVecExpr[] inputs = new BitVecExpr[arity];
            for (int i = 0; i < arity; i++) inputs[i] = context.mkBVConst("input_" + i, WIDTH);
            BitVecExpr a = new Int32Equivalence(context, first, inputs).output(first);
            BitVecExpr b = new Int32Equivalence(context, second, inputs).output(second);
            Solver solver = context.mkSolver();
            Params settings = context.mkParams();
            settings.add("timeout", 30000);
            solver.setParameters(settings);
            solver.add(context.mkNot(context.mkEq(a, b)));
            Status status = solver.check();
            if (status == Status.UNSATISFIABLE) {
                System.out.println("EQUIVALENT");
            } else if (status == Status.SATISFIABLE) {
                Model model = solver.getModel();
                System.out.println("NOT_EQUIVALENT");
                for (int i = 0; i < arity; i++) {
                    System.out.println(first.getParameter(i).getNameAsString() + "=" + signed(model, inputs[i]));
                }
                System.out.println("RETURN=" + signed(model, a) + "," + signed(model, b));
            } else {
                System.out.println("UNKNOWN");
                System.out.println(solver.getReasonUnknown());
            }
        } catch (ParseProblemException | IllegalArgumentException ex) {
            System.out.println("UNKNOWN");
            System.out.println(ex.getMessage());
        }
    }
}

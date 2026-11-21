package equiv.checking;

import com.github.javaparser.ParseProblemException;
import com.github.javaparser.StaticJavaParser;
import com.github.javaparser.ast.Modifier;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.Parameter;
import com.github.javaparser.ast.expr.*;
import com.microsoft.z3.*;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

/** IEEE-754 binary64 comparison for a side-effect-free strictfp expression subset. */
public final class Float64Equivalence {
    private final Context context;
    private final FPSort sort;
    private final FPRMExpr rounding;
    private final Map<String, FPExpr> parameters = new HashMap<>();

    private Float64Equivalence(Context context, MethodDeclaration method, FPExpr[] inputs) {
        this.context = context;
        this.sort = context.mkFPSortDouble();
        this.rounding = context.mkFPRoundNearestTiesToEven();
        for (int i = 0; i < inputs.length; i++) {
            Parameter parameter = method.getParameter(i);
            if (!parameter.getType().asString().equals("double") || parameter.isVarArgs()
                    || parameters.put(parameter.getNameAsString(), inputs[i]) != null) {
                throw new IllegalArgumentException("expected distinct scalar double parameters");
            }
        }
    }

    private FPExpr literal(double value) {
        // Converting bits also preserves the signs of zero and infinity.
        return context.mkFPToFP(context.mkBV(Double.doubleToLongBits(value), 64), sort);
    }

    private FPExpr constant(String name) {
        if (parameters.containsKey("Double")) throw new IllegalArgumentException("Double is shadowed");
        switch (name) {
            case "Double.NaN": return context.mkFPNaN(sort);
            case "Double.POSITIVE_INFINITY": return context.mkFPInf(sort, false);
            case "Double.NEGATIVE_INFINITY": return context.mkFPInf(sort, true);
            case "Double.MIN_VALUE": return literal(Double.MIN_VALUE);
            case "Double.MIN_NORMAL": return literal(Double.MIN_NORMAL);
            case "Double.MAX_VALUE": return literal(Double.MAX_VALUE);
            default: throw new IllegalArgumentException("unsupported double constant");
        }
    }

    private FPExpr value(Expression expression) {
        if (expression.isEnclosedExpr()) return value(expression.asEnclosedExpr().getInner());
        if (expression.isNameExpr()) {
            FPExpr input = parameters.get(expression.asNameExpr().getNameAsString());
            if (input == null) throw new IllegalArgumentException("unknown double variable");
            return input;
        }
        if (expression.isDoubleLiteralExpr()) {
            String text = expression.asDoubleLiteralExpr().getValue();
            if (!text.matches("(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?[dD]?")) {
                throw new IllegalArgumentException("expected a decimal double literal");
            }
            String decimal = text.replaceFirst("[dD]$", "");
            double parsed = Double.parseDouble(decimal);
            if (Double.isInfinite(parsed) || (parsed == 0.0 && new BigDecimal(decimal).signum() != 0)) {
                throw new IllegalArgumentException("double literal outside the Java source range");
            }
            return literal(parsed);
        }
        if (expression.isFieldAccessExpr()) return constant(expression.toString());
        if (expression.isUnaryExpr()) {
            UnaryExpr unary = expression.asUnaryExpr();
            if (unary.getOperator() == UnaryExpr.Operator.PLUS) return value(unary.getExpression());
            if (unary.getOperator() == UnaryExpr.Operator.MINUS) return context.mkFPNeg(value(unary.getExpression()));
            throw new IllegalArgumentException("unsupported unary double operator");
        }
        if (expression.isConditionalExpr()) {
            ConditionalExpr ternary = expression.asConditionalExpr();
            return (FPExpr) context.mkITE(condition(ternary.getCondition()),
                    value(ternary.getThenExpr()), value(ternary.getElseExpr()));
        }
        if (expression.isMethodCallExpr()) {
            MethodCallExpr call = expression.asMethodCallExpr();
            if (libraryCall(call, "Math", "abs")) return context.mkFPAbs(value(call.getArgument(0)));
        }
        if (expression.isBinaryExpr()) {
            BinaryExpr binary = expression.asBinaryExpr();
            FPExpr a = value(binary.getLeft());
            FPExpr b = value(binary.getRight());
            switch (binary.getOperator()) {
                case PLUS: return context.mkFPAdd(rounding, a, b);
                case MINUS: return context.mkFPSub(rounding, a, b);
                case MULTIPLY: return context.mkFPMul(rounding, a, b);
                case DIVIDE: return context.mkFPDiv(rounding, a, b);
                default: throw new IllegalArgumentException("unsupported binary double operator " + binary.getOperator().asString());
            }
        }
        throw new IllegalArgumentException("unsupported double expression " + expression.getClass().getSimpleName());
    }

    private boolean libraryCall(MethodCallExpr call, String owner, String method) {
        return !parameters.containsKey(owner) && !call.getTypeArguments().isPresent()
                && call.getArguments().size() == 1 && call.getNameAsString().equals(method)
                && call.getScope().map(scope -> scope.isNameExpr() && scope.toString().equals(owner)).orElse(false);
    }

    private BoolExpr condition(Expression expression) {
        if (expression.isEnclosedExpr()) return condition(expression.asEnclosedExpr().getInner());
        if (expression.isBooleanLiteralExpr()) return context.mkBool(expression.asBooleanLiteralExpr().getValue());
        if (expression.isUnaryExpr()
                && expression.asUnaryExpr().getOperator() == UnaryExpr.Operator.LOGICAL_COMPLEMENT) {
            return context.mkNot(condition(expression.asUnaryExpr().getExpression()));
        }
        if (expression.isMethodCallExpr()) {
            MethodCallExpr call = expression.asMethodCallExpr();
            if (libraryCall(call, "Double", "isNaN")) return context.mkFPIsNaN(value(call.getArgument(0)));
            if (libraryCall(call, "Double", "isInfinite")) return context.mkFPIsInfinite(value(call.getArgument(0)));
        }
        if (!expression.isBinaryExpr()) throw new IllegalArgumentException("unsupported boolean expression");
        BinaryExpr binary = expression.asBinaryExpr();
        switch (binary.getOperator()) {
            case AND: return context.mkAnd(condition(binary.getLeft()), condition(binary.getRight()));
            case OR: return context.mkOr(condition(binary.getLeft()), condition(binary.getRight()));
            default:
                FPExpr a = value(binary.getLeft());
                FPExpr b = value(binary.getRight());
                switch (binary.getOperator()) {
                    case EQUALS: return context.mkFPEq(a, b);
                    case NOT_EQUALS: return context.mkNot(context.mkFPEq(a, b));
                    case LESS: return context.mkFPLt(a, b);
                    case LESS_EQUALS: return context.mkFPLEq(a, b);
                    case GREATER: return context.mkFPGt(a, b);
                    case GREATER_EQUALS: return context.mkFPGEq(a, b);
                    default: throw new IllegalArgumentException("unsupported double comparison");
                }
        }
    }

    private FPExpr output(MethodDeclaration method) {
        if (!method.hasModifier(Modifier.Keyword.STRICTFP) || !method.getType().asString().equals("double")
                || !method.getTypeParameters().isEmpty() || !method.getBody().isPresent()
                || method.getBody().get().getStatements().size() != 1
                || !method.getBody().get().getStatement(0).isReturnStmt()) {
            throw new IllegalArgumentException("expected a strictfp double method with one return expression");
        }
        return value(method.getBody().get().getStatement(0).asReturnStmt().getExpression()
                .orElseThrow(() -> new IllegalArgumentException("missing return expression")));
    }

    private static MethodDeclaration readMethod(String file) throws IOException {
        return StaticJavaParser.parseMethodDeclaration(
                new String(Files.readAllBytes(Paths.get(file)), StandardCharsets.UTF_8));
    }

    private String bits(Model model, FPExpr expression) {
        if (model.eval(context.mkFPIsNaN(expression), true).isTrue()) return "7ff8000000000000";
        BitVecNum value = (BitVecNum) model.eval(context.mkFPToIEEEBV(expression), true);
        return String.format("%016x", value.getBigInteger());
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 2) throw new IllegalArgumentException("Expected two Java method files");
        try (Context context = new Context()) {
            MethodDeclaration first = readMethod(args[0]);
            MethodDeclaration second = readMethod(args[1]);
            int arity = first.getParameters().size();
            if (arity != second.getParameters().size()) throw new IllegalArgumentException("different parameter counts");

            FPExpr[] inputs = new FPExpr[arity];
            for (int i = 0; i < arity; i++) {
                inputs[i] = (FPExpr) context.mkConst("input_" + i, context.mkFPSortDouble());
            }
            Float64Equivalence verifier = new Float64Equivalence(context, first, inputs);
            FPExpr a = verifier.output(first);
            FPExpr b = new Float64Equivalence(context, second, inputs).output(second);
            Solver solver = context.mkSolver();
            Params settings = context.mkParams();
            settings.add("timeout", 30000);
            solver.setParameters(settings);
            // Sort equality distinguishes signed zeros and treats NaN as a single value.
            // Java's == inside the checked method instead uses IEEE numeric equality.
            solver.add(context.mkNot(context.mkEq(a, b)));
            Status status = solver.check();
            if (status == Status.UNSATISFIABLE) {
                System.out.println("EQUIVALENT");
            } else if (status == Status.SATISFIABLE) {
                Model model = solver.getModel();
                System.out.println("NOT_EQUIVALENT");
                for (int i = 0; i < arity; i++) {
                    System.out.println(first.getParameter(i).getNameAsString() + "=" + verifier.bits(model, inputs[i]));
                }
                System.out.println("RETURN=" + verifier.bits(model, a) + "," + verifier.bits(model, b));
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

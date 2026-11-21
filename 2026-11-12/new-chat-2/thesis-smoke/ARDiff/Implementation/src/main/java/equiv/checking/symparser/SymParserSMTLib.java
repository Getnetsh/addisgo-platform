//MIT-LICENSE
package equiv.checking.symparser;

import com.microsoft.z3.*;
import equiv.checking.SymbolicExecutionRunner;
import javafx.util.Pair;
import java.util.*;
import java.util.regex.Pattern;
import static equiv.checking.Utils.DEBUG;

public class SymParserSMTLib extends AbstractSymParser {

    protected HashMap<String, FuncDecl> variablesDeclaration;
    protected String functionsDefinitions;

    public SymParserSMTLib(Context context) {
        super(context);
        variablesDeclaration = new HashMap<>();
        allInstances         = new HashMap<>();
        interprocCalls       = new HashSet<>();
        initFunctionDefinitions();
    }

    // =========================================================================
    // SECTION 1 â€” EXTENDED SMT-LIB function definitions
    // Covers ALL array types + ALL String operations + 2D arrays + Mixed types
    // =========================================================================

    public void initFunctionDefinitions() {
        functionsDefinitions =
            // --- Math functions ---
            "(declare-fun exp (Real) Real) \n" +
            "(declare-fun sqrt (Real) Real) \n" +
            "(declare-fun cbrt (Real) Real) \n" +
            "(declare-fun sin (Real) Real) \n" +
            "(declare-fun cos (Real) Real) \n" +
            "(declare-fun tan (Real) Real) \n" +
            "(declare-fun asin (Real) Real) \n" +
            "(declare-fun acos (Real) Real) \n" +
            "(declare-fun atan (Real) Real) \n" +
            "(declare-fun log (Real) Real) \n" +

            // ---------------------------------------------------------------
            // String operations â€” all modelled as Int (symbolic ID/length)
            // ---------------------------------------------------------------
            "(declare-fun strLen       (Int) Int) \n" +
            "(declare-fun strCharAt    (Int Int) Int) \n" +
            "(declare-fun strEquals    (Int Int) Int) \n" +
            "(declare-fun strEqualsIC  (Int Int) Int) \n" +
            "(declare-fun strContains  (Int Int) Int) \n" +
            "(declare-fun strSubstring (Int Int Int) Int) \n" +
            "(declare-fun strIndexOf   (Int Int) Int) \n" +
            "(declare-fun strLastIndexOf (Int Int) Int) \n" +
            "(declare-fun strStartsWith (Int Int) Int) \n" +
            "(declare-fun strEndsWith   (Int Int) Int) \n" +
            "(declare-fun strToLower   (Int) Int) \n" +
            "(declare-fun strToUpper   (Int) Int) \n" +
            "(declare-fun strTrim      (Int) Int) \n" +
            "(declare-fun strConcat    (Int Int) Int) \n" +
            "(declare-fun strReplace   (Int Int Int) Int) \n" +
            "(declare-fun strCompareTo (Int Int) Int) \n" +
            "(declare-fun strIsEmpty   (Int) Int) \n" +
            "(declare-fun strHashCode  (Int) Int) \n" +
            "(declare-fun strValueOf   (Int) Int) \n" +

            // ---------------------------------------------------------------
            // 1D Array operations
            // ---------------------------------------------------------------
            "(declare-fun arrLen       (Int) Int) \n" +
            "(declare-fun intArrGet    (Int Int) Int) \n" +
            "(declare-fun charArrGet   (Int Int) Int) \n" +
            "(declare-fun byteArrGet   (Int Int) Int) \n" +
            "(declare-fun shortArrGet  (Int Int) Int) \n" +
            "(declare-fun longArrGet   (Int Int) Int) \n" +
            "(declare-fun boolArrGet   (Int Int) Int) \n" +
            "(declare-fun doubleArrGet (Int Int) Real) \n" +
            "(declare-fun floatArrGet  (Int Int) Real) \n" +

            // ---------------------------------------------------------------
            // 2D Array operations
            // ---------------------------------------------------------------
            "(declare-fun arr2dLen     (Int) Int) \n" +
            "(declare-fun arr2dRowLen  (Int Int) Int) \n" +
            "(declare-fun int2dArrGet  (Int Int Int) Int) \n" +
            "(declare-fun char2dArrGet (Int Int Int) Int) \n" +
            "(declare-fun dbl2dArrGet  (Int Int Int) Real) \n" +

            // ---------------------------------------------------------------
            // Mixed parameter helpers
            // ---------------------------------------------------------------
            "(declare-fun mixedIntStr  (Int Int) Int) \n" +
            "(declare-fun mixedStrInt  (Int Int) Int) \n" +
            "(declare-fun mixedArrInt  (Int Int) Int) \n" +
            "(declare-fun mixedIntArr  (Int Int) Int) \n" +

            // ---------------------------------------------------------------
            // Collection operations â€” all modelled as Int (size proxy)
            // ---------------------------------------------------------------
            "(declare-fun listSize    (Int) Int) \n" +        // list.size()
            "(declare-fun mapSize     (Int) Int) \n" +        // map.size()
            "(declare-fun setSize     (Int) Int) \n" +        // set.size()
            "(declare-fun listGet     (Int Int) Int) \n" +    // list.get(i)
            "(declare-fun mapGet      (Int Int) Int) \n" +    // map.get(key) â†’ Int proxy
            "(declare-fun mapContains (Int Int) Int) \n" +    // map.containsKey(k) â†’ 1/0
            "(declare-fun setContains (Int Int) Int) \n" +    // set.contains(x) â†’ 1/0

            // ---------------------------------------------------------------
            // String[] â€” length proxy (same pattern as int[])
            // ---------------------------------------------------------------
            "(declare-fun strArrLen   (Int) Int) \n" +        // strArr.length
            "(declare-fun strArrGet   (Int Int) Int) \n" +    // strArr[i] â†’ Int (String proxy)

            // ---------------------------------------------------------------
            // Axioms for collections and String[]
            // ---------------------------------------------------------------
            "(assert (forall ((c Int)) (>= (listSize c) 0))) \n" +
            "(assert (forall ((c Int)) (>= (mapSize  c) 0))) \n" +
            "(assert (forall ((c Int)) (>= (setSize  c) 0))) \n" +
            "(assert (forall ((a Int)) (>= (strArrLen a) 0))) \n" +
            "(assert (forall ((s Int)) (>= (strLen s) 0))) \n" +
            "(assert (forall ((a Int)) (>= (arrLen a) 0))) \n" +
            "(assert (forall ((a Int)) (>= (arr2dLen a) 0))) \n" +
            // strIsEmpty is consistent with strLen
            "(assert (forall ((s Int)) (= (strIsEmpty s) (ite (= (strLen s) 0) 1 0)))) \n";
    }

    public String functionsDefinitions() { return functionsDefinitions; }
    public Context context()             { return context; }
    public Set<String> variableNames()   { return variables.keySet(); }
    public HashMap<String, FuncDecl> varDecl() { return variablesDeclaration; }

    // =========================================================================
    // SECTION 2 â€” Constraint parser
    // IMPROVED: strips surrounding whitespace and handles &&-joined lines
    // =========================================================================

    public String parseConstraint(String spf) throws Exception {
        if (spf == null) return null;
        // IMPROVED: trim before storing â€” JPF sometimes emits leading/trailing spaces
        spfOutput = spf.trim();
        if (spfOutput.isEmpty()) return null;

        // IMPROVED: JPF occasionally joins two constraints with " && " on one line.
        // Split on " && " and parse each sub-constraint individually, then AND them.
        // This avoids the grammar failing on the '&' character which is not a valid
        // token in our arithmetic grammar.
        if (spfOutput.contains(" && ")) {
            String[] parts = spfOutput.split(" && ");
            StringBuilder combined = null;
            for (String part : parts) {
                String trimmed = part.trim();
                if (trimmed.isEmpty()) continue;
                String parsed = parseSingleConstraint(trimmed);
                if (parsed == null) continue;
                combined = (combined == null)
                        ? new StringBuilder(parsed)
                        : new StringBuilder("and ( " + combined + " ) ( " + parsed + " )");
            }
            if (DEBUG) System.out.println("Parsed &&-joined formula: " + combined);
            return combined == null ? null : combined.toString();
        }

        return parseSingleConstraint(spfOutput);
    }

    /**
     * IMPROVED: Parses a single constraint expression (no && joining).
     * Centralizes the reader setup that was previously inline in parseConstraint.
     */
    private String parseSingleConstraint(String expr) throws Exception {
        spfOutput = expr.trim();
        reader = new SymLexer(spfOutput);
        reader.nextChar();
        String formula = parseFormula();
        if (DEBUG) System.out.println("Parsed formula: " + formula);
        return formula;
    }

    // =========================================================================
    // SECTION 3 â€” Grammar
    // =========================================================================

    public String parseFormula() throws Exception {
        Pair<String, String> left = parseArithm();
        if (reader.eat('='))  return "= "   + left.getValue() + " " + parseArithm().getValue();
        if (reader.eat('!')) {
            if (reader.eat('=')) return "not ( = " + left.getValue() + " " + parseArithm().getValue() + ")";
            throw new Exception("Syntax error: expected '=' after '!'");
        }
        if (reader.eat('<')) {
            if (reader.eat('=')) return "<= " + left.getValue() + " " + parseArithm().getValue();
            return "< " + left.getValue() + " " + parseArithm().getValue();
        }
        if (reader.eat('>')) {
            if (reader.eat('=')) return ">= " + left.getValue() + " " + parseArithm().getValue();
            return "> " + left.getValue() + " " + parseArithm().getValue();
        }
        throw new Exception("Syntax error: unrecognised operator at position " + reader.index
                + " in: " + spfOutput);
    }

    public Pair<String, String> parseArithm() throws Exception {
        Pair<String, String> left = parseTerm();
        if (reader.eat('+'))      left = new Pair(left.getKey(), "+ " + left.getValue() + " " + parseArithm().getValue());
        else if (reader.eat('-')) left = new Pair(left.getKey(), "- " + left.getValue() + " " + parseArithm().getValue());
        else if (reader.eatString(">>>")) left = shift(left, ">>>");
        else if (reader.eatString(">>"))  left = shift(left, ">>");
        else if (reader.eatString("<<"))  left = shift(left, "<<");
        return left;
    }

    public Pair<String, String> parseTerm() throws Exception {
        Pair<String, String> left = parseFactor();
        if (reader.eat('*')) return new Pair(left.getKey(), "* " + left.getValue() + " " + parseTerm().getValue());
        if (reader.eat('/')) {
            Pair<String, String> right = parseTerm();
            if (left.getKey().equals("Int") && right.getKey().equals("Int"))
                return new Pair("Int", javaIntDiv(left.getValue(), right.getValue()));
            return new Pair("Real", "/ " + left.getValue() + " " + right.getValue());
        }
        if (reader.eat('%')) {
            Pair<String, String> right = parseTerm();
            if (!left.getKey().equals("Int") || !right.getKey().equals("Int"))
                throw new Exception("'%' on non-integer operands is not supported");
            return new Pair("Int", javaIntRem(left.getValue(), right.getValue()));
        }
        // Bitwise operators. JPF prints XOR as '^' (powers appear as pow(...));
        // SMT-LIB '^' would be exponentiation, so each is encoded explicitly.
        if (reader.eat('&')) return new Pair("Int", bitwiseWithConstant('&', left, parseTerm()));
        if (reader.eat('|')) return new Pair("Int", bitwiseWithConstant('|', left, parseTerm()));
        if (reader.eat('^')) return new Pair("Int", bitwiseWithConstant('^', left, parseTerm()));
        return left;
    }

    // Java integer '/' truncates toward zero and '%' takes the dividend's sign;
    // SMT-LIB div/mod floor / are always non-negative. Encode Java's semantics.
    private static String javaIntDiv(String a, String b) {
        a = paren(a);
        b = paren(b);
        String q = "( div ( abs " + a + " ) ( abs " + b + " ) )";
        return "ite ( = ( >= " + a + " 0 ) ( > " + b + " 0 ) ) " + q + " ( - " + q + " )";
    }

    private static String javaIntRem(String a, String b) {
        return "- " + paren(a) + " ( * " + paren(b) + " ( " + javaIntDiv(a, b) + " ) )";
    }

    // Shift by a constant 0..31. ">>" is div by 2^c (SMT-LIB div floors for a
    // positive divisor, like Java's arithmetic shift). ">>>" depends on the
    // operand width, so it is only encoded when the program has no long values.
    private Pair<String, String> shift(Pair<String, String> left, String op) throws Exception {
        Pair<String, String> right = parseTerm();
        if (!"Int".equals(left.getKey()))
            throw new Exception("shift of a non-integer operand is not supported");
        long amount;
        try {
            amount = Long.parseLong(right.getValue().trim());
        } catch (NumberFormatException e) {
            throw new Exception("shift by a symbolic amount is not supported: " + right.getValue());
        }
        if (amount < 0 || amount > 31)
            throw new Exception("shift amount " + amount + " is not supported");
        String x = paren(left.getValue());
        String factor = Long.toString(1L << amount);
        switch (op) {
            case "<<": return new Pair("Int", "* " + x + " " + factor);
            case ">>": return new Pair("Int", "div " + x + " " + factor);
            default:
                if (!intOnlyProgram)
                    throw new Exception("'>>>' is only supported in programs without long values");
                if (amount == 0) return new Pair("Int", "+ " + x + " 0");
                return new Pair("Int", "ite ( >= " + x + " 0 ) ( div " + x + " " + factor
                        + " ) ( div ( + " + x + " 4294967296 ) " + factor + " )");
        }
    }

    // Bitwise operations with a constant operand, exact over unbounded integers
    // (two's complement): bit k of x is (x div 2^k) mod 2 with SMT-LIB's floor
    // div and non-negative mod. For c >= 0, x & c is the sum of bit_k(x) * 2^k
    // over the set bits of c; for c < 0, x & c = x - (x & ~c). Then
    // x | c = x + c - (x & c) and x ^ c = x + c - 2 (x & c). With two symbolic
    // operands there is no exact Int encoding, so the constraint is rejected.
    private static String bitwiseWithConstant(char op, Pair<String, String> a, Pair<String, String> b) throws Exception {
        Long c = literal(b.getValue());
        Pair<String, String> operand = a;
        if (c == null) { c = literal(a.getValue()); operand = b; }
        if (c == null || !"Int".equals(operand.getKey()))
            throw new Exception("bitwise '" + op + "' is only supported with a constant operand");
        String x = paren(operand.getValue());
        String and = bitAnd(x, c);
        switch (op) {
            case '&': return "+ " + and + " 0";
            case '|': return "- ( + " + x + " " + smtInt(c) + " ) " + and;
            default:  return "- ( + " + x + " " + smtInt(c) + " ) ( * 2 " + and + " )";
        }
    }

    private static String bitAnd(String x, long c) {
        if (c < 0) return "( - " + x + " " + bitAnd(x, ~c) + " )";
        if (c == 0) return "0";
        if ((c & (c + 1)) == 0) return "( mod " + x + " " + (c + 1) + " )";
        StringBuilder sum = new StringBuilder("( + 0");
        for (int k = 0; k < 63; k++)
            if ((c & (1L << k)) != 0)
                sum.append(" ( * ( mod ( div ").append(x).append(' ').append(1L << k)
                   .append(" ) 2 ) ").append(1L << k).append(" )");
        return sum.append(" )").toString();
    }

    private static String smtInt(long v) {
        return v < 0 ? "( - " + (-v) + " )" : Long.toString(v);
    }

    private static Long literal(String s) {
        try { return Long.parseLong(s.trim()); } catch (NumberFormatException e) { return null; }
    }

    private static String paren(String s) {
        String t = s.trim();
        return (t.startsWith("(") || !t.contains(" ")) ? t : "( " + t + " )";
    }

    // Whether every integer value of the analyzed program is a 32-bit int.
    private boolean intOnlyProgram = false;
    public void setIntOnlyProgram(boolean intOnly) { this.intOnlyProgram = intOnly; }

    public Pair<String, String> parseFactor() throws Exception {
        if (reader.eat('-')) {
            Pair<String, String> negated = parseFactor();
            return new Pair(negated.getKey(), "( - " + negated.getValue() + " )");
        }
        int start = reader.index;
        if (reader.eat('(')) {
            Pair<String, String> info = parseArithm();
            reader.eat(')');
            return new Pair(info.getKey(), "( " + info.getValue() + " )");
        }
        // IMPROVED: also stop on ';' which can appear in raw Ljava/lang/String; refs
        // that weren't fully normalised before parsing.
        // '<' and '>' end a token too: JPF prints shifts without spaces ("x>>CONST_1").
        while (reader.current != ' ' && reader.current != -1 &&
               reader.current != '(' && reader.current != ',' &&
               reader.current != ')' && reader.current != ';' &&
               reader.current != '<' && reader.current != '>')
            reader.nextChar();
        return parseElem(spfOutput.substring(start, reader.index));
    }

    // =========================================================================
    // SECTION 4 â€” EXTENDED element dispatcher
    // =========================================================================

    public Pair<String, String> parseElem(String var) throws Exception {
        if (var.startsWith("CONST")) {
            String num = var.split("CONST_")[1];
            if (num.contains("E")) {
                String base = num.split("E")[0];
                String exp  = num.split("E")[1];
                num = "(* " + base + " (^ 10 (* -1 " + exp + ")))";
            }
            return var.contains("REAL") ? new Pair("Real", num) : new Pair("Int", num);
        }
        if (var.startsWith("UF_") || var.startsWith("AF_")) return parseFunc(var);
        if (mathFunctions.contains(var))   return parseMathFunc(var);
        if (isStringOperation(var))        return parseStringOp(var);
        if (isArrayOperation(var))         return parseArrayOp(var);
        return parseVar(var);
    }

    // =========================================================================
    // SECTION 5 â€” EXTENDED String operation detection and parsing
    // =========================================================================

    private boolean isStringOperation(String var) {
        switch (var) {
            // JPF-symbc native names
            case "length": case "charAt": case "equals": case "equalsIgnoreCase":
            case "substring": case "contains": case "indexOf": case "lastIndexOf":
            case "startsWith": case "endsWith": case "toLowerCase": case "toUpperCase":
            case "trim": case "concat": case "replace": case "compareTo":
            case "isEmpty": case "hashCode": case "valueOf":
            // Our SMT stub names
            case "strLen": case "strCharAt": case "strEquals": case "strEqualsIC":
            case "strContains": case "strSubstring": case "strIndexOf": case "strLastIndexOf":
            case "strStartsWith": case "strEndsWith": case "strToLower": case "strToUpper":
            case "strTrim": case "strConcat": case "strReplace": case "strCompareTo":
            case "strIsEmpty": case "strHashCode": case "strValueOf":
                return true;
            default: return false;
        }
    }

    private Pair<String, String> parseStringOp(String opName) throws Exception {
        reader.eat('(');
        ArrayList<Pair<String, String>> args = new ArrayList<>();
        if (!reader.eat(')')) { args = parseArgs(); reader.eat(')'); }

        String smtFunc;
        String retType = "Int";

        switch (opName) {
            case "length":        case "strLen":          smtFunc = "strLen";          break;
            case "charAt":        case "strCharAt":       smtFunc = "strCharAt";       break;
            case "equals":        case "strEquals":       smtFunc = "strEquals";       break;
            case "equalsIgnoreCase": case "strEqualsIC":  smtFunc = "strEqualsIC";     break;
            case "contains":      case "strContains":     smtFunc = "strContains";     break;
            case "substring":     case "strSubstring":    smtFunc = "strSubstring";    break;
            case "indexOf":       case "strIndexOf":      smtFunc = "strIndexOf";      break;
            case "lastIndexOf":   case "strLastIndexOf":  smtFunc = "strLastIndexOf";  break;
            case "startsWith":    case "strStartsWith":   smtFunc = "strStartsWith";   break;
            case "endsWith":      case "strEndsWith":     smtFunc = "strEndsWith";     break;
            case "toLowerCase":   case "strToLower":      smtFunc = "strToLower";      break;
            case "toUpperCase":   case "strToUpper":      smtFunc = "strToUpper";      break;
            case "trim":          case "strTrim":         smtFunc = "strTrim";         break;
            case "concat":        case "strConcat":       smtFunc = "strConcat";       break;
            case "replace":       case "strReplace":      smtFunc = "strReplace";      break;
            case "compareTo":     case "strCompareTo":    smtFunc = "strCompareTo";    break;
            case "isEmpty":       case "strIsEmpty":      smtFunc = "strIsEmpty";      break;
            case "hashCode":      case "strHashCode":     smtFunc = "strHashCode";     break;
            case "valueOf":       case "strValueOf":      smtFunc = "strValueOf";      break;
            default:                                      smtFunc = "strLen";
        }

        StringBuilder formula = new StringBuilder("( " + smtFunc + " ");
        for (Pair<String, String> arg : args)
            formula.append(arg.getKey().equals("Real") ? "(to_int " + arg.getValue() + ") " : arg.getValue() + " ");
        formula.append(")");

        if (DEBUG) System.out.println("[StringOp] " + opName + " â†’ " + formula);
        return new Pair(retType, formula.toString());
    }

    // =========================================================================
    // SECTION 6 â€” EXTENDED Array operation detection and parsing
    // =========================================================================

    private boolean isArrayOperation(String var) {
        switch (var) {
            case "arrLen": case "intArrGet": case "charArrGet": case "byteArrGet":
            case "shortArrGet": case "longArrGet": case "boolArrGet":
            case "doubleArrGet": case "floatArrGet":
            case "arr2dLen": case "arr2dRowLen":
            case "int2dArrGet": case "char2dArrGet": case "dbl2dArrGet":
            // Collections
            case "listSize": case "mapSize": case "setSize":
            case "listGet": case "mapGet": case "mapContains": case "setContains":
            // String[]
            case "strArrLen": case "strArrGet":
                return true;
            default: return false;
        }
    }

    private Pair<String, String> parseArrayOp(String opName) throws Exception {
        reader.eat('(');
        ArrayList<Pair<String, String>> args = new ArrayList<>();
        if (!reader.eat(')')) { args = parseArgs(); reader.eat(')'); }

        String retType = (opName.equals("doubleArrGet") || opName.equals("floatArrGet")
                        || opName.equals("dbl2dArrGet")) ? "Real" : "Int";

        StringBuilder formula = new StringBuilder("( " + opName + " ");
        for (Pair<String, String> arg : args) formula.append(arg.getValue()).append(" ");
        formula.append(")");

        if (DEBUG) System.out.println("[ArrayOp] " + opName + " â†’ " + formula);
        return new Pair(retType, formula.toString());
    }

    // =========================================================================
    // SECTION 7 â€” Math function parser
    // =========================================================================

    protected Pair<String, String> parseMathFunc(String funcName) throws Exception {
        reader.eat('(');
        ArrayList<Pair<String, String>> args = parseArgs();
        reader.eat(')');
        StringBuilder formula = new StringBuilder(" ( ");
        formula.append(funcName.equals("pow") ? "^ " : funcName + " ");
        for (Pair<String, String> s : args)
            formula.append(s.getKey().equals("Int") ? "(to_real " + s.getValue() + ")" : s.getValue() + " ");
        formula.append(")");
        return new Pair("Real", formula.toString());
    }

    // =========================================================================
    // SECTION 8 â€” Uninterpreted function parser
    // =========================================================================

    protected Pair<String, String> parseFunc(String funcName) throws Exception {
        String[] name = funcName.split("_SYM");
        String func = name[0];
        String formula = "", sort = "(";

        if (name.length == 2) {
            if (func.startsWith("UF")) noUFunctions = false;
            ArrayList<Pair<String, String>> arguments;
            reader.eat('(');
            if (reader.eat(')')) {
                arguments = new ArrayList<>();
            } else {
                arguments = parseArgs();
                for (Pair<String, String> s : arguments) { formula += s.getValue() + " "; sort += s.getKey() + " "; }
                reader.eat(')');
            }
            sort += ")";

            String ret; Sort retS;
            if (name[1].equals("INT") || name[1].equals("SYMINT")) { ret = "Int";  retS = context.mkIntSort();  }
            else                                                     { ret = "Real"; retS = context.mkRealSort(); }

            FuncDecl f = null, funcDecl = variablesDeclaration.get(func);
            if (funcDecl != null) {
                if (funcDecl.getDomainSize() == arguments.size()) f = funcDecl;
                else func += "*";
            }

            formula = arguments.size() > 0 ? " ( " + func + " " + formula + ")" : func + " " + formula;

            if (f == null) {
                Sort[] typeArgs = new Sort[arguments.size()];
                for (int i = 0; i < arguments.size(); i++)
                    typeArgs[i] = arguments.get(i).getKey().equals("Int") ? context.mkIntSort() : context.mkRealSort();
                f = context.mkFuncDecl(func, typeArgs, retS);
                declarations += "(declare-fun " + func + " " + sort + " " + ret + ")\n";
                variablesDeclaration.put(func, f);
            }
            return new Pair(ret, formula);
        }
        return null;
    }

    public ArrayList<Pair<String, String>> parseArgs() throws Exception {
        ArrayList<Pair<String, String>> args = new ArrayList<>();
        args.add(parseFactor());
        if (reader.eat(',')) args.addAll(parseArgs());
        return args;
    }

    // =========================================================================
    // SECTION 9 â€” EXTENDED variable parsers
    // =========================================================================

    public Pair<String, String> parseVar(String var) {
        if (!var.contains("SYM")) return parseCast(var);
        String[] name = var.split("_[0-9]+_SYM");
        return parseVariable(name);
    }

    public Pair<String, String> parseCast(String string) {
        // IMPROVED: guard against empty token (can happen after trimming semicolons)
        if (string == null || string.isEmpty()) {
            if (DEBUG) System.out.println("[WARN] parseCast: empty token, defaulting to Int 0");
            return new Pair("Int", "0");
        }
        String[] name = string.split("_");
        if (name[0].contains("REAL")) {
            // the whole index: REAL_12 and REAL_1 are different variables
            String var = "REAL_" + name[1].replaceAll("^([0-9]+).*$", "$1");
            if (!variables.containsKey(var)) {
                declarations += "(declare-fun " + var + " () Real)\n";
                Expr e = context.mkRealConst(var);
                variables.put(var, e);
                variablesDeclaration.put(var, e.getFuncDecl());
            }
            return new Pair("Real", var);
        }
        String var = "INT_" + name[1].replaceAll("^([0-9]+).*$", "$1");
        if (!variables.containsKey(var)) {
            declarations += "(declare-fun " + var + " () Int)\n";
            Expr e = context.mkIntConst(var);
            variables.put(var, e);
            variablesDeclaration.put(var, e.getFuncDecl());
        }
        return new Pair("Int", var);
    }

    /**
     * EXTENDED: Handles ALL symbolic variable suffix patterns from JPF-symbc:
     *   _SYMINT      â†’ int, char, byte, short, long, boolean  â†’ Z3 Int
     *   _SYMREAL     â†’ double, float                           â†’ Z3 Real
     *   _SYMSTR      â†’ String                                  â†’ Z3 Int (proxy)
     *   _SYMARRAY    â†’ any 1D array                            â†’ Z3 Int (length proxy)
     *   _SYM2DARRAY  â†’ any 2D array                            â†’ Z3 Int (length proxy)
     *   _SYMINTARR   â†’ int[]                                   â†’ Z3 Int (length proxy)
     *   _SYMCHARARR  â†’ char[]                                  â†’ Z3 Int (length proxy)
     *   _SYMDOUARR   â†’ double[]                                â†’ Z3 Int (length proxy)
     *
     * IMPROVED: skips declaration if variable already registered (idempotent),
     * and guards against null/short name[] to avoid ArrayIndexOutOfBoundsException.
     */
    public Pair<String, String> parseVariable(String[] name) {
        if (name == null || name.length < 2) {
            if (DEBUG) System.out.println("[WARN] parseVariable: malformed token, name="
                    + Arrays.toString(name));
            return new Pair("Int", "0");
        }

        String suffix  = name[1].toUpperCase();
        String varName = name[0];
        String ret     = "Int";

        if (suffix.contains("REAL")) {
            ret = "Real";
            if (!variables.containsKey(varName)) {
                declarations += "(declare-fun " + varName + " () Real)\n";
                Expr e = context.mkRealConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("STR") || suffix.contains("STRING")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; String â†’ Int proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (strLen " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("LIST")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; List â†’ Int size proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (listSize " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("MAP")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; Map â†’ Int size proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (mapSize " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("SET")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; Set â†’ Int size proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (setSize " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("STRARR")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; String[] â†’ Int length proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (strArrLen " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("2DARR") || suffix.contains("2DARRAY")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; 2D array â†’ Int proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (arr2dLen " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else if (suffix.contains("ARR") || suffix.contains("ARRAY")) {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "; Array â†’ Int proxy\n";
                declarations += "(declare-fun " + varName + " () Int)\n";
                declarations += "(assert (>= (arrLen " + varName + ") 0))\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }

        } else {
            ret = "Int";
            if (!variables.containsKey(varName)) {
                declarations += "(declare-fun " + varName + " () Int)\n";
                Expr e = context.mkIntConst(varName);
                variables.put(varName, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }
        }

        return new Pair(ret, varName);
    }

    // =========================================================================
    // SECTION 10 â€” EXTENDED declaration helper
    // Covers ALL Java types including advanced ones.
    // IMPROVED: avoids double-declaration via early-return guard.
    // =========================================================================

    public void createDecl(String name, String type) {
        if (variables.containsKey(name)) return;
        String t = type.toLowerCase().trim();
        switch (t) {

            // ---------------------------------------------------------------
            // Primitive scalars + enum (ordinal) + boxed types â†’ Z3 Int
            // ---------------------------------------------------------------
            case "int": case "long": case "char": case "boolean":
            case "byte": case "short": case "enum":
            case "integer": case "character": case "byte_w": case "short_w": {
                declarations += "(declare-fun " + name + " () Int)\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // Real-like scalars + boxed equivalents â†’ Z3 Real
            // ---------------------------------------------------------------
            case "double": case "float": case "real": {
                declarations += "(declare-fun " + name + " () Real)\n";
                Expr e = context.mkRealConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // String â†’ Int proxy with strLen >= 0 constraint
            // ---------------------------------------------------------------
            case "string": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (strLen " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // String[] â†’ Int proxy with strArrLen >= 0 constraint
            // ---------------------------------------------------------------
            case "string[]": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (strArrLen " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // 1D primitive arrays â†’ Int proxy with arrLen >= 0 constraint
            // ---------------------------------------------------------------
            case "int[]": case "char[]": case "byte[]": case "short[]":
            case "long[]": case "boolean[]": case "float[]": case "double[]": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (arrLen " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // 2D primitive arrays â†’ Int proxy with arr2dLen >= 0 constraint
            // ---------------------------------------------------------------
            case "int[][]": case "char[][]": case "double[][]":
            case "byte[][]": case "float[][]": case "long[][]": case "short[][]": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (arr2dLen " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                if (DEBUG) System.out.println("[createDecl] 2D array " + name + " as Int proxy");
                break;
            }

            // ---------------------------------------------------------------
            // Collections â†’ Int size proxy with appropriate axiom
            // ---------------------------------------------------------------
            case "list": case "arraylist": case "linkedlist": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (listSize " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }
            case "map": case "hashmap": case "linkedhashmap": case "treemap": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (mapSize " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }
            case "set": case "hashset": case "treeset": {
                declarations += "(declare-fun " + name + " () Int)\n";
                declarations += "(assert (>= (setSize " + name + ") 0))\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
                break;
            }

            // ---------------------------------------------------------------
            // Unknown â†’ default to Int with a warning
            // ---------------------------------------------------------------
            default: {
                System.out.println("[WARN] createDecl: unknown type '" + type
                        + "' for '" + name + "', defaulting to Int");
                declarations += "(declare-fun " + name + " () Int)\n";
                Expr e = context.mkIntConst(name);
                variables.put(name, e);
                variablesDeclaration.put(e.toString(), e.getFuncDecl());
            }
        }
    }
}


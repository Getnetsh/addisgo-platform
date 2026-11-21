//MIT-LICENSE
package equiv.checking;

import java.io.*;
import java.util.*;
import com.github.javaparser.StaticJavaParser;
import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.expr.AssignExpr;
import com.github.javaparser.ast.expr.Expression;
import com.github.javaparser.ast.expr.MethodCallExpr;
import com.github.javaparser.ast.expr.UnaryExpr;
import com.github.javaparser.ast.stmt.BlockStmt;
import javafx.util.Pair;
import org.objectweb.asm.tree.MethodNode;
import sun.management.MethodInfo;
import static equiv.checking.Paths.classpath;

public class Instrumentation implements Utils {

    private Map<String, String> typesMapping;
    private ArrayList<ArrayList<Integer>> blocks;
    private List<MethodNode> methods;
    private String signature = "";
    private int numParameters;
    private String sourcePath;
    private String packageName;
    private String toolName;

    // Names of variables freshly declared (mustBeDefined) by the most recent
    // creatingUninterpretedFunction() call — see its use in saveNewProcedure().
    // Captured per-call by the caller (DSE.runEquivalenceChecking) immediately
    // after each creatingUninterpretedFunction() invocation, since this same
    // Instrumentation instance is used for both compared methods sequentially.
    private Set<String> lastFreshlyDefinedVars = new HashSet<>();

    public Set<String> getLastFreshlyDefinedVars() {
        return lastFreshlyDefinedVars;
    }

    public Instrumentation(String sourcePath, String tool) {
        this.sourcePath = sourcePath;
        typesMapping = new HashMap<>();
        initTypesMapping();
        this.toolName = tool;
    }

    public Instrumentation() {
        typesMapping = new HashMap<>();
        initTypesMapping();
        this.sourcePath = "src/examples/demo/instrumented";
        this.toolName = "";
    }

    /**
     * EXTENDED: Central type mapping covering ALL Java primitive and
     * array types including all new advanced types.
     *
     * JVM descriptor → Java type name mapping:
     * Primitives:   I=int, Z=boolean, C=char, F=float, D=double, J=long, B=byte, S=short
     * 1D arrays:    [I=int[], [C=char[], [D=double[], [B=byte[], [F=float[], [J=long[], [S=short[], [Z=boolean[]
     * 2D arrays:    [[I=int[][], [[C=char[][], [[D=double[][], [[B=byte[][], [[F=float[][], [[J=long[][], [[S=short[][]
     * Objects:      Ljava/lang/String; = String
     */
    private void initTypesMapping() {
        // --- Primitive scalars ---
        typesMapping.put("I",  "int");
        typesMapping.put("Z",  "boolean");
        typesMapping.put("C",  "char");
        typesMapping.put("F",  "float");
        typesMapping.put("D",  "double");
        typesMapping.put("J",  "long");
        typesMapping.put("B",  "byte");
        typesMapping.put("S",  "short");

        // --- 1D primitive arrays ---
        typesMapping.put("[I",  "int[]");
        typesMapping.put("[C",  "char[]");
        typesMapping.put("[D",  "double[]");
        typesMapping.put("[B",  "byte[]");
        typesMapping.put("[F",  "float[]");
        typesMapping.put("[J",  "long[]");
        typesMapping.put("[S",  "short[]");
        typesMapping.put("[Z",  "boolean[]");

        // --- 2D primitive arrays ---
        typesMapping.put("[[I", "int[][]");
        typesMapping.put("[[C", "char[][]");
        typesMapping.put("[[D", "double[][]");
        typesMapping.put("[[B", "byte[][]");
        typesMapping.put("[[F", "float[][]");
        typesMapping.put("[[J", "long[][]");
        typesMapping.put("[[S", "short[][]");   // ADDED: was missing

        // --- Object types ---
        typesMapping.put("Ljava/lang/String;", "String");

        // --- Boxed / wrapper types → unboxed to their primitive equivalent ---
        // JPF-symbc sees these as heap objects but we proxy them as their primitive.
        typesMapping.put("Ljava/lang/Integer;",   "int");
        typesMapping.put("Ljava/lang/Long;",      "long");
        typesMapping.put("Ljava/lang/Double;",    "double");
        typesMapping.put("Ljava/lang/Float;",     "float");
        typesMapping.put("Ljava/lang/Boolean;",   "boolean");
        typesMapping.put("Ljava/lang/Character;", "char");
        typesMapping.put("Ljava/lang/Byte;",      "byte");
        typesMapping.put("Ljava/lang/Short;",     "short");

        // --- enum → int (ordinal proxy) ---
        // Any enum parameter is symbolically treated as its ordinal index.
        typesMapping.put("ENUM", "int");

        // --- String[] → treated as 1D object array (length proxy) ---
        typesMapping.put("[Ljava/lang/String;", "String[]");

        // --- Collections → size proxy (Int), same pattern as array .length ---
        typesMapping.put("Ljava/util/List;",           "List");
        typesMapping.put("Ljava/util/ArrayList;",      "List");
        typesMapping.put("Ljava/util/LinkedList;",     "List");
        typesMapping.put("Ljava/util/Map;",            "Map");
        typesMapping.put("Ljava/util/HashMap;",        "Map");
        typesMapping.put("Ljava/util/LinkedHashMap;",  "Map");
        typesMapping.put("Ljava/util/TreeMap;",        "Map");
        typesMapping.put("Ljava/util/Set;",            "Set");
        typesMapping.put("Ljava/util/HashSet;",        "Set");
        typesMapping.put("Ljava/util/TreeSet;",        "Set");
    }

    /**
     * EXTENDED: Rewrites a method signature line to replace collection and
     * complex object parameters with their int proxy equivalents.
     *
     * Examples:
     *   "public int target(List<Integer> list)"  → "public int target(int list_size)"
     *   "public int target(int x, Map<K,V> map)" → "public int target(int x, int map_size)"
     *   "public int target(Set<Integer> set)"    → "public int target(int set_size)"
     *
     * Also rewrites the method body: list.size() → list_size, map.size() → map_size, etc.
     */
    private boolean collectionSizeRewrite = true;

    public void preserveCollectionOperations() {
        collectionSizeRewrite = false;
    }

    private String rewriteCollectionParams(String line) {
        if (line == null || !collectionSizeRewrite) return line;
        // Replace List/ArrayList/LinkedList<...> paramName → int paramName_size
        line = line.replaceAll(
            "(?:java\\.util\\.)?(?:List|ArrayList|LinkedList)<[^>]*>\\s+(\\w+)",
            "int $1_size");
        // Replace Map<...> paramName → int paramName_size
        line = line.replaceAll(
            "(?:java\\.util\\.)?(?:Map|HashMap|LinkedHashMap|TreeMap)<[^>]*>\\s+(\\w+)",
            "int $1_size");
        // Replace Set<...> paramName → int paramName_size
        line = line.replaceAll(
            "(?:java\\.util\\.)?(?:Set|HashSet|TreeSet)<[^>]*>\\s+(\\w+)",
            "int $1_size");
        // Rewrite body: paramName.size() → paramName_size
        line = line.replaceAll("(\\w+)\\.size\\(\\)", "$1_size");
        // Remove collection import lines (not needed after rewrite)
        if (line.trim().startsWith("import java.util.List")
                || line.trim().startsWith("import java.util.ArrayList")
                || line.trim().startsWith("import java.util.LinkedList")
                || line.trim().startsWith("import java.util.Map")
                || line.trim().startsWith("import java.util.HashMap")
                || line.trim().startsWith("import java.util.LinkedHashMap")
                || line.trim().startsWith("import java.util.TreeMap")
                || line.trim().startsWith("import java.util.Set")
                || line.trim().startsWith("import java.util.HashSet")
                || line.trim().startsWith("import java.util.TreeSet")) {
            return "";
        }
        return line;
    }
    public String packageName()   { return packageName; }

    public void setBlocks(ArrayList<ArrayList<Integer>> blocks) { this.blocks = blocks; }
    public void setMethods(List<MethodNode> methods)            { this.methods = methods; }

    public ArrayList<ArrayList<Integer>> retrieveBlocks(String commonBlocksFilePath) throws IOException {
        if (commonBlocksFilePath == null) return null;
        File file = new File(commonBlocksFilePath);
        BufferedReader br = new BufferedReader(new FileReader(file));
        String st;
        ArrayList<ArrayList<Integer>> blocks = new ArrayList<>();
        while ((st = br.readLine()) != null) {
            ArrayList<Integer> block = new ArrayList<>();
            String[] info   = st.split(":");
            String[] values = info[1].split(",\\s*");
            int block_start = Integer.parseInt(values[0]);
            int block_end   = Integer.parseInt(values[1]);
            for (int i = block_start; i <= block_end; i++) block.add(i);
            blocks.add(block);
        }
        return blocks;
    }

    /**
     * EXTENDED: Returns a safe default literal for every supported Java type.
     * Used when generating stub/uninterpreted function bodies.
     */
    private String valueBasedOnType(String returnType) {
        if (returnType == null) return "1";
        switch (returnType) {
            // scalars
            case "boolean":   return "true";
            case "char":      return "'a'";
            case "float":     return "1.0f";
            case "double":    return "1.0";
            case "long":      return "1L";
            case "byte":      return "(byte)1";
            case "short":     return "(short)1";
            // String
            case "String":    return "\"test\"";
            // Boxed types — return the unboxed primitive literal
            case "Integer":   return "1";
            case "Long":      return "1L";
            case "Double":    return "1.0";
            case "Float":     return "1.0f";
            case "Boolean":   return "true";
            case "Character": return "'a'";
            case "Byte":      return "(byte)1";
            case "Short":     return "(short)1";
            // enum — return 0 (first ordinal)
            case "Enum":      return "0";
            // String[] — length proxy stub
            case "String[]":  return "new String[]{\"a\",\"b\"}";
            // 1D arrays
            case "int[]":     return "new int[]{1,2,3}";
            case "double[]":  return "new double[]{1.0,2.0,3.0}";
            case "char[]":    return "new char[]{'a','b','c'}";
            case "byte[]":    return "new byte[]{1,2,3}";
            case "float[]":   return "new float[]{1.0f,2.0f,3.0f}";
            case "long[]":    return "new long[]{1L,2L,3L}";
            case "short[]":   return "new short[]{(short)1,(short)2,(short)3}";  // FIXED: cast needed
            case "boolean[]": return "new boolean[]{true,false}";
            // 2D arrays
            case "int[][]":     return "new int[][]{{1,2},{3,4}}";
            case "char[][]":    return "new char[][]{{'a','b'},{'c','d'}}";
            case "double[][]":  return "new double[][]{{1.0,2.0},{3.0,4.0}}";
            case "byte[][]":    return "new byte[][]{{(byte)1,(byte)2},{(byte)3,(byte)4}}";  // FIXED: casts
            case "float[][]":   return "new float[][]{{1.0f,2.0f},{3.0f,4.0f}}";
            case "long[][]":    return "new long[][]{{1L,2L},{3L,4L}}";
            case "short[][]":   return "new short[][]{{(short)1,(short)2},{(short)3,(short)4}}";  // ADDED
            // Collections — size proxy stubs (concrete empty instances for main method)
            case "List":   return "0";
            case "Map":    return "0";
            case "Set":    return "0";
            // default int
            default: return "1";
        }
    }

    /**
     * Returns true for types that cannot be directly returned from
     * JPF-symbc uninterpreted functions (arrays, String, 2D arrays,
     * String[], and collections).
     * These are modelled as int (length/size proxy) in UF return types.
     */
   private boolean isComplexType(String javaType) {
    if (javaType == null) return false;
    // Do not treat 2D arrays as complex — they are internal working
    // variables (e.g. dp[][]) not output values. The actual return
    // is always a scalar extracted from the array (e.g. dp[n][W]).
    if (javaType.endsWith("[][]")) return false;
    return javaType.endsWith("[]")
            || javaType.equals("String") || isCollectionType(javaType);
     }

    /**
     * Returns true for collection types (List, Map, Set and their impls).
     * All are modelled as an int size proxy.
     */
    private boolean isCollectionType(String javaType) {
        if (javaType == null) return false;
        switch (javaType) {
            case "List": case "Map": case "Set": return true;
            default: return false;
        }
    }

    /**
     * Returns true for 2D array types.
     */
    /** Public accessor for typesMapping — used by callers to check param types. */
    public String getTypeMapping(String jvmType) {
        return typesMapping.get(jvmType);
    }

    private boolean is2DArray(String javaType) {
        if (javaType == null) return false;
        return javaType.endsWith("[][]");
    }

    // ---------------------------------------------------------------------
    // Faithfulness of the uninterpreted-function abstraction.
    //
    // Replacing a common block by "out = UF_out_k(in...)" is only sound if the
    // block's entire effect is the values of its scalar outputs, and those are
    // a function of the arguments passed. Otherwise an EQUIVALENT verdict on
    // the abstracted programs says nothing about the real ones. Such blocks
    // are left concrete instead (saveNewProcedure copies them verbatim):
    // that costs speed, never soundness.
    // ---------------------------------------------------------------------

    private static final Set<String> PURE_RECEIVERS = new HashSet<>(Arrays.asList(
            "Math", "Integer", "Long", "Double", "Float", "Short", "Byte",
            "Character", "Boolean", "String"));
    private static final Set<String> PURE_METHODS = new HashSet<>(Arrays.asList(
            "length", "charAt", "size", "get", "getOrDefault", "contains", "containsKey",
            "equals", "equalsIgnoreCase", "isEmpty", "indexOf", "lastIndexOf", "substring",
            "startsWith", "endsWith", "toString", "valueOf", "compareTo", "hashCode",
            "toUpperCase", "toLowerCase", "trim", "toCharArray", "abs", "max", "min"));
    private static final Set<String> IMMUTABLE_REFERENCE_TYPES = new HashSet<>(Arrays.asList(
            "Ljava/lang/String;", "Ljava/lang/Integer;", "Ljava/lang/Long;", "Ljava/lang/Double;",
            "Ljava/lang/Float;", "Ljava/lang/Short;", "Ljava/lang/Byte;",
            "Ljava/lang/Character;", "Ljava/lang/Boolean;"));

    private static List<String> readLines(String path) {
        if (path == null) return null;
        try (BufferedReader r = new BufferedReader(new FileReader(path))) {
            List<String> lines = new ArrayList<>();
            String l;
            while ((l = r.readLine()) != null) lines.add(l);
            return lines;
        } catch (IOException e) {
            return null;
        }
    }

    private static String blockSource(List<String> lines, ArrayList<Integer> block) {
        StringBuilder sb = new StringBuilder();
        for (int ln = block.get(0); ln <= block.get(block.size() - 1); ln++) {
            if (ln - 1 < 0 || ln - 1 >= lines.size()) return null;
            sb.append(lines.get(ln - 1)).append('\n');
        }
        return sb.toString();
    }

    /**
     * Array parameters whose shape the JPF wrapper pins (getMainProcedure), so
     * they can be passed to a UF element by element: 2D parameters (fixed
     * rows x cols) that the method never rebinds. 1D lengths vary per path.
     */
    private Set<String> fixedLengthArrayParams(String[] methodParams, Map<String, String> varTypes,
                                               List<String> procLines) {
        Set<String> result = new HashSet<>();
        if (methodParams == null) return result;
        String source = procLines == null ? "" : String.join("\n", procLines);
        for (String p : methodParams) {
            String t = typesMapping.get(varTypes.get(p));
            if (t == null || !is2DArray(t) || t.startsWith("String")) continue;
            if (java.util.regex.Pattern.compile("\\b" + java.util.regex.Pattern.quote(p) + "\\s*=(?!=)")
                    .matcher(source).find()) continue;
            result.add(p);
        }
        return result;
    }

    // Helper methods marked @UnInterpreted are compared across the two programs
    // purely by name and arguments, so this is only sound for helpers that are
    // the same total, side-effect-free function in both. null = no restriction.
    private Set<String> uninterpretableHelpers = null;

    public void setUninterpretableHelpers(Set<String> helpers) { this.uninterpretableHelpers = helpers; }

    public static Set<String> computeUninterpretableHelpers(String path1, String path2, String targetMethod) {
        Set<String> result = new HashSet<>();
        try {
            Map<String, String> h1 = totalPureHelperBodies(path1, targetMethod);
            Map<String, String> h2 = totalPureHelperBodies(path2, targetMethod);
            for (Map.Entry<String, String> e : h1.entrySet())
                if (e.getValue().equals(h2.get(e.getKey()))) result.add(e.getKey());
        } catch (Exception e) {
            result.clear();
        }
        return result;
    }

    /** name -> normalized body, for helpers whose body is one non-throwing return over immutable params. */
    private static Map<String, String> totalPureHelperBodies(String path, String targetMethod) throws IOException {
        Map<String, String> bodies = new HashMap<>();
        CompilationUnit cu = StaticJavaParser.parse(new File(path));
        com.github.javaparser.ast.body.ClassOrInterfaceDeclaration cls =
                cu.findFirst(com.github.javaparser.ast.body.ClassOrInterfaceDeclaration.class).orElse(null);
        if (cls == null || !cls.getFields().isEmpty()) return bodies;
        String className = cls.getNameAsString();
        Map<String, Integer> overloads = new HashMap<>();
        for (MethodDeclaration m : cls.getMethods()) overloads.merge(m.getNameAsString(), 1, Integer::sum);
        for (MethodDeclaration m : cls.getMethods()) {
            String name = m.getNameAsString();
            if (name.equals(targetMethod) || name.equals("main") || overloads.get(name) > 1) continue;
            if (m.getType().isVoidType() || !m.getBody().isPresent()) continue;
            boolean immutableParams = m.getParameters().stream().allMatch(p ->
                    p.getType().isPrimitiveType() || IMMUTABLE_SOURCE_TYPES.contains(p.getType().asString()));
            if (!immutableParams) continue;
            BlockStmt body = m.getBody().get();
            if (body.getStatements().size() != 1 || !body.getStatement(0).isReturnStmt()) continue;
            Expression ret = body.getStatement(0).asReturnStmt().getExpression().orElse(null);
            if (ret == null || !isTotalExpression(ret)) continue;
            bodies.put(name, m.getType().asString() + " " + m.getParameters() + " "
                    + body.toString().replace(className, "$CLASS$"));
        }
        return bodies;
    }

    private static final Set<String> IMMUTABLE_SOURCE_TYPES = new HashSet<>(Arrays.asList(
            "String", "Integer", "Long", "Double", "Float", "Short", "Byte", "Character", "Boolean"));

    private static boolean isTotalExpression(Expression e) {
        for (com.github.javaparser.ast.expr.BinaryExpr b : e.findAll(com.github.javaparser.ast.expr.BinaryExpr.class))
            if (b.getOperator() == com.github.javaparser.ast.expr.BinaryExpr.Operator.DIVIDE
                    || b.getOperator() == com.github.javaparser.ast.expr.BinaryExpr.Operator.REMAINDER)
                return false;
        if (!e.findAll(com.github.javaparser.ast.expr.ArrayAccessExpr.class).isEmpty()) return false;
        if (!e.findAll(com.github.javaparser.ast.expr.ObjectCreationExpr.class).isEmpty()) return false;
        for (MethodCallExpr m : e.findAll(MethodCallExpr.class)) {
            boolean mathCall = m.getScope().isPresent() && m.getScope().get().toString().equals("Math")
                    && Arrays.asList("abs", "max", "min").contains(m.getNameAsString());
            if (!mathCall) return false;
        }
        return true;
    }

    /** Line range and condition variables of every loop in the first (target) method. */
    private static void collectLoops(List<String> procLines, List<int[]> ranges, List<Set<String>> condVars) {
        if (procLines == null) return;
        try {
            CompilationUnit cu = StaticJavaParser.parse(String.join("\n", procLines));
            MethodDeclaration target = cu.findFirst(MethodDeclaration.class).orElse(null);
            if (target == null) return;
            List<com.github.javaparser.ast.Node> loops = new ArrayList<>();
            loops.addAll(target.findAll(com.github.javaparser.ast.stmt.WhileStmt.class));
            loops.addAll(target.findAll(com.github.javaparser.ast.stmt.DoStmt.class));
            loops.addAll(target.findAll(com.github.javaparser.ast.stmt.ForStmt.class));
            for (com.github.javaparser.ast.Node loop : loops) {
                Optional<Expression> cond;
                if (loop instanceof com.github.javaparser.ast.stmt.WhileStmt)
                    cond = Optional.of(((com.github.javaparser.ast.stmt.WhileStmt) loop).getCondition());
                else if (loop instanceof com.github.javaparser.ast.stmt.DoStmt)
                    cond = Optional.of(((com.github.javaparser.ast.stmt.DoStmt) loop).getCondition());
                else
                    cond = ((com.github.javaparser.ast.stmt.ForStmt) loop).getCompare();
                Set<String> names = new HashSet<>();
                cond.ifPresent(c -> c.findAll(com.github.javaparser.ast.expr.NameExpr.class)
                        .forEach(n -> names.add(n.getNameAsString())));
                ranges.add(new int[]{loop.getBegin().get().line, loop.getEnd().get().line});
                condVars.add(names);
            }
        } catch (Exception e) {
            ranges.clear();
            condVars.clear();
        }
    }

    /**
     * An output that a loop condition reads, where the loop itself stays in the
     * program (it is not wholly inside this block), would turn the loop bound
     * into an unconstrained UF value: JPF can then never show termination and
     * unrolls to its depth limit. Sound, but it times out, so keep it concrete.
     */
    private static String controlsSurvivingLoop(Set<String> outputs, ArrayList<Integer> block,
                                                List<int[]> loopRanges, List<Set<String>> loopConditionVars) {
        int bs = block.get(0), be = block.get(block.size() - 1);
        for (int k = 0; k < loopRanges.size(); k++) {
            int[] loop = loopRanges.get(k);
            if (bs <= loop[0] && loop[1] <= be) continue;
            // A fragment of a loop body: its outputs feed the next iteration (e.g.
            // mid -> lo/hi in a binary search), so an opaque UF value there breaks
            // the loop's progress and JPF unrolls it to the depth limit. Only
            // loop-free code or whole loops are abstracted.
            if (loop[0] < bs && be <= loop[1])
                return "block lies inside the loop at line " + loop[0];
            for (String out : outputs)
                if (loopConditionVars.get(k).contains(out))
                    return "output '" + out + "' controls the loop at line " + loop[0];
        }
        return null;
    }

    /** Arrays are passed element-wise (their length is fixed by the JPF wrapper). */
    private void appendUFArgument(String name, String type, StringBuilder parameters, StringBuilder replacement) {
        if (is2DArray(type)) {
            String elem = type.substring(0, type.indexOf('['));
            for (int r = 0; r < array2DRows; r++)
                for (int c = 0; c < array2DCols; c++) {
                    parameters.append(elem).append(" Un").append(name).append('_').append(r).append('_').append(c).append(',');
                    replacement.append(name).append('[').append(r).append("][").append(c).append("],");
                }
        } else if (type.endsWith("[]")) {
            String elem = type.substring(0, type.indexOf('['));
            for (int k = 0; k < array1DLen; k++) {
                parameters.append(elem).append(" Un").append(name).append('_').append(k).append(',');
                replacement.append(name).append('[').append(k).append("],");
            }
        } else {
            parameters.append(type).append(" Un").append(name).append(',');
            replacement.append(name).append(',');
        }
    }

    /**
     * True if every execution of the block overwrites {@code var} without reading
     * it first: a top-level "var = expr" whose expr does not mention var, and no
     * statement that could leave the block before it.
     */
    static boolean definitelyAssigned(String blockSource, String var) {
        if (blockSource == null) return false;
        BlockStmt blk;
        try {
            blk = StaticJavaParser.parseBlock("{\n" + blockSource + "}");
        } catch (Exception ex) {
            return false;
        }
        for (com.github.javaparser.ast.stmt.Statement s : blk.getStatements()) {
            if (!s.findAll(com.github.javaparser.ast.stmt.ReturnStmt.class).isEmpty()
                    || !s.findAll(com.github.javaparser.ast.stmt.ThrowStmt.class).isEmpty()
                    || !s.findAll(com.github.javaparser.ast.stmt.BreakStmt.class).isEmpty()
                    || !s.findAll(com.github.javaparser.ast.stmt.ContinueStmt.class).isEmpty())
                return false;
            if (s.isExpressionStmt() && s.asExpressionStmt().getExpression().isAssignExpr()) {
                AssignExpr a = s.asExpressionStmt().getExpression().asAssignExpr();
                if (a.getOperator() == AssignExpr.Operator.ASSIGN && a.getTarget().isNameExpr()
                        && a.getTarget().asNameExpr().getNameAsString().equals(var)) {
                    boolean readsVar = a.getValue().findAll(com.github.javaparser.ast.expr.NameExpr.class)
                            .stream().anyMatch(n -> n.getNameAsString().equals(var));
                    return !readsVar;
                }
            }
        }
        return false;
    }

    /** @return why the block cannot be abstracted faithfully, or null if it can. */
    private String unfaithfulAbstractionReason(Map<String, Pair<Boolean, HashSet<String>>> content,
                                               Map<String, String> varTypes,
                                               Set<String> fixedLengthArrayParams,
                                               String blockSource) {
        if (blockSource == null) return "block source unavailable";
        for (Map.Entry<String, Pair<Boolean, HashSet<String>>> e : content.entrySet()) {
            String out = e.getKey();
            String outType = typesMapping.get(varTypes.get(out));
            if (outType == null)
                return "output '" + out + "' has an unsupported type";
            if (is2DArray(outType) || isComplexType(outType))
                return "output '" + out + "' (" + outType + ") cannot be returned by an uninterpreted function";
            for (String in : e.getValue().getValue()) {
                String inType = typesMapping.get(varTypes.get(in));
                if (inType == null)
                    return "input '" + in + "' has an unknown or unsupported type";
                if (inType.equals("String") || inType.equals("String[]") || isCollectionType(inType))
                    return "input '" + in + "' (" + inType + ") would be reduced to its length/size";
                if (inType.endsWith("[]") && !fixedLengthArrayParams.contains(in))
                    return "input array '" + in + "' has no length fixed by the JPF wrapper";
            }
        }
        BlockStmt blk;
        try {
            blk = StaticJavaParser.parseBlock("{\n" + blockSource + "}");
        } catch (Exception ex) {
            return "block source could not be parsed";
        }
        for (AssignExpr a : blk.findAll(AssignExpr.class))
            if (!a.getTarget().isNameExpr())
                return "writes to '" + a.getTarget() + "' (heap effect)";
        for (UnaryExpr u : blk.findAll(UnaryExpr.class)) {
            boolean incDec = u.getOperator() == UnaryExpr.Operator.PREFIX_INCREMENT
                    || u.getOperator() == UnaryExpr.Operator.PREFIX_DECREMENT
                    || u.getOperator() == UnaryExpr.Operator.POSTFIX_INCREMENT
                    || u.getOperator() == UnaryExpr.Operator.POSTFIX_DECREMENT;
            if (incDec && !u.getExpression().isNameExpr())
                return "updates '" + u.getExpression() + "' (heap effect)";
        }
        for (MethodCallExpr m : blk.findAll(MethodCallExpr.class)) {
            if (m.getScope().isPresent()) {
                String receiver = m.getScope().get().toString();
                if (!PURE_RECEIVERS.contains(receiver) && !PURE_METHODS.contains(m.getNameAsString()))
                    return "calls '" + receiver + "." + m.getNameAsString() + "' (possible side effect)";
            } else {
                for (Expression arg : m.getArguments()) {
                    if (!arg.isNameExpr()) continue;
                    String t = varTypes.get(arg.asNameExpr().getNameAsString());
                    if (t != null && (t.startsWith("[") || t.startsWith("L"))
                            && !IMMUTABLE_REFERENCE_TYPES.contains(t))
                        return "passes reference '" + arg + "' to " + m.getNameAsString() + "() (possible mutation)";
                }
            }
        }
        return null;
    }

    /**
     * IMPROVED: Creates uninterpreted functions for all supported types.
     *
     * Fixes over previous version:
     *   - Complex output proxy assignment now uses a temp int local to avoid
     *     type mismatch when the original variable is an array/String type.
     *     Pattern: "int <varName>_len = UF_...(...); // proxy for <varName>"
     *   - Input null-safety: skips inputs where variablesTypesMapping has no entry
     *     rather than NPE in typesMapping.get(null).
     */
    public Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> creatingUninterpretedFunction(
            ArrayList<LinkedHashMap<String, Pair<Boolean, HashSet<String>>>> blockResultsWithVariableNames,
            Map<String, String> variablesTypesMapping,
            String[] methodParams) {
        return creatingUninterpretedFunction(blockResultsWithVariableNames, variablesTypesMapping,
                methodParams, null);
    }

    /**
     * @param procPath the (line-aligned, instrumented) source of the program the
     *        blocks belong to; used to check each block for effects the def-use
     *        outputs cannot express. Without it no block is abstracted.
     */
    public Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> creatingUninterpretedFunction(
            ArrayList<LinkedHashMap<String, Pair<Boolean, HashSet<String>>>> blockResultsWithVariableNames,
            Map<String, String> variablesTypesMapping,
            String[] methodParams,
            String procPath) {

        ArrayList<String> UninterpretedFunctions = new ArrayList<>();
        Map<Integer, ArrayList<String>> replacementStrings = new LinkedHashMap<>();
        lastFreshlyDefinedVars = new HashSet<>();

        // blockResults skips empty blocks (DefUseExtractor.extractBlocksInputsOutputs),
        // so index the source ranges the same way.
        List<ArrayList<Integer>> nonEmptyBlocks = new ArrayList<>();
        if (blocks != null) for (ArrayList<Integer> b : blocks) if (!b.isEmpty()) nonEmptyBlocks.add(b);
        List<String> procLines = readLines(procPath);
        Set<String> fixedLengthArrayParams = fixedLengthArrayParams(methodParams, variablesTypesMapping, procLines);
        List<int[]> loopRanges = new ArrayList<>();
        List<Set<String>> loopConditionVars = new ArrayList<>();
        collectLoops(procLines, loopRanges, loopConditionVars);

        for (int i = 0; i < blockResultsWithVariableNames.size(); i++) {
            int blockID = i + 1;
            Map<String, Pair<Boolean, HashSet<String>>> content = blockResultsWithVariableNames.get(i);
            ArrayList<Integer> range = i < nonEmptyBlocks.size() ? nonEmptyBlocks.get(i) : null;
            String blockSource = (procLines != null && range != null) ? blockSource(procLines, range) : null;
            String keepConcrete = unfaithfulAbstractionReason(content, variablesTypesMapping,
                    fixedLengthArrayParams, blockSource);
            if (keepConcrete == null && range != null)
                keepConcrete = controlsSurvivingLoop(content.keySet(), range, loopRanges, loopConditionVars);
            if (keepConcrete != null) {
                System.out.println("[INFO] Block " + blockID + " kept concrete: " + keepConcrete);
                continue;
            }
            ArrayList<String> perBlock = new ArrayList<>();
            Set<String> keys = content.keySet();

            for (String output : keys) {
                boolean mustBeDefined = content.get(output).getKey();
                HashSet<String> inputs = content.get(output).getValue();

                // unfaithfulAbstractionReason() admitted this block, so every output
                // is a scalar and every input a scalar or a fixed-length array parameter.
                String effectiveReturnType  = typesMapping.get(variablesTypesMapping.get(output));
                String effectiveReturnValue = valueBasedOnType(effectiveReturnType);

                String out      = output.replace(".", "");
                String funcName = "UF_" + out + "_" + blockID;
                StringBuilder parameters  = new StringBuilder();
                StringBuilder replacement = new StringBuilder();

                // An output declared before the block keeps its incoming value on
                // every path that does not assign it (e.g. "largest" when no loop
                // iteration runs); that value is then an input of the block.
                if (!mustBeDefined && !inputs.contains(output)
                        && !definitelyAssigned(blockSource, output)) {
                    inputs = new HashSet<>(inputs);
                    inputs.add(output);
                }

                for (String input : inputs)
                    appendUFArgument(input, typesMapping.get(variablesTypesMapping.get(input)),
                            parameters, replacement);

                // A block without inputs computes a constant; passing the method
                // parameters over-approximates that and keeps it a function of the inputs.
                if (parameters.length() == 0 && methodParams != null) {
                    for (String mp : methodParams) {
                        String mpType = typesMapping.get(variablesTypesMapping.get(mp));
                        if (mpType == null || mpType.equals("String") || isCollectionType(mpType)) continue;
                        if (mpType.endsWith("[]") && !fixedLengthArrayParams.contains(mp)) continue;
                        appendUFArgument(mp, mpType, parameters, replacement);
                    }
                }

                if (parameters.length()  > 0) parameters.setLength(parameters.length() - 1);
                if (replacement.length() > 0) replacement.setLength(replacement.length() - 1);

                String injectedUninterpreted =
                        "@UnInterpreted\npublic static "
                        + effectiveReturnType + " " + funcName
                        + "(" + parameters + "){\n"
                        + "return " + effectiveReturnValue + ";\n"
                        + "}\n";

                String replace = output + " = " + funcName + "(" + replacement + ");\n";
                if (mustBeDefined) {
                    replace = effectiveReturnType + " " + replace;
                    // `output` is now declared at method-body scope; saveNewProcedure()
                    // strips the type keyword from any later, unrelated redeclaration
                    // of the same name (e.g. a second "for (int i = 0; ...)").
                    lastFreshlyDefinedVars.add(output);
                }

                signature += "," + effectiveReturnType + " " + funcName;

                UninterpretedFunctions.add(injectedUninterpreted);
                if (replacementStrings.containsKey(blockID))
                    replacementStrings.get(blockID).add(replace);
                else {
                    perBlock.add(replace);
                    replacementStrings.put(blockID, perBlock);
                }
            }
        }

        if (DEBUG) System.out.println("UF " + UninterpretedFunctions);
        if (DEBUG) System.out.println("REPLACEMENT " + replacementStrings);
        return new Pair(UninterpretedFunctions, replacementStrings);
    }

    /**
     * EXTENDED: Handles all supported types in the generated main method.
     */
    // jpfTargetMethod: effective JPF method name (wrapper for 2D/1D-sort arrays)
    private String jpfTargetMethod = null;
    public String getJpfTargetMethod() { return jpfTargetMethod; }
    // 2D array dimensions (configurable, default 2x2)
    private int array2DRows = 2;
    private int array2DCols = 2;
    public void setArray2DDimensions(int rows, int cols) { this.array2DRows = rows; this.array2DCols = cols; }
    // 1D array length for sort benchmarks (configurable, default 3)
    private int array1DLen = 3;
    public void setArray1DLength(int len) { this.array1DLen = len; }
    public int getArray1DLength() { return array1DLen; }

    // Precondition over the analyzed method's parameters (p0, p1, ... by position),
    // e.g. "p2 == p0.length". Inputs violating it return the same constant in both
    // wrappers, so equivalence is decided on the inputs satisfying it only.
    private static String precondition = null;
    public static void setPrecondition(String pre) {
        precondition = (pre == null || pre.trim().isEmpty()) ? null : pre.trim();
    }

    // Java return type of the analyzed method (from its bytecode descriptor).
    public static final int MAX_INT_ARRAY_RETURN_LENGTH = 4;
    public static final String ARRAY_RETURN_BOUND_MARKER = "[ARDIFF] int[] return length exceeds bound";

    public static final int FIRST_INT_ARRAY_MUTATION_SELECTOR = MAX_INT_ARRAY_RETURN_LENGTH + 1;

    private String targetReturnType = "int";
    public void setTargetReturnType(String type) {
        this.targetReturnType = type.startsWith("java.lang.") ? type.substring("java.lang.".length()) : type;
    }

    public String getMainProcedure(String newClassName, String methodName, String[] methodParams,
            String[] constructorParams, Map<String, String> variablesTypesMapping) {
        // JPF always analyzes this wrapper. Its symbolic inputs are named by
        // position (Unp0, Unp1, ...), so input i is the same symbolic variable in
        // both programs whatever the parameters are called in each. Arrays are
        // built concretely from scalar inputs: 2D arrays have a fixed
        // array2DRows x array2DCols shape; 1D arrays take every length
        // 0..array1DLen, chosen by a symbolic selector through a complete
        // if/else chain (<= 0 is empty, anything above is full length).
        String wrapperName = methodName + "_sym";
        String callTarget = wrapperName;
        jpfTargetMethod = wrapperName;
        StringBuilder wp = new StringBuilder(), ab = new StringBuilder(), ca = new StringBuilder();
        List<String> observedArrays = new ArrayList<>();
        boolean projectsIntArray = "int[]".equals(targetReturnType);
        boolean observesMutations = projectsIntArray || "int".equals(targetReturnType);
        for (int idx = 0; idx < methodParams.length; idx++) {
            String param = methodParams[idx];
            String pt = typesMapping.get(variablesTypesMapping.get(param));
            if (pt == null) pt = "int";
            String in = "Unp" + idx;
            if (observesMutations && "int[]".equals(pt) && array1DLen > 0) {
                observedArrays.add(in);
            }
            if (is2DArray(pt)) {
                String et = pt.replace("[][]", "");
                for (int r = 0; r < array2DRows; r++)
                    for (int c = 0; c < array2DCols; c++) wp.append(et).append(' ').append(in).append('_').append(r).append('_').append(c).append(',');
                ab.append(pt).append(' ').append(in).append(" = new ").append(et).append("[][]{");
                for (int r = 0; r < array2DRows; r++) {
                    ab.append(r > 0 ? ",{" : "{");
                    for (int c = 0; c < array2DCols; c++) ab.append(c > 0 ? "," : "").append(in).append('_').append(r).append('_').append(c);
                    ab.append('}');
                }
                ab.append("};\n");
                ca.append(in).append(',');
            } else if (pt.endsWith("[]")) {
                String et = pt.replace("[]", "");
                for (int k = 0; k < array1DLen; k++) wp.append(et).append(' ').append(in).append('_').append(k).append(',');
                String sel = in + "_len";
                wp.append("int ").append(sel).append(',');
                ab.append(pt).append(' ').append(in).append(";\n");
                boolean nullableArray = observesMutations && "int[]".equals(pt) && array1DLen > 0;
                boolean canShareFirstArray = nullableArray && observedArrays.size() == 2;
                if (canShareFirstArray) {
                    ab.append("if (UnpArrayAlias > 0) ").append(in).append(" = ")
                      .append(observedArrays.get(0)).append("; else {\n");
                }
                if (nullableArray) ab.append("if (").append(sel).append(" < 0) ").append(in).append(" = null;\n");
                for (int len = 0; len <= array1DLen; len++) {
                    StringBuilder elems = new StringBuilder();
                    for (int k = 0; k < len; k++) elems.append(k > 0 ? "," : "").append(in).append('_').append(k);
                    String guard = len == 0 ? (nullableArray ? "else if (" : "if (") + sel + " <= 0) "
                            : len == array1DLen ? "else "
                            : "else if (" + sel + " == " + len + ") ";
                    ab.append(guard).append(in).append(" = new ").append(et).append("[]{").append(elems).append("};\n");
                }
                if (canShareFirstArray) ab.append("}\n");
                ca.append(in).append(',');
            } else {
                // Collections are modelled by their size: rewriteCollectionParams
                // turns the method's List/Map/Set parameter into an int.
                wp.append(isCollectionType(pt) ? "int" : pt).append(' ').append(in).append(',');
                ca.append(in).append(',');
            }
        }
        if (wp.length() > 0) wp.setLength(wp.length() - 1);
        if (ca.length() > 0) ca.setLength(ca.length() - 1);
        // jpf-symbc needs at least one symbolic input; a method without
        // parameters gets an unused one (its result is then a constant).
        boolean projectsState = projectsIntArray || !observedArrays.isEmpty();
        if (projectsState) {
            if (wp.length() > 0) wp.append(',');
            wp.append("int UnpArrayResult");
            if (observedArrays.size() >= 2) wp.append(",int UnpArrayAlias");
        } else if (methodParams.length == 0) {
            wp.append("int Unp_unused");
        }
        String call = methodName + "(" + ca + ");\n";
        boolean isVoid = "void".equals(targetReturnType);
        if (precondition != null) {
            String guard = precondition.replaceAll("\\bp(\\d+)\\b", "Unp$1");
            String defaultReturn = isVoid ? "" : projectsIntArray ? " 0" : " " + valueBasedOnType(targetReturnType);
            if (!observedArrays.isEmpty()) ab.append("try {\n");
            ab.append("if (!(").append(guard).append(")) return").append(defaultReturn).append(";\n");
            if (!observedArrays.isEmpty()) {
                // A partial precondition is false where a nullable argument makes it undefined.
                ab.append("} catch (NullPointerException ardiffUndefinedPrecondition) { return")
                  .append(defaultReturn).append("; }\n");
            }
        }
        String wrapperReturnType = targetReturnType;
        String wrapperBody = isVoid ? call : "return " + call;
        if (projectsState) {
            wrapperReturnType = "int";
            ab.append(targetReturnType).append(" ardiffResult = ").append(call);
        }
        if (projectsIntArray) {
            // Projection zero observes length (-1 for null). Positive projections
            // observe one element each. Together they determine the bounded value.
            ab.append("if (ardiffResult != null && ardiffResult.length > ")
              .append(MAX_INT_ARRAY_RETURN_LENGTH).append(") {\n")
              .append("System.out.println(\"").append(ARRAY_RETURN_BOUND_MARKER)
              .append("\"); return 0; }\n")
              .append("if (UnpArrayResult <= 0) return ardiffResult == null ? -1 : ardiffResult.length;\n");
            // Constant indices preserve the element attributes in Symbolic PathFinder.
            for (int index = 0; index < MAX_INT_ARRAY_RETURN_LENGTH; index++) {
                ab.append("if (UnpArrayResult == ").append(index + 1)
                  .append(") return ardiffResult != null && ardiffResult.length > ").append(index)
                  .append(" ? ardiffResult[").append(index).append("] : 0;\n");
            }
        } else if (projectsState) {
            ab.append("if (UnpArrayResult <= 0) return ardiffResult;\n");
        }
        if (projectsState) {
            // The wrapper retains the caller's references even if the callee reassigns its parameters.
            int selector = FIRST_INT_ARRAY_MUTATION_SELECTOR;
            for (String array : observedArrays) {
                for (int index = 0; index < array1DLen; index++) {
                    ab.append("if (UnpArrayResult == ").append(selector++)
                      .append(") return ").append(array).append(" != null && ")
                      .append(array).append(".length > ").append(index)
                      .append(" ? ").append(array).append('[').append(index).append("] : 0;\n");
                }
            }
            wrapperBody = "return 0;\n";
        }
        String wrapperMethod = "public static " + wrapperReturnType + " " + wrapperName + "(" + wp + "){\n"
                + ab + wrapperBody + "}\n";
        String mainProcedure = "public static void main(String[] args){\n"
                + newClassName + toolName + " temp = new " + newClassName + toolName + "(";
        for (String type : constructorParams) {
            String paramType = typesMapping.get(type);
            if (paramType == null) paramType = "int";
            mainProcedure += valueBasedOnType(paramType) + ",";
        }
        if (constructorParams != null && constructorParams.length > 0)
            mainProcedure = mainProcedure.substring(0, mainProcedure.length() - 1);
        mainProcedure += ");\n" + "temp." + callTarget + "(";
        for (String param : methodParams) {
            String paramType = typesMapping.get(variablesTypesMapping.get(param));
            if (paramType == null) paramType = "int";
            // Concrete seed values only start the run; JPF treats the inputs as symbolic.
            if (is2DArray(paramType)) {
                String seed = valueBasedOnType(paramType.replace("[][]", ""));
                for (int k = 0; k < array2DRows * array2DCols; k++) mainProcedure += seed + ",";
            } else if (paramType.endsWith("[]")) {
                String seed = valueBasedOnType(paramType.replace("[]", ""));
                for (int k = 0; k < array1DLen; k++) mainProcedure += seed + ",";
                mainProcedure += array1DLen + ",";  // length selector
            } else { mainProcedure += valueBasedOnType(paramType) + ","; }
        }
        numParameters = methodParams.length;
        if (projectsState) {
            mainProcedure += "0";  // return value or post-call array projection selector
            if (observedArrays.size() >= 2) mainProcedure += ",0";  // shared-reference selector
        } else if (methodParams != null && methodParams.length > 0)
            mainProcedure = mainProcedure.substring(0, mainProcedure.length() - 1);
        else
            mainProcedure += "0";  // the wrapper's unused symbolic input
        mainProcedure += ");\n}\n";
        return wrapperMethod + mainProcedure;
    }

    public void saveNewProcedure(String procPath, String newClassName, ArrayList<String> uFunctions,
            Map<Integer, ArrayList<String>> replacement, String mainMethod)
            throws FileNotFoundException, IOException {
        saveNewProcedure(procPath, newClassName, uFunctions, replacement, mainMethod,
                java.util.Collections.<String>emptySet());
    }

    public void saveNewProcedure(String procPath, String newClassName, ArrayList<String> uFunctions,
            Map<Integer, ArrayList<String>> replacement, String mainMethod,
            Set<String> freshlyDefinedVars)
            throws FileNotFoundException, IOException {

        String newProgram  = "";
        String oldClassName = newClassName.substring(1);
        BufferedReader br  = new BufferedReader(new FileReader(new File(procPath)));
        int last = 1;
        String line = br.readLine();

        while (line != null && !line.contains("class")) {
            if (!line.contains("package"))
                newProgram += rewriteCollectionParams(line) + "\n";
            else {
                String[] packageLine = line.split(";")[0].split("package ");
                this.packageName = (packageLine.length > 1) ? packageLine[1] : packageLine[0];
                newProgram += line + "\n";
            }
            line = br.readLine();
            last++;
        }

        if (line == null) throw new IllegalArgumentException();
        String[] aroundClass = line.split("class ");
        String[] beforeBrace = aroundClass[aroundClass.length - 1].split("\\s*\\{");
        newProgram += aroundClass[0] + "class " + "I" + beforeBrace[0] + toolName + "{\n";
        last++;

        if (blocks != null) {
            int blockID = 0;  // numbered like DefUseExtractor, which skips empty blocks
            for (int i = 0; i < blocks.size(); i++) {
                ArrayList<Integer> block = blocks.get(i);
                if (block.isEmpty()) continue;
                blockID++;
                for (int j = last; j < block.get(0); j++) {
                    String st = br.readLine();
                    st = st.replace(oldClassName, newClassName + toolName);
                    st = rewriteCollectionParams(st);
                    newProgram += st + "\n";
                }
                int replacementSize = 0;
                ArrayList<String> rep = replacement.get(blockID);
                if (rep == null) {
                    // Block left concrete (no faithful abstraction exists, see
                    // creatingUninterpretedFunction). Copy it verbatim: skipping
                    // its lines would delete its effect from the analyzed program.
                    for (int a = block.get(0); a <= block.get(block.size() - 1); a++) {
                        String st = br.readLine();
                        st = st.replace(oldClassName, newClassName + toolName);
                        newProgram += rewriteCollectionParams(st) + "\n";
                    }
                    last = block.get(block.size() - 1) + 1;
                    continue;
                }
                for (String s : rep) { br.readLine(); newProgram += s; }
                replacementSize = rep.size();
                int size = (1 + block.get(block.size() - 1) - block.get(0)) - replacementSize;
                for (int a = 0; a < size; a++) br.readLine();
                last = block.get(block.size() - 1) + 1;
            }
        }

        line = br.readLine();
        String remainingProgram = "";
        while (line != null) {
            String nextLine = null;
            if (!line.trim().contains("}") ||
                    (nextLine = br.readLine()) != null && !nextLine.trim().isEmpty()) {
                if (line.contains("public") || line.contains("private") || line.contains("static")) {
                    for (int i = 2; i < methods.size(); i++) {
                        MethodNode method = methods.get(i);
                        boolean declaresIt = java.util.regex.Pattern.compile(
                                "\\b" + java.util.regex.Pattern.quote(method.name) + "\\s*\\(").matcher(line).find();
                        if (declaresIt && (uninterpretableHelpers == null
                                || uninterpretableHelpers.contains(method.name)))
                            remainingProgram += "@UnInterpreted\n";
                    }
                }
                remainingProgram += line + "\n";
                if (nextLine == null) { line = br.readLine(); continue; }
            }
            line = nextLine;
        }

        remainingProgram = remainingProgram.replace(oldClassName, newClassName + toolName);
        // Rewrite collection parameters to int proxies so JPF-symbc can handle them
        String[] remainingLines = remainingProgram.split("\n");
        remainingProgram = "";
        for (String rl : remainingLines) {
            remainingProgram += rewriteCollectionParams(rl) + "\n";
        }
        // A variable named in freshlyDefinedVars was already declared earlier
        // (by creatingUninterpretedFunction()'s abstraction) at plain
        // method-body scope. If this LATER, otherwise-untouched part of the
        // method independently re-declares the same common name for
        // something entirely unrelated (e.g. a separate loop that also uses
        // "i" as its index), that redeclaration fails to compile with
        // "variable X is already defined". Strip the type keyword off such a
        // redeclaration — Java allows a for-loop header (or a plain
        // statement) to reuse an already-in-scope variable without
        // redeclaring it, so "for (int i = 0; ...)" becomes "for (i = 0;
        // ...)", which correctly resolves to the existing variable. This
        // only matches an actual fresh declaration (type keyword directly
        // followed by this exact name and then "="), so it never touches a
        // mere read of the name (e.g. "if (minIdx != i)"), which is left
        // completely alone and keeps working as before.
        if (freshlyDefinedVars != null) {
            for (String varName : freshlyDefinedVars) {
                remainingProgram = remainingProgram.replaceAll(
                        "\\b(?:int|long|double|float|boolean|char|byte|short)\\s+("
                                + java.util.regex.Pattern.quote(varName) + ")\\b(?=\\s*=)",
                        "$1");
            }
        }
        newProgram += remainingProgram;
        if (uFunctions != null) for (String func : uFunctions) newProgram += func;
        newProgram += mainMethod + "}\n";

        File newFile = new File(sourcePath + "/" + newClassName + toolName + ".java");
        newFile.getParentFile().mkdir();
        if (!newFile.exists()) newFile.createNewFile();
        FileWriter writer = new FileWriter(newFile);
        writer.write(newProgram);
        writer.close();
        if (System.getenv("ARDIFF_DEBUG_DUMP") != null) {
            System.out.println("[DEBUGDUMP saveNewProcedure] " + newFile.getAbsolutePath());
            System.out.println(newProgram);
            System.out.println("[END DEBUGDUMP]");
        }
        compile(classpath, newFile);
    }
}
//MIT-LICENSE
package equiv.checking;

import com.microsoft.z3.*;
import equiv.checking.symparser.AbstractSymParser;
import equiv.checking.symparser.SymParser;
import equiv.checking.symparser.SymParserSMTLib;
import javafx.util.Pair;

import java.io.*;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static equiv.checking.Paths.*;
import static equiv.checking.Utils.DEBUG;

public class SymbolicExecutionRunner {

    protected String oldFileName, newFileName, targetMethod, path;
    protected int methodInputs, bound, timeout;
    protected String SMTSolver;
    public long z3time;
    protected int minInt, maxInt;
    protected double minDouble, maxDouble;
    protected long minLong, maxLong;
    protected String packageName;
    protected boolean Error = true, reachedEnd = false, boundEnough = true;
    protected boolean parseFromSMTLib, Z3_TERMINAL;
    protected String terminalInput = "", errorInJPF = "";
    protected String firstSummary = "", secondSummary = "";

    // =========================================================================
    // EXTENDED: Array/String/2D reference normalization registry
    // Covers ALL JPF object reference patterns:
    //   [C@hex  = char[]        [I@hex  = int[]       [D@hex  = double[]
    //   [B@hex  = byte[]        [F@hex  = float[]     [J@hex  = long[]
    //   [S@hex  = short[]       [Z@hex  = boolean[]
    //   [[I@hex = int[][]       [[C@hex = char[][]    [[D@hex = double[][]
    //   Ljava/lang/String;@hex  = String
    // =========================================================================
    protected Map<String, String> arrayRefToSymName = new LinkedHashMap<>();
    protected Map<String, String> arrayRefToJavaType = new LinkedHashMap<>();
    protected int arraySymCounter  = 0;
    protected int stringSymCounter = 0;

    public SymbolicExecutionRunner(String path, String packageName, String oldFile, String newFile,
            String targetMethod, int methodInputs, int bound, int timeout, String SMTSolver,
            int minint, int maxint, double mindouble, double maxdouble, long minlong, long maxlong,
            boolean parseFromSMTLib, boolean z3Terminal) {
        this.oldFileName    = oldFile;
        this.newFileName    = newFile;
        this.path           = path + "/";
        this.packageName    = packageName;
        this.targetMethod   = targetMethod;
        this.methodInputs   = methodInputs;
        this.bound          = bound;
        this.timeout        = timeout;
        this.SMTSolver      = SMTSolver;
        this.minInt         = minint;
        this.maxInt         = maxint;
        this.minDouble      = mindouble;
        this.maxDouble      = maxdouble;
        this.minLong        = minlong;
        this.maxLong        = maxlong;
        this.parseFromSMTLib = parseFromSMTLib;
        this.Z3_TERMINAL    = z3Terminal;
    }

    public SymbolicExecutionRunner(String oldFile, String newFile, String targetMethod, int methodInputs) {
        this.oldFileName  = oldFile;
        this.newFileName  = newFile;
        this.path         = "src/examples/demo/instrumented/";
        this.packageName  = "demo.instrumented";
        this.targetMethod = targetMethod;
        this.methodInputs = methodInputs;
        bound      = 5;
        timeout    = 100000;
        SMTSolver  = "z3";
        minInt     = -100;  maxInt    = 100;
        minDouble  = -100.0; maxDouble = 100.0;
        minLong    = -100;  maxLong   = 100;
        parseFromSMTLib = false;
    }

    // =========================================================================
    // EXTENDED: Universal JPF reference normalizer
    // Handles ALL array types + String + 2D arrays
    // =========================================================================

    /**
     * EXTENDED: Detects and registers ALL JPF object reference patterns.
     *
     * IMPORTANT ordering: 2D patterns ([[ prefix) are matched BEFORE 1D patterns
     * ([ prefix) to prevent a 2D ref like [[I@abc being incorrectly split into
     * "[" + "[I@abc" by the 1D regex.  The pre-built 2D pattern uses a negative
     * lookbehind so it only matches refs not already captured as 2D.
     */
    private void registerArrayRefs(String jpfLine) {
        if (jpfLine == null || jpfLine.isEmpty()) return;

        // --- Step 1: 2D arrays first ---
        Pattern twoDPat = Pattern.compile("\\[\\[([ICDBFJSZ])@([0-9a-fA-F]+)");
        Matcher m2d = twoDPat.matcher(jpfLine);
        while (m2d.find()) {
            String fullRef  = m2d.group(0);
            char typeChar   = m2d.group(1).charAt(0);
            if (!arrayRefToSymName.containsKey(fullRef)) {
                String symName  = "arr2d" + arraySymCounter++;
                String javaType = get2DArrayJavaType(typeChar);
                arrayRefToSymName.put(fullRef, symName);
                arrayRefToJavaType.put(fullRef, javaType);
                if (DEBUG) System.out.println("[2DArrayRef] " + fullRef + " (" + javaType + ") -> " + symName);
            }
        }

        // --- Step 2: 1D arrays (skip anything that starts with [[, i.e. already registered) ---
        // Use negative lookbehind: (?<!\[) ensures we don't match [I inside [[I
        Pattern arrayPat = Pattern.compile("(?<!\\[)\\[([ICDBFJSZ])@([0-9a-fA-F]+)");
        Matcher m = arrayPat.matcher(jpfLine);
        while (m.find()) {
            String fullRef  = m.group(0);
            char typeChar   = m.group(1).charAt(0);
            if (!arrayRefToSymName.containsKey(fullRef)) {
                String symName  = "arr" + arraySymCounter++;
                String javaType = get1DArrayJavaType(typeChar);
                arrayRefToSymName.put(fullRef, symName);
                arrayRefToJavaType.put(fullRef, javaType);
                if (DEBUG) System.out.println("[ArrayRef] " + fullRef + " (" + javaType + ") -> " + symName);
            }
        }

        // --- Step 3: String references (JPF uses dots: Ljava.lang.String;@hex) ---
        // Negative lookbehind (?<!\[) ensures we don't match Ljava.lang.String; inside [Ljava.lang.String; (String[])
        Pattern strPat = Pattern.compile("(?<!\\[)L(?:java/lang/String|java\\.lang\\.String);@([0-9a-fA-F]+)");
        Matcher ms = strPat.matcher(jpfLine);
        while (ms.find()) {
            String fullRef = ms.group(0);
            if (!arrayRefToSymName.containsKey(fullRef)) {
                String symName = "str" + stringSymCounter++;
                arrayRefToSymName.put(fullRef, symName);
                arrayRefToJavaType.put(fullRef, "String");
                if (DEBUG) System.out.println("[StringRef] " + fullRef + " -> " + symName);
            }
        }

        // --- Step 4: String[] references — both [Ljava/lang/String;@hex and [Ljava.lang.String;@hex ---
        Pattern strArrPat = Pattern.compile("\\[L(?:java/lang/String|java\\.lang\\.String);@([0-9a-fA-F]+)");
        Matcher msa = strArrPat.matcher(jpfLine);
        while (msa.find()) {
            String fullRef = msa.group(0);
            if (!arrayRefToSymName.containsKey(fullRef)) {
                String symName = "strArr" + arraySymCounter++;
                arrayRefToSymName.put(fullRef, symName);
                arrayRefToJavaType.put(fullRef, "String[]");
                if (DEBUG) System.out.println("[StringArrRef] " + fullRef + " -> " + symName);
            }
        }

        // --- Step 5: Collection references (List, ArrayList, Map, HashMap, Set, HashSet) ---
        Pattern colPat = Pattern.compile(
            "(?:Ljava/util/(?:ArrayList|LinkedList|List|HashMap|LinkedHashMap|TreeMap|Map|HashSet|TreeSet|Set);)@([0-9a-fA-F]+)");
        Matcher mc = colPat.matcher(jpfLine);
        while (mc.find()) {
            String fullRef = mc.group(0);
            if (!arrayRefToSymName.containsKey(fullRef)) {
                String javaType = getCollectionJavaType(fullRef);
                String symName  = javaType.toLowerCase() + arraySymCounter++;
                arrayRefToSymName.put(fullRef, symName);
                arrayRefToJavaType.put(fullRef, javaType);
                if (DEBUG) System.out.println("[CollectionRef] " + fullRef + " (" + javaType + ") -> " + symName);
            }
        }
    }

    private String get1DArrayJavaType(char c) {
        switch (c) {
            case 'I': return "int[]";
            case 'C': return "char[]";
            case 'D': return "double[]";
            case 'B': return "byte[]";
            case 'F': return "float[]";
            case 'J': return "long[]";
            case 'S': return "short[]";
            case 'Z': return "boolean[]";
            default:  return "int[]";
        }
    }

    private String get2DArrayJavaType(char c) {
        switch (c) {
            case 'I': return "int[][]";
            case 'C': return "char[][]";
            case 'D': return "double[][]";
            case 'B': return "byte[][]";
            case 'F': return "float[][]";
            case 'J': return "long[][]";
            case 'S': return "short[][]";  // ADDED: was missing
            default:  return "int[][]";
        }
    }

    private String getCollectionJavaType(String fullRef) {
        if (fullRef.contains("ArrayList") || fullRef.contains("LinkedList")
                || fullRef.contains("/List;")) return "List";
        if (fullRef.contains("HashMap") || fullRef.contains("LinkedHashMap")
                || fullRef.contains("TreeMap") || fullRef.contains("/Map;")) return "Map";
        if (fullRef.contains("HashSet") || fullRef.contains("TreeSet")
                || fullRef.contains("/Set;")) return "Set";
        return "List";
    }

    /**
     * EXTENDED: Normalizes ALL JPF reference patterns in a constraint line.
     *
     * IMPROVED: replacement map is sorted longest-key-first before iterating.
     * This prevents a shorter key (e.g. "[I@abc") from partially clobbering
     * a longer key that shares the same prefix (e.g. "[[I@abc").
     *
     * Also handles:
     *   [C@15c.length[0]    → arr0_SYMINT   (char[] length)
     *   [[I@abc.length[0]   → arr2d0_SYMINT (int[][] outer length)
     *   [D@ff1[i]           → arr2_SYMREAL  (double[] element → Real)
     */
    private String normalizeArrayRefs(String constraint) {
        if (constraint == null) return null;
        String result = constraint;

        // IMPROVED: sort entries by key length descending so longer (more specific)
        // refs are replaced before shorter ones that could be substrings.
        List<Map.Entry<String, String>> sortedEntries = new ArrayList<>(arrayRefToSymName.entrySet());
        sortedEntries.sort((a, b) -> b.getKey().length() - a.getKey().length());

        for (Map.Entry<String, String> entry : sortedEntries) {
            String ref   = entry.getKey();
            String sym   = entry.getValue();
            String jtype = arrayRefToJavaType.getOrDefault(ref, "int[]");

            // Suffix must follow JPF's naming pattern "_[digit]+_SYM[TYPE]"
            // so parseVar's split on "_[0-9]+_SYM" extracts the base name correctly.
            // "strArr0_1_SYMINT".split("_[0-9]+_SYM") → ["strArr0", "INT"]
            // "strArr0" is then looked up in the variables map (registered under base name).
            String lenSuffix  = "_1_SYMINT";
            String elemSuffix = jtype.contains("double") ? "_1_SYMREAL" : "_1_SYMINT";

            // String[] → .length proxy (handle both .length[N] and .length forms)
            if (jtype.equals("String[]")) {
                String strArrLenPat = Pattern.quote(ref) + "\\.length\\[\\d+\\]";
                result = result.replaceAll(strArrLenPat, sym + lenSuffix);
                result = result.replace(ref + ".length", sym + lenSuffix);
                result = result.replace(ref, sym + lenSuffix);
                continue;
            }

            // Collections → .size() proxy
            if (jtype.equals("List") || jtype.equals("Map") || jtype.equals("Set")) {
                result = result.replace(ref + ".size()", sym + lenSuffix);
                result = result.replace(ref, sym + lenSuffix);
                continue;
            }

            // ref.length[N] → sym_SYMINT
            String lengthPatStr = Pattern.quote(ref) + "\\.length\\[\\d+\\]";
            result = result.replaceAll(lengthPatStr, sym + lenSuffix);

            // ref.length → sym_SYMINT
            result = result.replace(ref + ".length", sym + lenSuffix);

            // ref[N] → sym_SYMINT (or _SYMREAL for double[])
            String elemPatStr = Pattern.quote(ref) + "\\[\\d+\\]";
            result = result.replaceAll(elemPatStr, sym + elemSuffix);

            // bare ref → sym_SYMINT
            result = result.replace(ref, sym + lenSuffix);
        }

        if (DEBUG && !result.equals(constraint))
            System.out.println("[Normalize] '" + constraint + "' -> '" + result + "'");

        return result;
    }

    /**
     * Pre-scans entire JPF output file to register all references before parsing.
     * IMPROVED: logs a clear warning (not a stack trace) when the file is missing.
     */
    private void preScanForArrayRefs(String fileName) {
        File file = new File(path + fileName + "JPFOutput.txt");
        if (!file.exists()) {
            System.out.println("[WARN] preScanForArrayRefs: output file not found: " + file.getPath());
            return;
        }
        try (BufferedReader br = new BufferedReader(new FileReader(file))) {
            String line;
            while ((line = br.readLine()) != null) registerArrayRefs(line);
            if (DEBUG) System.out.println("[PreScan] Found refs: " + arrayRefToSymName);
        } catch (IOException e) {
            System.out.println("[WARN] preScanForArrayRefs: IO error reading " + file.getPath()
                    + " — " + e.getMessage());
            e.printStackTrace(System.err); System.err.flush();
        }
    }

    // =========================================================================
    // SMTSummary inner class
    // =========================================================================

    public class SMTSummary {
        public BoolExpr summaryOld, summaryNew;
        public Status status;
        public HashMap<Expr, Integer> uFunctionsOld, uFunctionsNew;
        public HashSet<Expr> procCalls;
        public Map<String, Expr> variables;
        public Map<String, Pair<FuncDecl, HashSet<Expr>>> functionsInstances;
        public Context context;
        public Solver solver;
        public Tactic tactic;
        public String toWrite, reasonUnknown, declarations, firstSummary, secondSummary;
        public AbstractSymParser parser;
        public boolean noUFunctions;

        public SMTSummary() {
            uFunctionsOld = new HashMap<>();
            uFunctionsNew = new HashMap<>();
            toWrite = "";
        }

        public void checkEquivalence() throws IOException {
            context = new Context();
            Tactic qfnra         = context.mkTactic("qfnra-nlsat");
            Tactic simplifyTactic = context.mkTactic("simplify");
            Tactic smtTactic     = context.mkTactic("smt");
            Tactic aig           = context.mkTactic("aig");
            Tactic solveeqs      = context.mkTactic("solve-eqs");
            Tactic or = context.andThen(smtTactic,
                    context.parOr(new Tactic[]{simplifyTactic, solveeqs, aig, qfnra}));

            if (parseFromSMTLib) {
                terminalInput += "The summary for the old method\n";
                parser = new SymParserSMTLib(context);

                // Reset and pre-scan for old program
                arrayRefToSymName.clear();
                arrayRefToJavaType.clear();
                arraySymCounter  = 0;
                stringSymCounter = 0;
                preScanForArrayRefs(oldFileName);

                summaryOld = createSMTSummaryProgram(oldFileName, (SymParserSMTLib) parser);
                if (!Error) {
                    uFunctionsOld.putAll(parser.uFunctions());
                    parser.emptyUF();
                    File file = new File(path + oldFileName + "Terminal.txt");
                    if (!file.exists()) file.createNewFile();
                    BufferedWriter bw = new BufferedWriter(new FileWriter(file));
                    bw.write(terminalInput);
                    bw.close();
                    terminalInput = "The summary for the new method\n";

                    // Reset and pre-scan for new program
                    arrayRefToSymName.clear();
                    arrayRefToJavaType.clear();
                    arraySymCounter  = 0;
                    stringSymCounter = 0;
                    preScanForArrayRefs(newFileName);

                    summaryNew = createSMTSummaryProgram(newFileName, (SymParserSMTLib) parser);
                    file = new File(path + newFileName + "Terminal.txt");
                    if (!file.exists()) file.createNewFile();
                    bw = new BufferedWriter(new FileWriter(file));
                    bw.write(terminalInput);
                    bw.close();
                } else {
                    summaryNew = null;
                }
            } else {
                parser = new SymParser(context);
                summaryOld = createSMTSummaryProgram(oldFileName, (SymParser) parser);
                if (!Error) {
                    uFunctionsOld.putAll(parser.uFunctions());
                    parser.emptyUF();
                    summaryNew = createSMTSummaryProgram(newFileName, (SymParser) parser);
                } else {
                    summaryNew = null;
                }
            }

            noUFunctions = parser.noUFunctions();

            if ((summaryNew == null || summaryOld == null) && Error) {
                status = Status.UNKNOWN;
                if (arrayReturnBoundExceeded) {
                    reasonUnknown = "JPF-symbc: int[] return length exceeds bound ("
                            + Instrumentation.MAX_INT_ARRAY_RETURN_LENGTH + ")";
                } else if (arraySizeBoundExceeded) {
                    reasonUnknown = "JPF-symbc: a symbolic array size exceeds the exploration bound"
                            + " (symbolic.max_array_size)";
                } else if (depthLimitReached) {
                    reasonUnknown = "JPF-symbc: search depth limit reached, loop bound too low for some inputs";
                } else if (!reachedEnd) {
                    String error = (summaryOld == null)
                            ? parseErrorFile(oldFileName) : parseErrorFile(newFileName);
                    reasonUnknown = "Error while running JPF-symbc";
                    if (!error.isEmpty()) {
                        reasonUnknown += " : " + error + " (refer to JPFError.txt)";
                        if (error.contains("OutOfMemoryError"))
                            reasonUnknown += "\n Try increasing your heap memory";
                        else if (error.contains("Z3"))
                            reasonUnknown += "\n Maybe try with a different solver";
                    }
                } else {
                    reasonUnknown = boundEnough
                            ? "Unsupported operator by Z3 parser"
                            : "[WARNING] Bound too low or infinite loop";
                }
                return;
            } else if ((summaryOld == null || summaryNew == null) && !Error) {
                // JPF recorded no return-reaching path for at least one program
                // (e.g. the symbolic method was never entered symbolically, or
                // every explored path ended without a return). With nothing to
                // compare, neither verdict is justified: the original code
                // reported UNSATISFIABLE (= EQUIVALENT) when both were null, and
                // dereferenced null in mkIff below when only one was.
                // The reason must mention "JPF-symbc": GradDiff stops refining on
                // that marker, and refinement has no summary data to work with here.
                status = Status.UNKNOWN;
                reasonUnknown = "JPF-symbc produced no path summary for the "
                        + (summaryOld == null && summaryNew == null ? "two programs"
                           : summaryOld == null ? "first program" : "second program");
                return;
            }

            uFunctionsNew.putAll(parser.uFunctions());
            variables         = parser.varNames();
            functionsInstances = parser.functionInstances();
            procCalls         = parser.getInterprocCalls();

            final BoolExpr t = context.mkNot(context.mkIff(summaryOld, summaryNew));
            toWrite += parser.declarations() + t.toString();

            if (Z3_TERMINAL) runZ3FromTerminal(t, parser);
            else {
                solver = context.mkSolver(or);
                Params p = context.mkParams();
                p.add("timeout", timeout);
                solver.setParameters(p);
                solver.add(summaryOld);
                solver.add(t);
                for (BoolExpr bound : inputDomain(parser)) solver.add(bound);
                long start = System.nanoTime();
                status = solver.check();
                z3time = System.nanoTime() - start;
                if (status == Status.SATISFIABLE)
                    toWrite = solver.getModel().toString() + toWrite;
                else if (status == Status.UNKNOWN)
                    reasonUnknown = solver.getReasonUnknown();
            }
            // Math.sqrt/exp/log/... are uninterpreted functions in the formulas:
            // EQUIVALENT holds for every interpretation and is sound, but a
            // difference may only exist under a function that is not the real
            // one (e.g. sqrt(1.0) != 1.0), so it does not justify NOT EQUIVALENT.
            if (status == Status.SATISFIABLE && UNINTERPRETED_MATH.matcher(
                    String.valueOf(SymbolicExecutionRunner.this.firstSummary) + " "
                    + SymbolicExecutionRunner.this.secondSummary).find()) {
                status = Status.UNKNOWN;
                reasonUnknown = "JPF-symbc: a difference exists only under an uninterpreted model of"
                        + " a Math function (sqrt/cbrt/exp/log/trigonometric); not a confirmed counterexample";
            }
        }

        /**
         * JPF explores only inputs in [minInt, maxInt] / [minDouble, maxDouble]
         * (paths infeasible there are pruned), so the summaries describe the
         * programs on that domain only. The equivalence query must range over the
         * same domain: otherwise a point outside it that one summary happens to
         * cover and the other's pruned path would have covered (e.g. n = 113 for
         * two correct primality tests) is reported as a difference.
         */
        private List<BoolExpr> inputDomain(AbstractSymParser parser) {
            List<BoolExpr> bounds = new ArrayList<>();
            if (!(parser instanceof SymParserSMTLib)) return bounds;
            for (FuncDecl f : ((SymParserSMTLib) parser).varDecl().values()) {
                String name = f.getName().toString();
                // Only the inputs (Unp...) range over the JPF domain; intermediate
                // values (INT_/REAL_ cast results, UF_ results) may lie outside it.
                if (f.getArity() != 0 || !name.startsWith("Unp")) continue;
                Expr v = context.mkConst(f);
                if (v instanceof IntExpr) {
                    bounds.add(context.mkGe((IntExpr) v, context.mkInt(minInt)));
                    bounds.add(context.mkLe((IntExpr) v, context.mkInt(maxInt)));
                } else if (v instanceof RealExpr) {
                    bounds.add(context.mkGe((RealExpr) v, context.mkReal(Double.toString(minDouble))));
                    bounds.add(context.mkLe((RealExpr) v, context.mkReal(Double.toString(maxDouble))));
                }
            }
            return bounds;
        }

        public void runZ3FromTerminal(final BoolExpr t, AbstractSymParser parser) throws IOException {
            declarations = parser.declarations() + ((SymParserSMTLib) parser).functionsDefinitions();
            this.firstSummary  = SymbolicExecutionRunner.this.firstSummary;
            this.secondSummary = SymbolicExecutionRunner.this.secondSummary;
            File expr = new File(path + newFileName + "ToSolve.txt");
            if (!expr.exists()) expr.createNewFile();
            BufferedWriter bw2 = new BufferedWriter(new FileWriter(expr));
            StringBuilder domain = new StringBuilder();
            for (BoolExpr bound : inputDomain(parser)) domain.append("(assert ").append(bound).append(")\n");
            String toSolve = ((SymParserSMTLib) parser).functionsDefinitions()
                    + parser.declarations()
                    + domain
                    + "(assert (" + firstSummary + "))\n"
                    + "(assert (not (iff (" + firstSummary + ") (" + secondSummary + "))))\n"
                    + "(check-sat-using (then smt (par-or simplify aig solve-eqs qfnra-nlsat)))\n"
                    + "(get-info:reason-unknown)\n(get-model)";
            bw2.write(toSolve);
            bw2.close();
            String mainCommand = z3 + " -smt2 " + path + newFileName + "ToSolve.txt -T:" + timeout / 1000;
            long start = System.nanoTime();
            Process p1 = Runtime.getRuntime().exec(mainCommand);
            z3time = System.nanoTime() - start;
            BufferedReader in  = new BufferedReader(new InputStreamReader(p1.getInputStream()));
            BufferedReader err = new BufferedReader(new InputStreamReader(p1.getErrorStream()));
            String line;
            // IMPROVED: skip (error ...) lines to find the actual sat/unsat/unknown answer
            String answer = null;
            String firstLine = null;
            while ((line = in.readLine()) != null) {
                if (firstLine == null) firstLine = line;
                if (line.equals("sat") || line.equals("unsat") || line.equals("unknown") || line.equals("timeout")) {
                    answer = line;
                    break;
                }
                // Skip (error ...) lines — they're warnings, not the verdict
                if (line.startsWith("(error")) {
                    if (DEBUG) System.out.println("[Z3-WARN] " + line);
                    continue;
                }
            }
            if (answer == null) {
                status = Status.UNKNOWN;
                String error = err.readLine();
                reasonUnknown = "Error while running z3" + ((error != null) ? " : " + error : "");
            } else if (answer.equals("timeout")) {
                status = Status.UNKNOWN;
                reasonUnknown = "timeout";
            } else {
                String reason = in.readLine();
                String model  = "";
                while ((line = in.readLine()) != null) model += line + "\n";
                switch (answer) {
                    case "sat":    status = Status.SATISFIABLE;  toWrite = model + toWrite; break;
                    case "unsat":  status = Status.UNSATISFIABLE; break;
                    case "unknown":
                        status = Status.UNKNOWN;
                        if (reason != null) reason = reason.replace(":reason-unknown ", "");
                        reasonUnknown = reason;
                        break;
                }
            }
            in.close(); err.close();
        }

        public BoolExpr functionalDelta() {
            return context.mkAnd(summaryOld, context.mkNot(summaryNew));
        }
    }

    // =========================================================================
    // JPF file creation
    // =========================================================================

    public void creatingJpfFiles() throws IOException {
        String JPFMethodInputs = createSymbolicInputParametersForInstrumentedJPF();
        String fixed =
            "classpath=" + classpath + " \n" +
            "symbolic.min_int=" + minInt + "\n" +
            "symbolic.max_int=" + maxInt + "\n" +
            "symbolic.min_long=" + minLong + "\n" +
            "symbolic.max_long=" + maxLong + "\n" +
            "symbolic.min_double=" + minDouble + "\n" +
            "symbolic.max_double=" + maxDouble + "\n" +
            "symbolic.debug = false \n" +
            "symbolic.optimizechoices = false \n" +
            "symbolic.lazy=on \n" +
            // Arrays stay concrete-length (the JPF wrapper builds them; symbolic sizes are
            // case-split by jpf-symbc's NEWARRAY/MULTIANEWARRAY) and symbolic indices are
            // case-split by IALOAD/IASTORE, so path conditions are plain integer
            // constraints. jpf-symbc's array-theory mode drops symbolic element values
            // and emits store terms ("a[i] <- v = b") that this parser cannot express.
            "symbolic.arrays=false \n" +
            "symbolic.array_theory=false \n" +
            "symbolic.max_array_size=4 \n" +
            "symbolic.strings = true\n" +
            "symbolic.dp=" + SMTSolver + "\n" +
            "symbolic.string_dp_timeout_ms=" + timeout + "\n" +
            "search.depth_limit=" + bound + "\n" +
            "listener = gov.nasa.jpf.symbc.SymbolicListener \n" +
            "search.multiple_errors=true \n" +
            "search.class = .search.CustomSearch \n";

        writeJpfFile(path + oldFileName + ".jpf", packageName + "." + oldFileName,
                packageName + "." + oldFileName + "." + targetMethod + JPFMethodInputs, fixed);
        writeJpfFile(path + newFileName + ".jpf", packageName + "." + newFileName,
                packageName + "." + newFileName + "." + targetMethod + JPFMethodInputs, fixed);
    }

    private void writeJpfFile(String filePath, String target, String symbolicMethod, String fixed)
            throws IOException {
        File f = new File(filePath);
        f.getParentFile().mkdir();
        if (!f.exists()) f.createNewFile();
        BufferedWriter w = new BufferedWriter(new FileWriter(f));
        w.write("target = " + target + "\n"
              + "symbolic.method = " + symbolicMethod + "\n"
              + fixed);
        w.close();
    }

    public String createSymbolicInputParametersForInstrumentedJPF() {
        String result = "(";
        if (methodInputs > 0) {
            for (int i = 0; i < methodInputs - 1; i++) result += "sym#";
            result += "sym";
        }
        return result + ")";
    }

    public void runningJavaPathFinder() throws IOException {
        runningOnProgram(oldFileName);
        runningOnProgram(newFileName);
    }

    public void runningOnProgram(String fileName) throws IOException {
        Process p = new ProcessBuilder("java", "-Djava.library.path=" + dp, "-jar",
                jpf_core + "/build/RunJPF.jar", "+site=./ardiff-jpf-site.properties",
                path + fileName + ".jpf").start();
        writeStream(new BufferedReader(new InputStreamReader(p.getInputStream())),
                    path + fileName + "JPFOutput.txt");
        writeStream(new BufferedReader(new InputStreamReader(p.getErrorStream())),
                    path + fileName + "JPFError.txt");
    }

    private void writeStream(BufferedReader reader, String outPath) throws IOException {
        FileWriter fw = new FileWriter(outPath);
        BufferedWriter bw = new BufferedWriter(fw);
        String line;
        while ((line = reader.readLine()) != null) bw.write(line + "\n");
        bw.close(); fw.close(); reader.close();
    }

    public SMTSummary unsupportedComparison(String reason) {
        SMTSummary summary = new SMTSummary();
        summary.context = new Context();
        summary.status = Status.UNKNOWN;
        summary.noUFunctions = true;
        summary.reasonUnknown = reason;
        return summary;
    }

    public SMTSummary createSMTSummary() throws IOException {
        SMTSummary result = new SMTSummary();
        result.checkEquivalence();
        return result;
    }

    // =========================================================================
    // JPF output parsers
    // =========================================================================

    public BoolExpr createSMTSummaryProgram(String fileName, SymParser parser) throws IOException {
        File file = new File(path + fileName + "JPFOutput.txt");
        BufferedReader br = new BufferedReader(new FileReader(file));
        String st;
        Context context = parser.context();
        boolean reachedEnd = false;
        boundEnough = true;
        BoolExpr previousSum = null, TotalSum = null;
        while ((st = br.readLine()) != null) {
            if (st.isEmpty()) continue;
            if (st.contains("Method Summaries")) {
                reachedEnd = true;
                if (Error) boundEnough = false;
                break;
            }
            if (st.contains("Summary")) {
                Error = false;
                st = br.readLine();
                BoolExpr prevPCs = null, currentPC = null, pathSummary = null;
                if (st != null) {
                    if (st.startsWith("PC is")) st = br.readLine();
                    if (st != null) {
                        while (st != null && !st.contains("Ret_0_SYM")) {
                            String constraint = obtainConstraint(st);
                            if (constraint != null) {
                                currentPC = parser.parseConstraint(constraint);
                                if (prevPCs != null) currentPC = context.mkAnd(prevPCs, currentPC);
                                prevPCs = currentPC;
                            }
                            st = br.readLine();
                        }
                        if (st != null) {
                            String rc = obtainConstraint(st);
                            if (rc != null) {
                                BoolExpr ret = parser.parseConstraint(rc);
                                pathSummary = (currentPC != null) ? context.mkAnd(currentPC, ret) : ret;
                            }
                        }
                    }
                }
                if (previousSum != null && pathSummary != null)      { TotalSum = context.mkOr(previousSum, pathSummary); previousSum = TotalSum; }
                else if (previousSum == null && pathSummary != null) { previousSum = pathSummary; TotalSum = previousSum; }
            }
        }
        if (!reachedEnd || Error) { Error = true; return null; }
        return TotalSum;
    }

    /**
     * True if `constraint` describes an array access whose index is itself an
     * uninterpreted-function call (e.g. "arr0_1_SYMINT!4_SYMARRAY[UF_minIdx_1_SYMINT(...)]"),
     * rather than a plain variable or numeric literal. This tool's scalarized
     * array model (each slot is its own named variable) cannot represent an
     * access at an index that isn't known until solving time, so a
     * constraint matching this shape is unsafe to silently drop — see the
     * callers in createSMTSummaryProgram().
     */
    private static final java.util.regex.Pattern EXCEPTION_CLASS =
            java.util.regex.Pattern.compile("\"([A-Za-z_$][\\w.$]*)");

    /**
     * Exception type of a "Property Violated: result is "java.lang.X: ..."" line
     * as a positive code; different exception types are different behaviours.
     */
    static int exceptionCode(String resultLine) {
        java.util.regex.Matcher m = EXCEPTION_CLASS.matcher(resultLine);
        String type = m.find() ? m.group(1) : "unknown";
        switch (type) {
            case "java.lang.ArrayIndexOutOfBoundsException": return 1;
            case "java.lang.ArithmeticException": return 2;
            case "java.lang.NegativeArraySizeException": return 3;
            case "java.lang.NullPointerException": return 4;
            case "java.lang.StringIndexOutOfBoundsException": return 5;
            case "java.lang.IllegalArgumentException": return 6;
            default: return 100 + Math.floorMod(type.hashCode(), 100000);
        }
    }

    private static final java.util.regex.Pattern UNINTERPRETED_MATH = java.util.regex.Pattern.compile(
            "\\(\\s*(sqrt|cbrt|exp|log|sin|cos|tan|asin|acos|atan|atan2)\\s");

    private boolean arraySizeBoundExceeded = false;
    private boolean arrayReturnBoundExceeded = false;
    private boolean depthLimitReached = false;

    private static final java.util.regex.Pattern LONG_VALUES = java.util.regex.Pattern.compile(
            "\\b(long|Long)\\b|\\b\\d+[lL]\\b|Math\\.round|currentTimeMillis|nanoTime");

    /** True if the source has no long-typed values, so every integer is a 32-bit int. */
    private static boolean isIntOnlyProgram(String sourcePath) {
        try {
            String src = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(sourcePath)));
            return !LONG_VALUES.matcher(src).find();
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isUnsupportedSymbolicArrayConstraint(String constraint) {
        if (constraint == null) return false;
        return constraint.contains("_SYMARRAY[")
                && (constraint.contains("UF_") || constraint.contains("AF_"));
    }

    /**
     * EXTENDED: Handles ALL array/String/2D types via universal normalization.
     * IMPROVED: wraps individual path constraint parsing in try/catch so a single
     * malformed constraint does not abort the entire summary accumulation.
     */
    public BoolExpr createSMTSummaryProgram(String fileName, SymParserSMTLib parser) throws IOException {
        File file = new File(path + fileName + "JPFOutput.txt");
        BufferedReader br = new BufferedReader(new FileReader(file));
        String st;
        Context context = parser.context();
        reachedEnd  = false;
        boundEnough = true;
        parser.setIntOnlyProgram(isIntOnlyProgram(path + fileName + ".java"));

        // Pre-declare all detected symbolic variables in parser
        declareArraySymVarsInParser(parser);
        // How a path terminates: 0 = normal return, otherwise the code of the
        // uncaught exception (exceptionCode). Compared like Ret.
        parser.createDecl("Exc", "int");

        // Any constraint the parser cannot translate is dropped from its path.
        // A dropped path-condition conjunct weakens that path, and a dropped
        // return constraint loses the path entirely, so the summary no longer
        // describes the program and neither verdict would be justified.
        // Tracked separately from Error, which is reset at every new path.
        boolean droppedConstraint = false;
        try {
            String previousSum = null, TotalSum = null;
            while ((st = br.readLine()) != null) {
                // jpf-symbc stops a path whose symbolic array size exceeds its bound
                // (SymbolicArraySize); the summary then misses that path.
                if (st.contains("[ARDIFF] symbolic array size exceeds bound")) arraySizeBoundExceeded = true;
                if (st.trim().equals(Instrumentation.ARRAY_RETURN_BOUND_MARKER)) arrayReturnBoundExceeded = true;
                // jpf-core cut a path at search.depth_limit (loop bound): same consequence.
                if (st.contains("[ARDIFF] search depth limit reached")) depthLimitReached = true;
                if (st.contains("Method Summaries")) {
                    if (Error) boundEnough = false;
                    reachedEnd = true;
                    break;
                }
                if (st.isEmpty()) continue;
                if (st.startsWith("Property Violated: PC is")) {
                    // This path ends in an uncaught exception (reported by
                    // SymbolicListener). It is part of the program's behaviour:
                    // without it, inputs on which one program throws and the
                    // other returns would never be compared.
                    String pc = null;
                    st = br.readLine();
                    while (st != null && !st.startsWith("Property Violated: result is")) {
                        String constraint = obtainConstraint(normalizeArrayRefs(st));
                        if (constraint != null) {
                            try {
                                String c = parser.parseConstraint(constraint);
                                pc = (pc == null) ? c : "and ( " + pc + " ) ( " + c + " )";
                            } catch (Exception e) {
                                System.out.println("[WARN] Untranslatable constraint on an exception path: '"
                                        + constraint + "' — summary invalid, result will be UNKNOWN");
                                droppedConstraint = true;
                            }
                        }
                        st = br.readLine();
                    }
                    if (st == null) break;
                    String exc = "= Exc " + exceptionCode(st);
                    String pathSummary = (pc == null) ? exc : "and ( " + pc + " ) ( " + exc + " )";
                    if (previousSum != null) { TotalSum = "or ( " + previousSum + ") ( " + pathSummary + " )"; previousSum = TotalSum; }
                    else { previousSum = pathSummary; TotalSum = previousSum; }
                    continue;
                }
                if (st.contains("Summary")) {
                    Error = false;
                    st = br.readLine();
                    String prevPCs = null, currentPC = null, pathSummary = null;
                    if (st != null) {
                        if (st.startsWith("PC is")) st = br.readLine();
                        if (st != null) {
                            while (st != null && !st.contains("Ret_0_SYM")) {
                                String normalized  = normalizeArrayRefs(st);
                                String constraint  = obtainConstraint(normalized);
                                if (constraint != null) {
                                    try {
                                        currentPC = parser.parseConstraint(constraint);
                                    } catch (Exception e) {
                                        // e.g. an array access at an uninterpreted-function
                                        // index (arr[UF_minIdx_1(...)]), which the scalarized
                                        // array model cannot express.
                                        boolean symbolicArrayIndex = isUnsupportedSymbolicArrayConstraint(constraint);
                                        System.out.println("[WARN] Untranslatable constraint: '"
                                                + constraint + "' — " + e.getMessage()
                                                + (symbolicArrayIndex ? " [symbolic array index]" : "")
                                                + " — summary invalid, result will be UNKNOWN");
                                        droppedConstraint = true;
                                        st = br.readLine();
                                        continue;
                                    }
                                    if (prevPCs != null)
                                        currentPC = "and ( " + prevPCs + ") ( " + currentPC + " )";
                                    prevPCs = currentPC;
                                }
                                st = br.readLine();
                            }
                            if (st != null) {
                                String normalized = normalizeArrayRefs(st);
                                String rc = obtainConstraint(normalized);
                                if (rc != null) {
                                    try {
                                        String ret = parser.parseConstraint(rc);
                                        pathSummary = (currentPC != null)
                                                ? "and ( " + currentPC + " ) ( " + ret + " )" : ret;
                                        pathSummary = "and ( " + pathSummary + " ) ( = Exc 0 )";
                                    } catch (Exception e) {
                                        boolean symbolicArrayIndex = isUnsupportedSymbolicArrayConstraint(rc);
                                        System.out.println("[WARN] Untranslatable return constraint: '"
                                                + rc + "' — " + e.getMessage()
                                                + (symbolicArrayIndex ? " [symbolic array index]" : "")
                                                + " — summary invalid, result will be UNKNOWN");
                                        droppedConstraint = true;
                                    }
                                }
                            }
                        }
                    }
                    if (previousSum != null && pathSummary != null)      { TotalSum = "or ( " + previousSum + ") ( " + pathSummary + " )"; previousSum = TotalSum; }
                    else if (previousSum == null && pathSummary != null) { previousSum = pathSummary; TotalSum = previousSum; }
                }
            }

            if (Error || !reachedEnd || droppedConstraint || arraySizeBoundExceeded || arrayReturnBoundExceeded || depthLimitReached) {
                Error = true;
                return null;
            }
            if (TotalSum == null) return null;

            if (firstSummary.equals("")) firstSummary = TotalSum;
            else secondSummary = TotalSum;

            TotalSum = parser.functionsDefinitions() + " (assert ( " + TotalSum + " ))";
            Object[] func = parser.varDecl().values().toArray();
            Symbol[]   symbols   = new Symbol[func.length];
            FuncDecl[] functions = new FuncDecl[func.length];
            for (int i = 0; i < functions.length; i++) {
                symbols[i]   = ((FuncDecl) func[i]).getName();
                functions[i] = (FuncDecl) func[i];
            }
            this.terminalInput += TotalSum + "\n";
            // Strip forall quantifiers unsupported by old z3 parseSMTLIB2String
            System.err.println("[DEBUG decls]:\n" + parser.declarations().substring(0, Math.min(300, parser.declarations().length())));
            String filteredSum = parser.declarations() + java.util.Arrays.stream(TotalSum.split("\n"))
                .filter(l -> !l.trim().startsWith("(assert (forall"))
                .collect(java.util.stream.Collectors.joining("\n"));
            BoolExpr[] parsed = context.parseSMTLIB2String(filteredSum, null, null, null, null);
            if (parsed == null || parsed.length == 0) return null;
            return parsed.length == 1 ? parsed[0] : context.mkAnd(parsed);

        } catch (Exception e) {
            Error = true;
            e.printStackTrace(System.err); System.err.flush();
            return null;
        }
    }

    /**
     * EXTENDED: Declares ALL array/String/2D symbolic variables in parser.
     * Determines correct Z3 sort based on actual Java type.
     */
    private void declareArraySymVarsInParser(SymParserSMTLib parser) {
        for (Map.Entry<String, String> entry : arrayRefToSymName.entrySet()) {
            String ref   = entry.getKey();
            String sym   = entry.getValue();   // e.g. "strArr0", "arr0", "arr2d0"
            String jtype = arrayRefToJavaType.getOrDefault(ref, "int[]");

            // The normalizeArrayRefs method replaces refs with sym + "_SYMINT"
            // e.g. "[Ljava.lang.String;@15c.length[0]" → "strArr0_SYMINT"
            // parseVar then splits "strArr0_SYMINT" on "_[0-9]+_SYM" → ["strArr0","INT"]
            // and looks up "strArr0" in the variables map.
            // So we must declare the variable under the BASE NAME (sym), not sym+"_SYMINT".
            // The suffix "_SYMINT" / "_SYMREAL" is only a routing hint for parseVariable.

            if (jtype.equals("double[]") || jtype.equals("double[][]") || jtype.equals("float[]")) {
                // Length → Int (base name)
                parser.createDecl(sym, "int");
                // Element access → Real (base name with Real suffix for routing)
                parser.createDecl(sym + "real", "double");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as Int, " + sym + "real as Real (" + jtype + ")");
            } else if (jtype.equals("String[]")) {
                parser.createDecl(sym, "string[]");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as String[] proxy");
            } else if (jtype.equals("List")) {
                parser.createDecl(sym, "list");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as List proxy");
            } else if (jtype.equals("Map")) {
                parser.createDecl(sym, "map");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as Map proxy");
            } else if (jtype.equals("Set")) {
                parser.createDecl(sym, "set");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as Set proxy");
            } else {
                parser.createDecl(sym, "int");
                if (DEBUG) System.out.println("[DeclareArrayVar] " + sym + " as Int (" + jtype + ")");
            }
        }
    }

    public String parseErrorFile(String fileName) {
        try {
            BufferedReader br = new BufferedReader(new FileReader(path + fileName + "JPFError.txt"));
            String st;
            while ((st = br.readLine()) != null)
                if (st.startsWith("java.") && (st.contains("Error") || st.contains("Exception")))
                    return st;
        } catch (Exception e) { e.printStackTrace(System.err); System.err.flush(); }
        return "";
    }

    /**
     * IMPROVED: Extracts the constraint expression from a JPF output line.
     *
     * The original split(":")[1] breaks on lines containing colons, which occur in:
     *   - "Ljava/lang/String;@hex" references (two colons in type descriptor)
     *   - Lines like "PC is: x > 0 : Ret_0_SYMINT = ..."
     *
     * New strategy: find the FIRST colon that is followed by a space (the JPF
     * separator), rather than blindly splitting on all colons. Everything before
     * the first ": " is the label; everything after is the expression.
     * Falls back to the original behaviour if no ": " separator is found.
     */
    public String obtainConstraint(String st) {
        if (st == null) return null;
        // IMPROVED: split only on the first ": " separator (colon followed by space)
        // to avoid mangling Ljava/lang/String; type descriptors.
        int sepIdx = st.indexOf(": ");
        if (sepIdx < 0) {
            // Legacy fallback: original behaviour
            String[] split = st.split(":");
            if (split.length < 2) return null;
            String[] andParts = split[1].split("&&");
            return andParts[0].trim();
        }
        String afterColon = st.substring(sepIdx + 2);
        // Take only the first && segment (additional segments handled in parseConstraint)
        String[] andParts = afterColon.split("&&");
        return andParts[0].trim();
    }

    public String obtainReturn(String st) {
        return st.split("Return is: ")[1];
    }
}
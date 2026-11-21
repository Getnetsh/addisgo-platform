//MIT-LICENSE
//Copyright (c) 2020-, Sahar Badihi, The University of British Columbia, and a number of other of contributors
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), 
//to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, 
//and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

// The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, 
//FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
//WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
package equiv.checking;

import com.github.gumtreediff.actions.ActionGenerator;
import com.github.gumtreediff.matchers.MappingStore;
import com.github.gumtreediff.matchers.Matcher;
import com.github.gumtreediff.matchers.Matchers;
import com.github.gumtreediff.tree.ITree;
import com.github.gumtreediff.tree.TreeContext;
import equiv.checking.custom.CustomJdtTreeGenerator;
import equiv.checking.custom.CustomSerializer;
import com.github.javaparser.StaticJavaParser;
import com.github.javaparser.ast.body.VariableDeclarator;
import com.github.javaparser.ast.expr.VariableDeclarationExpr;
import com.github.javaparser.ast.stmt.Statement;
import com.github.javaparser.ast.type.Type;


import java.io.*;
import java.util.*;

import static equiv.checking.Paths.classpath;

/**
 * This class extracts the changes between the two programs in the form of an ArrayList containing the lines numbers
 */

public class ChangeExtractor implements Utils{
	boolean dummy;
	String path1,path2;
	String classpath;


	public ChangeExtractor(){
		dummy = true;
	}

	public ChangeExtractor(boolean dummy){
		this.dummy = dummy;
	}

	public String getClasspath() {
		return classpath;
	}

	/**
	 * This methods returns the list of changes given the paths to two programs
	 * @param methodPath1 the path to the first program
	 * @param methodPath2 the path to the second program
	 * @return the list of changes result
	 * @throws Exception
	 */
	public ArrayList<Integer>  obtainChanges(String methodPath1,String methodPath2,boolean ranByUser, String path) throws Exception {
	    trimOriginalFiles(methodPath1,methodPath2,ranByUser,path);
		Map<Integer,String[]> changes;
		try {
			changes = this.obtainMapChanges(path1, path2);
			if (dummy) modifyFiles(path1, path2, changes);
		} catch (Exception alignmentFailure) {
			// GumTree's line-level alignment only works for structurally similar
			// versions; independently written candidates often defeat it (the padded
			// files do not compile, or GumTree throws). Fall back to the unpadded
			// programs with every line marked changed: no common blocks, hence no
			// uninterpreted functions, i.e. plain symbolic execution of both versions.
			System.out.println("[ARDiff] change alignment failed (" + alignmentFailure.getMessage()
					+ "); comparing the original programs without abstraction");
			trimOriginalFiles(methodPath1, methodPath2, ranByUser, path);
			compile(Paths.classpath, new File(path1));
			compile(Paths.classpath, new File(path2));
			ArrayList<Integer> all = new ArrayList<>();
			for (int ln = 1; ln <= Math.max(lineCount(path1), lineCount(path2)); ln++) all.add(ln);
			return all;
		}
		changes.keySet().removeIf(entry ->{
			String[] info = changes.get(entry);
			return info!= null && info[0].contains("C");
		});
		Set<Integer> keySet = changes.keySet();
		ArrayList<Integer> result = new ArrayList<Integer>(keySet);
		Collections.sort(result);
		if(result.size() >0)
			result.remove(0);

		if(DEBUG) {
			System.out.println("The changes in the methods");
			for (Integer i : result)
				System.out.println(i);
		}
		return result;
	}

	/**
	 * This method removes all empty lines from the two class files and copy the files under path/instrumented
	 * @param methodPath1
	 * @param methodPath2
	 * @param ranByUser
	 * @param path
	 * @throws IOException
	 */
	public void trimOriginalFiles(String methodPath1, String methodPath2,boolean ranByUser, String path) throws IOException {
		if(DEBUG)
			System.out.println(methodPath1+"   "+methodPath2);
        String prog1 = "",prog2="";
        File file1=new File(methodPath1),file2=new File(methodPath2);
        BufferedReader br1 = new BufferedReader(new FileReader(file1));
        BufferedReader br2 = new BufferedReader(new FileReader(file2));
        int index = methodPath1.lastIndexOf("/");
		int index2 = methodPath2.lastIndexOf("/");
        String dummy1,dummy2;
        if(ranByUser){
        	dummy1 = path+"/"+methodPath1.substring(index + 1);
			dummy2 = path +"/"+ methodPath2.substring(index2 + 1);
		}
        else {
			dummy1 = methodPath1.substring(0, index + 1) + "instrumented/";
			dummy2 = methodPath2.substring(0, index + 1) + "instrumented/";
			dummy1 += methodPath1.substring(index + 1);
			dummy2 += methodPath2.substring(index + 1);
		}
        path1 = dummy1;
        path2 = dummy2;
        String line,packageLine = "";
        int i = 0;
        while((line = br1.readLine()) != null){
            if(!line.trim().isEmpty()) {//the first line is package or there is no package
				if (i == 0) {
						String add = "package instrumented";
						classpath = "instrumented";
						if (line.contains("package")){
							add = line.split(";")[0] + ".instrumented";
							classpath = add.split("package\\s*")[1].trim();
							classpath = classpath.replace(".","/");
						}
						add +=";\n";
						packageLine = add;
						prog1 += add;
					prog1 += "import equiv.checking.symbex.UnInterpreted;\n";
					if (!line.contains("package") && !line.trim().isEmpty())
						prog1 += line + "\n";
					i++;
				}
				else{
					prog1 += line+"\n";
				}

			}
        }
        i = 0;
        while((line = br2.readLine()) != null){
			if(!line.trim().isEmpty()) {//the first line is package or there is no package
				if (i == 0) {
						prog2 += packageLine;
					prog2 += "import equiv.checking.symbex.UnInterpreted;\n";
					if (!line.contains("package") && !line.trim().isEmpty())
						prog2 += line + "\n";
					i++;
				}
				else{
					prog2 += line+"\n";
				}
			}

        }
		if(DEBUG) System.out.println(dummy1+"  "+dummy2);
        file1=new File(dummy1);
        file2=new File(dummy2);
        file1.getParentFile().mkdirs();
        if(!file1.exists())
            file1.createNewFile();
        if(!file2.exists())
            file2.createNewFile();
        FileWriter writer = new FileWriter(file1);
        writer.write(prog1);
        writer.close();
        writer = new FileWriter(file2);
        writer.write(prog2);
        writer.close();
    }

	/**
	 * This method generates the modifications between two programs using GumTree
	 * @param methodPath1 the path to the first program
	 * @param methodPath2 the path to the second program
	 * @return a map from line number to operations on the line (e.g 3 --> [U], where U stands for update)
	 * @throws Exception
	 */
	public Map<Integer, String[]> obtainMapChanges(String methodPath1,String methodPath2) throws Exception {
		TreeContext srctxt= new CustomJdtTreeGenerator().generateFromFile(methodPath1),dsttxt=new CustomJdtTreeGenerator().generateFromFile(methodPath2);
			ITree src=srctxt.getRoot();
			ITree dst = dsttxt.getRoot();
			Matcher m = Matchers.getInstance().getMatcher(src, dst);
			m.match();
			MappingStore mappings=m.getMappings();
			ActionGenerator g = new ActionGenerator(src, dst, mappings);
			g.generate();
			String gumtree = path1.substring(0,path1.lastIndexOf("/") +1)+"gumtree.txt";
			File newFile = new File(gumtree);
			if(!newFile.exists())
				newFile.createNewFile();
			FileWriter writer = new FileWriter(newFile);
			Map<Integer,String[]>  changes= new CustomSerializer(srctxt,dsttxt,g.getActions(),mappings).writeTo(writer);
			writer.close();
			return changes;

	}

	/**
	 * This function serves to add dummy statements in the programs to make their lines match
	 * @param path1 the path to the first program
	 * @param path2 the path to the second program
	 * @param changes the list of changed lines between the two programs
	 * U,u,M stand for updated lines, I insertion, D deletion,
	 * EI is the end of an inserted block and ED the end of a deleted block
	 * C means that we only copy from one of the program (so it's technically not a change)
	 * @throws IOException
	 */
	/**
	 * Extracts the init clause from a "for (INIT; COND; UPDATE) { ..." SOURCE
	 * LINE (not a GumTree node — node.toPrettyString() only returns a type
	 * label like "ForStatement" for this node type, not usable source text),
	 * e.g. "for (int i = 0; i <= n; i++) {" -> "int i = 0". Used by
	 * modifyFiles() to re-declare a deleted/inserted for-loop's own counter
	 * inside its "if(false){...}" dead-code replacement — see call sites.
	 * Returns null if the line isn't a for-loop header, or has no init
	 * clause (e.g. "for (; i < n; i++)").
	 */
	private static String extractForInit(String line) {
		if (line == null) return null;
		String trimmed = line.trim();
		if (!trimmed.startsWith("for")) return null;
		int parenStart = trimmed.indexOf('(');
		if (parenStart == -1) return null;
		String beforeParen = trimmed.substring(3, parenStart).trim();
		if (!beforeParen.isEmpty()) return null; // e.g. "format(...)", not "for(...)"
		int depth = 0, initEnd = -1;
		for (int i = parenStart; i < trimmed.length(); i++) {
			char c = trimmed.charAt(i);
			if (c == '(') depth++;
			else if (c == ')') depth--;
			else if (c == ';' && depth == 1) { initEnd = i; break; }
		}
		if (initEnd == -1) return enhancedForVariable(trimmed);
		String init = trimmed.substring(parenStart + 1, initEnd).trim();
		return init.isEmpty() ? null : init;
	}

	private static int lineCount(String path) throws IOException {
		try (BufferedReader r = new BufferedReader(new FileReader(path))) {
			int n = 0;
			while (r.readLine() != null) n++;
			return n;
		}
	}

	private static final java.util.regex.Pattern ENHANCED_FOR =
			java.util.regex.Pattern.compile("^for\\s*\\(\\s*(?:final\\s+)?(.+?)\\s+(\\w+)\\s*:(?!:)");

	/** "for (int v : arr) {" -> "int v = 0": the loop variable, declared with its type's default. */
	private static String enhancedForVariable(String trimmedHeader) {
		java.util.regex.Matcher m = ENHANCED_FOR.matcher(trimmedHeader);
		if (!m.find()) return null;
		try {
			Type t = StaticJavaParser.parseType(m.group(1));
			return t.asString() + " " + m.group(2) + " = " + defaultValue(t);
		} catch (Exception e) {
			return null;
		}
	}

	/**
	 * Placeholder for a line that exists in only one program but must also
	 * occupy a line in the other one to keep the two files line-aligned.
	 * The padded files are what JPF symbolically executes, so the placeholder
	 * must not change the receiving program's behaviour:
	 *  - a return statement becomes the no-op "{}" (a copied return is never
	 *    inert: it is either unreachable or alters control flow);
	 *  - a local declaration keeps its names but every initializer becomes the
	 *    type's default value. The receiving program never reads a variable
	 *    it did not declare itself, so the value is irrelevant, and a default
	 *    literal cannot throw (unlike a copied "arr[i]" or "a / b"). The
	 *    declaration is kept, rather than replaced by "{}", because copied
	 *    dead-branch padding may still reference the name.
	 */
	private static String crossProgramPlaceholder(String line, String stmtType) {
		if ("VariableDeclarationStatement".equals(stmtType)) {
			String neutral = neutralDeclaration(line);
			if (neutral != null) return neutral;
		}
		return "{}";
	}

	private static String neutralDeclaration(String line) {
		if (line == null || line.trim().isEmpty()) return null;
		try {
			Statement st = StaticJavaParser.parseStatement(line.trim());
			if (!st.isExpressionStmt() || !st.asExpressionStmt().getExpression().isVariableDeclarationExpr())
				return null;
			VariableDeclarationExpr decl = st.asExpressionStmt().getExpression().asVariableDeclarationExpr();
			StringBuilder sb = new StringBuilder(line.substring(0, line.indexOf(line.trim())));
			for (VariableDeclarator vd : decl.getVariables())
				sb.append(vd.getType().asString()).append(' ').append(vd.getNameAsString())
				  .append(" = ").append(defaultValue(vd.getType())).append("; ");
			return sb.toString().replaceAll("\\s+$", "");
		} catch (Exception e) {
			return null;
		}
	}

	private static String defaultValue(Type t) {
		if (!t.isPrimitiveType()) return "null";
		switch (t.asPrimitiveType().getType()) {
			case BOOLEAN: return "false";
			case CHAR:    return "'\\0'";
			case LONG:    return "0L";
			case FLOAT:   return "0.0f";
			case DOUBLE:  return "0.0";
			default:      return "0";
		}
	}

	public void modifyFiles(String path1, String path2, Map<Integer,String[]> changes) throws IOException {
		// Each emitted line is tagged OWN (read from that program, in order) or
		// FOREIGN (padding, or a line copied from the other program). The padded
		// files are what JPF executes, so they are checked afterwards to be the
		// original programs plus semantically inert padding (requireInertPadding).
		List<String> out1 = new ArrayList<>(), out2 = new ArrayList<>();
		List<Boolean> own1 = new ArrayList<>(), own2 = new ArrayList<>();
		File file1=new File(path1),file2=new File(path2);
		BufferedReader br1 = new BufferedReader(new FileReader(file1));
		BufferedReader br2 = new BufferedReader(new FileReader(file2));
		int last=1;
		for(Integer line:changes.keySet()){
			for(int i=last;i<line;i++){
				emit(out1, own1, br1.readLine(), true);
				emit(out2, own2, br2.readLine(), true);
			}
			last=line+1;
			String[] info=changes.get(line);
			switch (info[0]) {
				case "U":
				case "u":
				case "M":
					emit(out1, own1, br1.readLine(), true);
					emit(out2, own2, br2.readLine(), true);
					break;
				case "EI":
				case "CI": {
					String inserted = br2.readLine();
					emit(out1, own1, inserted, false);
					emit(out2, own2, inserted, true);
					break;
				}
				case "ED":
				case "CD": {
					String deleted = br1.readLine();
					emit(out1, own1, deleted, true);
					emit(out2, own2, deleted, false);
					break;
				}
				case "I":
					if (info.length == 2) {
						String realLine = br2.readLine();
						String padding;
						if (info[1].equals("VariableDeclarationStatement") || info[1].equals("ReturnStatement")) {
							padding = crossProgramPlaceholder(realLine, info[1]);
						} else {
							// Control-statement padding; a for-loop's own counter is
							// re-declared in it because the kept body may use it.
							padding = info[1];
							if (padding.endsWith("{")) padding += loopCounterDeclaration(realLine);
						}
						emit(out1, own1, padding, false);
						emit(out2, own2, realLine, true);
					} else {
						// Inserted assignment: "{}" needs no variable of program 2 in scope.
						emit(out1, own1, "{}", false);
						emit(out2, own2, br2.readLine(), true);
					}
					break;
				case "D":
					if (info.length == 2) {
						String realLine = br1.readLine();
						String padding;
						if (info[1].equals("VariableDeclarationStatement") || info[1].equals("ReturnStatement")) {
							padding = crossProgramPlaceholder(realLine, info[1]);
						} else {
							padding = info[1];
							if (padding.endsWith("{")) padding += loopCounterDeclaration(realLine);
						}
						emit(out1, own1, realLine, true);
						emit(out2, own2, padding, false);
					} else {
						emit(out1, own1, br1.readLine(), true);
						emit(out2, own2, "{}", false);
					}
					break;
			}
		}
		// The remaining lines of each program are its own; program 2 may be
		// shorter than program 1 here (never emit "null" for a missing line).
		String line;
		while ((line = br1.readLine()) != null) emit(out1, own1, line, true);
		while ((line = br2.readLine()) != null) emit(out2, own2, line, true);
		br1.close();
		br2.close();
		// Common blocks are computed on program 2's line numbers and applied to
		// program 1 by line number, so the padded files must line up exactly.
		if (out1.size() != out2.size())
			throw new IOException("Line alignment broken: padded programs have "
					+ out1.size() + " and " + out2.size() + " lines");

		String prog1 = String.join("\n", out1) + "\n", prog2 = String.join("\n", out2) + "\n";
		if(System.getenv("ARDIFF_DEBUG_DUMP") != null) {
			try {
				FileWriter dbg1 = new FileWriter(path1 + ".DEBUGDUMP.java");
				dbg1.write(prog1);
				dbg1.close();
				FileWriter dbg2 = new FileWriter(path2 + ".DEBUGDUMP.java");
				dbg2.write(prog2);
				dbg2.close();
				FileWriter dbgc = new FileWriter(path1 + ".DEBUGCHANGES.txt");
				for(Integer k : changes.keySet())
					dbgc.write(k + "  " + java.util.Arrays.toString(changes.get(k)) + "\n");
				dbgc.close();
			} catch(Exception ignore) {}
		}
		requireInertPadding(out1, own1, "first");
		requireInertPadding(out2, own2, "second");
		FileWriter writer = new FileWriter(file1);
		writer.write(prog1);
		writer.close();
		writer = new FileWriter(file2);
		writer.write(prog2);
		writer.close();
		compile(Paths.classpath,file1);
		compile(Paths.classpath,file2);
	}

	private static void emit(List<String> out, List<Boolean> own, String line, boolean isOwn) throws IOException {
		if (line == null)
			throw new IOException("Line alignment broken: a program ran out of lines");
		out.add(line);
		own.add(isOwn);
	}

	/**
	 * A for-loop header replaced by padding still owns the counter its kept body
	 * refers to: re-declare it with its type's default value (the receiving
	 * program never reads it, and a default literal cannot throw, unlike a copied
	 * initializer such as "a / b").
	 */
	private static String loopCounterDeclaration(String forHeader) {
		String init = extractForInit(forHeader);
		if (init == null) return "";
		String neutral = neutralDeclaration(init + ";");
		return neutral == null ? "" : neutral.trim();
	}

	private static final java.util.regex.Pattern NEUTRAL_DECLARATION = java.util.regex.Pattern.compile(
			"^(?:[\\w.<>\\[\\], ]+\\s+\\w+\\s*=\\s*(?:0|0L|0\\.0|0\\.0f|false|null|'\\\\0')\\s*;\\s*)+$");

	/**
	 * The padded program must behave exactly like the original: every FOREIGN
	 * line must be inert where it lands, and padding must not alter the
	 * program's own block structure.
	 *  - Outside dead code a FOREIGN line may only be "{}", a default-initialised
	 *    declaration, a closing brace, or an "if(false){" / "if(true){" header
	 *    (optionally followed by such a declaration). Inside an "if(false){...}"
	 *    region, which never executes, anything is allowed.
	 *  - Every brace must be matched by a brace of the same provenance, so own
	 *    blocks stay intact and padding blocks only wrap whole regions.
	 * An "else" header, a copied condition such as "} else if (c) {", or a
	 * copied statement in live code would change what the program computes; the
	 * alignment is then rejected and the caller compares the unpadded programs.
	 */
	private static void requireInertPadding(List<String> lines, List<Boolean> own, String which) throws IOException {
		Deque<Boolean> braces = new ArrayDeque<>();
		int deadDepth = -1;
		for (int k = 0; k < lines.size(); k++) {
			String t = lines.get(k).trim();
			boolean isOwn = own.get(k);
			if (deadDepth < 0 && !isOwn) {
				String compact = t.replace(" ", "");
				String header = compact.startsWith("if(false){") ? "if(false){"
						: compact.startsWith("if(true){") ? "if(true){" : null;
				String rest = header == null ? null : t.substring(t.indexOf('{') + 1).trim();
				boolean inert = compact.equals("{}")
						|| compact.matches("}+")
						|| NEUTRAL_DECLARATION.matcher(t).matches()
						|| header != null && (rest.isEmpty() || NEUTRAL_DECLARATION.matcher(rest).matches());
				if (!inert)
					throw new IOException("Line alignment would change the " + which
							+ " program's behaviour (padding line '" + t + "')");
				if ("if(false){".equals(header)) deadDepth = braces.size();
			}
			for (char c : t.toCharArray()) {
				if (c == '{') {
					braces.push(isOwn);
				} else if (c == '}') {
					if (braces.isEmpty() || (deadDepth < 0 && braces.peek() != isOwn))
						throw new IOException("Line alignment would change the " + which
								+ " program's block structure (line '" + t + "')");
					braces.pop();
					if (deadDepth >= 0 && braces.size() <= deadDepth) deadDepth = -1;
				}
			}
		}
	}

	/**
	 * This function just copies the content of the two programs in a different folder without any modificatIons
	 * @param path1 the path to the first program
	 * @param path2 the path to the second program
	 * @throws IOException
	 */
	private void copyFiles(String path1, String path2) throws IOException {
		String prog1 = "",prog2="";
		File file1=new File(path1),file2=new File(path2);
		BufferedReader br1 = new BufferedReader(new FileReader(file1));
		BufferedReader br2 = new BufferedReader(new FileReader(file2));
		String line=null;
		while((line = br1.readLine())!=null){
				prog1+=line+"\n";
			}
		while((line = br2.readLine())!=null){
				prog2+=line+"\n";
		}
		FileWriter writer = new FileWriter(file1);
		writer.write(prog1);
		writer.close();
		writer = new FileWriter(file2);
		writer.write(prog2);
		writer.close();
		compile(classpath,file1);
		compile(classpath,file2);
	}

	public static void main(String[] args) throws Exception {
		ChangeExtractor extractor = new ChangeExtractor();
		String[] listOfFiles = new String[]{
				"../../ARDiff/benchmarks/Airy/MAX/Eq",
				"../../ARDiff/benchmarks/Airy/MAX/NEq",
				"../../ARDiff/benchmarks/Airy/Sign/Eq",
				"../../ARDiff/benchmarks/Airy/Sign/NEq",
		};
		for(String file : listOfFiles){
			String method1 = file+"/newV.java";
			String method2 = file+"/oldV.java";
			System.out.println(method1+"  "+method2);
			ArrayList<Integer> result = extractor.obtainChanges(method1,method2,false,
					file+"/instrumented");
			String changed = file+"/instrumented/changes.txt";
			File newFile2 = new File(changed);
			if(!newFile2.exists())
				newFile2.createNewFile();
			FileWriter writer = new FileWriter(newFile2,true);
			if(result != null)
				writer.write("\n"+result.toString());
			writer.close();
		}
	}
}

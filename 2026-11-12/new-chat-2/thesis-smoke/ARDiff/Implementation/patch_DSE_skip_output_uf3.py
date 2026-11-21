path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

old = (
    '            if (has1DArrayParam && uF.getValue() != null && !uF.getValue().isEmpty()) {\n'
    '                // Only remove the LAST block UF if it is NOT the only block.\n'
    '                // Removing the only block would leave variables undeclared.\n'
    '                // Also only remove if the last block is NOT the changed block\n'
    '                // (i.e. the change is in an earlier block like the sort loop).\n'
    '                int lastBlock = java.util.Collections.max(uF.getValue().keySet());\n'
    '                boolean onlyOneBlock = uF.getValue().size() == 1;\n'
    '                if (!onlyOneBlock) {\n'
    '                    uF.getValue().remove(lastBlock);\n'
    '                    if (uF2.getValue() != null) uF2.getValue().remove(lastBlock);\n'
    '                    System.out.println("[INFO] Sort fix: removed UF replacement for block "\n'
    '                            + lastBlock + " to expose concrete output to JPF");\n'
    '                } else {\n'
    '                    System.out.println("[INFO] Sort fix: skipped (only one block, cannot remove)");\n'
    '                }\n'
    '            }'
)

new = (
    '            if (has1DArrayParam && uF.getValue() != null && !uF.getValue().isEmpty()) {\n'
    '                // For 1D array methods with multiple blocks:\n'
    '                // Replace the LAST block UF assignments with concrete default declarations.\n'
    '                // This exposes the concrete output loop to JPF so it can detect\n'
    '                // differences caused by sort comparator changes.\n'
    '                // Single-block methods are skipped (no earlier sort block to abstract).\n'
    '                int lastBlock = java.util.Collections.max(uF.getValue().keySet());\n'
    '                boolean onlyOneBlock = uF.getValue().size() == 1;\n'
    '                if (!onlyOneBlock) {\n'
    '                    // Replace UF assignments with concrete defaults to keep vars declared\n'
    '                    java.util.ArrayList<String> concreteDecls = new java.util.ArrayList<>();\n'
    '                    java.util.ArrayList<String> reps = uF.getValue().get(lastBlock);\n'
    '                    if (reps != null) {\n'
    '                        for (String rep : reps) {\n'
    '                            // rep looks like: "int result = UF_result_2(...);\n"\n'
    '                            // or "result = UF_result_2(...);\n" (no type if mustBeDefined=false)\n'
    '                            // Extract type+name and replace with default value\n'
    '                            String trimmed = rep.trim();\n'
    '                            if (trimmed.startsWith("int ") && trimmed.contains("=")) {\n'
    '                                String varName = trimmed.substring(4, trimmed.indexOf("=")).trim();\n'
    '                                concreteDecls.add("int " + varName + " = 0;\\n");\n'
    '                            } else if (trimmed.contains("=") && !trimmed.startsWith("//")) {\n'
    '                                // already-declared var reassignment — just set to 0\n'
    '                                String varName = trimmed.substring(0, trimmed.indexOf("=")).trim();\n'
    '                                concreteDecls.add(varName + " = 0;\\n");\n'
    '                            }\n'
    '                        }\n'
    '                    }\n'
    '                    uF.getValue().put(lastBlock, concreteDecls);\n'
    '                    // Do the same for uF2\n'
    '                    if (uF2.getValue() != null) {\n'
    '                        java.util.ArrayList<String> concreteDecls2 = new java.util.ArrayList<>();\n'
    '                        java.util.ArrayList<String> reps2 = uF2.getValue().get(lastBlock);\n'
    '                        if (reps2 != null) {\n'
    '                            for (String rep : reps2) {\n'
    '                                String trimmed = rep.trim();\n'
    '                                if (trimmed.startsWith("int ") && trimmed.contains("=")) {\n'
    '                                    String varName = trimmed.substring(4, trimmed.indexOf("=")).trim();\n'
    '                                    concreteDecls2.add("int " + varName + " = 0;\\n");\n'
    '                                } else if (trimmed.contains("=") && !trimmed.startsWith("//")) {\n'
    '                                    String varName = trimmed.substring(0, trimmed.indexOf("=")).trim();\n'
    '                                    concreteDecls2.add(varName + " = 0;\\n");\n'
    '                                }\n'
    '                            }\n'
    '                        }\n'
    '                        uF2.getValue().put(lastBlock, concreteDecls2);\n'
    '                    }\n'
    '                    System.out.println("[INFO] Sort fix: replaced block " + lastBlock\n'
    '                            + " UFs with concrete defaults to expose output loop to JPF");\n'
    '                } else {\n'
    '                    System.out.println("[INFO] Sort fix: skipped (only one block)");\n'
    '                }\n'
    '            }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")

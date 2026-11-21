path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

old = (
    '                if (!onlyOneBlock) {\n'
    '                    java.util.ArrayList<String> concreteDecls = new java.util.ArrayList<>();\n'
    '                    java.util.ArrayList<String> reps = uF.getValue().get(lastBlock);\n'
    '                    if (reps != null) {\n'
    '                        for (String rep : reps) {\n'
    '                            String trimmed = rep.trim();\n'
    '                            if (trimmed.startsWith("int ") && trimmed.contains("=")) {\n'
    '                                String varName = trimmed.substring(4, trimmed.indexOf("=")).trim();\n'
    '                                concreteDecls.add("int " + varName + " = 0;\\n");\n'
    '                            } else if (trimmed.contains("=") && !trimmed.startsWith("/")) {\n'
    '                                String varName = trimmed.substring(0, trimmed.indexOf("=")).trim();\n'
    '                                concreteDecls.add(varName + " = 0;\\n");\n'
    '                            }\n'
    '                        }\n'
    '                    }\n'
    '                    uF.getValue().put(lastBlock, concreteDecls);\n'
    '                    if (uF2.getValue() != null) {\n'
    '                        java.util.ArrayList<String> concreteDecls2 = new java.util.ArrayList<>();\n'
    '                        java.util.ArrayList<String> reps2 = uF2.getValue().get(lastBlock);\n'
    '                        if (reps2 != null) {\n'
    '                            for (String rep : reps2) {\n'
    '                                String trimmed = rep.trim();\n'
    '                                if (trimmed.startsWith("int ") && trimmed.contains("=")) {\n'
    '                                    String varName = trimmed.substring(4, trimmed.indexOf("=")).trim();\n'
    '                                    concreteDecls2.add("int " + varName + " = 0;\\n");\n'
    '                                } else if (trimmed.contains("=") && !trimmed.startsWith("/")) {\n'
    '                                    String varName = trimmed.substring(0, trimmed.indexOf("=")).trim();\n'
    '                                    concreteDecls2.add(varName + " = 0;\\n");\n'
    '                                }\n'
    '                            }\n'
    '                        }\n'
    '                        uF2.getValue().put(lastBlock, concreteDecls2);\n'
    '                    }\n'
    '                    System.out.println("[INFO] Sort fix: replaced block " + lastBlock + " UFs with concrete defaults");\n'
    '                } else {\n'
    '                    System.out.println("[INFO] Sort fix: skipped (only one block)");\n'
    '                }'
)

new = (
    '                if (!onlyOneBlock) {\n'
    '                    // Clear ALL UF replacements so JPF executes the full method\n'
    '                    // concretely with symbolic array element inputs.\n'
    '                    // This lets JPF see how comparator changes affect array ordering.\n'
    '                    uF.getValue().clear();\n'
    '                    if (uF2.getValue() != null) uF2.getValue().clear();\n'
    '                    System.out.println("[INFO] Sort fix: cleared all UF replacements"\n'
    '                            + " — JPF will execute sort concretely with symbolic inputs");\n'
    '                } else {\n'
    '                    System.out.println("[INFO] Sort fix: skipped (only one block)");\n'
    '                }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")
    idx = content.find("if (!onlyOneBlock)")
    print(repr(content[idx:idx+200]))

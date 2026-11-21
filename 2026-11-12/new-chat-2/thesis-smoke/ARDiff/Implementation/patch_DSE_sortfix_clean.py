path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

# Find and replace the entire if (has1DArrayParam...) block
start = content.find("            if (has1DArrayParam && uF.getValue() != null")
end   = content.find("            /*****Generating the main methods")
if start == -1 or end == -1:
    print("ERROR: anchors not found")
    print("start:", start, "end:", end)
else:
    old_block = content[start:end]
    new_block = (
        '            if (has1DArrayParam && uF.getValue() != null && !uF.getValue().isEmpty()) {\n'
        '                int lastBlock = java.util.Collections.max(uF.getValue().keySet());\n'
        '                boolean onlyOneBlock = uF.getValue().size() == 1;\n'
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
        '                }\n'
        '            }\n'
    )
    content = content[:start] + new_block + content[end:]
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")

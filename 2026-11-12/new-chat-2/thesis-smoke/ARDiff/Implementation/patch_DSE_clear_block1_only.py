path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

old = (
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

new = (
    '                if (!onlyOneBlock) {\n'
    '                    // Keep only the LAST block UF replacements (variable declarations).\n'
    '                    // Clear all earlier blocks so JPF executes the sort loop concretely.\n'
    '                    // This lets JPF see how comparator changes affect array ordering\n'
    '                    // while keeping variables declared for the output section.\n'
    '                    java.util.Set<Integer> allBlocks = new java.util.HashSet<>(uF.getValue().keySet());\n'
    '                    for (int blk : allBlocks) {\n'
    '                        if (blk != lastBlock) {\n'
    '                            uF.getValue().remove(blk);\n'
    '                        }\n'
    '                    }\n'
    '                    if (uF2.getValue() != null) {\n'
    '                        java.util.Set<Integer> allBlocks2 = new java.util.HashSet<>(uF2.getValue().keySet());\n'
    '                        for (int blk : allBlocks2) {\n'
    '                            if (blk != lastBlock) {\n'
    '                                uF2.getValue().remove(blk);\n'
    '                            }\n'
    '                        }\n'
    '                    }\n'
    '                    System.out.println("[INFO] Sort fix: cleared non-output UF blocks,"\n'
    '                            + " keeping block " + lastBlock + " declarations");\n'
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
    print(repr(content[idx:idx+300]))

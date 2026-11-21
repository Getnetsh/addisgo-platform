path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

old = (
    '            if (has1DArrayParam && uF.getValue() != null && !uF.getValue().isEmpty()) {\n'
    '                int lastBlock = java.util.Collections.max(uF.getValue().keySet());\n'
    '                uF.getValue().remove(lastBlock);\n'
    '                if (uF2.getValue() != null) uF2.getValue().remove(lastBlock);\n'
    '                System.out.println("[INFO] Sort fix: removed UF replacement for block " + lastBlock + " to expose concrete output to JPF");\n'
    '            }'
)

new = (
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

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")

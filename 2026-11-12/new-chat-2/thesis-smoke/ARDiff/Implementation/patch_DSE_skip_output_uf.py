path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

# After creating UFs, if method has 1D array params, strip UF replacements
# for the LAST block (the output/return block) so JPF executes it concretely.
# This lets JPF see the actual return value difference (e.g. checksum * 31 vs * 37)
# even when earlier blocks (sort loop body) are abstracted.

old = (
    '            Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> uF = instrument.creatingUninterpretedFunction(blockResults, variablesNamesTypesMapping1, methodParams);\n'
    '            Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> uF2 = instrument.creatingUninterpretedFunction(blockResults2, variablesNamesTypesMapping2, methodParams);'
)

new = (
    '            Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> uF = instrument.creatingUninterpretedFunction(blockResults, variablesNamesTypesMapping1, methodParams);\n'
    '            Pair<ArrayList<String>, Map<Integer, ArrayList<String>>> uF2 = instrument.creatingUninterpretedFunction(blockResults2, variablesNamesTypesMapping2, methodParams);\n'
    '            // SORT FIX: if method has 1D array params, remove UF replacement for the\n'
    '            // last block so JPF executes the output/checksum loop concretely.\n'
    '            // This lets Z3 see the actual return value with symbolic array elements.\n'
    '            boolean has1DArrayParam = false;\n'
    '            for (String mp : methodParams) {\n'
    '                String rawT = variablesNamesTypesMapping1.get(mp);\n'
    '                String jT = rawT != null ? instrument.getTypeMapping(rawT) : null;\n'
    '                if (jT != null && jT.endsWith("[]") && !jT.endsWith("[][]")) { has1DArrayParam = true; break; }\n'
    '            }\n'
    '            if (has1DArrayParam && uF.getValue() != null && !uF.getValue().isEmpty()) {\n'
    '                int lastBlock = java.util.Collections.max(uF.getValue().keySet());\n'
    '                uF.getValue().remove(lastBlock);\n'
    '                if (uF2.getValue() != null) uF2.getValue().remove(lastBlock);\n'
    '                System.out.println("[INFO] Sort fix: removed UF replacement for block " + lastBlock + " to expose concrete output to JPF");\n'
    '            }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")
    idx = content.find("creatingUninterpretedFunction(blockResults,")
    print(repr(content[idx:idx+200]))

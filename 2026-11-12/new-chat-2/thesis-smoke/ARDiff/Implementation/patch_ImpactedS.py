path = "src/main/java/IMPs/ImpactedS.java"
with open(path, "r") as f:
    content = f.read()

old = (
    '            // FIXED: count 2D array params as rows*cols scalar inputs for JPF-symbc\n'
    '            int expandedParamCount = 0;\n'
    '            for (String mp : methodParams) {\n'
    '                String rawType = variablesNamesTypesMapping.get(mp);\n'
    '                String jType = rawType != null ? instrument.getTypeMapping(rawType) : null;\n'
    '                if (jType != null && jType.endsWith("[][]")) {\n'
    '                    expandedParamCount += 4; // 2x2 grid\n'
    '                } else {\n'
    '                    expandedParamCount += 1;\n'
    '                }\n'
    '            }'
)

new = (
    '            // Count expanded param slots: 2D->4, 1D->array1DLen (default 3), scalar->1\n'
    '            int expandedParamCount = 0;\n'
    '            for (String mp : methodParams) {\n'
    '                String rawType = variablesNamesTypesMapping.get(mp);\n'
    '                String jType = rawType != null ? instrument.getTypeMapping(rawType) : null;\n'
    '                if (jType != null && jType.endsWith("[][]")) {\n'
    '                    expandedParamCount += 4; // 2x2 grid\n'
    '                } else if (jType != null && jType.endsWith("[]")) {\n'
    '                    expandedParamCount += instrument.getArray1DLength();\n'
    '                } else {\n'
    '                    expandedParamCount += 1;\n'
    '                }\n'
    '            }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH 1 OK")
else:
    print("PATCH 1 ERROR: not found")

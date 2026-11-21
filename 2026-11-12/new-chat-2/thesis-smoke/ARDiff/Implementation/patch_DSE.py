path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

patches = [
    # PATCH 1: add array1DLen field
    (
        '    protected int array2DRows = 2; // 2D array row dimension (configurable)\n'
        '    protected int array2DCols = 2; // 2D array col dimension (configurable)',

        '    protected int array2DRows = 2; // 2D array row dimension (configurable)\n'
        '    protected int array2DCols = 2; // 2D array col dimension (configurable)\n'
        '    protected int array1DLen  = 3; // 1D array length for sort benchmarks (configurable)',
    ),
    # PATCH 2: pass array1DLen to instrument
    (
        '            instrument.setArray2DDimensions(array2DRows, array2DCols);\n'
        '            blocks = common.blocks;',

        '            instrument.setArray2DDimensions(array2DRows, array2DCols);\n'
        '            instrument.setArray1DLength(array1DLen);\n'
        '            blocks = common.blocks;',
    ),
    # PATCH 3: fix expandedParamCount for 1D arrays
    (
        '            // FIXED: count 2D array params as 2x2=4 scalar inputs for JPF-symbc\n'
        '            int expandedParamCount = 0;\n'
        '            for (String mp : methodParams) {\n'
        '                String rawType = variablesNamesTypesMapping1.get(mp);\n'
        '                String jType = rawType != null ? instrument.getTypeMapping(rawType) : null;\n'
        '                if (jType != null && jType.endsWith("[][]")) {\n'
        '                    expandedParamCount += array2DRows * array2DCols;\n'
        '                } else {\n'
        '                    expandedParamCount += 1;\n'
        '                }\n'
        '            }',

        '            // Count expanded param slots: 2D->rows*cols, 1D->array1DLen, scalar->1\n'
        '            int expandedParamCount = 0;\n'
        '            for (String mp : methodParams) {\n'
        '                String rawType = variablesNamesTypesMapping1.get(mp);\n'
        '                String jType = rawType != null ? instrument.getTypeMapping(rawType) : null;\n'
        '                if (jType != null && jType.endsWith("[][]")) {\n'
        '                    expandedParamCount += array2DRows * array2DCols;\n'
        '                } else if (jType != null && jType.endsWith("[]")) {\n'
        '                    expandedParamCount += array1DLen;\n'
        '                } else {\n'
        '                    expandedParamCount += 1;\n'
        '                }\n'
        '            }',
    ),
]

ok = True
for i, (old, new) in enumerate(patches, 1):
    if old in content:
        content = content.replace(old, new)
        print(f"PATCH {i} OK")
    else:
        print(f"PATCH {i} ERROR: not found")
        ok = False

if ok:
    with open(path, "w") as f:
        f.write(content)
    print("ALL PATCHES APPLIED — file written")
else:
    print("ABORTED — file NOT written")

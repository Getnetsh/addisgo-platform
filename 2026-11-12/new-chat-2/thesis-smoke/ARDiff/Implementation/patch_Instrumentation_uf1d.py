path = "src/main/java/equiv/checking/Instrumentation.java"
with open(path, "r") as f:
    content = f.read()

old = (
    '                    // 1D array inputs → pass .length as int proxy\n'
    '                    if (inputType.endsWith("[]")) {\n'
    '                        System.out.println("[INFO] Array input \'" + input\n'
    '                                + "\' (" + inputType + ") replaced by .length (int)");\n'
    '                        parameters  += "int Un" + input + "_len,";\n'
    '                        replacement += input + ".length,";\n'
    '                        continue;\n'
    '                    }'
)

new = (
    '                    // 1D array inputs → expand each element as scalar int\n'
    '                    // (same as fallback: lets JPF reason about element values,\n'
    '                    //  not just array length, so sort order changes are visible)\n'
    '                    if (inputType.endsWith("[]")) {\n'
    '                        System.out.println("[INFO] Array input \'" + input\n'
    '                                + "\' (" + inputType + ") expanded to " + array1DLen + " scalar elements");\n'
    '                        for (int k = 0; k < array1DLen; k++) {\n'
    '                            parameters  += "int Un" + input + "_" + k + ",";\n'
    '                            replacement += input + "[" + k + "],";\n'
    '                        }\n'
    '                        continue;\n'
    '                    }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")

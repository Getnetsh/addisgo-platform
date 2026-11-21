path = "src/main/java/equiv/checking/Instrumentation.java"
with open(path, "r") as f:
    content = f.read()

# The assumeVoid heuristic is wrong — sortedSum contains "sort" but returns int.
# Fix: always use non-void path (return methodName(ca)) for 1D arrays.
# The method already returns a scalar checksum — just forward it directly.
old = (
    '            boolean assumeVoid = methodName.toLowerCase().contains("sort");\n'
    '            String body;\n'
    '            if (assumeVoid) {\n'
    '                body = ab + methodName+"("+ca+");\\n" + "int _chk = 0;\\n";\n'
    '                for (String param : methodParams) {\n'
    '                    String pt = typesMapping.get(variablesTypesMapping.get(param));\n'
    '                    if (pt != null && pt.endsWith("[]") && !is2DArray(pt))\n'
    '                        for (int k = 0; k < array1DLen; k++)\n'
    '                            body += "_chk = _chk * 31 + "+param+"["+k+"];\\n";\n'
    '                }\n'
    '                body += "return _chk;\\n";\n'
    '            } else {\n'
    '                body = ab + "return "+methodName+"("+ca+");\\n";\n'
    '            }'
)

new = (
    '            // Always forward the scalar return value directly.\n'
    '            // The method already encodes its output as a scalar (e.g. checksum).\n'
    '            // JPF will symbolically execute the concrete method body with\n'
    '            // symbolic scalar inputs Una_0..Una_N reconstructed into the array.\n'
    '            String body = ab + "return "+methodName+"("+ca+");\\n";'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")
    idx = content.find("assumeVoid")
    print(repr(content[idx:idx+400]))

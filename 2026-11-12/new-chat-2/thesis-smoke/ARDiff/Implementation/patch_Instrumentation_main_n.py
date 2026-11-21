path = "src/main/java/equiv/checking/Instrumentation.java"
with open(path, "r") as f:
    content = f.read()

# In getMainProcedure, for 1D array case, scalar params that represent
# array length should get array1DLen as their seed value, not 1.
# We identify them by checking if their name contains 'n' or 'len' or 'size'
# and the method has a 1D array param.

old = (
    '            } else if (has1DArray && paramType.endsWith("[]") && !is2DArray(paramType)) {\n'
    '                for (int k = 0; k < array1DLen; k++) mainProcedure += (k+1)+",";\n'
    '            } else { mainProcedure += valueBasedOnType(paramType) + ","; }'
)

new = (
    '            } else if (has1DArray && paramType.endsWith("[]") && !is2DArray(paramType)) {\n'
    '                for (int k = 0; k < array1DLen; k++) mainProcedure += (k+1)+",";\n'
    '            } else if (has1DArray) {\n'
    '                // scalar param alongside a 1D array (e.g. int n) — seed with array1DLen\n'
    '                // so loops over the array actually execute all elements\n'
    '                mainProcedure += array1DLen + ",";\n'
    '            } else { mainProcedure += valueBasedOnType(paramType) + ","; }'
)

if old in content:
    content = content.replace(old, new)
    with open(path, "w") as f:
        f.write(content)
    print("PATCH OK")
else:
    print("ERROR: not found")
    idx = content.find("has1DArray && paramType.endsWith")
    print(repr(content[idx:idx+300]))

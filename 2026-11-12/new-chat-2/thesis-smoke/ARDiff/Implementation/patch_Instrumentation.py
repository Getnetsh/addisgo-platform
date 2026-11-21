path = "src/main/java/equiv/checking/Instrumentation.java"
with open(path, "r") as f:
    content = f.read()

patches = [
    (
        "    // jpfTargetMethod: effective JPF method name (wrapper for 2D arrays)\n"
        "    private String jpfTargetMethod = null;\n"
        "    public String getJpfTargetMethod() { return jpfTargetMethod; }\n"
        "    // 2D array dimensions (configurable, default 2x2)\n"
        "    private int array2DRows = 2;\n"
        "    private int array2DCols = 2;\n"
        "    public void setArray2DDimensions(int rows, int cols) { this.array2DRows = rows; this.array2DCols = cols; }",

        "    // jpfTargetMethod: effective JPF method name (wrapper for 2D/1D-sort arrays)\n"
        "    private String jpfTargetMethod = null;\n"
        "    public String getJpfTargetMethod() { return jpfTargetMethod; }\n"
        "    // 2D array dimensions (configurable, default 2x2)\n"
        "    private int array2DRows = 2;\n"
        "    private int array2DCols = 2;\n"
        "    public void setArray2DDimensions(int rows, int cols) { this.array2DRows = rows; this.array2DCols = cols; }\n"
        "    // 1D array length for sort benchmarks (configurable, default 3)\n"
        "    private int array1DLen = 3;\n"
        "    public void setArray1DLength(int len) { this.array1DLen = len; }\n"
        "    public int getArray1DLength() { return array1DLen; }",
    ),
    (
        "                        } else if (mpType.endsWith(\"[]\")) {\n"
        "                            System.out.println(\"[INFO] Fallback: injecting 1D array param '\" + mp + \"' elements\");\n"
        "                            int len = 3;\n"
        "                            for (int k = 0; k < len; k++) {\n"
        "                                parameters  += \"int Un\" + mp + \"_\" + k + \",\";\n"
        "                                replacement += mp + \"[\" + k + \"],\";\n"
        "                            }",

        "                        } else if (mpType.endsWith(\"[]\")) {\n"
        "                            System.out.println(\"[INFO] Fallback: injecting 1D array param '\" + mp + \"' elements\");\n"
        "                            for (int k = 0; k < array1DLen; k++) {\n"
        "                                parameters  += \"int Un\" + mp + \"_\" + k + \",\";\n"
        "                                replacement += mp + \"[\" + k + \"],\";\n"
        "                            }",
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
    print("ABORTED — file NOT written (fix ERRORs above)")

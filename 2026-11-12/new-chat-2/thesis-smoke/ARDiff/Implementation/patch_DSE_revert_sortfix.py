path = "src/main/java/DSE/DSE.java"
with open(path, "r") as f:
    content = f.read()

# Find and remove the entire sort fix block
start = content.find("            // SORT FIX:")
end   = content.find("            /*****Generating the main methods")
if start == -1 or end == -1:
    print("ERROR: anchors not found", start, end)
else:
    content = content[:start] + content[end:]
    with open(path, "w") as f:
        f.write(content)
    print("REVERT OK — sort fix removed from DSE.java")

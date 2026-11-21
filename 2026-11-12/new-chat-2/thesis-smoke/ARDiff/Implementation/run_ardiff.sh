#!/bin/bash
# ARDiff runner script for WSL
cd /mnt/d/project/llm-equivalence-thesis/ARDiff/Implementation

export LD_LIBRARY_PATH="$PWD/jpf-git/jpf-symbc/lib"
DEPS=$(find target/artifacts/Implementation_jar/ -name "*.jar" -not -name "com.microsoft.z3.jar" | tr '\n' ':')
JFXRT="/tmp/jfxrt.jar"

# Remove old instrumented folder
rm -rf "$(dirname $1)/instrumented" 2>/dev/null

java -Djava.library.path=jpf-git/jpf-symbc/lib \
  -cp $JFXRT:$DEPS \
  Runner.Runner \
  --path1 "$1" \
  --path2 "$2" \
  --tool A --s z3 --bound 3 --minint -10 --maxint 10

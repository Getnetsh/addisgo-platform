path = "src/main/java/Runner/Runner.java"
with open(path, "r") as f:
    content = f.read()

patches = [
    # PATCH 1: add len1D variable
    (
        '            int rows2D = 2; // default 2x2 for 2D arrays\n'
        '            int cols2D = 2;',

        '            int rows2D = 2; // default 2x2 for 2D arrays\n'
        '            int cols2D = 2;\n'
        '            int len1D  = 3; // default 1D array length for sort benchmarks',
    ),
    # PATCH 2: extend loop bound 27 -> 29
    (
        '            for(int i = 0; i < 27; i+=2) {',
        '            for(int i = 0; i < 29; i+=2) {',
    ),
    # PATCH 3: add --len case after --cols
    (
        '                     if(args[i].equals("--cols")){\n'
        '                        if(args.length < i+2){ System.out.println("Specify --cols N"); System.exit(1); }\n'
        '                        cols2D = Integer.parseInt(args[i+1]);\n'
        '                    }',

        '                     if(args[i].equals("--cols")){\n'
        '                        if(args.length < i+2){ System.out.println("Specify --cols N"); System.exit(1); }\n'
        '                        cols2D = Integer.parseInt(args[i+1]);\n'
        '                    }\n'
        '                     if(args[i].equals("--len")){\n'
        '                        if(args.length < i+2){ System.out.println("Specify --len N"); System.exit(1); }\n'
        '                        len1D = Integer.parseInt(args[i+1]);\n'
        '                    }',
    ),
    # PATCH 4: add len1D to runTool signature
    (
        'public static void runTool(String tool, String p1, String p2, String solver,int b,int t, int minInt,int maxInt,double minDouble,double maxDouble,String strategy,boolean z3Terminal,int rows2D,int cols2D) throws Exception {',
        'public static void runTool(String tool, String p1, String p2, String solver,int b,int t, int minInt,int maxInt,double minDouble,double maxDouble,String strategy,boolean z3Terminal,int rows2D,int cols2D,int len1D) throws Exception {',
    ),
    # PATCH 5: set len1D on DSE instance
    (
        '                DSE dse = new DSE(runner.path, runner.MethodPath1, runner.MethodPath2, bound, timeout, "DSE", SMTSolver, minInt, maxInt, minDouble, maxDouble, minLong, maxLong, parseFromSMTLib,true,z3Terminal);\n'
        '                boolean finished1 = dse.runTool();',

        'DSE dse = new DSE(runner.path, runner.MethodPath1, runner.MethodPath2, bound, timeout, "DSE", SMTSolver, minInt, maxInt, minDouble, maxDouble, minLong, maxLong, parseFromSMTLib,true,z3Terminal);\n'
        '                dse.array1DLen = len1D;\n'
        '                boolean finished1 = dse.runTool();',
    ),
    # PATCH 6: set len1D on GradDiff instance
    (
        '                GradDiff gradDiff = new GradDiff(runner.path, runner.MethodPath1, runner.MethodPath2, bound, timeout, "ARDiff", SMTSolver, minInt, maxInt, minDouble, maxDouble, minLong, maxLong, parseFromSMTLib, H1, H2, H31, H32, strategy, true,z3Terminal,rows2D,cols2D);\n'
        '                boolean finished2 = gradDiff.runTool();',

        'GradDiff gradDiff = new GradDiff(runner.path, runner.MethodPath1, runner.MethodPath2, bound, timeout, "ARDiff", SMTSolver, minInt, maxInt, minDouble, maxDouble, minLong, maxLong, parseFromSMTLib, H1, H2, H31, H32, strategy, true,z3Terminal,rows2D,cols2D);\n'
        '                gradDiff.array1DLen = len1D;\n'
        '                boolean finished2 = gradDiff.runTool();',
    ),
    # PATCH 7: thread len1D through runTool call in main()
    (
        '            runTool(tool,path1,path2,solver,bound,timeout,minint,maxint,mindouble,maxdouble,strategy,z3Terminal,rows2D,cols2D);',
        '            runTool(tool,path1,path2,solver,bound,timeout,minint,maxint,mindouble,maxdouble,strategy,z3Terminal,rows2D,cols2D,len1D);',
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

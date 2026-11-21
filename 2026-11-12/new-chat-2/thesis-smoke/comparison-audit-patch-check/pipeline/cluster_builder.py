import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from pipeline.ardiff_runner import run_ardiff, cleanup_ardiff_workspace


class UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x):
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, x, y):
        rx, ry = self.find(x), self.find(y)
        if rx == ry:
            return
        if self.rank[rx] < self.rank[ry]:
            rx, ry = ry, rx
        self.parent[ry] = rx
        if self.rank[rx] == self.rank[ry]:
            self.rank[rx] += 1

    def groups(self):
        from collections import defaultdict
        buckets = defaultdict(list)
        for i in range(len(self.parent)):
            buckets[self.find(i)].append(i)
        return list(buckets.values())


# ARDiff is deterministic for a given pair of input files: compile errors,
# GumTree failures, JPF/Z3 errors and crashes recur identically on every
# retry. Only time-bounded outcomes (our subprocess timeout, javac timeout,
# Z3's own timeout/cancel) can plausibly change under different system load,
# so only those are retried.
_TRANSIENT_ERROR_MARKERS = ("timed out", "timeout", "canceled")

# With orphaned JPF processes now killed on timeout, a repeated timeout is
# almost always the problem itself rather than system load: retry once.
_TIMEOUT_RETRIES = 1


def _is_retryable(result: dict) -> bool:
    error = (result.get("error") or "").lower()
    return any(marker in error for marker in _TRANSIENT_ERROR_MARKERS)


def build_clusters(programs: list, task_id: str, target_method: str = None,
                   precondition: str = None) -> dict:
    n = len(programs)
    uf = UnionFind(n)
    pairs = []
    n_errors = 0

    total_pairs = n * (n - 1) // 2
    pair_num = 0

    for i in range(n):
        for j in range(i + 1, n):
            pair_num += 1
            print(f"  🔬 Pair ({i},{j}) — {pair_num}/{total_pairs}", end="  ")

            # First attempt
            result = run_ardiff(programs[i], programs[j], task_id, pair_num, target_method,
                                precondition=precondition)

            # If UNCLEAR for a plausibly-transient reason (a timeout) — retry
            # up to _TIMEOUT_RETRIES times. Deterministic failures (compile errors,
            # missing JAR, GumTree structural-alignment crashes) are not
            # retried since re-running them produces the identical failure.
            if result["equivalent"] is None and not _is_retryable(result):
                print(f"⚠️  UNCLEAR — not retryable ({result['error']})", flush=True)
            elif result["equivalent"] is None:
                print(f"⚠️  UNCLEAR — retrying...", flush=True)
                for retry in range(1, _TIMEOUT_RETRIES + 1):
                    print(f"  🔬 Pair ({i},{j}) — retry {retry}/{_TIMEOUT_RETRIES}", end="  ")
                    retry_result = run_ardiff(
                        programs[i], programs[j],
                        task_id,
                        pair_num * 100 + retry,
                        target_method,
                        precondition=precondition,
                    )
                    result = retry_result
                    if retry_result["equivalent"] is not None:
                        break
                    if not _is_retryable(retry_result):
                        print(f"⚠️  UNCLEAR — not retryable ({retry_result['error']})", flush=True)
                        break
                    if retry < _TIMEOUT_RETRIES:
                        print(f"⚠️  UNCLEAR — retrying...", flush=True)
                    else:
                        print(f"⚠️  UNCLEAR — all retries exhausted", flush=True)

            # Store pair record WITH raw_output and counterexample
            pair_record = {
                "i":             i,
                "j":             j,
                "equivalent":    result["equivalent"],
                "error":         result["error"],
                "raw_output":    result.get("raw_output", ""),
                "counterexample": result.get("counterexample", ""),
                # Concrete input from ARDiff's model and how program i behaves on it.
                "counterexample_input": result.get("counterexample_input"),
                "counterexample_first_behaviour": result.get("counterexample_first_behaviour"),
            }
            pairs.append(pair_record)

            tool = result.get("tool_used") or "?"
            if result["equivalent"] is True:
                uf.union(i, j)
                print("✅ EQUIVALENT [tool=" + tool + "]")
            elif result["equivalent"] is False:
                print("❌ NON-EQUIVALENT [tool=" + tool + "]")
            else:
                n_errors += 1
                print("⚠️  UNCLEAR — " + (result["error"] or "unknown error"))
                if result.get("raw_output"):
                    lines = [l for l in result["raw_output"].splitlines()
                             if l.strip() and "at " not in l]
                    for l in lines[-3:]:
                        print("      " + l)

    conflicts = [
        {"i": pair["i"], "j": pair["j"]}
        for pair in pairs
        if pair["equivalent"] is False and uf.find(pair["i"]) == uf.find(pair["j"])
    ]
    conflicting_roots = {uf.find(pair["i"]) for pair in conflicts}
    raw_groups = []
    for group in uf.groups():
        if uf.find(group[0]) in conflicting_roots:
            raw_groups.extend([index] for index in group)
        else:
            raw_groups.append(group)
    raw_groups.sort(key=lambda group: (-len(group), group[0]))

    clusters = []
    for cluster_id, indices in enumerate(raw_groups):
        clusters.append({
            "id":       cluster_id,
            "indices":  sorted(indices),
            "programs": [programs[idx] for idx in sorted(indices)],
            "size":     len(indices),
        })

    cleanup_ardiff_workspace(task_id)

    return {
        "clusters":   clusters,
        "pairs":      pairs,
        "n_programs": n,
        "n_clusters": len(clusters),
        "n_errors":   n_errors,
        "conflicts":  conflicts,
    }


def print_cluster_summary(cluster_result: dict, task_id: str):
    print(f"\n{'='*60}")
    print(f"  Clustering results for {task_id}")
    print(f"{'='*60}")
    print(f"  Programs:  {cluster_result['n_programs']}")
    print(f"  Clusters:  {cluster_result['n_clusters']}")
    print(f"  Errors:    {cluster_result['n_errors']}")
    print()
    for c in cluster_result["clusters"]:
        print(f"  Cluster {c['id']} — {c['size']} program(s) (indices {c['indices']})")
    print(f"{'='*60}\n")


if __name__ == "__main__":
    from pipeline.task_loader import load_single_task, get_task_prompt, get_task_id
    from pipeline.llm_generator import generate_programs

    task = load_single_task("Java/59")
    task_id = get_task_id(task)
    print("📋 Task: " + task_id)

    programs = generate_programs(get_task_prompt(task), n=5)
    print(f"\n🔬 Clustering {len(programs)} programs...\n")

    result = build_clusters(programs, task_id)
    print_cluster_summary(result, task_id)

    print("Programs per cluster:")
    for c in result["clusters"]:
        print(f"\n--- Cluster {c['id']} (size {c['size']}) ---")
        print(c["programs"][0])
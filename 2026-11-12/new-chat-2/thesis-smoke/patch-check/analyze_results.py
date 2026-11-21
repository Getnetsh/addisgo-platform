"""
analyze_results.py
==================
Generates all visualization charts from pipeline JSON results.

Usage:
    python analyze_results.py                          # latest results file
    python analyze_results.py --file results/pipeline_results_XXXXXX.json
    python analyze_results.py --all                    # combine all result files

Output:
    results/charts/
        01_equivalence_rate_per_task.png
        02_ardiff_pair_verdicts.png
        03_feedback_loop_fix_rate.png
        04_counterexample_effectiveness.png
        05_cluster_distribution.png
        06_task_duration.png
        07_clusters_per_task.png
        08_summary_dashboard.png
"""

import os
import sys
import json
import glob
import argparse
from datetime import datetime

# Force UTF-8 stdout/stderr — this script prints emoji status markers, which
# crash with UnicodeEncodeError on Windows' default cp1252 console codepage.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.gridspec as gridspec
import numpy as np

# ── Style ──────────────────────────────────────────────────────
plt.rcParams.update({
    "figure.facecolor":  "white",
    "axes.facecolor":    "white",
    "axes.grid":         True,
    "grid.alpha":        0.3,
    "grid.linestyle":    "--",
    "font.family":       "DejaVu Sans",
    "font.size":         11,
    "axes.titlesize":    13,
    "axes.titleweight":  "bold",
    "axes.labelsize":    11,
    "xtick.labelsize":   9,
    "ytick.labelsize":   9,
})

COLORS = {
    "equivalent":     "#2ecc71",   # green
    "non_equivalent": "#e74c3c",   # red
    "unclear":        "#f39c12",   # orange
    "fixed":          "#3498db",   # blue
    "majority":       "#9b59b6",   # purple
    "unresolved":     "#95a5a6",   # grey
    "ce_guided":      "#1abc9c",   # teal
    "no_ce":          "#e67e22",   # amber
}

BASE_DIR    = os.path.dirname(os.path.abspath(__file__))
RESULTS_DIR = os.path.join(BASE_DIR, "results")
CHARTS_DIR  = os.path.join(RESULTS_DIR, "charts")


# ─────────────────────────────────────────────────────────────
#  DATA LOADING
# ─────────────────────────────────────────────────────────────

def load_latest():
    files = sorted(glob.glob(os.path.join(RESULTS_DIR, "pipeline_results_*.json")))
    if not files:
        print("❌  No pipeline_results_*.json found in results/")
        sys.exit(1)
    path = files[-1]
    print(f"📂 Loading: {path}")
    with open(path) as f:
        return json.load(f)


def load_all():
    files = sorted(glob.glob(os.path.join(RESULTS_DIR, "pipeline_results_*.json")))
    if not files:
        print("❌  No result files found.")
        sys.exit(1)
    combined = {"summary": {}, "tasks": []}
    for path in files:
        print(f"📂 Loading: {path}")
        with open(path) as f:
            data = json.load(f)
        combined["tasks"].extend(data.get("tasks", []))
        combined["summary"] = data.get("summary", {})
    # deduplicate by task_id (keep last)
    seen = {}
    for t in combined["tasks"]:
        seen[t["task_id"]] = t
    combined["tasks"] = list(seen.values())
    print(f"  → {len(combined['tasks'])} unique tasks loaded")
    return combined


def load_file(path):
    print(f"📂 Loading: {path}")
    with open(path) as f:
        return json.load(f)


# ─────────────────────────────────────────────────────────────
#  CHART 1: Equivalence rate per task
# ─────────────────────────────────────────────────────────────

def chart_equivalence_per_task(tasks, out_dir):
    done = [t for t in tasks if t.get("status") == "done"]
    if not done:
        return

    task_ids = [t["task_id"].replace("Java/", "") for t in done]
    passed   = [t.get("clusters_passed", 0)            for t in done]
    total    = [t.get("n_clusters", 1)                 for t in done]
    failed   = [t - p for t, p in zip(total, passed)]

    x = np.arange(len(task_ids))
    w = 0.6

    fig, ax = plt.subplots(figsize=(max(12, len(task_ids) * 0.5), 5))
    bars_p = ax.bar(x, passed, w, label="Passed",    color=COLORS["equivalent"])
    bars_f = ax.bar(x, failed, w, bottom=passed,
                    label="Unresolved", color=COLORS["unresolved"])

    ax.set_xlabel("Task ID")
    ax.set_ylabel("Number of Clusters")
    ax.set_title("Cluster Pass/Fail per Task")
    ax.set_xticks(x)
    ax.set_xticklabels(task_ids, rotation=45, ha="right")
    ax.legend()
    ax.set_ylim(0, max(total) + 1)

    # Pass rate label on top
    for xi, (p, to) in enumerate(zip(passed, total)):
        pct = f"{100*p//to}%" if to > 0 else "N/A"
        ax.text(xi, to + 0.05, pct, ha="center", va="bottom",
                fontsize=7, color="#2c3e50")

    plt.tight_layout()
    path = os.path.join(out_dir, "01_equivalence_rate_per_task.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 2: ARDiff pair verdicts (pie)
# ─────────────────────────────────────────────────────────────

def chart_ardiff_verdicts(summary, out_dir):
    eq  = summary.get("ardiff_equivalent",    0)
    neq = summary.get("ardiff_nonequivalent", 0)
    unc = summary.get("ardiff_unclear",       0)
    total = eq + neq + unc
    if total == 0:
        return

    labels = [f"Equivalent\n{eq} ({100*eq//total}%)",
              f"Non-Equivalent\n{neq} ({100*neq//total}%)",
              f"Unclear\n{unc} ({100*unc//total}%)"]
    sizes  = [eq, neq, unc]
    colors = [COLORS["equivalent"], COLORS["non_equivalent"], COLORS["unclear"]]
    explode = (0.05, 0.05, 0.05)

    fig, ax = plt.subplots(figsize=(7, 6))
    wedges, texts, autotexts = ax.pie(
        sizes, labels=labels, colors=colors, explode=explode,
        autopct="%1.1f%%", startangle=140,
        textprops={"fontsize": 10}
    )
    ax.set_title(f"ARDiff Pair Verdicts\n(Total: {total} pairs)")
    plt.tight_layout()
    path = os.path.join(out_dir, "02_ardiff_pair_verdicts.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 3: Feedback loop — fixed at which iteration
# ─────────────────────────────────────────────────────────────

def chart_fix_by_iteration(tasks, out_dir):
    iter_counts = {}  # iteration → count fixed

    for t in tasks:
        if t.get("status") != "done":
            continue
        for r in t.get("final_results", []):
            if r.get("passed") and r.get("iterations", 0) > 0:
                it = r["iterations"]
                iter_counts[it] = iter_counts.get(it, 0) + 1

    if not iter_counts:
        return

    iters  = sorted(iter_counts.keys())
    counts = [iter_counts[i] for i in iters]
    total  = sum(counts)

    fig, ax = plt.subplots(figsize=(7, 5))
    bars = ax.bar([str(i) for i in iters], counts,
                  color=COLORS["fixed"], edgecolor="white", linewidth=0.5)

    for bar, cnt in zip(bars, counts):
        ax.text(bar.get_x() + bar.get_width() / 2,
                bar.get_height() + 0.1,
                f"{cnt}\n({100*cnt//total}%)",
                ha="center", va="bottom", fontsize=10)

    ax.set_xlabel("Iteration Number")
    ax.set_ylabel("Clusters Fixed")
    ax.set_title(f"Feedback Loop — Fixed at Which Iteration\n(Total fixed: {total})")
    ax.set_ylim(0, max(counts) * 1.25)
    plt.tight_layout()
    path = os.path.join(out_dir, "03_feedback_loop_fix_by_iteration.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 4: Counterexample-guided vs blind fix rate
# ─────────────────────────────────────────────────────────────

def chart_counterexample_effectiveness(tasks, out_dir):
    ce_fixed   = 0
    ce_total   = 0
    no_ce_fixed = 0
    no_ce_total = 0

    for t in tasks:
        if t.get("status") != "done":
            continue
        for r in t.get("final_results", []):
            if r.get("cluster_id", 0) == 0:
                continue  # skip majority
            if r.get("counterexample_used"):
                ce_total += 1
                if r.get("passed"):
                    ce_fixed += 1
            else:
                no_ce_total += 1
                if r.get("passed"):
                    no_ce_fixed += 1

    if ce_total == 0 and no_ce_total == 0:
        return

    ce_rate    = 100 * ce_fixed    / ce_total    if ce_total    > 0 else 0
    no_ce_rate = 100 * no_ce_fixed / no_ce_total if no_ce_total > 0 else 0

    fig, ax = plt.subplots(figsize=(7, 5))
    categories = ["With Counterexample", "Without Counterexample"]
    rates      = [ce_rate, no_ce_rate]
    totals     = [ce_total, no_ce_total]
    colors_bar = [COLORS["ce_guided"], COLORS["no_ce"]]

    bars = ax.bar(categories, rates, color=colors_bar,
                  edgecolor="white", linewidth=0.5, width=0.5)

    for bar, rate, total, fixed in zip(bars, rates,
                                        totals,
                                        [ce_fixed, no_ce_fixed]):
        ax.text(bar.get_x() + bar.get_width() / 2,
                bar.get_height() + 1,
                f"{rate:.1f}%\n({fixed}/{total})",
                ha="center", va="bottom", fontsize=11, fontweight="bold")

    ax.set_ylabel("Fix Rate (%)")
    ax.set_title("Counterexample-Guided vs Blind Fix Rate")
    ax.set_ylim(0, 115)
    ax.axhline(y=50, color="grey", linestyle="--", alpha=0.5, linewidth=1)
    plt.tight_layout()
    path = os.path.join(out_dir, "04_counterexample_effectiveness.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 5: Cluster size distribution
# ─────────────────────────────────────────────────────────────

def chart_cluster_distribution(tasks, out_dir):
    majority_sizes  = []
    minority_sizes  = []

    for t in tasks:
        if t.get("status") != "done":
            continue
        for r in t.get("final_results", []):
            if r.get("cluster_id", 0) == 0:
                majority_sizes.append(r.get("size", 1))
            else:
                minority_sizes.append(r.get("size", 1))

    if not majority_sizes and not minority_sizes:
        return

    fig, axes = plt.subplots(1, 2, figsize=(12, 5))

    # Majority cluster sizes
    if majority_sizes:
        axes[0].hist(majority_sizes, bins=range(1, max(majority_sizes) + 2),
                     color=COLORS["majority"], edgecolor="white", align="left")
        axes[0].set_xlabel("Cluster Size (number of programs)")
        axes[0].set_ylabel("Frequency")
        axes[0].set_title(f"Majority Cluster Size Distribution\n(n={len(majority_sizes)})")
        axes[0].xaxis.set_major_locator(plt.MaxNLocator(integer=True))

    # Minority cluster sizes
    if minority_sizes:
        axes[1].hist(minority_sizes, bins=range(1, max(minority_sizes) + 2),
                     color=COLORS["non_equivalent"], edgecolor="white", align="left")
        axes[1].set_xlabel("Cluster Size (number of programs)")
        axes[1].set_ylabel("Frequency")
        axes[1].set_title(f"Minority Cluster Size Distribution\n(n={len(minority_sizes)})")
        axes[1].xaxis.set_major_locator(plt.MaxNLocator(integer=True))

    plt.suptitle("Cluster Size Distributions", fontsize=14, fontweight="bold")
    plt.tight_layout()
    path = os.path.join(out_dir, "05_cluster_size_distribution.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 6: Task duration
# ─────────────────────────────────────────────────────────────

def chart_task_duration(tasks, out_dir):
    done = [t for t in tasks if t.get("status") == "done"]
    if not done:
        return

    task_ids  = [t["task_id"].replace("Java/", "") for t in done]
    durations = [t.get("duration_seconds", 0) for t in done]

    fig, ax = plt.subplots(figsize=(max(12, len(task_ids) * 0.5), 5))
    colors = [COLORS["fixed"] if d < 60 else COLORS["non_equivalent"] for d in durations]
    ax.bar(task_ids, durations, color=colors, edgecolor="white", linewidth=0.3)

    ax.set_xlabel("Task ID")
    ax.set_ylabel("Duration (seconds)")
    ax.set_title("Pipeline Duration per Task")
    ax.set_xticks(range(len(task_ids)), labels=task_ids, rotation=45, ha="right")

    avg = sum(durations) / len(durations)
    ax.axhline(y=avg, color="grey", linestyle="--", alpha=0.7, linewidth=1.5,
               label=f"Average: {avg:.1f}s")
    ax.legend()

    plt.tight_layout()
    path = os.path.join(out_dir, "06_task_duration.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 7: Final ARDiff status breakdown per task
# ─────────────────────────────────────────────────────────────

def chart_final_status_per_task(tasks, out_dir):
    done = [t for t in tasks if t.get("status") == "done"]
    if not done:
        return

    task_ids   = [t["task_id"].replace("Java/", "") for t in done]
    equiv      = []
    non_equiv  = []
    unclear    = []

    for t in done:
        e, n, u = 0, 0, 0
        for r in t.get("final_results", []):
            s = r.get("final_ardiff_status", "UNKNOWN")
            if s == "EQUIVALENT":
                e += 1
            elif s == "NON-EQUIVALENT":
                n += 1
            else:
                u += 1
        equiv.append(e)
        non_equiv.append(n)
        unclear.append(u)

    x = np.arange(len(task_ids))
    w = 0.6

    fig, ax = plt.subplots(figsize=(max(12, len(task_ids) * 0.5), 5))
    ax.bar(x, equiv,     w, label="EQUIVALENT",     color=COLORS["equivalent"])
    ax.bar(x, non_equiv, w, bottom=equiv,
           label="NON-EQUIVALENT", color=COLORS["non_equivalent"])
    ax.bar(x, unclear,   w,
           bottom=[e + n for e, n in zip(equiv, non_equiv)],
           label="UNCLEAR",        color=COLORS["unclear"])

    ax.set_xlabel("Task ID")
    ax.set_ylabel("Number of Clusters")
    ax.set_title("Final Cluster ARDiff Status per Task\n(after feedback loop)")
    ax.set_xticks(x)
    ax.set_xticklabels(task_ids, rotation=45, ha="right")
    ax.legend()
    plt.tight_layout()
    path = os.path.join(out_dir, "07_final_status_per_task.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {path}")


# ─────────────────────────────────────────────────────────────
#  CHART 8: Summary dashboard
# ─────────────────────────────────────────────────────────────

def chart_summary_dashboard(data, out_dir):
    summary = data.get("summary", {})
    tasks   = [t for t in data.get("tasks", []) if t.get("status") == "done"]

    fig = plt.figure(figsize=(16, 10))
    fig.suptitle(
        f"Pipeline Summary Dashboard\n"
        f"Model: {summary.get('model','?')}  |  "
        f"Tasks: {summary.get('tasks_completed','?')}/{summary.get('total_tasks','?')}  |  "
        f"Max iterations: {summary.get('max_iterations','?')}",
        fontsize=13, fontweight="bold"
    )

    gs = gridspec.GridSpec(2, 3, figure=fig, hspace=0.45, wspace=0.35)

    # ── Panel 1: ARDiff verdicts pie ───────────────────────────
    ax1 = fig.add_subplot(gs[0, 0])
    eq  = summary.get("ardiff_equivalent",    0)
    neq = summary.get("ardiff_nonequivalent", 0)
    unc = summary.get("ardiff_unclear",       0)
    total_pairs = eq + neq + unc
    if total_pairs > 0:
        ax1.pie([eq, neq, unc],
                labels=["Equiv", "Non-Equiv", "Unclear"],
                colors=[COLORS["equivalent"], COLORS["non_equivalent"], COLORS["unclear"]],
                autopct="%1.0f%%", startangle=140,
                textprops={"fontsize": 9})
        ax1.set_title(f"ARDiff Verdicts\n({total_pairs} pairs)")

    # ── Panel 2: Cluster outcomes pie ─────────────────────────
    ax2 = fig.add_subplot(gs[0, 1])
    tc = summary.get("total_clusters", 0)
    cp = summary.get("clusters_passed", 0)
    cf = summary.get("clusters_fixed_by_feedback", 0)
    majority_pass = cp - cf
    if tc > 0:
        unresolved = tc - cp
        ax2.pie(
            [majority_pass, cf, unresolved],
            labels=["Equiv from start", "Fixed by loop", "Unresolved"],
            colors=[COLORS["equivalent"], COLORS["fixed"], COLORS["unresolved"]],
            autopct="%1.0f%%", startangle=140,
            textprops={"fontsize": 9}
        )
        ax2.set_title(f"Cluster Outcomes\n({tc} total)")

    # ── Panel 3: Fix by iteration ──────────────────────────────
    ax3 = fig.add_subplot(gs[0, 2])
    iter_counts = {}
    for t in tasks:
        for r in t.get("final_results", []):
            if r.get("passed") and r.get("iterations", 0) > 0:
                it = r["iterations"]
                iter_counts[it] = iter_counts.get(it, 0) + 1
    if iter_counts:
        iters  = sorted(iter_counts.keys())
        counts = [iter_counts[i] for i in iters]
        ax3.bar([str(i) for i in iters], counts,
                color=COLORS["fixed"], edgecolor="white")
        ax3.set_xlabel("Iteration")
        ax3.set_ylabel("Clusters Fixed")
        ax3.set_title("Fixed at Iteration #")

    # ── Panel 4: CE effectiveness ──────────────────────────────
    ax4 = fig.add_subplot(gs[1, 0])
    ce_f, ce_t, no_f, no_t = 0, 0, 0, 0
    for t in tasks:
        for r in t.get("final_results", []):
            if r.get("cluster_id", 0) == 0:
                continue
            if r.get("counterexample_used"):
                ce_t += 1
                if r.get("passed"): ce_f += 1
            else:
                no_t += 1
                if r.get("passed"): no_f += 1
    if ce_t > 0 or no_t > 0:
        ce_rate  = 100 * ce_f / ce_t  if ce_t  > 0 else 0
        no_rate  = 100 * no_f / no_t  if no_t  > 0 else 0
        ax4.bar(["With CE", "Without CE"],
                [ce_rate, no_rate],
                color=[COLORS["ce_guided"], COLORS["no_ce"]],
                edgecolor="white", width=0.5)
        ax4.set_ylabel("Fix Rate (%)")
        ax4.set_title("Counterexample Effect")
        ax4.set_ylim(0, 115)
        for i, (rate, fixed, tot) in enumerate([(ce_rate, ce_f, ce_t),
                                                  (no_rate, no_f, no_t)]):
            ax4.text(i, rate + 2, f"{rate:.0f}%\n({fixed}/{tot})",
                     ha="center", fontsize=9)

    # ── Panel 5: Pass rate per task (horizontal bar) ───────────
    ax5 = fig.add_subplot(gs[1, 1:])
    if tasks:
        t_ids  = [t["task_id"].replace("Java/", "") for t in tasks]
        rates  = [100 * t.get("clusters_passed", 0) / max(t.get("n_clusters", 1), 1)
                  for t in tasks]
        colors_bar = [COLORS["equivalent"] if r == 100 else
                      (COLORS["fixed"] if r > 0 else COLORS["unresolved"])
                      for r in rates]

        y = np.arange(len(t_ids))
        ax5.barh(y, rates, color=colors_bar, edgecolor="white", linewidth=0.3)
        ax5.set_yticks(y)
        ax5.set_yticklabels(t_ids, fontsize=8)
        ax5.set_xlabel("Pass Rate (%)")
        ax5.set_title("Pass Rate per Task")
        ax5.set_xlim(0, 115)
        ax5.axvline(x=100, color="green", linestyle="--", alpha=0.4, linewidth=1)

        legend_patches = [
            mpatches.Patch(color=COLORS["equivalent"], label="100% pass"),
            mpatches.Patch(color=COLORS["fixed"],      label="Partial pass"),
            mpatches.Patch(color=COLORS["unresolved"], label="0% pass"),
        ]
        ax5.legend(handles=legend_patches, fontsize=8, loc="lower right")

    plt.savefig(os.path.join(out_dir, "08_summary_dashboard.png"),
                dpi=150, bbox_inches="tight")
    plt.close()
    print(f"  ✅ {os.path.join(out_dir, '08_summary_dashboard.png')}")


# ─────────────────────────────────────────────────────────────
#  MAIN
# ─────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Generate thesis charts from pipeline results")
    parser.add_argument("--file", type=str, default=None,
                        help="Specific results JSON file to load")
    parser.add_argument("--all",  action="store_true",
                        help="Combine all pipeline result files")
    args = parser.parse_args()

    if args.file:
        data = load_file(args.file)
    elif args.all:
        data = load_all()
    else:
        data = load_latest()

    tasks   = data.get("tasks", [])
    summary = data.get("summary", {})

    os.makedirs(CHARTS_DIR, exist_ok=True)
    print(f"\n📊 Generating charts → {CHARTS_DIR}\n")

    chart_equivalence_per_task(tasks,         CHARTS_DIR)
    chart_ardiff_verdicts(summary,            CHARTS_DIR)
    chart_fix_by_iteration(tasks,             CHARTS_DIR)
    chart_counterexample_effectiveness(tasks, CHARTS_DIR)
    chart_cluster_distribution(tasks,         CHARTS_DIR)
    chart_task_duration(tasks,                CHARTS_DIR)
    chart_final_status_per_task(tasks,        CHARTS_DIR)
    chart_summary_dashboard(data,             CHARTS_DIR)

    print(f"\n✅  All charts saved to: {CHARTS_DIR}")
    print(f"    Open results/charts/ to view all PNG files.")


if __name__ == "__main__":
    main()

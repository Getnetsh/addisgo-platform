"""
dashboard.py  —  Master Thesis: LLM Equivalence Checking Pipeline
Advanced Interactive Results Dashboard

Run: python dashboard.py                         (auto-picks latest results)
     python dashboard.py path/to/results.json
     python dashboard.py --out report.html
"""

import os, sys, json, glob, argparse, webbrowser
from datetime import datetime

# Force UTF-8 stdout/stderr — this script prints emoji status markers, which
# crash with UnicodeEncodeError on Windows' default cp1252 console codepage.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR    = os.path.dirname(os.path.abspath(__file__))
RESULTS_DIR = os.path.join(BASE_DIR, "results")


def find_latest(results_dir):
    files = sorted(glob.glob(os.path.join(results_dir, "pipeline_results_*.json")))
    if not files:
        raise FileNotFoundError(f"No pipeline_results_*.json found in {results_dir}")
    return files[-1]


def pct(a, b):
    return round(a / b * 100) if b else 0


def compute(data):
    s     = data.get("summary", {})
    tasks = data.get("tasks", [])

    hist = [0, 0, 0, 0]
    ce_count = 0
    own_fixes = 0        # repaired programs that are not a copy of the reference
    repair_timeouts = 0  # minority clusters still not equivalent after all attempts
    # EQUIVALENT pairs decided only because both programs are the same text.
    identical = sum(1 for t in tasks for p in t.get("cluster_pairs", [])
                    if p.get("equivalent") is True
                    and "syntactically identical" in (p.get("raw_output") or ""))
    for t in tasks:
        for r in t.get("final_results", []):
            if r.get("passed"):
                hist[min(r.get("iterations", 0), 3)] += 1
            if r.get("counterexample_used") and r.get("passed"):
                ce_count += 1
            if r.get("iterations", 0) > 0:
                if r.get("passed") and not r.get("copied_reference"):
                    own_fixes += 1
                if r.get("repair_outcome") == "TIMEOUT":
                    repair_timeouts += 1

    run, cumul = 0, []
    for v in hist:
        run += v
        cumul.append(run)

    done        = [t for t in tasks if t.get("status") == "done"]
    hbar_labels = [t["task_id"] for t in done]
    hbar_data   = [pct(t.get("clusters_passed", 0), t.get("n_clusters", 1) or 1) for t in done]

    total_pairs    = s.get("total_ardiff_pairs", 1) or 1
    total_clusters = s.get("total_clusters", 1) or 1
    total_tasks    = s.get("total_tasks", 1) or 1

    durations     = [t.get("duration_seconds") or 0 for t in done]
    total_runtime = round(sum(durations), 1)
    avg_duration  = round(sum(durations) / len(durations), 1) if durations else 0
    total_programs = s.get("tasks_completed", 0) * (s.get("n_programs", 0) or 0)
    cluster_counts = [t.get("n_clusters", 0) or len(t.get("final_results", [])) for t in done]
    avg_clusters   = round(sum(cluster_counts) / len(cluster_counts), 1) if cluster_counts else 0

    before = max(0, s.get("clusters_passed", 0) - s.get("clusters_fixed_by_feedback", 0))
    cp     = s.get("clusters_passed", 0)
    tc     = s.get("total_clusters", 1) or 1
    rel_improvement = round((cp - before) / before * 100) if before > 0 else 100

    # ── Percentage at each repair iteration ──────────────────────
    # cumul[0] = clusters passing from majority (iter 0)
    # cumul[1] = after iter 1, cumul[2] = after iter 2, cumul[3] = after iter 3
    pct_before = pct(before, tc)
    pct_after  = pct(cp, tc)
    pct_gain   = pct_after - pct_before
    # cumulative resolved after each iteration
    # hist[0]=majority, hist[1]=fixed at iter1, hist[2]=iter2, hist[3]=iter3
    pct_iter1  = pct(before + hist[1], tc)
    pct_iter2  = pct(before + hist[1] + hist[2], tc)

    rows = []
    for t in tasks:
        nc  = t.get("n_clusters", 0) or len(t.get("final_results", []))
        cp_ = t.get("clusters_passed", 0)
        cf  = t.get("clusters_fixed", 0)
        dur = t.get("duration_seconds") or 0
        pp  = pct(cp_, nc) if nc else 0
        st  = t.get("status", "unknown")
        badge = "error" if st == "error" else ("fixed" if cf > 0 else "pass")
        pairs = len(t.get("cluster_pairs", []))
        cluster_detail = []
        for r in t.get("final_results", []):
            cluster_detail.append({
                "id":      r.get("cluster_id", 0),
                "size":    r.get("size", 1),
                "passed":  r.get("passed", False),
                "iters":   r.get("iterations", 0),
                "ce_used": r.get("counterexample_used", False),
                "status":  r.get("final_ardiff_status", ""),
            })
        rows.append({
            "task_id":         t.get("task_id", "?"),
            "n_clusters":      nc,
            "clusters_passed": cp_,
            "clusters_fixed":  cf,
            "pairs":           pairs,
            "pass_pct":        pp,
            "duration":        round(dur, 1),
            "badge":           badge,
            "cluster_detail":  cluster_detail,
        })

    return dict(
        s=s, rows=rows, hist=hist, cumul=cumul,
        hbar_labels=hbar_labels, hbar_data=hbar_data,
        ce_count=ce_count, before=before, identical=identical,
        own_fixes=own_fixes, repair_timeouts=repair_timeouts,
        rel_improvement=rel_improvement,
        pct_before=pct_before, pct_after=pct_after,
        pct_gain=pct_gain, pct_iter1=pct_iter1, pct_iter2=pct_iter2,
        total_runtime=total_runtime,
        avg_duration=avg_duration,
        total_programs=total_programs,
        avg_clusters=avg_clusters,
        pct_tasks    = pct(s.get("tasks_completed", 0), total_tasks),
        pct_clusters = pct(s.get("clusters_passed", 0), total_clusters),
        pct_fixed    = pct(s.get("clusters_fixed_by_feedback", 0), total_clusters),
        pct_equiv    = pct(s.get("ardiff_equivalent", 0), total_pairs),
        pct_noneq    = pct(s.get("ardiff_nonequivalent", 0), total_pairs),
        pct_unclear  = pct(s.get("ardiff_unclear", 0), total_pairs),
    )


def generate(data):
    c  = compute(data)
    s  = c["s"]
    eq = s.get("ardiff_equivalent", 0)
    ne = s.get("ardiff_nonequivalent", 0)
    un = s.get("ardiff_unclear", 0)
    cp = s.get("clusters_passed", 0)

    rows_json  = json.dumps(c["rows"])
    hl_json    = json.dumps(c["hbar_labels"])
    hd_json    = json.dumps(c["hbar_data"])
    cumul_json = json.dumps(c["cumul"])
    hist_json  = json.dumps(c["hist"])
    ts         = datetime.now().strftime("%Y-%m-%d %H:%M")

    rt = c["total_runtime"]
    if rt >= 3600:
        runtime_str = f"{rt/3600:.1f}h"
    elif rt >= 60:
        runtime_str = f"{rt/60:.1f}m"
    else:
        runtime_str = f"{rt}s"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Thesis Results — LLM Equivalence Checking</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="chart.js"></script>
<style>
:root{{
  --bg:#0f1117;--surface:#181c27;--surface2:#1e2235;--surface3:#252a3d;
  --border:#2a2f45;--border2:#363d58;
  --text1:#e8eaf0;--text2:#8b91a8;--text3:#545972;
  --green:#00c896;--green-dim:#0a3d2e;--green-text:#00c896;
  --purple:#7c6af7;--purple-dim:#1e1a4a;--purple-text:#a89df9;
  --blue:#3b9eff;--blue-dim:#0d2a4a;--blue-text:#7bbfff;
  --red:#ff5757;--red-dim:#3d0f0f;--red-text:#ff8080;
  --amber:#f5a623;--amber-dim:#3d2800;--amber-text:#f5c97a;
  --gray:#545972;
  --radius:12px;--radius-lg:16px;--radius-sm:8px;
  --shadow:0 4px 24px rgba(0,0,0,0.4);
  --glow-purple:0 0 20px rgba(124,106,247,0.15);
}}
*{{box-sizing:border-box;margin:0;padding:0}}
html{{scroll-behavior:smooth}}
body{{font-family:'Inter',sans-serif;background:var(--bg);color:var(--text1);min-height:100vh;overflow-x:hidden}}
code,.mono{{font-family:'JetBrains Mono',monospace}}

@media print{{
  #sidebar,.filter-bar,.btn-row{{display:none!important}}
  #main{{margin-left:0!important;padding:16px!important}}
  .kpi,.chart-card,#pipeline-viz,.tbl-wrap{{break-inside:avoid}}
  body{{background:#fff!important;color:#000!important}}
}}

/* ── Sidebar ── */
#sidebar{{
  position:fixed;left:0;top:0;bottom:0;width:220px;
  background:var(--surface);border-right:1px solid var(--border);
  padding:0 0 28px;display:flex;flex-direction:column;z-index:100;
}}
.nav-accent{{height:3px;background:linear-gradient(90deg,var(--purple),var(--green));flex-shrink:0}}
.nav-brand{{padding:20px 20px 20px;border-bottom:1px solid var(--border);margin-bottom:16px}}
.nav-brand h2{{font-size:13px;font-weight:600;color:var(--text1);line-height:1.4}}
.nav-brand p{{font-size:11px;color:var(--text3);margin-top:3px}}
.nav-item{{
  display:flex;align-items:center;gap:10px;padding:9px 20px;
  font-size:13px;color:var(--text2);cursor:pointer;
  border-left:2px solid transparent;transition:all .15s;text-decoration:none;
}}
.nav-item:hover{{color:var(--text1);background:var(--surface2);border-left-color:var(--border2)}}
.nav-item.active{{color:var(--purple-text);background:var(--purple-dim);border-left-color:var(--purple)}}
.nav-icon{{width:16px;height:16px;opacity:.7;flex-shrink:0}}
.nav-bottom{{margin-top:auto;padding:16px 20px;border-top:1px solid var(--border)}}
.nav-meta{{font-size:11px;color:var(--text3);line-height:1.8}}
.nav-meta strong{{color:var(--text2)}}

/* ── Main ── */
#main{{margin-left:220px;padding:32px 36px 60px;max-width:1200px}}

/* ── Header ── */
.page-header{{margin-bottom:36px}}
.page-header h1{{
  font-size:28px;font-weight:800;letter-spacing:-.5px;margin-bottom:8px;
  background:linear-gradient(135deg,#e8eaf0 30%,var(--purple-text) 100%);
  -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
}}
.page-header p{{font-size:14px;color:var(--text2);line-height:1.6}}
.tags{{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}}
.tag{{font-size:11px;font-weight:500;padding:3px 10px;border-radius:20px;
       background:var(--surface2);border:1px solid var(--border);color:var(--text2);
       font-family:'JetBrains Mono',monospace}}
.tag.hi{{background:var(--purple-dim);border-color:var(--purple);color:var(--purple-text)}}

/* ── Button row ── */
.btn-row{{display:flex;gap:8px;margin-bottom:28px;flex-wrap:wrap}}
.btn{{
  display:flex;align-items:center;gap:6px;padding:7px 14px;border-radius:var(--radius-sm);
  font-size:12px;font-weight:500;cursor:pointer;transition:all .15s;border:1px solid var(--border);
  background:var(--surface);color:var(--text2);font-family:'Inter',sans-serif;
}}
.btn:hover{{background:var(--surface2);color:var(--text1);border-color:var(--border2)}}
.btn.primary{{background:var(--purple-dim);border-color:var(--purple);color:var(--purple-text)}}
.btn.primary:hover{{background:var(--purple);color:#fff}}

/* ── Section ── */
.section{{margin-bottom:40px}}
.section-header{{
  display:flex;align-items:center;gap:10px;margin-bottom:16px;
  padding-bottom:12px;border-bottom:1px solid var(--border);position:relative;
}}
.section-header::after{{
  content:'';position:absolute;bottom:-1px;left:0;width:60px;height:1px;
  background:linear-gradient(90deg,var(--purple),transparent);
}}
.section-header h2{{font-size:15px;font-weight:600}}
.section-num{{
  width:26px;height:26px;border-radius:50%;
  background:linear-gradient(135deg,var(--purple-dim),#16133a);
  border:1px solid var(--purple);color:var(--purple-text);
  font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;
  box-shadow:0 0 0 0 rgba(124,106,247,0.4);transition:box-shadow .3s;
}}
.section-header:hover .section-num{{box-shadow:0 0 0 4px rgba(124,106,247,0.15)}}

/* ── KPI grid ── */
.kpi-grid{{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}}
.kpi-grid-wide{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:12px}}
.kpi{{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);
  padding:22px 20px 18px;position:relative;overflow:hidden;
  transition:border-color .25s,box-shadow .25s,transform .2s;cursor:default;
}}
.kpi:hover{{border-color:var(--border2);box-shadow:0 8px 32px rgba(0,0,0,0.5);transform:translateY(-2px)}}
.kpi::before{{content:'';position:absolute;top:0;left:0;right:0;height:3px;
  background:linear-gradient(90deg,transparent 10%,var(--accent,#7c6af7) 50%,transparent 90%)}}
.kpi::after{{
  content:'';position:absolute;bottom:-20px;right:-20px;width:80px;height:80px;border-radius:50%;
  background:radial-gradient(circle,rgba(124,106,247,0.08) 0%,transparent 70%);pointer-events:none;
}}
.kpi.green{{--accent:#00c896}}.kpi.green::after{{background:radial-gradient(circle,rgba(0,200,150,0.08) 0%,transparent 70%)}}
.kpi.purple{{--accent:#7c6af7}}
.kpi.red{{--accent:#ff5757}}.kpi.red::after{{background:radial-gradient(circle,rgba(255,87,87,0.08) 0%,transparent 70%)}}
.kpi.amber{{--accent:#f5a623}}.kpi.amber::after{{background:radial-gradient(circle,rgba(245,166,35,0.08) 0%,transparent 70%)}}
.kpi-label{{font-size:11px;font-weight:500;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px}}
.kpi-value{{font-size:38px;font-weight:800;line-height:1;letter-spacing:-1.5px;margin-bottom:6px;font-variant-numeric:tabular-nums}}
.kpi-value.green{{color:var(--green)}}.kpi-value.purple{{color:var(--purple-text)}}
.kpi-value.red{{color:var(--red-text)}}.kpi-value.amber{{color:var(--amber-text)}}
.kpi-sub{{font-size:12px;color:var(--text2)}}
.kpi-bar{{height:4px;border-radius:2px;background:var(--surface3);margin-top:14px;overflow:hidden}}
.kpi-bar-fill{{height:100%;border-radius:2px;transition:width 1.4s cubic-bezier(.4,0,.2,1);width:0}}

/* ── Stat cards ── */
.stat-card{{
  background:linear-gradient(135deg,var(--surface2),var(--surface));
  border:1px solid var(--border);border-radius:var(--radius);padding:16px;text-align:center;
  transition:border-color .2s,transform .2s;
}}
.stat-card:hover{{border-color:var(--border2);transform:translateY(-1px)}}
.stat-label{{font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px}}
.stat-value{{font-size:20px;font-weight:600;color:var(--text1)}}
.stat-sub{{font-size:11px;color:var(--text3);margin-top:3px}}

/* ── Chart cards ── */
.chart-grid-2{{display:grid;grid-template-columns:1fr 1fr;gap:14px}}
.chart-card{{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);
  padding:20px;position:relative;overflow:hidden;transition:border-color .2s;
}}
.chart-card:hover{{border-color:var(--border2)}}
.chart-card::before{{
  content:'';position:absolute;top:0;left:0;right:0;height:1px;
  background:linear-gradient(90deg,transparent,rgba(124,106,247,0.3),transparent);
}}
.chart-card h3{{font-size:14px;font-weight:600;margin-bottom:3px;letter-spacing:-.2px}}
.chart-card p{{font-size:12px;color:var(--text2);margin-bottom:16px}}
.chart-wrap{{position:relative;width:100%}}

/* ── Insight ── */
.insight{{
  background:linear-gradient(135deg,var(--purple-dim),rgba(30,26,74,0.5));
  border:1px solid rgba(124,106,247,0.4);border-left:3px solid var(--purple);
  border-radius:var(--radius);padding:16px 18px;margin-top:14px;
  font-size:13px;color:var(--purple-text);display:flex;gap:12px;
  align-items:flex-start;line-height:1.7;box-shadow:0 4px 16px rgba(124,106,247,0.1);
}}

/* ── Pipeline ── */
#pipeline-viz{{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);padding:24px}}
.pipeline-stages{{display:flex;align-items:stretch;gap:0;overflow-x:auto;padding-bottom:4px}}
.stage{{
  flex:1;min-width:130px;text-align:center;padding:18px 10px;
  background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);
  cursor:pointer;transition:all .25s;position:relative;overflow:hidden;
}}
.stage::before{{
  content:'';position:absolute;inset:0;
  background:linear-gradient(135deg,rgba(124,106,247,0.06),transparent);
  opacity:0;transition:opacity .25s;
}}
.stage:hover::before,.stage.active::before{{opacity:1}}
.stage:hover,.stage.active{{
  border-color:var(--purple);
  box-shadow:0 0 0 1px rgba(124,106,247,0.2),0 8px 24px rgba(124,106,247,0.15);
  transform:translateY(-2px);
}}
.stage-num{{
  width:28px;height:28px;border-radius:50%;background:var(--purple-dim);border:1px solid var(--purple);
  color:var(--purple-text);font-size:12px;font-weight:700;
  display:flex;align-items:center;justify-content:center;margin:0 auto 8px;
}}
.stage-name{{font-size:12px;font-weight:600;margin-bottom:4px}}
.stage-desc{{font-size:11px;color:var(--text3);line-height:1.4}}
.stage-arrow{{width:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:var(--text3);font-size:18px}}
.stage-detail{{margin-top:16px;padding:16px;background:var(--surface2);border-radius:var(--radius);border:1px solid var(--border);display:none}}
.stage-detail.show{{display:block;animation:fadeIn .2s ease}}
.stage-detail h4{{font-size:13px;font-weight:600;margin-bottom:8px;color:var(--purple-text)}}
.stage-detail p{{font-size:13px;color:var(--text2);line-height:1.7}}
@keyframes fadeIn{{from{{opacity:0;transform:translateY(4px)}}to{{opacity:1;transform:none}}}}

/* ── Table ── */
.tbl-wrap{{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);overflow:hidden}}
table{{width:100%;border-collapse:collapse;font-size:13px}}
thead th{{
  background:var(--surface2);padding:11px 14px;text-align:left;
  font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;
  color:var(--text3);border-bottom:1px solid var(--border);
  cursor:pointer;user-select:none;white-space:nowrap;transition:color .15s;
}}
thead th:hover{{color:var(--text1)}}
thead th.sorted{{color:var(--purple-text)}}
thead th .sort-icon{{margin-left:4px;opacity:.5;font-size:10px}}
thead th.sorted .sort-icon{{opacity:1}}
tbody td{{padding:11px 14px;border-bottom:1px solid var(--border);color:var(--text1)}}
tbody tr:last-child td{{border-bottom:none}}
tbody tr{{cursor:pointer;transition:background .15s;border-left:2px solid transparent}}
tbody tr:hover{{background:var(--surface2);border-left-color:var(--purple)}}
.tid{{font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:500;color:var(--blue-text)}}
.muted{{color:var(--text3)}}
.badge{{display:inline-block;padding:3px 10px;border-radius:6px;font-size:11px;font-weight:600;letter-spacing:.02em}}
.badge.pass{{background:var(--green-dim);color:var(--green-text);border:1px solid rgba(0,200,150,.3)}}
.badge.fixed{{background:var(--purple-dim);color:var(--purple-text);border:1px solid rgba(124,106,247,.3)}}
.badge.error{{background:var(--red-dim);color:var(--red-text);border:1px solid rgba(255,87,87,.3)}}
.exp-row{{display:none}}
.exp-row.open{{display:table-row}}
.exp-cell{{
  padding:16px 14px;
  background:linear-gradient(135deg,var(--surface2),var(--surface));
  border-bottom:1px solid var(--border);border-left:3px solid var(--purple);
}}
.cluster-grid{{display:flex;flex-wrap:wrap;gap:8px}}
.cluster-chip{{padding:8px 12px;border-radius:var(--radius-sm);font-size:12px;background:var(--surface3);border:1px solid var(--border);line-height:1.5}}
.cluster-chip.pass{{border-color:rgba(0,200,150,.4);background:var(--green-dim)}}
.cluster-chip.fixed{{border-color:rgba(124,106,247,.4);background:var(--purple-dim)}}
.cluster-chip.fail{{border-color:rgba(255,87,87,.4);background:var(--red-dim)}}

/* ── Filter bar ── */
.filter-bar{{display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center}}
.filter-btn{{
  background:var(--surface);border:1px solid var(--border);color:var(--text2);
  padding:5px 12px;border-radius:20px;font-size:12px;cursor:pointer;
  transition:all .15s;font-family:'Inter',sans-serif;
}}
.filter-btn:hover,.filter-btn.active{{background:var(--purple-dim);border-color:var(--purple);color:var(--purple-text)}}
#search{{
  margin-left:auto;background:var(--surface);border:1px solid var(--border);
  border-radius:var(--radius-sm);padding:6px 12px;font-size:13px;color:var(--text1);
  outline:none;min-width:160px;font-family:'Inter',sans-serif;transition:border-color .15s;
}}
#search:focus{{border-color:var(--purple)}}
#search::placeholder{{color:var(--text3)}}

/* ── Pagination ── */
.pagination-bar{{
  display:flex;align-items:center;gap:12px;margin-bottom:10px;
}}
.page-btn{{
  background:var(--surface);border:1px solid var(--border);color:var(--text2);
  padding:5px 14px;border-radius:20px;font-size:12px;font-weight:500;
  cursor:pointer;transition:all .15s;font-family:'Inter',sans-serif;
}}
.page-btn:hover:not(:disabled){{background:var(--purple-dim);border-color:var(--purple);color:var(--purple-text)}}
.page-btn:disabled{{opacity:.35;cursor:not-allowed}}
.page-info{{font-size:12px;color:var(--text3);font-family:'JetBrains Mono',monospace}}

/* ── Progress ── */
.prog-list{{display:flex;flex-direction:column;gap:10px}}
.prog-row{{display:flex;align-items:center;gap:12px}}
.prog-label{{min-width:220px;font-size:13px;color:var(--text2)}}
.prog-bg{{flex:1;height:6px;border-radius:3px;background:var(--surface3);overflow:hidden}}
.prog-fill{{height:100%;border-radius:3px;transition:width 1.4s cubic-bezier(.4,0,.2,1);width:0}}
.prog-pct{{min-width:40px;text-align:right;font-size:13px;font-weight:600;font-family:'JetBrains Mono',monospace}}

/* ── Task card grid ── */
.task-grid{{
  display:grid;
  grid-template-columns:repeat(auto-fill,minmax(140px,1fr));
  gap:10px;
  margin-bottom:14px;
}}
.task-card{{
  background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);
  padding:16px 10px 12px;text-align:center;cursor:pointer;
  transition:all .2s;position:relative;overflow:hidden;
}}
.task-card:hover{{
  border-color:var(--border2);transform:translateY(-3px);
  box-shadow:0 10px 28px rgba(0,0,0,0.45);
}}
.task-card.selected{{
  border-color:var(--purple);
  box-shadow:0 0 0 1px var(--purple),0 10px 28px rgba(124,106,247,0.25);
}}
.task-card.tc-green{{border-color:rgba(0,200,150,.25)}}
.task-card.tc-purple{{border-color:rgba(124,106,247,.25)}}
.task-card.tc-red{{border-color:rgba(255,87,87,.25)}}
.task-card.tc-amber{{border-color:rgba(245,166,35,.25)}}
.task-card::before{{
  content:'';position:absolute;top:0;left:0;right:0;height:2px;
  background:var(--card-accent,transparent);
}}
.task-card.tc-green{{--card-accent:var(--green)}}
.task-card.tc-purple{{--card-accent:var(--purple)}}
.task-card.tc-red{{--card-accent:var(--red)}}
.task-card.tc-amber{{--card-accent:var(--amber)}}

/* Ring */
.task-ring-wrap{{position:relative;width:64px;height:64px;margin:0 auto 10px}}
.task-ring-wrap svg{{transform:rotate(-90deg)}}
.ring-bg{{fill:none;stroke:var(--surface3);stroke-width:5}}
.ring-fill{{
  fill:none;stroke-width:5;stroke-linecap:round;
  stroke-dasharray:176;stroke-dashoffset:176;
  transition:stroke-dashoffset 1.3s cubic-bezier(.4,0,.2,1);
}}
.ring-label{{
  position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  font-size:13px;font-weight:700;line-height:1;
}}
.task-card-id{{
  font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:500;
  color:var(--blue-text);margin-bottom:6px;
}}
.task-card-dots{{
  display:flex;justify-content:center;gap:4px;flex-wrap:wrap;margin-bottom:5px;min-height:11px;
}}
.tc-dot{{width:8px;height:8px;border-radius:50%;flex-shrink:0}}
.task-card-dur{{font-size:10px;color:var(--text3)}}

/* ── Task detail panel ── */
.task-detail-panel{{
  background:linear-gradient(135deg,var(--surface2),var(--surface));
  border:1px solid var(--purple);border-left:3px solid var(--purple);
  border-radius:var(--radius);padding:20px;margin-top:4px;
  animation:fadeIn .2s ease;display:none;
}}
.task-detail-panel.show{{display:block}}
.tdp-head{{
  display:flex;align-items:center;justify-content:space-between;
  margin-bottom:16px;flex-wrap:wrap;gap:10px;
}}
.tdp-title{{font-size:15px;font-weight:700;color:var(--purple-text);font-family:'JetBrains Mono',monospace}}
.tdp-stats{{display:flex;gap:16px;font-size:12px;color:var(--text2);align-items:center;flex-wrap:wrap}}
.tdp-stat{{display:flex;flex-direction:column;align-items:center;gap:2px}}
.tdp-stat strong{{font-size:18px;font-weight:700;line-height:1}}
.tdp-stat span{{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--text3)}}
.tdp-close{{
  cursor:pointer;color:var(--text3);font-size:20px;line-height:1;
  padding:2px 8px;border-radius:4px;transition:all .15s;
}}
.tdp-close:hover{{color:var(--text1);background:var(--surface3)}}
.tdp-chips{{display:flex;flex-wrap:wrap;gap:8px}}
.tdp-chip{{
  padding:10px 14px;border-radius:var(--radius-sm);font-size:12px;
  background:var(--surface3);border:1px solid var(--border);line-height:1.6;
  min-width:130px;transition:border-color .15s;
}}
.tdp-chip.pass{{border-color:rgba(0,200,150,.4);background:var(--green-dim)}}
.tdp-chip.fixed{{border-color:rgba(124,106,247,.4);background:var(--purple-dim)}}
.tdp-chip.fail{{border-color:rgba(255,87,87,.4);background:var(--red-dim)}}
.tdp-chip-title{{font-weight:600;margin-bottom:2px}}
.tdp-chip-sub{{font-size:11px;opacity:.8}}

/* ── Legend row ── */
.legend-row{{
  display:flex;gap:16px;font-size:11px;color:var(--text3);
  margin-bottom:14px;flex-wrap:wrap;
}}
.legend-row span{{display:flex;align-items:center;gap:5px}}
.lg-dot{{width:8px;height:8px;border-radius:50%;flex-shrink:0}}

/* ── Reveal ── */
.reveal{{opacity:1;transform:none;transition:opacity .5s ease,transform .5s ease}}
.reveal.hidden{{opacity:0;transform:translateY(14px)}}
.reveal.visible{{opacity:1;transform:none}}

/* ── Footer ── */
footer{{
  margin-top:60px;padding:20px 0 8px;border-top:1px solid var(--border);
  font-size:12px;color:var(--text3);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;
}}

@media(max-width:900px){{
  #sidebar{{display:none}}#main{{margin-left:0;padding:20px}}
  .kpi-grid,.kpi-grid-wide{{grid-template-columns:1fr 1fr}}
  .chart-grid-2{{grid-template-columns:1fr}}
  .task-grid{{grid-template-columns:repeat(auto-fill,minmax(120px,1fr))}}
}}
</style>
</head>
<body>

<nav id="sidebar">
  <div class="nav-accent"></div>
  <div class="nav-brand">
    <h2>LLM Equivalence<br>Checking Pipeline</h2>
    <p>Master's Thesis · FH OÖ Hagenberg</p>
  </div>
  <a class="nav-item active" href="#overview" onclick="setNav(this)">
    <svg class="nav-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h8m-8 6h16"/></svg>Overview
  </a>
  <a class="nav-item" href="#pipeline" onclick="setNav(this)">
    <svg class="nav-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>Pipeline Stages
  </a>
  <a class="nav-item" href="#verdicts" onclick="setNav(this)">
    <svg class="nav-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>Verdict Analysis
  </a>
  <a class="nav-item" href="#repair" onclick="setNav(this)">
    <svg class="nav-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>Repair Loop
  </a>
  <a class="nav-item" href="#tasks" onclick="setNav(this)">
    <svg class="nav-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>Per-Task Results
  </a>
  <div class="nav-bottom">
    <div class="nav-meta">
      <div style="color:var(--purple-text);font-weight:500;margin-bottom:2px">{s.get("model","—")}</div>
      <div>Generated {ts}</div>
      <div style="margin-top:8px"><strong>Supervisor:</strong><br>FH Prof. Josef Pichler</div>
      <div style="margin-top:4px"><strong>Co-supervisor:</strong><br>Prof. G. Ianni (UNICAL)</div>
    </div>
  </div>
</nav>

<main id="main">

  <div class="page-header reveal">
    <h1>Equivalence Checking — Experimental Results</h1>
    <p>Evaluating the Programming Capability of Large Language Models<br>
       through Counterexample-Guided Equivalence Checking via ARDiff + JPF-symbc + Z3</p>
    <div class="tags">
      <span class="tag hi">{s.get("model","—")}</span>
      <span class="tag">{s.get("n_programs","?")} programs / task</span>
      <span class="tag">{s.get("max_iterations","?")} repair iterations max</span>
      <span class="tag">{s.get("total_tasks",0)} tasks evaluated</span>
    </div>
  </div>

  <div class="btn-row reveal">
    <button class="btn primary" onclick="window.print()">
      <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
      Print / Save PDF
    </button>
    <button class="btn" onclick="exportCSV()">
      <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
      Export CSV
    </button>
    <button class="btn" onclick="copyStats()">
      <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3"/></svg>
      Copy Summary Stats
    </button>
  </div>

  <!-- Section 1: KPIs -->
  <div class="section reveal" id="overview">
    <div class="section-header"><div class="section-num">1</div><h2>Key Performance Indicators</h2></div>
    <div class="kpi-grid">
      <div class="kpi green">
        <div class="kpi-label">Tasks completed</div>
        <div class="kpi-value green"><span class="counter" data-target="{s.get('tasks_completed',0)}">0</span><span style="font-size:18px;color:var(--text3)">/{s.get('total_tasks',0)}</span></div>
        <div class="kpi-sub">{c['pct_tasks']}% success &nbsp;·&nbsp; {s.get('tasks_failed',0)} failed</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:var(--green)" data-width="{c['pct_tasks']}%"></div></div>
      </div>
      <div class="kpi purple">
        <div class="kpi-label">Clusters passing</div>
        <div class="kpi-value purple"><span class="counter" data-target="{s.get('clusters_passed',0)}">0</span><span style="font-size:18px;color:var(--text3)">/{s.get('total_clusters',0)}</span></div>
        <div class="kpi-sub">{c['pct_clusters']}% overall pass rate</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:var(--purple)" data-width="{c['pct_clusters']}%"></div></div>
      </div>
      <div class="kpi purple">
        <div class="kpi-label">Fixed by repair loop</div>
        <div class="kpi-value purple"><span class="counter" data-target="{s.get('clusters_fixed_by_feedback',0)}">0</span></div>
        <div class="kpi-sub">{c['pct_fixed']}% of clusters &nbsp;·&nbsp; {c['ce_count']} CE-guided</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:#6366f1" data-width="{c['pct_fixed']}%"></div></div>
      </div>
      <div class="kpi green">
        <div class="kpi-label">Equivalent pairs (upfront)</div>
        <div class="kpi-value green"><span class="counter" data-target="{eq}">0</span><span style="font-size:18px;color:var(--text3)">/{s.get('total_ardiff_pairs',0)}</span></div>
        <div class="kpi-sub">{c['pct_equiv']}% upfront equivalence rate · {eq - c['identical']} proved symbolically, {c['identical']} identical code</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:var(--green)" data-width="{c['pct_equiv']}%"></div></div>
      </div>
      <div class="kpi red">
        <div class="kpi-label">Non-equivalent pairs</div>
        <div class="kpi-value red"><span class="counter" data-target="{ne}">0</span></div>
        <div class="kpi-sub">{c['pct_noneq']}% of all pairs — repair candidates</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:var(--red)" data-width="{c['pct_noneq']}%"></div></div>
      </div>
      <div class="kpi amber">
        <div class="kpi-label">Unclear / timeout</div>
        <div class="kpi-value amber"><span class="counter" data-target="{un}">0</span></div>
        <div class="kpi-sub">{c['pct_unclear']}% of all pairs — symbolic bound exceeded</div>
        <div class="kpi-bar"><div class="kpi-bar-fill" style="background:var(--amber)" data-width="{c['pct_unclear']}%"></div></div>
      </div>
    </div>
    <div class="kpi-grid-wide">
      <div class="stat-card">
        <div class="stat-label">Total programs generated</div>
        <div class="stat-value">{c['total_programs']}</div>
        <div class="stat-sub">{s.get('n_programs','?')} × {s.get('tasks_completed',0)} tasks</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Avg clusters per task</div>
        <div class="stat-value">{c['avg_clusters']}</div>
        <div class="stat-sub">across completed tasks</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Avg task duration</div>
        <div class="stat-value">{c['avg_duration']}s</div>
        <div class="stat-sub">generation + ARDiff + repair</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Total runtime</div>
        <div class="stat-value">{runtime_str}</div>
        <div class="stat-sub">end-to-end wall time</div>
      </div>
    </div>
  </div>

  <!-- Section 2: Pipeline -->
  <div class="section reveal" id="pipeline">
    <div class="section-header"><div class="section-num">2</div><h2>Pipeline Architecture — Click a Stage to Explore</h2></div>
    <div id="pipeline-viz">
      <div class="pipeline-stages">
        <div class="stage" onclick="showStage(0)"><div class="stage-num">1</div><div class="stage-name">Task Loading</div><div class="stage-desc">ARDiff-compatible benchmark filtering</div></div>
        <div class="stage-arrow">→</div>
        <div class="stage" onclick="showStage(1)"><div class="stage-num">2</div><div class="stage-name">LLM Generation</div><div class="stage-desc">{s.get('n_programs','?')} programs per task</div></div>
        <div class="stage-arrow">→</div>
        <div class="stage" onclick="showStage(2)"><div class="stage-num">3</div><div class="stage-name">Equiv. Clustering</div><div class="stage-desc">ARDiff symbolic pair checking</div></div>
        <div class="stage-arrow">→</div>
        <div class="stage" onclick="showStage(3)"><div class="stage-num">4</div><div class="stage-name">Repair Loop</div><div class="stage-desc">{s.get('max_iterations','?')}-iter CE-guided fixing</div></div>
        <div class="stage-arrow">→</div>
        <div class="stage" onclick="showStage(4)"><div class="stage-num">5</div><div class="stage-name">Final Results</div><div class="stage-desc">Programs + statistics saved</div></div>
      </div>
      <div class="stage-detail" id="stage-detail">
        <h4 id="detail-title"></h4><p id="detail-body"></p>
      </div>
    </div>
  </div>

  <!-- Section 3: Verdicts -->
  <div class="section reveal" id="verdicts">
    <div class="section-header"><div class="section-num">3</div><h2>ARDiff Verdict Analysis</h2></div>
    <div class="chart-grid-2">
      <div class="chart-card">
        <h3>Pair verdict distribution</h3>
        <p>All {s.get('total_ardiff_pairs',0)} ARDiff comparisons across {s.get('total_tasks',0)} tasks</p>
        <div class="chart-wrap" style="height:230px">
          <canvas id="cDonut"></canvas>
        </div>
      </div>
      <div class="chart-card">
        <h3>Correctness before vs after repair</h3>
        <p>Cluster pass count — the repair loop contribution</p>
        <div style="display:flex;gap:10px;margin-bottom:14px">
          <div style="flex:1;background:var(--red-dim);border:1px solid var(--red);border-radius:var(--radius-sm);padding:14px 12px;text-align:center">
            <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Before repair</div>
            <div style="font-size:30px;font-weight:800;color:var(--red-text);line-height:1">{c['before']}<span style="font-size:14px;font-weight:500;color:var(--text3)">/{s.get('total_clusters',0)}</span></div>
            <div style="font-size:16px;font-weight:700;color:var(--red-text);margin-top:4px">{c['pct_before']}%</div>
            <div style="font-size:10px;color:var(--text3);margin-top:2px">correctness rate</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:0 6px">
            <span style="font-size:20px;color:var(--text3)">→</span>
            <span style="font-size:10px;color:var(--purple-text);font-weight:600;white-space:nowrap">+{c['pct_gain']} pp</span>
          </div>
          <div style="flex:1;background:var(--green-dim);border:1px solid var(--green);border-radius:var(--radius-sm);padding:14px 12px;text-align:center">
            <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">After repair</div>
            <div style="font-size:30px;font-weight:800;color:var(--green);line-height:1">{cp}<span style="font-size:14px;font-weight:500;color:var(--text3)">/{s.get('total_clusters',0)}</span></div>
            <div style="font-size:16px;font-weight:700;color:var(--green);margin-top:4px">{c['pct_after']}%</div>
            <div style="font-size:10px;color:var(--text3);margin-top:2px">correctness rate</div>
          </div>
        </div>
        <div class="chart-wrap" style="height:148px"><canvas id="cRepair"></canvas></div>
      </div>
    </div>
    <div class="insight">
      <span style="font-size:16px;flex-shrink:0">💡</span>
      <div>
        <div style="margin-bottom:8px">
          The counterexample-guided repair loop resolved
          <strong>{s.get('clusters_fixed_by_feedback',0)} non-equivalent clusters</strong>,
          raising correctness from
          <strong>{c['before']}/{s.get('total_clusters',0)} ({c['pct_before']}%)</strong> to
          <strong>{cp}/{s.get('total_clusters',0)} ({c['pct_after']}%)</strong> —
          a <strong>+{c['pct_gain']} percentage point gain</strong>
          and a <strong>{c['rel_improvement']}% relative improvement</strong>.
          Of these, <strong>{c['ce_count']} fix(es)</strong> were directly guided by a concrete ARDiff counterexample,
          and <strong>{c['own_fixes']}</strong> are the LLM's own fix (the reference program is never shown to it).
          <strong>{c['repair_timeouts']}</strong> cluster(s) ended in TIMEOUT (not equivalent after {s.get("max_iterations","N")} attempts).
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <div style="background:rgba(124,106,247,0.15);border:1px solid rgba(124,106,247,0.3);border-radius:6px;padding:6px 12px;font-size:12px">
            <span style="color:var(--text3)">Start</span>
            <strong style="color:var(--purple-text);margin-left:6px">{c['pct_before']}%</strong>
          </div>
          <div style="display:flex;align-items:center;color:var(--text3);font-size:12px">iter 1 →</div>
          <div style="background:rgba(124,106,247,0.15);border:1px solid rgba(124,106,247,0.3);border-radius:6px;padding:6px 12px;font-size:12px">
            <span style="color:var(--text3)">After iter 1</span>
            <strong style="color:var(--purple-text);margin-left:6px">{c['pct_iter1']}%</strong>
          </div>
          <div style="display:flex;align-items:center;color:var(--text3);font-size:12px">iter 2 →</div>
          <div style="background:rgba(124,106,247,0.15);border:1px solid rgba(124,106,247,0.3);border-radius:6px;padding:6px 12px;font-size:12px">
            <span style="color:var(--text3)">After iter 2</span>
            <strong style="color:var(--purple-text);margin-left:6px">{c['pct_iter2']}%</strong>
          </div>
          <div style="display:flex;align-items:center;color:var(--text3);font-size:12px">iter 3 →</div>
          <div style="background:rgba(0,200,150,0.15);border:1px solid rgba(0,200,150,0.3);border-radius:6px;padding:6px 12px;font-size:12px">
            <span style="color:var(--text3)">Final</span>
            <strong style="color:var(--green);margin-left:6px">{c['pct_after']}%</strong>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Section 4: Repair -->
  <div class="section reveal" id="repair">
    <div class="section-header"><div class="section-num">4</div><h2>Repair Loop Convergence</h2></div>
    <div class="chart-grid-2">
      <div class="chart-card">
        <h3>Cumulative fixes per iteration</h3>
        <p>Total clusters reaching EQUIVALENT at each repair step</p>
        <div class="chart-wrap" style="height:210px"><canvas id="cLine"></canvas></div>
      </div>
      <div class="chart-card">
        <h3>Fixes resolved at each step</h3>
        <p>How many minority clusters were fixed at each iteration</p>
        <div class="chart-wrap" style="height:210px"><canvas id="cIterBar"></canvas></div>
      </div>
    </div>
    <div style="margin-top:14px">
      <div class="chart-card">
        <h3>Pipeline metric summary</h3>
        <p>Percentage breakdown of all key results</p>
        <div class="prog-list" style="margin-top:8px">
          <div class="prog-row">
            <span class="prog-label">Tasks completed successfully</span>
            <div class="prog-bg"><div class="prog-fill" style="background:var(--green)" data-width="{c['pct_tasks']}%"></div></div>
            <span class="prog-pct" style="color:var(--green)">{c['pct_tasks']}%</span>
          </div>
          <div class="prog-row">
            <span class="prog-label">Clusters passing overall</span>
            <div class="prog-bg"><div class="prog-fill" style="background:var(--purple)" data-width="{c['pct_clusters']}%"></div></div>
            <span class="prog-pct" style="color:var(--purple-text)">{c['pct_clusters']}%</span>
          </div>
          <div class="prog-row">
            <span class="prog-label">Clusters fixed by repair</span>
            <div class="prog-bg"><div class="prog-fill" style="background:#6366f1" data-width="{c['pct_fixed']}%"></div></div>
            <span class="prog-pct" style="color:#a5b4fc">{c['pct_fixed']}%</span>
          </div>
          <div class="prog-row">
            <span class="prog-label">ARDiff — equivalent pairs</span>
            <div class="prog-bg"><div class="prog-fill" style="background:var(--green)" data-width="{c['pct_equiv']}%"></div></div>
            <span class="prog-pct" style="color:var(--green)">{c['pct_equiv']}%</span>
          </div>
          <div class="prog-row">
            <span class="prog-label">ARDiff — non-equivalent pairs</span>
            <div class="prog-bg"><div class="prog-fill" style="background:var(--red)" data-width="{c['pct_noneq']}%"></div></div>
            <span class="prog-pct" style="color:var(--red-text)">{c['pct_noneq']}%</span>
          </div>
          <div class="prog-row">
            <span class="prog-label">ARDiff — unclear pairs</span>
            <div class="prog-bg"><div class="prog-fill" style="background:var(--gray)" data-width="{c['pct_unclear']}%"></div></div>
            <span class="prog-pct" style="color:var(--text2)">{c['pct_unclear']}%</span>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Section 5: Per-task -->
  <div class="section reveal" id="tasks">
    <div class="section-header"><div class="section-num">5</div><h2>Per-Task Results — Click Row to Expand · Click Header to Sort</h2></div>
    <div class="filter-bar">
      <button class="filter-btn active" onclick="filterTable('all',this)">All</button>
      <button class="filter-btn" onclick="filterTable('pass',this)">Pass</button>
      <button class="filter-btn" onclick="filterTable('fixed',this)">Fixed by repair</button>
      <button class="filter-btn" onclick="filterTable('error',this)">Error</button>
      <input id="search" placeholder="Search task ID…" oninput="searchTable(this.value)">
    </div>
    <div class="pagination-bar">
      <button class="page-btn" id="btn-prev" onclick="changePage(-1)" disabled>← Prev</button>
      <span id="page-info" class="page-info"></span>
      <button class="page-btn" id="btn-next" onclick="changePage(1)">Next →</button>
    </div>
    <div class="tbl-wrap">
      <table id="results-table">
        <thead>
          <tr>
            <th onclick="sortTable(0)">Task <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(1)">Clusters <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(2)">Passing <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(3)">Fixed <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(4)">Pairs <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(5)">Pass % <span class="sort-icon">↕</span></th>
            <th onclick="sortTable(6)">Duration <span class="sort-icon">↕</span></th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody id="tbl-body"></tbody>
      </table>
    </div>


  </div>

  <footer>
    <span>Thesis: Evaluating the Programming Capability of LLMs through Equivalence Checking · FH OÖ Hagenberg</span>
    <span>Supervisor: FH Prof. Josef Pichler · UNICAL Prof. Giovambattista Ianni · {ts}</span>
  </footer>
</main>

<script>
const ROWS   = {rows_json};
const EQ={eq}, NE={ne}, UN={un}, CP={cp}, BEFORE={c['before']};
const CUMUL  = {cumul_json};
const HIST   = {hist_json};

// ── Scroll reveal ──────────────────────────────────────────────
try {{
  document.querySelectorAll('.reveal').forEach(el=>el.classList.add('hidden'));
  const obs=new IntersectionObserver(entries=>{{
    entries.forEach(e=>{{
      if(e.isIntersecting){{e.target.classList.remove('hidden');e.target.classList.add('visible');}}
    }});
  }},{{threshold:0.05}});
  document.querySelectorAll('.reveal').forEach(el=>obs.observe(el));
}} catch(err){{
  document.querySelectorAll('.reveal').forEach(el=>el.classList.remove('hidden'));
}}

// ── Counters ───────────────────────────────────────────────────
function animateCounters(){{
  document.querySelectorAll('.counter').forEach(el=>{{
    const target=+el.dataset.target;
    if(target===0){{el.textContent=0;return;}}
    let current=0;
    const step=Math.max(1,Math.ceil(target/50));
    const id=setInterval(()=>{{
      current=Math.min(current+step,target);
      el.textContent=current;
      if(current>=target)clearInterval(id);
    }},20);
  }});
}}

// ── Bars ───────────────────────────────────────────────────────
function animateBars(){{
  document.querySelectorAll('[data-width]').forEach(el=>{{
    setTimeout(()=>{{el.style.width=el.dataset.width;}},300);
  }});
}}

window.addEventListener('load',()=>{{
  try{{animateCounters();}}catch(e){{console.error(e);}}
  try{{animateBars();}}catch(e){{console.error(e);}}
  try{{buildTable(ROWS);}}catch(e){{console.error(e);}}
  try{{buildCharts();}}catch(e){{console.error(e);}}
  try{{buildTaskCards();}}catch(e){{console.error(e);}}
}});

// ── Sidebar nav ────────────────────────────────────────────────
function setNav(el){{
  document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
  el.classList.add('active');
}}
window.addEventListener('scroll',()=>{{
  const sections=['overview','pipeline','verdicts','repair','tasks'];
  let current='overview';
  sections.forEach(id=>{{
    const el=document.getElementById(id);
    if(el&&window.scrollY>=el.offsetTop-120)current=id;
  }});
  document.querySelectorAll('.nav-item').forEach(n=>{{
    n.classList.toggle('active',n.getAttribute('href')==='#'+current);
  }});
}});

// ── Pipeline stages ────────────────────────────────────────────
const STAGE_INFO=[
  {{title:'Stage 1 — Task Loading and Compatibility Filtering',
    body:`Loads ardiff_benchmark_v2.jsonl and inspects each task method signature. Only tasks whose parameter types fall within the 37 extended ARDiff-supported Java types are selected, covering primitives, boxed types, 1D/2D arrays, and Java collections. Result: {s.get("tasks_completed",0)} of {s.get("total_tasks",0)} tasks passed and were run.`}},
  {{title:'Stage 2 — LLM Program Generation',
    body:`Sends each task prompt to {s.get("model","the LLM")} with strict instructions: return only a compilable Java class named Solution, no markdown, no comments, index-based for-loops only. {s.get("n_programs","N")} independent programs are generated per task. Total generated: {c["total_programs"]} programs across {s.get("tasks_completed",0)} tasks.`}},
  {{title:'Stage 3 — Equivalence Clustering via ARDiff',
    body:`All C(n,2) program pairs are symbolically compared using ARDiff backed by JPF-symbc and the Z3 SMT solver. Programs proven EQUIVALENT are merged via Union-Find. The largest cluster becomes the majority group. Total pair checks: {s.get("total_ardiff_pairs",0)}. Equivalent: {eq} ({eq - c["identical"]} proved by symbolic execution, {c["identical"]} syntactically identical programs), non-equivalent: {ne}, unclear: {un}.`}},
  {{title:'Stage 4 — Counterexample-Guided Repair Loop',
    body:`Each minority cluster representative is compared against the majority program. When NON-EQUIVALENT, ARDiff extracts a concrete counterexample (input and expected behaviour) which is fed back to the LLM; the reference program itself is not shown. Runs up to {s.get("max_iterations","N")} iterations. Fixed: {s.get("clusters_fixed_by_feedback",0)} clusters, of which {c["ce_count"]} used concrete counterexamples; {c["repair_timeouts"]} ended in TIMEOUT.`}},
  {{title:'Stage 5 — Results Persistence',
    body:`All programs are saved as .java files under results/programs/. ARDiff verdicts are written as .txt files under results/ardiff_outputs/. The full pipeline_results_*.json captures all statistics including per-cluster status, iteration counts, and timing. This dashboard is generated from that file.`}},
];
function showStage(idx){{
  document.querySelectorAll('.stage').forEach((s,i)=>s.classList.toggle('active',i===idx));
  const d=document.getElementById('stage-detail');
  document.getElementById('detail-title').textContent=STAGE_INFO[idx].title;
  document.getElementById('detail-body').textContent=STAGE_INFO[idx].body;
  d.classList.add('show');
}}

// ── Table ──────────────────────────────────────────────────────
const PAGE_SIZE = 10;
let tableData=[...ROWS], sortCol=-1, sortAsc=true;
let currentPage=0, activeFilter='all', activeSearch='';

function getFilteredData(){{
  return tableData.filter(r=>{{
    const matchBadge = activeFilter==='all' || r.badge===activeFilter;
    const matchSearch = r.task_id.toLowerCase().includes(activeSearch);
    return matchBadge && matchSearch;
  }});
}}

function buildTable(data){{
  const tbody=document.getElementById('tbl-body');
  tbody.innerHTML='';
  const filtered=data||getFilteredData();
  const totalPages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  currentPage=Math.min(currentPage,totalPages-1);
  const page=filtered.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE);

  // update pagination UI
  document.getElementById('page-info').textContent=
    `${{currentPage*PAGE_SIZE+1}}–${{Math.min((currentPage+1)*PAGE_SIZE,filtered.length)}} of ${{filtered.length}}`;
  document.getElementById('btn-prev').disabled=currentPage===0;
  document.getElementById('btn-next').disabled=currentPage>=totalPages-1;

  page.forEach((r,localIdx)=>{{
    const globalIdx=ROWS.indexOf(r);
    const pp=r.pass_pct;
    const pc=pp===100?'var(--green)':pp>=50?'var(--purple-text)':'var(--red-text)';
    const tr=document.createElement('tr');
    tr.dataset.badge=r.badge;tr.dataset.taskid=r.task_id;
    tr.innerHTML=`
      <td class="tid">${{r.task_id}}</td>
      <td>${{r.n_clusters}}</td><td>${{r.clusters_passed}}</td><td>${{r.clusters_fixed}}</td>
      <td class="muted">${{r.pairs}}</td>
      <td style="color:${{pc}};font-weight:600">${{pp}}%</td>
      <td class="muted">${{r.duration}}s</td>
      <td><span class="badge ${{r.badge}}">${{r.badge.charAt(0).toUpperCase()+r.badge.slice(1)}}</span></td>`;
    tr.onclick=()=>toggleRow('exp-'+globalIdx);
    tbody.appendChild(tr);
    const exp=document.createElement('tr');
    exp.className='exp-row';exp.id='exp-'+globalIdx;
    const chips=(r.cluster_detail||[]).map(cd=>{{
      const cls=cd.passed?(cd.iters>0?'fixed':'pass'):'fail';
      const lbl=cd.iters>0?`Fixed iter ${{cd.iters}}`:(cd.passed?'Majority — EQUIV':'Not resolved');
      const ce=cd.ce_used?' · CE-guided':'';
      return `<div class="cluster-chip ${{cls}}"><strong>Cluster ${{cd.id}}</strong> · size ${{cd.size}}<br>
        <span style="font-size:11px;opacity:.8">${{lbl}}${{ce}}</span></div>`;
    }}).join('');
    exp.innerHTML=`<td colspan="8" class="exp-cell">
      <div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:10px">Cluster detail — ${{r.task_id}}</div>
      <div class="cluster-grid">${{chips||'<span style="color:var(--text3);font-size:12px">No cluster data</span>'}}</div></td>`;
    tbody.appendChild(exp);
  }});
}}

function changePage(dir){{
  currentPage+=dir;
  buildTable();
  document.getElementById('results-table').scrollIntoView({{behavior:'smooth',block:'nearest'}});
}}

function toggleRow(id){{const el=document.getElementById(id);if(el)el.classList.toggle('open');}}

function filterTable(badge,btn){{
  document.querySelectorAll('.filter-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  activeFilter=badge;
  currentPage=0;
  buildTable();
}}

function searchTable(val){{
  activeSearch=val.toLowerCase();
  currentPage=0;
  buildTable();
}}

function sortTable(col){{
  if(sortCol===col)sortAsc=!sortAsc;else{{sortCol=col;sortAsc=true;}}
  document.querySelectorAll('thead th').forEach((th,i)=>{{
    th.classList.toggle('sorted',i===col);
    const icon=th.querySelector('.sort-icon');
    if(icon)icon.textContent=i===col?(sortAsc?'↑':'↓'):'↕';
  }});
  const keys=['task_id','n_clusters','clusters_passed','clusters_fixed','pairs','pass_pct','duration'];
  tableData.sort((a,b)=>{{
    const av=a[keys[col]],bv=b[keys[col]];
    const cmp=typeof av==='string'?av.localeCompare(bv):av-bv;
    return sortAsc?cmp:-cmp;
  }});
  currentPage=0;
  buildTable();
}}

// ── Export CSV ─────────────────────────────────────────────────
function exportCSV(){{
  const h=['Task ID','Clusters','Passing','Fixed','Pairs','Pass %','Duration (s)','Status'];
  const rows=[h.join(',')];
  ROWS.forEach(r=>rows.push([r.task_id,r.n_clusters,r.clusters_passed,r.clusters_fixed,r.pairs,r.pass_pct,r.duration,r.badge].join(',')));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([rows.join('\\n')],{{type:'text/csv'}}));
  a.download='pipeline_results_{s.get("timestamp","results")}.csv';
  a.click();
}}

// ── Copy stats ─────────────────────────────────────────────────
function copyStats(){{
  const txt=`LLM Equivalence Checking Pipeline — Results Summary
Model: {s.get("model","—")}
Tasks completed: {s.get("tasks_completed",0)}/{s.get("total_tasks",0)} ({c["pct_tasks"]}%)
Clusters passing: {s.get("clusters_passed",0)}/{s.get("total_clusters",0)} ({c["pct_clusters"]}%)
Fixed by repair loop: {s.get("clusters_fixed_by_feedback",0)} ({c["pct_fixed"]}%) — {c["ce_count"]} CE-guided, {c["own_fixes"]} own fixes, {c["repair_timeouts"]} TIMEOUT
ARDiff equivalent: {eq}/{s.get("total_ardiff_pairs",0)} ({c["pct_equiv"]}%) — {eq - c["identical"]} proved symbolically, {c["identical"]} identical code
ARDiff non-equivalent: {ne} ({c["pct_noneq"]}%)
ARDiff unclear: {un} ({c["pct_unclear"]}%)
Total programs generated: {c["total_programs"]}
Total runtime: {runtime_str}
Generated: {ts}`;
  navigator.clipboard.writeText(txt).then(()=>{{
    const btn=event.target.closest('.btn');
    const orig=btn.innerHTML;
    btn.innerHTML='<svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg> Copied!';
    btn.style.cssText='background:var(--green-dim);border-color:var(--green);color:var(--green)';
    setTimeout(()=>{{btn.innerHTML=orig;btn.style.cssText=''}},2000);
  }});
}}

// ── Task card grid ─────────────────────────────────────────────
let selectedCardEl=null;

function buildTaskCards(){{
  const grid=document.getElementById('task-card-grid');
  if(!grid)return;
  grid.innerHTML='';

  ROWS.forEach((r,idx)=>{{
    const pp=r.pass_pct, isErr=r.badge==='error';
    const tcClass=isErr?'tc-amber':pp===100?'tc-green':pp>=50?'tc-purple':'tc-red';
    const ringColor=isErr?'#f5a623':pp===100?'#00c896':pp>=50?'#7c6af7':'#ff5757';
    const pctLabel=isErr?'ERR':pp+'%';

    const dots=(r.cluster_detail||[]).map(cd=>{{
      const col=cd.passed?(cd.iters>0?'#7c6af7':'#00c896'):'#ff5757';
      return `<div class="tc-dot" style="background:${{col}}" title="Cluster ${{cd.id}}: ${{cd.passed?'pass':'fail'}}"></div>`;
    }}).join('');

    const card=document.createElement('div');
    card.className=`task-card ${{tcClass}}`;
    card.innerHTML=`
      <div class="task-ring-wrap">
        <svg viewBox="0 0 64 64" width="64" height="64">
          <circle class="ring-bg" cx="32" cy="32" r="28"/>
          <circle class="ring-fill" cx="32" cy="32" r="28"
            stroke="${{ringColor}}" data-pct="${{isErr?0:pp}}"/>
        </svg>
        <div class="ring-label" style="color:${{ringColor}}">${{pctLabel}}</div>
      </div>
      <div class="task-card-id">${{r.task_id}}</div>
      <div class="task-card-dots">${{dots}}</div>
      <div class="task-card-dur">${{r.duration}}s</div>`;
    card.onclick=()=>selectTaskCard(idx,card);
    grid.appendChild(card);
  }});

  // Animate rings
  setTimeout(()=>{{
    document.querySelectorAll('.ring-fill').forEach(el=>{{
      const p=+el.dataset.pct;
      // circumference = 2 * pi * 28 ≈ 175.9
      el.style.strokeDashoffset=176-(176*p/100);
    }});
  }},500);
}}

function selectTaskCard(idx,cardEl){{
  const panel=document.getElementById('task-card-detail');
  if(selectedCardEl===cardEl){{
    selectedCardEl.classList.remove('selected');
    selectedCardEl=null;
    panel.className='task-detail-panel';
    return;
  }}
  if(selectedCardEl)selectedCardEl.classList.remove('selected');
  selectedCardEl=cardEl;
  cardEl.classList.add('selected');

  const r=ROWS[idx];
  const pp=r.pass_pct;
  const ringColor=r.badge==='error'?'#f5a623':pp===100?'#00c896':pp>=50?'#7c6af7':'#ff5757';
  const badgeCls=r.badge==='pass'?'pass':r.badge==='fixed'?'fixed':'error';

  const chips=(r.cluster_detail||[]).map(cd=>{{
    const cls=cd.passed?(cd.iters>0?'fixed':'pass'):'fail';
    const lbl=cd.iters>0?`Fixed at iteration ${{cd.iters}}`:(cd.passed?'Majority — EQUIVALENT':'Not resolved');
    const ce=cd.ce_used?' &nbsp;·&nbsp; CE-guided':'';
    return `<div class="tdp-chip ${{cls}}">
      <div class="tdp-chip-title">Cluster ${{cd.id}} &nbsp;·&nbsp; size ${{cd.size}}</div>
      <div class="tdp-chip-sub">${{lbl}}${{ce}}</div>
    </div>`;
  }}).join('')||'<span style="color:var(--text3);font-size:13px">No cluster data available</span>';

  panel.innerHTML=`
    <div class="tdp-head">
      <div style="display:flex;align-items:center;gap:12px">
        <span class="tdp-title">${{r.task_id}}</span>
        <span class="badge ${{badgeCls}}">${{r.badge.charAt(0).toUpperCase()+r.badge.slice(1)}}</span>
      </div>
      <div style="display:flex;align-items:center;gap:20px">
        <div class="tdp-stats">
          <div class="tdp-stat"><strong style="color:${{ringColor}}">${{r.pass_pct}}%</strong><span>pass rate</span></div>
          <div class="tdp-stat"><strong>${{r.n_clusters}}</strong><span>clusters</span></div>
          <div class="tdp-stat"><strong style="color:var(--purple-text)">${{r.clusters_fixed}}</strong><span>fixed</span></div>
          <div class="tdp-stat"><strong>${{r.pairs}}</strong><span>pairs</span></div>
          <div class="tdp-stat"><strong class="muted">${{r.duration}}s</strong><span>duration</span></div>
        </div>
        <span class="tdp-close" onclick="selectTaskCard(${{idx}},document.querySelector('.task-card.selected'))">✕</span>
      </div>
    </div>
    <div class="tdp-chips">${{chips}}</div>`;

  panel.className='task-detail-panel show';
  setTimeout(()=>panel.scrollIntoView({{behavior:'smooth',block:'nearest'}}),50);
}}

// ── Charts ─────────────────────────────────────────────────────
function buildCharts(){{
  const G='rgba(255,255,255,0.05)',T='#545972';
  Chart.defaults.font.family="Inter,-apple-system,sans-serif";
  Chart.defaults.font.size=12;Chart.defaults.color=T;

  new Chart(document.getElementById('cDonut'),{{
    type:'doughnut',
    data:{{labels:['Equivalent','Non-equivalent','Unclear'],
           datasets:[{{data:[EQ,NE,UN],backgroundColor:['#00c896','#ff5757','#545972'],borderWidth:0,hoverOffset:6}}]}},
    options:{{responsive:true,maintainAspectRatio:false,cutout:'65%',
              plugins:{{legend:{{display:true,position:'bottom',labels:{{color:T,padding:16,boxWidth:10,boxHeight:10}}}},
                       tooltip:{{callbacks:{{label:c=>' '+c.label+': '+c.parsed+' pairs'}}}}}}}}
  }});

  new Chart(document.getElementById('cRepair'),{{
    type:'bar',
    data:{{labels:['Clusters'],datasets:[
      {{label:'Before repair',data:[BEFORE],backgroundColor:'#ff5757',borderRadius:6}},
      {{label:'After repair', data:[CP],    backgroundColor:'#00c896',borderRadius:6}},
    ]}},
    options:{{responsive:true,maintainAspectRatio:false,
              plugins:{{legend:{{display:true,labels:{{color:T,boxWidth:10,boxHeight:10}}}},tooltip:{{mode:'index',intersect:false}}}},
              scales:{{x:{{grid:{{color:G}},ticks:{{color:T}}}},y:{{grid:{{color:G}},ticks:{{color:T}},beginAtZero:true}}}}}}
  }});

  new Chart(document.getElementById('cLine'),{{
    type:'line',
    data:{{labels:['Majority','After iter 1','After iter 2','After iter 3'],
           datasets:[{{label:'Resolved',data:CUMUL,borderColor:'#7c6af7',
             backgroundColor:'rgba(124,106,247,0.12)',fill:true,tension:0.4,
             pointRadius:5,pointBackgroundColor:'#7c6af7',pointBorderColor:'#0f1117',
             pointBorderWidth:2,borderWidth:2.5}}]}},
    options:{{responsive:true,maintainAspectRatio:false,
              plugins:{{legend:{{display:false}}}},
              scales:{{x:{{grid:{{color:G}},ticks:{{color:T}},autoSkip:false}},
                       y:{{grid:{{color:G}},ticks:{{color:T}},beginAtZero:true}}}}}}
  }});

  new Chart(document.getElementById('cIterBar'),{{
    type:'bar',
    data:{{labels:['Majority (iter 0)','Fixed iter 1','Fixed iter 2','Fixed iter 3'],
           datasets:[{{label:'Clusters',data:HIST,
             backgroundColor:['#00c896','#7c6af7','#534ab7','#3730a3'],borderRadius:6}}]}},
    options:{{responsive:true,maintainAspectRatio:false,
              plugins:{{legend:{{display:false}},tooltip:{{callbacks:{{label:c=>' '+c.parsed.y+' clusters'}}}}}},
              scales:{{x:{{grid:{{display:false}},ticks:{{color:T}},autoSkip:false,maxRotation:15}},
                       y:{{grid:{{color:G}},ticks:{{color:T}},beginAtZero:true}}}}}}
  }});
}}
</script>
</body>
</html>"""


def main():
    parser = argparse.ArgumentParser(description="Generate advanced pipeline results dashboard")
    parser.add_argument("results_file", nargs="?", default=None)
    parser.add_argument("--out", default=None)
    args = parser.parse_args()

    src = args.results_file or find_latest(RESULTS_DIR)
    print(f"  Reading:   {src}")

    with open(src, encoding="utf-8") as f:
        data = json.load(f)

    html = generate(data)

    ts  = datetime.now().strftime("%Y%m%d_%H%M%S")
    out = args.out or os.path.join(RESULTS_DIR, f"dashboard_{ts}.html")
    out_dir = os.path.dirname(os.path.abspath(out))
    os.makedirs(out_dir, exist_ok=True)

    chartjs_src  = os.path.join(BASE_DIR, "chartjs.min.js")
    if not os.path.isfile(chartjs_src):
        chartjs_src = os.path.join(BASE_DIR, "chart.js")
    chartjs_dest = os.path.join(out_dir, "chart.js")

    if os.path.isfile(chartjs_src):
        import shutil
        if not os.path.exists(chartjs_dest) or not os.path.samefile(chartjs_src, chartjs_dest):
            shutil.copy2(chartjs_src, chartjs_dest)
        print(f"  Chart.js:  {chartjs_dest} (offline mode)")
    else:
        html = html.replace(
            '<script src="chart.js"></script>',
            '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>'
        )
        print(f"  Chart.js:  CDN fallback (local Chart.js bundle not found next to dashboard.py)")

    with open(out, "w", encoding="utf-8") as f:
        f.write(html)

    print(f"  Dashboard: {out}")
    webbrowser.open(out)
    print(f"  Opening in browser...")


if __name__ == "__main__":
    main()

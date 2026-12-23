"""Design the Gelugor demo: sub-zone cells, 14 seeded traps with deliberately uneven layout,
and placement-advisor suggestions for a budget of N = 20 traps.

Inputs : geo/gelugor.geojson (OpenStreetMap relation 11203703, ODbL)
Outputs: sim/gelugor_cells.geojson, sim/gelugor_traps.json, sim/gelugor_suggestions.json,
         docs/gelugor_design.png
All trap positions and risk levels are SYNTHETIC. Run:  python sim/design_gelugor.py
"""
import json
import math
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from shapely.geometry import Point, Polygon, box, mapping, shape
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BUDGET_N = 20          # trap budget for the demo
CELL_M = 400           # sub-zone cell size in metres
MIN_CELL_FRAC = 0.30   # keep cells with at least this share of a full cell inside Gelugor
COVER_M = 200          # local coverage radius (used for the coverage check and the hotspot rule)
REDUNDANT_M = 100      # two traps closer than this count as redundant
rng = np.random.default_rng(7)

poly_ll = shape(json.load(open(os.path.join(ROOT, "geo", "gelugor.geojson")))["geometry"])
lon0, lat0 = poly_ll.centroid.x, poly_ll.centroid.y
KX, KY = 111320 * math.cos(math.radians(lat0)), 110574


def to_m(lon, lat):
    return ((lon - lon0) * KX, (lat - lat0) * KY)


def to_ll(x, y):
    return (lon0 + x / KX, lat0 + y / KY)


poly = Polygon([to_m(*c) for c in poly_ll.exterior.coords])
minx, miny, maxx, maxy = poly.bounds

# ---- sub-zone cells -------------------------------------------------------------------
cells = []
ny = int(math.ceil((maxy - miny) / CELL_M))
nx = int(math.ceil((maxx - minx) / CELL_M))
for r in range(ny):
    for c in range(nx):
        b = box(minx + c * CELL_M, miny + r * CELL_M, minx + (c + 1) * CELL_M, miny + (r + 1) * CELL_M)
        g = b.intersection(poly)
        if not g.is_empty and g.area >= MIN_CELL_FRAC * CELL_M ** 2:
            cells.append({"id": f"G{len(cells) + 1:02d}", "row": r, "col": c, "geom": g})
n_rows = max(c["row"] for c in cells) + 1

# ---- seeded traps (deliberately uneven) -----------------------------------------------
# rows are counted from the south. Layout: dense north cluster with a redundant pair,
# a few in the middle (with a redundant level-0 pair), a couple in the south, so the advisor has gaps to fill and a surplus to trim.
layout = {  # share of rows -> traps
    "north": (0.70, 1.01, 7),
    "middle": (0.35, 0.70, 5),
    "south": (0.00, 0.35, 2),
}
levels_by_zone = {"north": [3, 2, 2, 1, 0, 0, 1], "middle": [0, 0, 1, 1, 0], "south": [0, 0]}


def pick_point(g, others, min_sep):
    for _ in range(500):
        bx0, by0, bx1, by1 = g.bounds
        p = Point(rng.uniform(bx0, bx1), rng.uniform(by0, by1))
        if g.contains(p) and all(p.distance(o) >= min_sep for o in others):
            return p
    raise RuntimeError("could not place a trap")


traps, pts = [], []
for zone, (lo, hi, n) in layout.items():
    zone_cells = [c for c in cells if lo <= c["row"] / n_rows < hi]
    area = unary_union([c["geom"] for c in zone_cells])
    zone_pts = []
    for k in range(n):
        if zone == "middle" and k == 1:     # redundant pair: 70 m from the first trap
            base = zone_pts[0]
            for _ in range(500):
                ang = rng.uniform(0, 2 * math.pi)
                p = Point(base.x + 70 * math.cos(ang), base.y + 70 * math.sin(ang))
                if poly.contains(p):
                    break
        else:
            p = pick_point(area, pts, 130)
        zone_pts.append(p)
        pts.append(p)
        traps.append({"zone_band": zone, "level": levels_by_zone[zone][k], "pt": p})

# the real trap is the one nearest to the centre of Gelugor
centre = Point(0, 0)
real_i = min(range(len(traps)), key=lambda i: traps[i]["pt"].distance(centre))
for i, t in enumerate(traps):
    t["id"] = f"T{i + 1:02d}"
    t["real"] = i == real_i
    t["simulated"] = i != real_i
    t["cell"] = next(c["id"] for c in cells if c["geom"].contains(t["pt"]) or c["geom"].distance(t["pt"]) < 1e-6)

# ---- cell weights (equal first, then data driven) --------------------------------------
cell_by_rc = {(c["row"], c["col"]): c for c in cells}
for c in cells:
    c["traps"] = [t for t in traps if t["cell"] == c["id"]]
    c["max_level"] = max([t["level"] for t in c["traps"]], default=0)
for c in cells:
    nb = [cell_by_rc[(c["row"] + dr, c["col"] + dc)]["max_level"]
          for dr in (-1, 0, 1) for dc in (-1, 0, 1)
          if (dr or dc) and (c["row"] + dr, c["col"] + dc) in cell_by_rc]
    # weight = 1 (equal start) + own highest risk level + half of the average level around it
    c["weight"] = 1.0 + c["max_level"] + 0.5 * (sum(nb) / len(nb) if nb else 0)

# ---- allocation of the budget (largest remainder) --------------------------------------
W = sum(c["weight"] for c in cells)
raw = {c["id"]: BUDGET_N * c["weight"] / W for c in cells}
target = {k: int(math.floor(v)) for k, v in raw.items()}
left = BUDGET_N - sum(target.values())
for k in sorted(raw, key=lambda k: raw[k] - target[k], reverse=True)[:left]:
    target[k] += 1
for c in cells:
    c["target"] = target[c["id"]]

# ---- suggestions ----------------------------------------------------------------------
def candidates(g, step=40):
    x0, y0, x1, y1 = g.bounds
    out = []
    for x in np.arange(x0, x1, step):
        for y in np.arange(y0, y1, step):
            p = Point(x, y)
            if g.contains(p):
                out.append(p)
    return out


current = [t["pt"] for t in traps]
adds, removes = [], []
# removals first: surplus cells, redundant trap, level 0, no high-risk trap in the cell
for c in cells:
    surplus = len(c["traps"]) - c["target"]
    if surplus > 0 and c["max_level"] < 2:
        order = sorted(c["traps"], key=lambda t: min(
            [t["pt"].distance(o["pt"]) for o in traps if o is not t] or [1e9]))
        for t in [t for t in order if t["level"] == 0][:surplus]:
            nn = min(t["pt"].distance(o["pt"]) for o in traps if o is not t)
            if nn < 250:
                removes.append({"trap": t["id"], "cell": c["id"], "nearest_trap_m": round(nn),
                                "reason": f"{c['id']} has {len(c['traps'])} traps, target is {c['target']}; "
                                          f"level 0 and {round(nn)} m from its nearest neighbour"})
removed_ids = {r["trap"] for r in removes}
kept = [t["pt"] for t in traps if t["id"] not in removed_ids]
new_pts = []
allowed_adds = BUDGET_N - len(kept)          # never exceed the budget
for c in sorted(cells, key=lambda c: c["target"] - len([t for t in c["traps"] if t["id"] not in removed_ids]), reverse=True):
    kept_here = len([t for t in c["traps"] if t["id"] not in removed_ids])
    gap = c["target"] - kept_here
    for _ in range(max(0, gap)):
        if len(new_pts) >= allowed_adds:
            break
        cand = candidates(c["geom"])
        if not cand:
            continue
        allp = kept + new_pts
        best = max(cand, key=lambda p: min(p.distance(o) for o in allp))
        new_pts.append(best)
        adds.append({"cell": c["id"], "x": best.x, "y": best.y,
                     "reason": f"{c['id']} has {kept_here} trap(s), target is {c['target']} "
                               f"(weight {c['weight']:.1f}); site is {round(min(best.distance(o) for o in kept))} m "
                               f"from the nearest existing trap"})

# ---- coverage check --------------------------------------------------------------------
def covered(points):
    return unary_union([p.buffer(COVER_M) for p in points]).intersection(poly).area / poly.area


cov_before, cov_after = covered(current), covered(kept + new_pts)

# ---- write outputs ---------------------------------------------------------------------
out_dir = os.path.join(ROOT, "sim")
feats = []
for c in cells:
    ring = [to_ll(*xy) for xy in c["geom"].exterior.coords] if c["geom"].geom_type == "Polygon" else None
    geom = mapping(c["geom"]) if ring is None else {"type": "Polygon", "coordinates": [ring]}
    if ring is None:  # multipolygon: convert each ring
        geom = {"type": "MultiPolygon", "coordinates": [[[to_ll(*xy) for xy in p.exterior.coords]] for p in c["geom"].geoms]}
    feats.append({"type": "Feature", "geometry": geom,
                  "properties": {"id": c["id"], "weight": round(c["weight"], 2), "target_traps": c["target"],
                                 "current_traps": len(c["traps"]), "max_level": c["max_level"]}})
json.dump({"type": "FeatureCollection", "features": feats}, open(os.path.join(out_dir, "gelugor_cells.geojson"), "w"))

trap_rows = []
for t in traps:
    lon, lat = to_ll(t["pt"].x, t["pt"].y)
    trap_rows.append({"trap_id": t["id"], "name": f"Gelugor {t['id']}", "lat": round(lat, 6), "lon": round(lon, 6),
                      "cell": t["cell"], "real": t["real"], "simulated": t["simulated"],
                      "seed_risk_level": t["level"]})
json.dump(trap_rows, open(os.path.join(out_dir, "gelugor_traps.json"), "w"), indent=1)

sug = {"budget_n": BUDGET_N, "existing_traps": len(traps), "coverage_200m_before": round(cov_before, 3),
       "coverage_200m_after": round(cov_after, 3),
       "add": [{"cell": a["cell"], "lat": round(to_ll(a["x"], a["y"])[1], 6), "lon": round(to_ll(a["x"], a["y"])[0], 6),
                "reason": a["reason"]} for a in adds],
       "remove": removes}
json.dump(sug, open(os.path.join(out_dir, "gelugor_suggestions.json"), "w"), indent=1)

# ---- preview figure --------------------------------------------------------------------
fig, ax = plt.subplots(figsize=(7, 11))
wmax = max(c["weight"] for c in cells)
for c in cells:
    geoms = [c["geom"]] if c["geom"].geom_type == "Polygon" else list(c["geom"].geoms)
    for g in geoms:
        x, y = g.exterior.xy
        ax.fill(x, y, color=plt.cm.YlOrRd(c["weight"] / wmax * 0.8), alpha=0.55, ec="grey", lw=0.5)
    cx, cy = c["geom"].representative_point().x, c["geom"].representative_point().y
    ax.text(cx, cy + 90, f"{c['id']}\nw{c['weight']:.1f} t{c['target']}", ha="center", fontsize=6, color="#333")
x, y = poly.exterior.xy
ax.plot(x, y, color="black", lw=1.5)
lvl_col = {0: "#2ca02c", 1: "#e6c200", 2: "#ff7f0e", 3: "#d62728"}
for t in traps:
    ax.scatter(t["pt"].x, t["pt"].y, s=70, color=lvl_col[t["level"]], ec="black",
               marker="s" if t["real"] else "o", zorder=5)
    ax.text(t["pt"].x + 25, t["pt"].y + 25, t["id"], fontsize=6)
for r in removes:
    t = next(t for t in traps if t["id"] == r["trap"])
    ax.scatter(t["pt"].x, t["pt"].y, s=220, facecolors="none", edgecolors="grey", lw=2, ls="--", zorder=6)
for a in adds:
    ax.scatter(a["x"], a["y"], s=90, marker="P", color="#1f77b4", ec="white", zorder=7)
    ax.add_patch(plt.Circle((a["x"], a["y"]), COVER_M, fill=False, ls="--", ec="#1f77b4", lw=0.7))
ax.set_aspect("equal"); ax.set_xlabel("east (m)"); ax.set_ylabel("north (m)")
ax.set_title(f"Gelugor demo: {len(traps)} seeded traps, budget N={BUDGET_N}\n"
             f"colour = risk level, square = real trap, + = suggested add, dashed ring = suggested removal\n"
             f"cell label: weight (w) and target traps (t)", fontsize=9)
fig.savefig(os.path.join(ROOT, "docs", "gelugor_design.png"), dpi=130, bbox_inches="tight")

print(f"Gelugor area {poly.area / 1e6:.2f} km2, {len(cells)} cells of {CELL_M} m")
print(f"seeded traps {len(traps)}  (real: {[t['id'] for t in traps if t['real']]})")
print(f"budget {BUDGET_N}: add {len(adds)}, remove {len(removes)}, final {len(kept) + len(new_pts)}")
print(f"area within {COVER_M} m of a trap: before {cov_before:.0%}, after {cov_after:.0%}")
print("targets:", {c['id']: c['target'] for c in cells if c['target']})

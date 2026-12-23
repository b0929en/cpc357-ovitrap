"""Render PNG previews of the exported STL parts (assembly, cutaway, tunnel close-up)."""
import os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
import cadquery as cq
from ovitrap_cad import PARTS, OUT


def tris(wp):
    v, t = wp.val().tessellate(0.5, 0.3)
    v = np.array([(p.x, p.y, p.z) for p in v])
    return v[np.array(t)]


def draw(ax, names, clip_y=None, alpha=1.0):
    for n in names:
        fn, color = PARTS[n]
        wp = fn()
        if clip_y is not None:
            half = cq.Workplane("XY").box(1000, 500, 1000, centered=(True, False, True)).translate((0, clip_y, 150))
            wp = wp.intersect(half)
        tr = tris(wp)
        a = 0.35 if n in ("water", "mesh_cover") else alpha
        pc = Poly3DCollection(tr, facecolor=color, edgecolor="none", alpha=a)
        ax.add_collection3d(pc)


def setup(ax, lo, hi, elev, azim, title):
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2])
    ax.set_box_aspect((hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]))
    ax.view_init(elev, azim)
    ax.set_title(title)
    ax.set_xlabel("X (mm)"); ax.set_ylabel("Y (mm)"); ax.set_zlabel("Z (mm)")


def save(fig, name):
    p = os.path.join(OUT, name)
    fig.savefig(p, dpi=150, bbox_inches="tight")
    plt.close(fig)
    print("wrote", p)


if __name__ == "__main__":
    allp = list(PARTS)
    fig = plt.figure(figsize=(9, 9)); ax = fig.add_subplot(111, projection="3d")
    draw(ax, allp)
    setup(ax, (-60, -60, 0), (180, 60, 300), 18, -55, "Smart gravid ovitrap - assembly")
    save(fig, "assembly.png")

    fig = plt.figure(figsize=(9, 9)); ax = fig.add_subplot(111, projection="3d")
    draw(ax, allp, clip_y=0)
    setup(ax, (-60, -60, 0), (180, 60, 300), 15, -80, "Cutaway (front half removed)")
    save(fig, "assembly_cutaway.png")

    fig = plt.figure(figsize=(8, 8)); ax = fig.add_subplot(111, projection="3d")
    draw(ax, ["tunnel_block", "ir_led", "photodiode", "amp_box"], clip_y=0)
    setup(ax, (-20, -30, 150), (80, 30, 210), 12, -60, "Sensing tunnel cutaway: IR LED (red) -> bore -> photodiode (green)")
    save(fig, "tunnel_closeup.png")

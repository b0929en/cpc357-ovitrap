"""Export flat 2D DXF drawings (for AutoCAD web) from the parametric model.

front_section.dxf : vertical cut through the trap at Y=0, drawn as X (right) / Z (up)
tunnel_section.dxf: horizontal cut at the IR beam height (LED -> bore -> photodiode), X / Y
top_section.dxf   : horizontal cut through the cup at mid-height, X / Y
Each part is on its own layer. Units: millimetres.
"""
import os
import ezdxf
import cadquery as cq
from ovitrap_cad import PARTS, OUT, CUP_H, LID_T, FUNNEL_H, TUN_L

DXF_VERSION = os.environ.get("DXF_VERSION", "R2000")   # R2000 is widely compatible
COLORS = {n: i + 1 for i, n in enumerate(PARTS)}   # AutoCAD colour index per layer


def cut_edges(shape, origin, normal):
    plane = cq.Face.makePlane(4000, 4000, basePnt=cq.Vector(*origin), dir=cq.Vector(*normal))
    res = shape.intersect(plane)
    return res.Edges()


def edge_points(e, n=48):
    if e.geomType() == "LINE":
        return [e.startPoint(), e.endPoint()]
    return [e.positionAt(i / n) for i in range(n + 1)]


def write(path, origin, normal, proj):
    doc = ezdxf.new(DXF_VERSION)
    doc.units = ezdxf.units.MM
    msp = doc.modelspace()
    for name, (fn, _) in PARTS.items():
        doc.layers.add(name, color=COLORS[name])
        for e in cut_edges(fn().val(), origin, normal):
            pts = [proj(p) for p in edge_points(e)]
            if len(pts) == 2:
                if pts[0] != pts[1]:
                    msp.add_line(pts[0], pts[1], dxfattribs={"layer": name})
            else:
                msp.add_lwpolyline(pts, dxfattribs={"layer": name})
    doc.saveas(path)
    print("wrote", path)


if __name__ == "__main__":
    z_beam = CUP_H + LID_T + FUNNEL_H + TUN_L / 2
    xz = lambda p: (round(p.x, 3), round(p.z, 3))
    xy = lambda p: (round(p.x, 3), round(p.y, 3))
    write(os.path.join(OUT, "front_section.dxf"), (0, 0, 0), (0, 1, 0), xz)
    write(os.path.join(OUT, "tunnel_section.dxf"), (0, 0, z_beam), (0, 0, 1), xy)
    write(os.path.join(OUT, "top_section.dxf"), (0, 0, CUP_H / 2), (0, 0, 1), xy)

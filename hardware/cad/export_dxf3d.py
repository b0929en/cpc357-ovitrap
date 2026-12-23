"""Export the full 3D assembly as a DXF of 3DFACE triangles (one layer per part).

AutoCAD web can view this with 3DORBIT (or Shift + mouse wheel drag).
Writes out/assembly_3d.dxf (layered) and out/assembly_3d_onelayer.dxf.
"""
import os
import ezdxf
from ovitrap_cad import PARTS, OUT

TOL, ANG = 0.8, 0.4   # tessellation tolerance (mm) / angular (rad); raise to shrink the file


def write(path, layered):
    doc = ezdxf.new("R2000")
    doc.units = ezdxf.units.MM
    msp = doc.modelspace()
    total = 0
    for i, (name, (fn, _)) in enumerate(PARTS.items()):
        attrs = {}
        if layered:
            doc.layers.add(name, color=i + 1)
            attrs = {"layer": name}
        else:
            attrs = {"color": i + 1}
        verts, tris = fn().val().tessellate(TOL, ANG)
        pts = [(round(v.x, 3), round(v.y, 3), round(v.z, 3)) for v in verts]
        for a, b, c in tris:
            msp.add_3dface([pts[a], pts[b], pts[c], pts[c]], dxfattribs=attrs)
        total += len(tris)
    doc.saveas(path)
    print(f"wrote {path}: {total} faces, {os.path.getsize(path) // 1024} KB")


if __name__ == "__main__":
    write(os.path.join(OUT, "assembly_3d.dxf"), layered=True)
    write(os.path.join(OUT, "assembly_3d_onelayer.dxf"), layered=False)

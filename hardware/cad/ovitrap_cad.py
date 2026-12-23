"""Parametric CAD for the smart gravid ovitrap (all dimensions in mm).

Run:  hardware/cad/.venv/Scripts/python.exe hardware/cad/ovitrap_cad.py
Outputs STEP + STL per part, a full assembly, and PNG previews to hardware/cad/out/.
All sizes are PLACEHOLDERS: edit the PARAMETERS block and re-run.
"""
import os
import cadquery as cq

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)

# ---------------- PARAMETERS ----------------
CUP_OD, CUP_H, CUP_WALL = 100.0, 120.0, 3.0
WATER_H = 80.0                        # water surface height from cup floor
PADDLE_W, PADDLE_T, PADDLE_L = 20.0, 3.0, 100.0
LID_T = 4.0

FUNNEL_TOP_D, FUNNEL_H = 70.0, 35.0   # funnel mouth diameter / height

BORE = 15.0                           # tunnel inner square size (article: 1.5 cm)
TUN_BLOCK = 36.0                      # tunnel block outer square size
TUN_L = 40.0                          # tunnel length (flight direction)
LED_D = 5.0                           # 5 mm IR LED
PD_W, PD_H = 5.4, 4.3                 # BPW34 package approx
FILTER_T = 1.5                        # near-IR filter slip thickness
AMP_BOX = (40.0, 30.0, 18.0)          # transimpedance amp PCB box on tunnel side

CHAMBER_D, CHAMBER_H = 60.0, 60.0     # holding chamber (mesh cylinder)
FAN = 40.0                            # 40 mm fan
FAN_T = 10.0

ELEC = (90.0, 65.0, 35.0)             # ESP32-S3 + BME280 + indicators enclosure
# --------------------------------------------


def cup():
    body = cq.Workplane("XY").circle(CUP_OD / 2).extrude(CUP_H)
    body = body.faces(">Z").workplane().circle(CUP_OD / 2 - CUP_WALL).cutBlind(-(CUP_H - CUP_WALL))
    return body


def water():
    return cq.Workplane("XY").workplane(offset=CUP_WALL).circle(CUP_OD / 2 - CUP_WALL - 0.2).extrude(WATER_H - CUP_WALL)


def paddle():
    """Hardboard egg paddle leaning on the inner wall, crossing the waterline."""
    p = cq.Workplane("XY").box(PADDLE_T, PADDLE_W, PADDLE_L, centered=(True, True, False))
    p = p.rotate((0, 0, 0), (0, 1, 0), 8)
    return p.translate((CUP_OD / 2 - CUP_WALL - 6, 0, CUP_WALL + 2))


def lid():
    d = cq.Workplane("XY").circle(CUP_OD / 2 + 3).extrude(LID_T)
    d = d.faces(">Z").workplane().circle(BORE / 2 + 6).cutThruAll()
    return d.translate((0, 0, CUP_H))


def mesh_cover():
    """Fine mesh over the water (drawn as a thin perforated disc)."""
    m = cq.Workplane("XY").circle(CUP_OD / 2 - CUP_WALL).extrude(1.2)
    m = m.faces(">Z").workplane().rarray(8, 8, 9, 9).hole(3.0)
    return m.translate((0, 0, WATER_H + 8))


def funnel():
    """Cone funnel on the lid, narrowing to the tunnel bore."""
    outer = cq.Workplane("XY").circle(FUNNEL_TOP_D / 2).workplane(offset=FUNNEL_H).circle(BORE / 2 + 3).loft()
    inner = cq.Workplane("XY").circle(FUNNEL_TOP_D / 2 - 2).workplane(offset=FUNNEL_H).circle(BORE / 2).loft()
    f = outer.cut(inner)
    return f.translate((0, 0, CUP_H + LID_T))


def tunnel_block():
    """Square block with a vertical BORE x BORE tunnel, LED pocket on -X side,
    photodiode + NIR filter pocket on +X side, centred on the beam at mid-height."""
    z0 = CUP_H + LID_T + FUNNEL_H
    blk = cq.Workplane("XY").box(TUN_BLOCK, TUN_BLOCK, TUN_L, centered=(True, True, False))
    blk = blk.cut(cq.Workplane("XY").box(BORE, BORE, TUN_L, centered=(True, True, False)))
    wall = (TUN_BLOCK - BORE) / 2
    zc = TUN_L / 2
    # IR LED hole through the -X wall
    led = cq.Workplane("YZ").workplane(offset=-TUN_BLOCK / 2).center(0, zc).circle(LED_D / 2).extrude(wall)
    # photodiode window + filter slot through the +X wall
    win = cq.Workplane("YZ").workplane(offset=BORE / 2).center(0, zc).rect(PD_W + 2, PD_H + 2).extrude(wall)
    slot = cq.Workplane("YZ").workplane(offset=BORE / 2 + 0.5).center(0, zc).rect(10, 10).extrude(FILTER_T)
    blk = blk.cut(led).cut(win).cut(slot)
    return blk.translate((0, 0, z0))


def led_part():
    z = CUP_H + LID_T + FUNNEL_H + TUN_L / 2
    wall = (TUN_BLOCK - BORE) / 2
    body = cq.Workplane("YZ").workplane(offset=-TUN_BLOCK / 2 - 8).circle(LED_D / 2).extrude(8 + wall)
    return body.translate((0, 0, z))


def photodiode_part():
    z = CUP_H + LID_T + FUNNEL_H + TUN_L / 2
    pd = cq.Workplane("XY").box(2.5, PD_W, PD_H).translate((BORE / 2 + 5, 0, 0))
    return pd.translate((0, 0, z))


def amp_box():
    z = CUP_H + LID_T + FUNNEL_H + TUN_L / 2
    b = cq.Workplane("XY").box(*AMP_BOX).translate((TUN_BLOCK / 2 + AMP_BOX[0] / 2, 0, z))
    return b


def chamber():
    z0 = CUP_H + LID_T + FUNNEL_H + TUN_L
    shell = cq.Workplane("XY").circle(CHAMBER_D / 2).extrude(CHAMBER_H)
    shell = shell.faces(">Z").workplane().circle(CHAMBER_D / 2 - 2).cutBlind(-CHAMBER_H)
    return shell.translate((0, 0, z0))


def sticky_board():
    z0 = CUP_H + LID_T + FUNNEL_H + TUN_L
    return cq.Workplane("XY").circle(CHAMBER_D / 2 - 2).extrude(1.5).translate((0, 0, z0 + 6))


def fan():
    z0 = CUP_H + LID_T + FUNNEL_H + TUN_L + CHAMBER_H
    f = cq.Workplane("XY").box(FAN, FAN, FAN_T, centered=(True, True, False))
    f = f.faces(">Z").workplane().circle(FAN / 2 - 3).cutThruAll()
    return f.translate((0, 0, z0))


def electronics_box():
    x = CUP_OD / 2 + 25 + ELEC[0] / 2
    b = cq.Workplane("XY").box(*ELEC, centered=(True, True, False))
    # LED and buzzer holes on the front (-Y) face
    b = b.faces("<Y").workplane().rarray(14, 1, 3, 1).hole(5.0)
    b = b.faces("<Y").workplane().center(32, 0).hole(12.0)
    return b.translate((x, 0, CUP_H - 20))


PARTS = {
    "cup": (cup, "#303030"),
    "water": (water, "#4aa3df"),
    "egg_paddle": (paddle, "#c9a066"),
    "mesh_cover": (mesh_cover, "#9aa0a6"),
    "lid": (lid, "#555555"),
    "funnel": (funnel, "#7a7a7a"),
    "tunnel_block": (tunnel_block, "#222222"),
    "ir_led": (led_part, "#d62728"),
    "photodiode": (photodiode_part, "#2ca02c"),
    "amp_box": (amp_box, "#1f77b4"),
    "holding_chamber": (chamber, "#b0b0b0"),
    "sticky_board": (sticky_board, "#e6d84a"),
    "fan": (fan, "#6b3fa0"),
    "electronics_box": (electronics_box, "#ff7f0e"),
}


def build():
    asm = cq.Assembly(name="smart_gravid_ovitrap")
    for name, (fn, color) in PARTS.items():
        wp = fn()
        cq.exporters.export(wp, os.path.join(OUT, f"{name}.stl"))
        cq.exporters.export(wp, os.path.join(OUT, f"{name}.step"))
        asm.add(wp, name=name, color=cq.Color(color))
    asm.save(os.path.join(OUT, "assembly.step"))
    print("Exported", len(PARTS), "parts + assembly.step to", OUT)


if __name__ == "__main__":
    build()

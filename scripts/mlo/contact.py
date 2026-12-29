"""Contact sheet: see GTA props or textures before choosing them. Names alone are misleading.

  blender --background --python contact.py -- props   out.png "prop_toolchest.*" "prop_sofa|couch" [max=48]
  blender --background --python contact.py -- texture out.png "brick" [max=48]

Several patterns can be given; every hit is drawn with its name and size. Blender adds nothing to the game files.
"""
import re, sys
from math import ceil
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import bpy
import gta_scene as g

a = sys.argv[sys.argv.index("--") + 1:]; kind, out = a[0], Path(a[1]); limit = 48; pats = []
for x in a[2:]:
    if x.startswith("max="): limit = int(x[4:])
    else: pats.append(re.compile(x, re.I))
g.clear(); share = max(1, limit // len(pats)); picks = []
for rx in pats:
    if kind == "props":
        hits, seen = [], set()
        for n in sorted(n for n in g.CAT["props"] if rx.search(n) and n in g.CAT["ydr"]):
            sig = str(g.catalog.size(g.CAT["props"][n])) + g.CAT["props"][n][2]  # same size and textures = a copy
            if sig not in seen: seen.add(sig); hits.append(n)
    else: hits = sorted(t for t in g.WHERE if rx.search(t) and not re.search(r"(_n|_s|_nrm|_spec|_normal|_bump|_m)$", t))
    print(rx.pattern, len(hits), "hits"); picks += hits[:share]
cols = 8; cell = 1.0; rows = max(1, ceil(len(picks) / cols))
white = bpy.data.materials.new("label"); white.use_nodes = True; b = white.node_tree.nodes["Principled BSDF"]
b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Emission Color"].default_value = (1, 1, 1, 1); b.inputs["Emission Strength"].default_value = 1
from mathutils import Matrix, Vector
view = Matrix.Rotation(-0.42, 4, "X") @ Matrix.Rotation(0.6, 4, "Z")
view = Matrix.Rotation(1.5708, 4, "X").inverted() @ Matrix.Rotation(0.35, 4, "X") @ Matrix.Rotation(0.6, 4, "Z")
for i, n in enumerate(picks):
    c = Vector(((i % cols + .5) * cell, -(i // cols + .5) * cell, 0)); label = n
    if kind == "props":
        o = g.place(n, Matrix())
        if o is None: continue
        pts = [Vector(v) for v in o.bound_box]; mid = sum(pts, Vector()) / 8; r = max((p - mid).length for p in pts) or 1
        o.matrix_world = Matrix.Translation(c + Vector((0, .07, 0))) @ Matrix.Scale(.40 / r, 4) @ view @ Matrix.Translation(-mid)
        label += "\n" + " x ".join(f"{v:g}" for v in g.catalog.size(g.CAT["props"][n]))
    else:
        bpy.ops.mesh.primitive_plane_add(size=.78, location=c + Vector((0, .07, 0))); bpy.context.object.data.materials.append(g.material(n, g.WHERE[n], "")); label += "\n" + g.WHERE[n]
    t = bpy.data.curves.new("t", "FONT"); t.body = label; t.size = min(.075, 1.75 / max(map(len, label.split("\n")))); t.align_x = "CENTER"; t.materials.append(white)
    o = bpy.data.objects.new("t", t); o.location = c + Vector((0, -.38, 1)); bpy.context.collection.objects.link(o)
sun = bpy.data.lights.new("s", "SUN"); sun.energy = 2.5; sun.use_shadow = False; so = bpy.data.objects.new("s", sun); so.rotation_euler = (.5, .35, 0); bpy.context.collection.objects.link(so)
cam = g.setup_render(1760, int(1760 * rows / cols), 8, 0.7); W = cols * cell
g.shoot(cam, (W / 2, -rows * cell / 2, 20), (W / 2, -rows * cell / 2 + .0001, 0), 50, out.resolve(), ortho=max(W, rows * cell))
if g.MISSING: print("textures not found:", sorted(g.MISSING)[:20])

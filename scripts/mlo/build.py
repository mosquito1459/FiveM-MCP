"""Plan (JSON) -> MLO files + a Blender scene + renders from the plan's cameras. Called by mlo.mjs; see references/mlo-from-photos.md.

  blender --background --python build.py -- plan.json outdir [export] [render[=cam1,cam2]]
"""
import bpy, importlib, json, struct, sys, time
from math import cos, pi, radians, sin
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from mathutils import Matrix, Quaternion, Vector
import gta_scene as g

args = sys.argv[sys.argv.index("--") + 1:]
P = json.loads(Path(args[0]).read_text(encoding="utf8")); OUT = Path(args[1]).resolve(); OUT.mkdir(parents=True, exist_ok=True)
NAME = P["name"]; T0 = time.time(); problems = []
def say(*a): print("MLO", *a, flush=True)
im = lambda m: importlib.import_module("bl_ext.user_default.sollumz." + m)
create_shader = im("ydr.shader_materials").create_shader; bh = im("tools.blenderhelper"); bound = im("tools.boundhelper"); dh = im("tools.drawablehelper")
cm = im("ybn.collision_materials"); SType = im("sollumz_properties").SollumType; LType = im("sollumz_properties").LightType
g.clear(); ROOMS = P["rooms"]; RID = {r: i for i, r in enumerate(ROOMS, 1)}

# ---------------------------------------------------------------- materials
def solid_dds(name, rgb):
    """Own 8x8 one-colour DXT1 texture. Embedded in the model, so nothing of the game's is shipped."""
    f = g.TEX / f"{name}.dds"; r, gr, b = (max(0, min(1, c)) for c in rgb); c = (int(r * 31 + .5) << 11) | (int(gr * 63 + .5) << 5) | int(b * 31 + .5)
    head = b"DDS " + struct.pack("<7I", 124, 0x81007, 8, 8, 32, 0, 1) + b"\0" * 44 + struct.pack("<2I4s5I", 32, 4, b"DXT1", 0, 0, 0, 0, 0) + struct.pack("<5I", 0x1000, 0, 0, 0, 0)
    f.write_bytes(head + struct.pack("<HHI", c, c, 0) * 4); return f

MATS = {}
def mat(key):
    if key not in MATS:
        d = P["materials"][key]; kind = d.get("kind", "default"); m = create_shader({"default": "default.sps", "emissive": "emissive.sps", "decal": "decal.sps", "cutout": "cutout.sps"}[kind]); m.name = key
        n = m.node_tree.nodes["DiffuseSampler"]
        if "color" in d:
            n.image = bpy.data.images.load(str(solid_dds(f"{NAME}_{key}", d["color"])), check_existing=True); n.texture_properties.embedded = True; txd = None
        else:
            txd = (d.get("txd") or g.WHERE.get(d["tex"].lower(), "")).lower(); img = g.image(d["tex"], txd)
            if img is None: sys.exit(f"MLO ERROR texture '{d['tex']}' is not in dictionary '{txd}'. Look it up with: catalog.py texture")
            n.image = img; n.texture_properties.embedded = False
        MATS[key] = (m, txd, d)
    return MATS[key]

# ---------------------------------------------------------------- geometry: everything becomes quads per room
quads, solid = [], []   # (room, pts, uvs, material)   /   (room, pts, collision kind)
def add(room, pts, normal, key, collide=True, uv=None):
    pts = [Vector(p) for p in pts]; n = Vector(normal)
    if (pts[1] - pts[0]).cross(pts[2] - pts[1]).dot(n) < 0: pts.reverse(); uv = uv and uv[::-1]
    d = P["materials"][key]; su, sv = d.get("scale", [2, 2])
    if uv is None:
        a = [abs(c) for c in n]
        if a[2] >= max(a[0], a[1]): uv = [(p.x / su, p.y / sv) for p in pts]
        elif a[0] > a[1]: uv = [(p.y / su, p.z / sv) for p in pts]
        else: uv = [(p.x / su, p.z / sv) for p in pts]
    quads.append((room, pts, uv, key))
    if collide: solid.append((room, pts, d.get("col", "CONCRETE")))

def obox(room, m, sx, sy, sz, key, collide=True):
    """Box centred on matrix m."""
    c = [m @ Vector((x * sx / 2, y * sy / 2, z * sz / 2)) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)]; r = m.to_3x3()
    for ids, n in (((0, 1, 3, 2), (0, 0, -1)), ((4, 5, 7, 6), (0, 0, 1)), ((0, 1, 5, 4), (0, -1, 0)), ((2, 3, 7, 6), (0, 1, 0)), ((0, 2, 6, 4), (-1, 0, 0)), ((1, 3, 7, 5), (1, 0, 0))):
        add(room, [c[i] for i in ids], r @ Vector(n), key, collide)

def repeats(e):
    r = e.get("repeat"); n, step = (r["n"], Vector(r["step"])) if r else (1, Vector((0, 0, 0)))
    return [step * i for i in range(n)]

SIDES = {"n": ("y", 1, (0, -1, 0)), "s": ("y", 0, (0, 1, 0)), "e": ("x", 1, (-1, 0, 0)), "w": ("x", 0, (1, 0, 0))}
OPP = {"n": "s", "s": "n", "e": "w", "w": "e"}
holes = {(r, s): [] for r in ROOMS for s in SIDES}; portals = []
for o in P.get("openings", []):
    a, b = o["rooms"]; s = o["side"]; u, z = o["at"], o["z"]
    if o.get("open", True): holes[a, s].append((*u, *z))
    if b != "limbo": holes[b, OPP[s]].append((*u, *z))
    ax, hi, _ = SIDES[s]; c0 = ROOMS[a]["max" if hi else "min"][0 if ax == "x" else 1]
    c1 = c0 if b == "limbo" else ROOMS[b]["min" if hi else "max"][0 if ax == "x" else 1]; mid = (c0 + c1) / 2
    pt = lambda v, h: (mid, v, h) if ax == "x" else (v, mid, h)
    portals.append((a, b, [pt(u[0], z[0]), pt(u[0], z[1]), pt(u[1], z[1]), pt(u[1], z[0])], Vector([(hi * 2 - 1) if k == ax else 0 for k in "xyz"])))
    if b != "limbo" and abs(c1 - c0) > 1e-4:  # line the doorway through the wall
        q = lambda c, v, h: (c, v, h) if ax == "x" else (v, c, h); f = o.get("frame") or next(iter(P["materials"])); e = (0, 1, 0) if ax == "x" else (1, 0, 0)
        add(a, [q(c0, u[0], z[0]), q(c1, u[0], z[0]), q(c1, u[0], z[1]), q(c0, u[0], z[1])], e, f); add(a, [q(c0, u[1], z[0]), q(c1, u[1], z[0]), q(c1, u[1], z[1]), q(c0, u[1], z[1])], [-v for v in e], f)
        add(a, [q(c0, u[0], z[1]), q(c1, u[0], z[1]), q(c1, u[1], z[1]), q(c0, u[1], z[1])], (0, 0, -1), f); add(a, [q(c0, u[0], z[0]), q(c1, u[0], z[0]), q(c1, u[1], z[0]), q(c0, u[1], z[0])], (0, 0, 1), o.get("sill", ROOMS[a].get("floor", f)))
for r, d in ROOMS.items():
    (x0, y0, z0), (x1, y1, z1) = d["min"], d["max"]
    if d.get("floor"): add(r, [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, 1), d["floor"])
    if d.get("ceiling"): add(r, [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, -1), d["ceiling"])
    for s, (ax, hi, n) in SIDES.items():
        w = d.get("walls"); w = w.get(s) if isinstance(w, dict) else w
        if not w: continue
        bands = w if isinstance(w, list) else [[z1, w]]   # [[top height, material], ...] from the floor up
        c = (x1 if hi else x0) if ax == "x" else (y1 if hi else y0); lo, up = (y0, y1) if ax == "x" else (x0, x1); hs = holes[r, s]
        us = sorted({lo, up, *(v for h in hs for v in h[:2] if lo < v < up)}); zs = sorted({z0, z1, *(b[0] for b in bands if z0 < b[0] < z1), *(v for h in hs for v in h[2:] if z0 < v < z1)})
        for ua, ub in zip(us, us[1:]):
            for za, zb in zip(zs, zs[1:]):
                um, zm = (ua + ub) / 2, (za + zb) / 2
                if any(h[0] < um < h[1] and h[2] < zm < h[3] for h in hs): continue
                k = next((b[1] for b in bands if zm < b[0]), bands[-1][1]); q = lambda v, h: (c, v, h) if ax == "x" else (v, c, h)
                add(r, [q(ua, za), q(ub, za), q(ub, zb), q(ua, zb)], n, k)
for e in P.get("quads", []):
    v = [Vector(p) for p in e["pts"]]; n = Vector(e["normal"]) if "normal" in e else (v[1] - v[0]).cross(v[2] - v[1]); add(e["room"], v, n, e["mat"], e.get("collide", True), e.get("uv"))
    if e.get("both"): add(e["room"], v, -n, e["mat"], False, e.get("uv"))
for e in P.get("boxes", []):
    lo, hi = Vector(e["min"]), Vector(e["max"])
    for d in repeats(e): obox(e["room"], Matrix.Translation((lo + hi) / 2 + d) @ Matrix.Rotation(radians(e.get("yaw", 0)), 4, "Z"), *(hi - lo), e["mat"], e.get("collide", True))
for e in P.get("beams", []):   # a square bar between two points: rails, rafters, trusses, hoses, floor lines
    for d in repeats(e):
        pts = [Vector(p) + d for p in e["pts"]]
        for a, b in zip(pts, pts[1:]):
            v = b - a; m = Matrix.Translation((a + b) / 2) @ v.to_track_quat("X", "Z").to_matrix().to_4x4(); obox(e["room"], m, v.length + e.get("overlap", 0), e["w"], e.get("h", e["w"]), e["mat"], e.get("collide", False))
for e in P.get("decals", []):  # flat picture: wall (yaw = the way it faces, 0 = south) or floor
    w, h = e["size"]; m = Matrix.Translation(Vector(e["p"])) @ Matrix.Rotation(radians(e.get("yaw", 0)), 4, "Z")
    if e.get("floor"): c, n = [(-w / 2, -h / 2, .004), (w / 2, -h / 2, .004), (w / 2, h / 2, .004), (-w / 2, h / 2, .004)], (0, 0, 1)
    else: c, n = [(-w / 2, -.012, -h / 2), (w / 2, -.012, -h / 2), (w / 2, -.012, h / 2), (-w / 2, -.012, h / 2)], (0, -1, 0)
    u0, v0, u1, v1 = e.get("uv", [0, 0, 1, 1]); add(e["room"], [m @ Vector(p) for p in c], m.to_3x3() @ Vector(n), e["mat"], False, [(u0, 1 - v1), (u1, 1 - v1), (u1, 1 - v0), (u0, 1 - v0)])
for e in P.get("discs", []):   # round sign or floor grate
    m = Matrix.Translation(Vector(e["p"])) @ Matrix.Rotation(radians(e.get("yaw", 0)), 4, "Z") @ (Matrix() if e.get("floor") else Matrix.Rotation(radians(90), 4, "X")); n = 24
    c = [m @ Vector((e["r"] * cos(2 * pi * i / n), e["r"] * sin(2 * pi * i / n), 0)) for i in range(n)]
    for i in range(0, n, 2): add(e["room"], [m.translation, c[i], c[i + 1], c[(i + 2) % n]], m.to_3x3() @ Vector((0, 0, 1)), e["mat"], False)
texts = []
for e in P.get("texts", []):   # raised letters
    cu = bpy.data.curves.new("t", "FONT"); cu.body = e["text"]; cu.align_x = "CENTER"; cu.align_y = "CENTER"; cu.extrude = e.get("depth", .12) / 2; cu.resolution_u = 2; cu.space_character = e.get("spacing", 1.05); cu.offset = e.get("bold", 0)
    o = bpy.data.objects.new("t", cu); bpy.context.collection.objects.link(o); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o); bpy.data.objects.remove(o)
    h = max(v.co.y for v in me.vertices) - min(v.co.y for v in me.vertices); wd = max(v.co.x for v in me.vertices) - min(v.co.x for v in me.vertices); k = e["height"] / h; kx = e["width"] / wd if "width" in e else k
    m = Matrix.Translation(Vector(e["p"])) @ Matrix.Rotation(radians(e.get("yaw", 0)), 4, "Z") @ Matrix.Rotation(radians(90), 4, "X") @ Matrix.Diagonal((kx, k, 1, 1)); me.transform(m); texts.append((e["room"], me, e["mat"]))

# ---------------------------------------------------------------- meshes
def finish(me, uvs):
    lay = me.uv_layers.new(name="UVMap 0"); lay.data.foreach_set("uv", [c for u in uvs for c in u])
    col = me.color_attributes.new("Color 1", "BYTE_COLOR", "CORNER"); col.data.foreach_set("color_srgb", [0.0, P.get("ambient", 0.35), 0.0, 1.0] * len(me.loops))
def mesh(name, items, get_mat):
    vs = [v for it in items for v in it[1]]; me = bpy.data.meshes.new(name); me.from_pydata(vs, [], [(i, i + 1, i + 2, i + 3) for i in range(0, len(vs), 4)]); keys = []
    for f, it in zip(me.polygons, items):
        if it[-1] not in keys: keys.append(it[-1]); me.materials.append(get_mat(it[-1], it[0]))
        f.material_index = keys.index(it[-1])
    return me
groups = {}
for it in quads: groups.setdefault((it[0], mat(it[3])[1]), []).append(it)      # one model per room and texture dictionary
loose = {}
for r, me, k in texts: loose.setdefault((r, mat(k)[1]), []).append((me, k))
default_txd = {r: next((t for (rr, t) in groups if rr == r and t), "") for r in ROOMS}
for k in [k for k in [*groups, *loose] if k[1] is None]:                         # own colours carry their texture: join any model of that room
    to = (k[0], default_txd[k[0]])
    if k in groups: groups.setdefault(to, []).extend(groups.pop(k))
    if k in loose: loose.setdefault(to, []).extend(loose.pop(k))
drawables = []; first = {}
for i, key in enumerate(sorted({*groups, *loose}, key=str)):
    room, txd = key; its = groups.get(key, []); nm = f"{NAME}_{room}_{i:02d}"; me = mesh(nm, its, lambda k, r: mat(k)[0]); finish(me, [u for it in its for u in it[2]])
    o = bpy.data.objects.new(nm, me); bpy.context.collection.objects.link(o); parts = [o]
    for tm, k in loose.get(key, []):
        tm.materials.clear(); tm.materials.append(mat(k)[0]); finish(tm, [(.5, .5)] * len(tm.loops)); t = bpy.data.objects.new("t", tm); bpy.context.collection.objects.link(t); parts.append(t)
    if len(parts) > 1:
        with bpy.context.temp_override(active_object=o, selected_editable_objects=parts): bpy.ops.object.join()
    if len(o.data.loops) > 60000: problems.append(f"{nm} has {len(o.data.loops)} corners; split the room")
    d = dh.convert_obj_to_drawable(o); d.name = nm; drawables.append((d, room, txd or "")); first.setdefault(room, d)
say("models", len(drawables), "quads", len(quads), "collision faces", len(solid))

lights = []
for e in P.get("lights", []):
    for d in repeats(e):
        p = Vector(e["p"]) + d; lights.append((p, e)); ld = bpy.data.lights.new("light", "POINT"); ld.sollum_type = LType.POINT
        lo = bh.create_blender_object(SType.LIGHT, "light", ld); lo.parent = first[e["room"]]; lo.location = p; ld.color = e.get("color", [1, .93, .82])
        lp = ld.light_properties
        for k, v in (("intensity", e.get("intensity", 6)), ("falloff", e.get("falloff", 7)), ("falloff_exponent", e.get("exponent", 32))): setattr(ld if hasattr(ld, k) else lp, k, v)
        if hasattr(ld, "time_flags"): ld.time_flags.total = str((1 << 24) - 1)

IDX = {m.name: i for i, m in enumerate(cm.collisionmats)}; CM = {}
def col_mat(kind, room):
    k = (kind, room)
    if k not in CM:
        if kind not in IDX: sys.exit(f"MLO ERROR unknown collision kind '{kind}'")
        CM[k] = cm.create_collision_material_from_index(IDX[kind]); CM[k].collision_properties.room_id = RID[room]
    return CM[k]
sol = [(r, pts, (k, r)) for r, pts, k in solid]; cme = mesh(NAME + "_col", sol, lambda k, r: col_mat(*k)); co = bpy.data.objects.new(NAME + "_col", cme); bpy.context.collection.objects.link(co)
comp = bound.convert_objs_to_single_composite([co], SType.BOUND_GEOMETRYBVH, "General (Default)"); comp.name = NAME

# ---------------------------------------------------------------- props: `p` is where the base stands, the model's own offset is added here
ents = []
for e in P.get("props", []):
    m = e["m"].lower(); c = g.CAT["props"].get(m)
    if not c or m not in g.CAT["ydr"]: problems.append(f"prop '{m}' is not in the game"); continue
    if e["room"] not in ROOMS: problems.append(f"prop '{m}' names unknown room '{e['room']}'"); continue
    for d in repeats(e):
        p = Vector(e["p"]) + d; q = Quaternion((0, 0, 1), radians(e.get("yaw", 0)))
        if e.get("tilt"): q = q @ Quaternion((1, 0, 0), radians(e["tilt"][0])) @ Quaternion((0, 1, 0), radians(e["tilt"][1]))
        cs = [q @ Vector((x, y, z)) for x in (c[0][0], c[1][0]) for y in (c[0][1], c[1][1]) for z in (c[0][2], c[1][2])]
        if e.get("anchor", "base") == "base": p = p - Vector((0, 0, min(v.z for v in cs)))
        lo, hi = ROOMS[e["room"]]["min"], ROOMS[e["room"]]["max"]
        for ax in range(2):
            over = max(lo[ax] - min((p + v)[ax] for v in cs), max((p + v)[ax] for v in cs) - hi[ax])
            if over > .12: problems.append(f"prop '{m}' at {[round(v, 1) for v in e['p']]} sticks {over:.2f} m through the {'xy'[ax]} wall of {e['room']}")
        ents.append((m, p, q, e["room"]))
say("props", len(ents), "kinds", len({e[0] for e in ents}))

if "export" in args:
    S = bpy.ops.sollumz; S.createytyp(); y = bpy.context.scene.ytyps[0]; y.name = NAME
    for d, room, txd in drawables:
        a = y.new_archetype(); a.type = "sollumz_archetype_base"; a.name = d.name; a.asset = d; a.texture_dictionary = txd; a.lod_dist = 120; a.flags.total = "32"
    m = y.new_archetype(); m.type = "sollumz_archetype_mlo"; m.asset = comp; m.name = NAME; m.asset_name = NAME; m.physics_dictionary = NAME; m.asset_type = "sollumz_asset_assetless"; m.lod_dist = 120; m.hd_texture_dist = 5
    S.createlimboroom(); assert m.rooms[0].name == "limbo"; m.rooms[0].flags.total = "96"; ids = {"limbo": m.rooms[0].id}
    for r, d in ROOMS.items(): n = m.new_room(); n.name = r; n.bb_min = d["min"]; n.bb_max = d["max"]; n.timecycle = d.get("timecycle", ""); n.flags.total = "96"; ids[r] = n.id
    for a, b, c, out in portals:  # corners ordered so the portal looks from a to b
        if (Vector(c[1]) - Vector(c[0])).cross(Vector(c[2]) - Vector(c[1])).dot(out) < 0: c = c[::-1]
        q = m.new_portal(); q.corner1, q.corner2, q.corner3, q.corner4 = c; q.room_from_id = str(ids[a]); q.room_to_id = str(ids[b]); q.flags.total = "64"
    def ent(n, p, q, room): e = m.new_entity(); e.archetype_name = n; e.position = p; e.rotation = q; e.attached_room_id = str(ids[room]); e.lod_dist = -1; e.flags.total = "1572864"
    for d, room, _ in drawables: ent(d.name, (0, 0, 0), Quaternion(), room)
    for e in ents: ent(*e)
    bpy.context.view_layer.update()
    for o in bpy.data.objects: o.select_set(o is comp or any(o is d for d, *_ in drawables))
    bpy.context.view_layer.objects.active = comp; ex = OUT / "files"; ex.mkdir(exist_ok=True)
    S.export_assets(directory=str(ex), direct_export=True, use_custom_settings=True, target_formats={"NATIVE"}, target_versions={"GEN8"}, limit_to_selected=True, export_ytyps=True, export_ytyps_include="ALL")
    done = {f.name: f for f in ex.rglob("*") if f.is_file()}
    for want in [NAME + ".ybn", NAME + ".ytyp", *(d.name + ".ydr" for d, *_ in drawables)]:
        if want not in done: problems.append(f"{want} was not exported")
    for n, f in done.items():
        if n.endswith(".ydr"):
            for sh in g.try_load_asset(f).shader_group.shaders:
                if not all(q.value for q in sh.parameters if q.name.lower() == "diffusesampler"): problems.append(f"{n} has a surface without a texture name")
    ext = sum(b == "limbo" for _, b, *_ in portals); linked = {r for a, b, *_ in portals for r in (a, b)}
    for r in ROOMS:
        if r not in linked: problems.append(f"room '{r}' has no opening: it will not be drawn")
    if not ext: problems.append("no opening leads to 'limbo' (outside)")
    if len(ROOMS) > 31: problems.append("more than 31 rooms")
    (OUT / "info.json").write_text(json.dumps({"name": NAME, "exitPortals": ext, "propTypes": sorted({g.CAT["props"][e[0]][3] for e in ents}), "min": [min(d["min"][i] for d in ROOMS.values()) for i in range(3)], "max": [max(d["max"][i] for d in ROOMS.values()) for i in range(3)], "files": sorted(done), "problems": problems}, indent=1))
    say("exported", len(done), "files")

rend = next((a for a in args if a.startswith("render")), None)
if rend:
    comp.hide_render = True; [setattr(o, "hide_render", True) for o in comp.children_recursive]
    for m, p, q, _ in ents: g.place(m, Matrix.Translation(p) @ q.to_matrix().to_4x4())
    for o in [o for o in bpy.data.objects if o.type == "LIGHT"]: o.hide_render = True
    R = P.get("render", {}); gain = R.get("light", 9)
    for p, e in lights: l = g.light(p, e.get("intensity", 6) * gain, e.get("color", [1, .93, .82]), e.get("size", .8)); l.data.shape = "DISK"
    cam = g.setup_render(R.get("w", 1280), R.get("h", 660), R.get("samples", 24), R.get("world", .06)); bpy.context.scene.view_settings.exposure = R.get("exposure", 0)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / f"{NAME}.blend")); only = rend.split("=")[1].split(",") if "=" in rend else None
    for c in P.get("cameras", []):
        if only is None or c["name"] in only: g.shoot(cam, c["p"], c["target"], c.get("fov", 75), OUT / f"{c['name']}.png", c.get("clip", .05), c.get("ortho"))
for x in problems[:40]: say("PROBLEM", x)
say("done in", round(time.time() - T0), "s with", len(problems), "problems")

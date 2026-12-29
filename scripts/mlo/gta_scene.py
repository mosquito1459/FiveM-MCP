"""Blender helpers shared by the MLO scripts: load GTA models with their textures, place copies, render. Needs catalog.py's index."""
import bpy, sys
import numpy as np
from math import radians
from pathlib import Path
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).parent))
import catalog
from szio import VPath
from szio.gta5 import try_load_asset

CAT = catalog.load()
TEX = catalog.CACHE.parent / "tex"; TEX.mkdir(parents=True, exist_ok=True)
_images, _dicts, _protos, _mats, MISSING = {}, {}, {}, {}, set()
WHERE = {t.lower(): d for d, ts in CAT["tex"].items() for t in ts}  # texture -> a dictionary that has it (models may use a parent dictionary)


def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)


def _data(t):
    d = getattr(t, "data", None)
    return d.read_bytes() if hasattr(d, "read_bytes") else d.read() if hasattr(d, "read") else d


def dictionary(txd: str) -> dict:
    """Texture name -> texture, for one dictionary ('' or unknown -> empty)."""
    txd = (txd or "").lower()
    if txd not in _dicts:
        p = CAT["ytd"].get(txd); out = {}
        if p:
            try: tx = try_load_asset(VPath(p)).textures; out = {k.lower(): v for k, v in (tx.items() if isinstance(tx, dict) else [(t.name, t) for t in tx])}
            except Exception as e: print("texture dictionary not readable:", txd, e)
        _dicts[txd] = out
    return _dicts[txd]


def image(name: str, txd: str):
    """Blender image whose file is called <name>.dds: Sollumz takes the exported texture name from the file name."""
    key = name.lower()
    if key not in _images:
        t = dictionary(txd).get(key) or dictionary(WHERE.get(key, "")).get(key)
        if t is None: return None
        f = TEX / f"{key}.dds"
        if not f.is_file(): f.write_bytes(_data(t))
        _images[key] = bpy.data.images.load(str(f))
    return _images[key]


def material(tex: str, txd: str, preset: str, embedded=None):
    """Light preview material: the diffuse texture plus the few shader kinds that change how a surface looks."""
    kind = next((k for k in ("glass", "emissive", "decal", "cutout", "alpha") if k in preset), "")
    key = (tex.lower(), kind)
    if key in _mats: return _mats[key]
    img = None
    if tex:
        t = (embedded or {}).get(tex) or next((v for k, v in (embedded or {}).items() if k.lower() == tex.lower()), None)
        if t is not None and tex.lower() not in _images:
            f = TEX / f"{tex.lower()}.dds"
            if not f.is_file(): f.write_bytes(_data(t))
            _images[tex.lower()] = bpy.data.images.load(str(f))
        img = image(tex, txd)
        if img is None: MISSING.add(tex)
    m = bpy.data.materials.new(tex or preset or "plain"); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.75
    if img:
        n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; nt.links.new(n.outputs["Color"], b.inputs["Base Color"])
        if kind in ("decal", "cutout", "alpha", "glass"): nt.links.new(n.outputs["Alpha"], b.inputs["Alpha"])
        if kind == "emissive": nt.links.new(n.outputs["Color"], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = 3.0
    elif kind == "glass": b.inputs["Alpha"].default_value = 0.15
    else: b.inputs["Base Color"].default_value = (0.4, 0.4, 0.4, 1)
    _mats[key] = m
    return m


def model(name: str):
    """Preview mesh of a GTA model at full detail (read straight from the game file, cached), or None."""
    name = name.lower()
    if name in _protos: return _protos[name]
    me, path = None, CAT["ydr"].get(name)
    if path:
        try:
            a = try_load_asset(VPath(path)); a = getattr(a, "drawable", None) or a
            txd = CAT["props"].get(name, [0, 0, ""])[2]; sg = a.shader_group; mats = []
            for sh in sg.shaders:
                diff = next((p.value for p in sh.parameters if p.name.lower() == "diffusesampler" and isinstance(p.value, str)), "") or ""
                mats.append(material(diff, txd, (sh.preset_filename or "").lower(), sg.embedded_textures))
            V, F, U, M = [], [], [], []; base = 0
            lod = next(iter(a.models.values()))
            for g in (g for m in lod for g in m.geometries):
                v = g.vertex_buffer; tri = np.asarray(g.index_buffer, dtype=np.int64).reshape(-1, 3)
                V.append(np.asarray(v["Position"], dtype=np.float32)); F.append(tri + base); base += len(v)
                uv = np.asarray(v["TexCoord0"], dtype=np.float32).copy() if "TexCoord0" in v.dtype.names else np.zeros((len(v), 2), np.float32)
                uv[:, 1] = 1 - uv[:, 1]; U.append(uv); M.append(np.full(len(tri), g.shader_index, np.int32))
            V, F, U, M = (np.concatenate(x) for x in (V, F, U, M))
            me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel())
            me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.ravel().astype(np.int32))
            me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
            for m in mats: me.materials.append(m)
            me.polygons.foreach_set("material_index", M); me.uv_layers.new(name="UVMap").data.foreach_set("uv", U[F.ravel()].ravel())
            me.update(calc_edges=True); me.validate()
        except Exception as e: print("model not readable:", name, type(e).__name__, str(e)[:120]); me = None
    _protos[name] = me
    return me


def place(name: str, matrix: Matrix):
    """Copy of a model at `matrix`; None when the model is missing."""
    me = model(name)
    if me is None: return None
    o = bpy.data.objects.new(name, me); o.matrix_world = matrix; bpy.context.collection.objects.link(o); return o


def at(pos, yaw=0.0, quat=None):
    return Matrix.Translation(Vector(pos)) @ (Quaternion(quat).to_matrix().to_4x4() if quat is not None else Matrix.Rotation(radians(yaw), 4, "Z"))


def light(pos, power, color=(1, 0.93, 0.82), size=1.2):
    l = bpy.data.lights.new("l", "AREA"); l.energy = power; l.size = size; l.color = color
    o = bpy.data.objects.new("l", l); o.location = pos; bpy.context.collection.objects.link(o); return o


def setup_render(w=1280, h=720, samples=32, world=0.15):
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = samples; s.cycles.use_denoising = True
    s.cycles.max_bounces = 4; s.render.resolution_x, s.render.resolution_y = w, h; s.view_settings.view_transform = "Standard"
    wd = bpy.data.worlds.new("w"); wd.use_nodes = True; wd.node_tree.nodes["Background"].inputs[1].default_value = world; s.world = wd
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "CUDA"; pr.get_devices()
        for d in pr.devices: d.use = d.type == "CUDA"
        s.cycles.device = "GPU"
    except Exception as e: print("rendering on CPU:", e)
    cam = bpy.data.cameras.new("c"); cam.lens_unit = "FOV"; o = bpy.data.objects.new("c", cam); bpy.context.collection.objects.link(o); s.camera = o
    return o


def shoot(cam, pos, target, fov, path, clip=0.05, ortho=None):
    cam.location = pos; cam.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO" if ortho else "PERSP"; cam.data.clip_start = clip; cam.data.clip_end = 500
    if ortho: cam.data.ortho_scale = ortho
    else: cam.data.angle = radians(fov)
    bpy.context.scene.render.filepath = str(path); bpy.ops.render.render(write_still=True); print("rendered", path, flush=True)

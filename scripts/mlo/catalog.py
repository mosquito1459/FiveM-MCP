"""Index of every GTA V prop (name, size, textures, file) and every texture that can dress a room, read from the installed game. Read-only.

  <blender python> catalog.py build                     index the game once (about a minute, several processes)
  <blender python> catalog.py props   "tool.*chest" 40  props whose name matches, with size in metres
  <blender python> catalog.py texture "brick" 40        textures whose name matches, with their dictionary
  <blender python> catalog.py txd     v_carmod          every texture in one dictionary

Run it with Blender's own python.exe (…/4.2/python/bin/python.exe); it finds Sollumz' szio by itself.
"""
import glob, json, os, re, sys, time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

for d in glob.glob(os.path.join(os.environ.get("BLENDER_USER_RESOURCES") or os.path.expandvars(r"%APPDATA%\Blender Foundation\Blender\*"),
                                r"extensions\.user\user_default\sollumz\lib\python3.*\site-packages")):
    if f"python3.{sys.version_info[1]}" in d and d not in sys.path: sys.path.insert(0, d)

CACHE = Path(os.environ.get("FIVEM_MCP_CACHE") or Path.home() / ".fivem-mcp" / "cache" / "gta-catalog.json")


def game_dir() -> Path:
    if os.environ.get("GTA_PATH"): return Path(os.environ["GTA_PATH"])
    ini = Path(os.path.expandvars(r"%LOCALAPPDATA%\FiveM\FiveM.app\CitizenFX.ini")).read_text(encoding="utf8", errors="ignore")
    return Path(re.search(r"^IVPath=(.+)$", ini, re.M).group(1).strip())


SKIP = re.compile(r"vehicle|ped|weapon|cutscene|scaleform|cloud|skydome|script_txds|/cuts|_lod", re.I)  # dictionaries that never dress a room


def scan(rpf: str) -> dict:
    """One archive -> props from its .ytyp files, model paths, texture dictionary paths, and texture names."""
    from szio import VPath
    from szio.gta5 import try_load_asset
    out = {"props": {}, "ydr": {}, "ytd": {}, "tex": {}}
    for f in VPath(rpf).rglob("*"):
        n = f.name.lower(); stem, _, ext = n.rpartition(".")
        if ext in ("ydr", "yft"): out["ydr"][stem] = str(f)
        elif ext == "ytd":
            out["ytd"][stem] = str(f)
            if "+hi" not in n and not SKIP.search(str(f)):
                try: tx = try_load_asset(f).textures; out["tex"][stem] = sorted(tx if isinstance(tx, dict) else [t.name for t in tx])
                except Exception: pass
        elif ext == "ytyp":
            try: arcs = try_load_asset(f).archetypes
            except Exception: continue
            for a in arcs:
                if a.type.name == "MLO": continue
                out["props"][a.name.lower()] = [[round(float(v), 3) for v in a.bb_min], [round(float(v), 3) for v in a.bb_max], (a.texture_dictionary or "").lower(), stem]
    return out


def build():
    t0 = time.time(); g = game_dir()
    rpfs = sorted(map(str, g.glob("x64*.rpf"))) + sorted(map(str, (g / "update" / "x64" / "dlcpacks").glob("*/dlc*.rpf")))
    cat = {"game": str(g), "props": {}, "ydr": {}, "ytd": {}, "tex": {}}
    with ProcessPoolExecutor(max_workers=max(2, min(6, (os.cpu_count() or 4) // 2))) as ex:  # leave the PC usable
        jobs = {ex.submit(scan, r): r for r in rpfs}
        for j in as_completed(jobs):
            try: r = j.result()
            except Exception as e: print("skipped", jobs[j], e); continue
            for k in ("props", "ydr", "ytd", "tex"): cat[k].update(r[k])
    CACHE.parent.mkdir(parents=True, exist_ok=True); CACHE.write_text(json.dumps(cat))
    print(f"{len(cat['props'])} props, {len(cat['ydr'])} models, {len(cat['ytd'])} dictionaries, {sum(map(len, cat['tex'].values()))} textures in {time.time() - t0:.0f}s -> {CACHE}")


def load() -> dict:
    if not CACHE.is_file(): sys.exit("No catalog yet. Run: catalog.py build")
    return json.loads(CACHE.read_text())


def size(p): return [round(b - a, 2) for a, b in zip(p[0], p[1])]


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "build": build()
    elif cmd == "props":
        c = load(); rx = re.compile(sys.argv[2], re.I); hits = sorted(n for n in c["props"] if rx.search(n) and n in c["ydr"])
        for n in hits[: int(sys.argv[3]) if len(sys.argv) > 3 else 60]: print(f"{n}  size {size(c['props'][n])}  floor offset {-c['props'][n][0][2]:.2f}")
        print(len(hits), "found")
    elif cmd == "texture":
        c = load(); rx = re.compile(sys.argv[2], re.I); hits = [(t, d) for d, ts in sorted(c["tex"].items()) for t in ts if rx.search(t)]
        for t, d in hits[: int(sys.argv[3]) if len(sys.argv) > 3 else 60]: print(f"{t}  in {d}")
        print(len(hits), "found")
    elif cmd == "txd": print("\n".join(load()["tex"].get(sys.argv[2].lower(), ["unknown dictionary"])))
    else: print(__doc__)

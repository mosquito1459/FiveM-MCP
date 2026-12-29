"""Example: a Benny's-style garage read from seven photos. Run it to write the plan:  python bennys_plan.py plan.json
x = east, y = north, z = up, metres. The hall is 34 x 22 m; the sign hangs on the north mezzanine."""
import json, math, sys
P = {"name": "bz_bennys", "ambient": 0.3, "materials": {}, "rooms": {}, "openings": [], "quads": [], "boxes": [], "beams": [], "decals": [], "texts": [], "discs": [], "lights": [], "props": [], "cameras": []}
M = P["materials"]
def tex(k, t, sc=2, col="CONCRETE", kind="default", **o): M[k] = {"tex": t, "scale": [sc, sc] if not isinstance(sc, list) else sc, "col": col, "kind": kind, **o}
def rgb(k, c, col="METAL_SOLID_SMALL", kind="default"): M[k] = {"color": c, "col": col, "kind": kind}
tex("brick", "gz_rsd_dr_brick01a", 1.6, "BRICK"); tex("floor", "im_concrete27_grey", 6); tex("roof", "im_concrete27_grey", 5)
tex("steel", "gz_v_cs_darkmetal", 1.5, "METAL_SOLID_MEDIUM"); tex("olive", "dlc21_int_floor_paintedconc_01", 3, "PLASTER_SOLID"); tex("plaster", "bat_conc_clean", 3, "PLASTER_SOLID")
tex("mural", "graffiti_east_la_0001b", 2.6, "PLASTER_SOLID"); tex("roller", "gz_dlc_mod_metalcorr01", 1.5, "METAL_SOLID_MEDIUM")
tex("bennygraf", "gz_dlc_mod_bennys03gz_dlc_mod_bennys03_a", kind="decal"); tex("cargraf", "gz_dlc_mod_graf_customs5gz_dlc_mod_graf_customs5_a", kind="decal"); tex("graf", "dt1_00_rsn_cmk_graf01dt1_00_rsn_cmk_graf01_a", kind="decal")
tex("posters", "x18_carposters2"); tex("brands", "gz_dlc_mod_brands02"); tex("ramp", "gz_v_cm_jackramp02", 1, "METAL_SOLID_MEDIUM"); tex("stickers", "gz_v_ta_posters04gz_v_ta_posters04_a", kind="decal"); tex("skid", "et_tyreskid01et_tyreskid01_a", kind="decal"); tex("cracks", "ah_jd_cracks_decalah_jd_cracks_decal_alpha", kind="decal")
rgb("navy", [.055, .085, .15]); rgb("line", [.80, .82, .80], "CONCRETE"); rgb("white", [.70, .74, .75], "PLASTER_SOLID"); rgb("darkdoor", [.13, .14, .15]); rgb("black", [.03, .03, .035]); rgb("rubber", [.05, .05, .055]); rgb("hosered", [.45, .02, .03]); rgb("hoseblue", [.03, .04, .20])
rgb("signred", [1, .10, .08], kind="emissive"); rgb("signwhite", [1, .95, .85], kind="emissive"); rgb("day", [.62, .70, .72], kind="emissive"); rgb("tube", [.92, .97, 1], kind="emissive"); rgb("autored", [.50, .02, .03]); rgb("court", [.30, .08, .38]); rgb("glassdark", [.07, .08, .09]); rgb("blue", [.10, .36, .66]); rgb("cream", [.50, .49, .38]); rgb("shelfwhite", [.62, .64, .66]); rgb("chrome", [.45, .47, .5]); rgb("grate", [.16, .16, .165])

W, D, WALL, RIDGE = 34, 22, 6.2, 9.3; MZ = 3.35
R = P["rooms"]; tone = [[2.15, "olive"], [3.2, "plaster"]]
R["hall"] = {"min": [0, 0, 0], "max": [W, D, 9.6], "floor": "floor", "walls": {"n": "brick", "s": "brick", "e": "brick", "w": [[3.1, "plaster"], [9.6, "brick"]]}, "timecycle": "v_recycle_dark"}
R["booth"] = {"min": [-7.2, 9.3, 0], "max": [-.2, 14.4, 3.2], "floor": "floor", "ceiling": "white", "walls": "white", "timecycle": "v_recycle_dark"}
R["storage"] = {"min": [-7.2, 0, 0], "max": [-.2, 9.1, 3.2], "floor": "floor", "ceiling": "roof", "walls": tone, "timecycle": "v_recycle_dark"}
R["office"] = {"min": [-15.2, 0, 0], "max": [-7.4, 7, 3.2], "floor": "floor", "ceiling": "roof", "walls": tone, "timecycle": "v_recycle_dark"}
R["lockers"] = {"min": [-15.2, 7.2, 0], "max": [-7.4, 14.4, 3.2], "floor": "floor", "ceiling": "roof", "walls": tone, "timecycle": "v_recycle_dark"}
def op(a, b, side, u, z, **k): P["openings"].append({"rooms": [a, b], "side": side, "at": u, "z": z, "frame": "steel", **k})
op("hall", "booth", "w", [9.7, 14.0], [0, 2.95]); op("hall", "storage", "w", [7.5, 8.6], [0, 2.2]); op("storage", "office", "w", [5.7, 6.8], [0, 2.2]); op("office", "lockers", "n", [-9.2, -8.1], [0, 2.2]); op("hall", "limbo", "s", [13.5, 17.5], [0, 3.9], open=False)
def box(a, b, mat, room="hall", **k): P["boxes"].append({"room": room, "min": a, "max": b, "mat": mat, **k})
def beam(pts, w, mat, room="hall", **k): P["beams"].append({"room": room, "pts": pts, "w": w, "mat": mat, **k})
def quad(pts, mat, normal, room="hall", **k): P["quads"].append({"room": room, "pts": pts, "mat": mat, "normal": normal, **k})
def decal(m, x, y, z, w, h, yaw=0, room="hall", uv=None, floor=False): P["decals"].append({"room": room, "mat": m, "p": [x, y, z], "size": [w, h], "yaw": yaw, **({"uv": uv} if uv else {}), **({"floor": True} if floor else {})})
def prop(m, x, y, z=0, yaw=0, room="hall", **k): P["props"].append({"m": m, "p": [x, y, z], "yaw": yaw, "room": room, **k})
def light(x, y, z, i=6, f=8, c=(.90, .97, 1), room="hall", **k): P["lights"].append({"room": room, "p": [x, y, z], "intensity": i, "falloff": f, "color": list(c), **k})
def graf(col, row, x, y, z, w, yaw=0, room="hall"): decal("graf", x, y, z, w, w * .34, yaw, room, [col * .5 + .01, row / 6 + .005, col * .5 + .49, (row + 1) / 6 - .005])
N, S, E, WW = 0, 180, -90, 90   # yaw of a thing standing against that wall and facing the room

# --- roof: two slopes and a raised, glazed ridge along the hall
S0, N0, EAVE = 8.5, 13.5, 7.6
quad([[0, 0, WALL], [W, 0, WALL], [W, S0, EAVE], [0, S0, EAVE]], "roof", [0, 0, -1]); quad([[0, D, WALL], [W, D, WALL], [W, N0, EAVE], [0, N0, EAVE]], "roof", [0, 0, -1]); quad([[0, S0, RIDGE], [W, S0, RIDGE], [W, N0, RIDGE], [0, N0, RIDGE]], "roof", [0, 0, -1])
for y, n in ((S0, 1), (N0, -1)):
    quad([[0, y, EAVE], [W, y, EAVE], [W, y, RIDGE], [0, y, RIDGE]], "brick", [0, n, 0]); quad([[1, y + n * .02, 8.1], [W - 1, y + n * .02, 8.1], [W - 1, y + n * .02, 9.05], [1, y + n * .02, 9.05]], "day", [0, n, 0], collide=False)
    beam([[1, y + n * .05, 8.1], [1, y + n * .05, 9.05]], .05, "black", repeat={"n": 65, "step": [.5, 0, 0]}); beam([[1, y + n * .05, 8.57], [W - 1, y + n * .05, 8.57]], .05, "black")
    beam([[0, y, EAVE - .15], [W, y, EAVE - .15]], .32, "steel", h=.4)
for i in range(1, 5): beam([[0, i * 1.7, WALL + (EAVE - WALL) * i * 1.7 / S0 - .08], [W, i * 1.7, WALL + (EAVE - WALL) * i * 1.7 / S0 - .08]], .1, "steel", h=.14); beam([[0, D - i * 1.7, WALL + (EAVE - WALL) * i * 1.7 / S0 - .08], [W, D - i * 1.7, WALL + (EAVE - WALL) * i * 1.7 / S0 - .08]], .1, "steel", h=.14)
for i in range(1, 9):
    x = i * 3.8; beam([[x, 0, WALL - .12], [x, S0, EAVE - .15]], .18, "steel", h=.24); beam([[x, D, WALL - .12], [x, N0, EAVE - .15]], .18, "steel", h=.24)
    beam([[x, S0, EAVE - .1], [x, N0, EAVE - .1]], .12, "steel"); beam([[x, S0, EAVE], [x, 11, RIDGE - .1], [x, N0, EAVE]], .09, "steel"); beam([[x, 11, EAVE - .1], [x, 11, RIDGE]], .09, "steel"); beam([[x, 9.75, EAVE - .1], [x, 9.75, 8.4]], .07, "steel"); beam([[x, 12.25, EAVE - .1], [x, 12.25, 8.4]], .07, "steel")
box([0, 0, WALL - .55], [W, .25, WALL], "plaster", collide=False); box([0, D - .25, WALL - .55], [W, D, WALL], "plaster", collide=False)
for x, y in ((11, 16.3), (24.6, 17.1), (12.3, 8.5), (23.2, 8.5), (.25, 8.5), (.25, 13.5 + 1.2), (33.75, 8.5), (33.75, 13.5)): box([x - .17, y - .17, 0], [x + .17, y + .17, 7.6 if abs(y - 8.5) < .1 else 7.1], "steel"); box([x - .27, y - .27, 0], [x + .27, y + .27, .06], "steel")
beam([[11, 16.3, 6.75], [34, 16.3, 6.75]], .3, "steel", h=.42)

# --- mezzanines, stairs, railings
def rail(a, b):
    L = math.dist(a, b); n = max(1, round(L / 1.5))
    for h in (1.05, .55): beam([[a[0], a[1], a[2] + h], [b[0], b[1], b[2] + h]], .05, "navy", collide=True)
    for i in range(n + 1): t = i / n; p = [a[k] + (b[k] - a[k]) * t for k in range(3)]; beam([p, [p[0], p[1], p[2] + 1.05]], .05, "navy")
for a, b in (([0, 0], [3, D]), ([3, 19.9], [4.7, D]), ([11.1, 17.5], [W, D])): box([*a, MZ - .2], [*b, MZ], "steel"); quad([[a[0], a[1], MZ + .005], [b[0], a[1], MZ + .005], [b[0], b[1], MZ + .005], [a[0], b[1], MZ + .005]], "floor", [0, 0, 1], collide=False)
box([2.95, 0, MZ - .32], [3.08, 19.9, MZ + .06], "navy"); box([11.1, 17.42, MZ - .32], [W, 17.55, MZ + .06], "navy")
rail([3, .1, MZ], [3, 19.9, MZ]); rail([3, 19.9, MZ], [4.7, 19.9, MZ]); rail([11.2, 17.5, MZ], [23.9, 17.5, MZ]); rail([25, 17.5, MZ], [33.9, 17.5, MZ])
STEPS = 18
for i in range(STEPS): x = 10.7 - i * 6 / STEPS; z = (i + 1) * MZ / STEPS; box([x - 6 / STEPS, 20.45, z - .05], [x + .03, 21.85, z], "navy")
for y in (20.42, 21.88): beam([[10.8, y, 0], [4.7, y, MZ - .05]], .06, "navy", h=.3); rail([10.7, y, .05], [4.7, y, MZ])
for x in (24.15, 24.75): beam([[x, 17.25, 0], [x, 17.25, MZ + 1]], .05, "navy", collide=True)
beam([[24.15, 17.25, .3], [24.75, 17.25, .3]], .035, "navy", repeat={"n": 13, "step": [0, 0, .3]})
box([10.9, 16.5, 0], [11.1, D, 7], "plaster"); quad([[10.88, 16.5, 0], [10.88, D, 0], [10.88, D, 2.6], [10.88, 16.5, 2.6]], "olive", [-1, 0, 0], collide=False)
box([24.7, 17.6, 0], [26.9, 17.9, MZ - .2], "brick"); box([33.1, 17.6, 0], [W, 17.9, MZ - .2], "brick"); box([24.7, 17.6, 0], [24.95, D, MZ - .2], "brick"); box([26.9, 17.6, 2.85], [33.1, 17.9, MZ - .2], "steel")
box([0, 14.5, 0], [.06, D, 3.1], "olive", collide=False)
quad([[11.1, 21.97, 3.7], [W, 21.97, 3.7], [W, 21.97, 5.65], [11.1, 21.97, 5.65]], "mural", [0, -1, 0], collide=False)

# --- windows, doors, spray booth
def window(axis, c, u0, u1, z0, z1, face, room="hall", mat="day", bars=8):
    q = (lambda u, z, o=0: [u, c + face * o, z]) if axis == "y" else (lambda u, z, o=0: [c + face * o, u, z]); n = [0, face, 0] if axis == "y" else [face, 0, 0]
    quad([q(u0, z0, .02), q(u1, z0, .02), q(u1, z1, .02), q(u0, z1, .02)], mat, n, room, collide=False)
    for i in range(bars + 1): u = u0 + (u1 - u0) * i / bars; beam([q(u, z0, .05), q(u, z1, .05)], .10 if i in (0, bars) else .03, "black", room)
    for z in (z0, (z0 + z1) / 2, z1): beam([q(u0, z, .05), q(u1, z, .05)], .03 if z not in (z0, z1) else .10, "black", room)
for a in (4.2, 7.0, 19.5, 22.3, 27.5, 30.3): window("y", 0, a, a + 2.3, 4.2, 5.5, 1)
window("x", 0, 9.2, 11.0, 5.6, 7.2, 1); window("x", 0, 11.4, 13.2, 5.6, 7.2, 1); window("x", W, 9.4, 12.6, 5.6, 7.0, -1)
for a, b in ((1.0, 3.6), (4.0, 6.9)): window("x", 0, a, b, 2.25, 2.85, 1, mat="glassdark", bars=5); window("x", -.2, a, b, 2.25, 2.85, -1, "storage", "glassdark", 5)
for a, b in ((.5, 2.9), (3.2, 5.4)): window("x", -7.2, a, b, 2.25, 2.85, 1, "storage", "glassdark", 5)
for a, b in ((-6.6, -4.2), (-3.6, -.8)): window("y", 9.1, a, b, 2.25, 2.85, -1, "storage", "glassdark", 5)
for a, b in ((-14.6, -12.2), (-11.6, -9.2)): window("y", 0, a, b, 2.25, 2.85, 1, "office", "glassdark", 5)
for x0, x1 in ((13.5, 15.45), (15.55, 17.5)): box([x0, .02, 0], [x1, .12, 3.9], "roller")
beam([[13.4, .1, .35], [17.6, .1, .35]], .05, "steel", repeat={"n": 9, "step": [0, 0, .42]}); box([13.2, 0, 3.9], [17.8, .3, 4.45], "navy"); box([13.2, 0, 0], [13.45, .25, 3.9], "steel"); box([17.55, 0, 0], [17.8, .25, 3.9], "steel")
box([33.85, 13.7, 0], [33.95, 17.3, 3.2], "roller"); beam([[33.83, 13.7, .4], [33.83, 17.3, .4]], .05, "steel", repeat={"n": 7, "step": [0, 0, .42]})
for y, w in ((9.55, -1), (14.15, 1)):   # folding booth doors standing open
    for i in range(2):
        a = .35 + i * .95; box([a, y - .05 + w * i * .12, .05], [a + .9, y + .05 + w * i * .12, 2.95], "darkdoor"); box([a + .33, y - .07 + w * i * .12, .9], [a + .57, y + .07 + w * i * .12, 2.5], "tube", collide=False)
for y, n in ((9.36, 1), (14.34, -1)):
    for z0, z1 in ((.35, .95), (2.35, 2.95)):
        box([-6.9, min(y, y + n * .12), z0 - .06], [-.6, max(y, y + n * .12), z1 + .06], "steel", "booth", collide=False)
        for i in range(5): box([-6.8 + i * 1.24, min(y + n * .1, y + n * .15), z0], [-5.66 + i * 1.24, max(y + n * .1, y + n * .15), z1], "tube", "booth", collide=False)
for x in (-5.5, -3.5, -1.5): light(x, 11.8, 2.8, 12, 8, (.90, 1, 1), "booth")
prop("prop_gascyl_02a", -6.8, 13.7, 0, 90, "booth"); prop("lr_smodd_cm_panelstd_001", -3.2, 13.2, 0, 20, "booth"); prop("prop_paint_spray01a", -6.6, 10.2, 0, 0, "booth"); prop("prop_bucket_01a", -6.2, 13.8, 0, 0, "booth"); prop("prop_bucket_01a", -5.8, 13.9, 0, 40, "booth"); prop("v_ind_cm_panelstd", -5.4, 10.4, 0, 70, "booth")

# --- signs and pictures
P["texts"] += [{"room": "hall", "text": "BENNY'S", "p": [19.4, 17.3, 4.05], "height": 1.35, "width": 5.8, "depth": .14, "mat": "signred", "spacing": 1.15}, {"room": "hall", "text": "AUTO", "p": [10.0, 16.16, 5.33], "height": .36, "depth": .04, "mat": "signwhite"}, {"room": "hall", "text": "SALES", "p": [10.0, 16.16, 4.83], "height": .36, "depth": .04, "mat": "signwhite"},
               {"room": "hall", "text": "3RR0R", "p": [3.16, 17.2, 4.32], "yaw": 90, "height": .30, "depth": .02, "mat": "signred"}, {"room": "hall", "text": "808   159", "p": [3.16, 17.2, 3.78], "yaw": 90, "height": .26, "depth": .02, "mat": "signred"}]
beam([[16.2, 17.4, 3.38], [22.6, 17.4, 3.38]], .05, "steel"); beam([[16.2, 17.4, 4.72], [22.6, 17.4, 4.72]], .05, "steel")
P["discs"] += [{"room": "hall", "p": [10.0, 16.28, 5.08], "r": .98, "mat": "signwhite"}, {"room": "hall", "p": [10.0, 16.22, 5.08], "r": .85, "mat": "autored"}]; beam([[10.4, 16.35, 5.1], [11, 16.35, 5.1]], .08, "steel")
box([3.05, 15.8, 3.45], [3.13, 18.6, 4.65], "glassdark"); box([3.05, 10.4, 3.35], [3.12, 12.7, 4.75], "white"); quad([[3.13, 10.5, 3.45], [3.13, 12.6, 3.45], [3.13, 12.6, 4.65], [3.13, 10.5, 4.65]], "court", [1, 0, 0], collide=False)
ring = [[3.42 + .22 * math.cos(t * math.pi / 6), 11.55 + .22 * math.sin(t * math.pi / 6), 3.62] for t in range(13)]; beam(ring, .025, "signred"); beam([[3.13, 11.55, 3.62], [3.2, 11.55, 3.62]], .06, "signred")
decal("bennygraf", 8.4 - 8.38, 4.7, 1.55, 1.9, 1.9, WW); graf(1, 1, 17.0, 21.98, 2.1, 3.0); decal("bennygraf", 22.7, 21.97, 1.95, 1.8, 1.8); graf(1, 3, 6.3, 21.97, 5.1, 3.2); graf(0, 1, 6.0, .02, 3.2, 3.4, S); graf(0, 3, 33.98, 11.6, 4.6, 3.2, E); graf(1, 4, 33.98, 6.4, 4.5, 3.4, E); graf(1, 5, .02, 14.9, 5.0, 3.0, WW)
decal("cargraf", 9.3, 21.97, 4.9, 2.2, 2.2); decal("posters", .02, 7.7, 4.8, 1.3, 1.7, WW)
decal("brands", 26.0, 17.58, 2.2, 1.0, 1.0); decal("brands", 30.6, 21.97, 1.9, 1.7, 1.2); decal("stickers", 10.87, 18.6, 3.9, 1.6, 1.6, E); decal("posters", 10.87, 20.6, 3.9, .9, 1.2, E); decal("brands", 19.9, 21.97, 2.25, .9, .7)
prop("prop_cockneon", .13, 19.2, 1.7, WW); prop("prop_ragganeon", .13, 17.3, 1.65, WW); prop("prop_barrachneon", .13, 15.4, 1.75, WW); prop("prop_cherenneon", 2.0, 21.9, 5.0, N); prop("prop_patriotneon", .13, 16.8, 4.9, WW); prop("prop_beerneon", 10.8, 19.9, 1.3, E)

# --- floor: court lines, hoses, grates, cracks
L = lambda pts, w=.10: beam(pts, w, "line", h=.02)
def arc(cx, cy, r, a0, a1, n=24): return [[cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)), .003] for i in range(n + 1)]
L([[3.2, 9.8, .003], [8.9, 9.8, .003], [8.9, 13.3, .003], [3.2, 13.3, .003]]); L(arc(8.9, 11.55, 1.75, -90, 90)); L(arc(4.4, 11.55, 6.4, -78, 78, 36)); L(arc(4.6, 11.55, 1.2, -90, 90)); L([[14, 1.2, .003], [14, 16.6, .003]], .1); L([[3.2, 16.2, .003], [23.6, 16.2, .003]], .08)
wave = lambda x0, y0, x1, y1, a, k, n=40: [[x0 + (x1 - x0) * i / n - (y1 - y0) / math.dist((x0, y0), (x1, y1)) * a * math.sin(k * i / n * math.pi), y0 + (y1 - y0) * i / n + (x1 - x0) / math.dist((x0, y0), (x1, y1)) * a * math.sin(k * i / n * math.pi), .03] for i in range(n + 1)]
beam(wave(12.6, 8.9, 26.5, 6.0, .5, 5), .045, "hosered", overlap=.02); beam(wave(9.5, 8.0, 3.6, 12.6, .5, 4), .045, "hosered", overlap=.02); beam(wave(13.6, 11.2, 20.6, 18.4, .6, 4), .05, "hoseblue", overlap=.02)
for x, y, w, h in ((18.2, 10.6, .9, .6), (16.4, 7.4, .9, .9), (21.6, 19.0, 1.2, .5), (6.2, 1.3, 1.6, .6)): P["boxes"].append({"room": "hall", "min": [x, y, .0], "max": [x + w, y + h, .012], "mat": "grate", "collide": False})
P["discs"] += [{"room": "hall", "p": [16.4, 4.6, .008], "r": .62, "mat": "grate", "floor": True}, {"room": "hall", "p": [15.4, 5.6, .008], "r": .22, "mat": "grate", "floor": True}, {"room": "hall", "p": [22.6, 18.4, .008], "r": .5, "mat": "grate", "floor": True}]
for x, y, w, r in ((20, 6, 3, "hall"), (8.5, 14.6, 2.6, "hall"), (27.6, 11.2, 3.4, "hall"), (-5.2, 2.2, 1.8, "storage"), (-11.4, 3.2, 2.0, "office"), (-11.4, 10.0, 2.4, "lockers")): decal("cracks", x, y, .006, w, w, 30, r, None, True)

# --- lights: hanging tubes in the hall, short tubes under the mezzanines
for y, z, xs in ((4.3, 5.3, (7, 13, 19.5, 26, 31)), (11, 6.0, (4.5, 12.5, 20.5, 28.5)), (15.2, 5.6, (5.5, 14.5, 21.5, 29.5))):
    for x in xs:
        prop("v_serv_ct_striplight", x, y, z, 90 if y == 11 else 0); prop("v_serv_ct_striplight", x + (0 if y == 11 else 1.75), y + (1.75 if y == 11 else 0), z, 90 if y == 11 else 0); light(x + (0 if y == 11 else .9), y + (.9 if y == 11 else 0), z - .1, 7.5, 12)
for x, y in ((13, 20), (16.5, 20), (20, 20), (23, 20), (27.5, 20), (31.5, 20), (1.5, 3), (1.5, 6.5), (1.5, 17.5), (1.5, 20.5)): box([x - .6, y - .06, 3.03], [x + .6, y + .06, 3.14], "tube", collide=False); light(x, y, 2.9, 4.0, 5.5, (.80, 1, .98))
for x in (13, 17, 21, 25.5, 29.5, 32.8): box([x - .5, 21.75, 5.85], [x + .5, 21.95, 5.95], "tube", collide=False); light(x, 21.3, 5.6, 3.5, 4.5)
for y in (2.5, 6.5, 16.5): box([.05, y - .5, 6.0], [.25, y + .5, 6.1], "tube", collide=False); light(.8, y, 5.8, 3.0, 4.5, (1, .85, .7))
light(19.4, 16.6, 4.0, 7, 7, (1, .15, .10)); light(.8, 18.2, 2.0, 2.5, 4, (1, .3, .8)); light(.8, 15.5, 2.0, 2, 3.5, (1, .25, .25))

# --- lifts (two four-post lifts, lowered platforms as in the photos)
def lift(cx, cy):
    for sx in (-1.55, 1.55):
        for sy in (-2.55, 2.55): box([cx + sx - .14, cy + sy - .14, 0], [cx + sx + .14, cy + sy + .14, 2.35], "steel"); box([cx + sx - .3, cy + sy - .3, 0], [cx + sx + .3, cy + sy + .3, .03], "steel"); box([cx + sx - .18, cy + sy - .18, 2.35], [cx + sx + .18, cy + sy + .18, 2.4], "steel")
        beam([[cx + sx - (.17 if sx > 0 else -.17), cy - 2.55, .35], [cx + sx - (.17 if sx > 0 else -.17), cy - 2.55, .35 + .001]], .22, "black", h=.03, repeat={"n": 24, "step": [0, 0, .08]})
    for sx in (-.88, .88): box([cx + sx - .27, cy - 2.7, .10], [cx + sx + .27, cy + 2.7, .24], "steel"); quad([[cx + sx - .27, cy + 2.7, .24], [cx + sx + .27, cy + 2.7, .24], [cx + sx + .27, cy + 3.5, .01], [cx + sx - .27, cy + 3.5, .01]], "ramp", [0, .3, 1])
    for sy in (-2.55, 2.55): box([cx - 1.5, cy + sy - .1, .05], [cx + 1.5, cy + sy + .1, .2], "steel")
    box([cx - .6, cy - .35, .12], [cx + .6, cy + .35, .2], "hoseblue"); box([cx + 1.70, cy + 2.40, 1.1], [cx + 1.80, cy + 2.62, 1.6], "ramp")
lift(8, 5); lift(27.5, 4.6)

def local(x, y, yaw):
    a = math.radians(yaw); return lambda u, v, z: [x + u * math.cos(a) - v * math.sin(a), y + u * math.sin(a) + v * math.cos(a), z]
def lbox(L, yaw, c, size, mat, room, **k): p = L(*c); box([p[i] - size[i] / 2 for i in range(3)], [p[i] + size[i] / 2 for i in range(3)], mat, room, yaw=yaw, **k)
def chair(x, y, yaw, room="hall"):   # faces -v
    L = local(x, y, yaw); lbox(L, yaw, (0, 0, .46), (.42, .42, .03), "blue", room); lbox(L, yaw, (0, .22, .80), (.42, .03, .20), "blue", room, collide=False)
    for u in (-.22, .22): beam([L(u, -.24, 0), L(u, .22, .92)], .022, "chrome", room); beam([L(u, .26, 0), L(u, -.18, .47)], .022, "chrome", room)
def lockers(x, y, yaw, n, room):   # back at v = 0
    L = local(x, y, yaw); w = .36; lbox(L, yaw, (0, -.25, .98), (n * w, .5, 1.96), "cream", room)
    for i in range(n + 1): lbox(L, yaw, (-n * w / 2 + i * w, -.505, .98), (.012, .012, 1.9), "black", room, collide=False)
    for i in range(n):
        u = -n * w / 2 + (i + .5) * w; lbox(L, yaw, (u + .11, -.51, 1.0), (.04, .02, .14), "black", room, collide=False)
        for z in (1.62, 1.68, 1.74, .22, .28, .34): lbox(L, yaw, (u, -.505, z), (.2, .012, .015), "grate", room, collide=False)
def whiteshelf(x, y, yaw, room, g=0):   # 1.7 m wide, back at v = 0
    L = local(x, y, yaw)
    for u in (-.85, 0, .85): lbox(L, yaw, (u, -.2, 1.05), (.03, .4, 2.1), "shelfwhite", room)
    for z in (.08, .55, 1.02, 1.49, 1.96, 2.1): lbox(L, yaw, (0, -.2, z), (1.7, .4, .025), "shelfwhite", room)
    for lv, z in enumerate((.10, .57, 1.04, 1.51)):
        for i, u in enumerate((-.62, -.24, .24, .62)): prop(("prop_cd_folder_pile2", "v_corp_boxpapr1fd", "prop_cd_folder_pile3", "prop_cd_folder_pile1", "v_corp_boxpaprfd")[(i * 2 + lv + g) % 5], *L(u, -.24, z), yaw, room)

# --- things. South-west: shelves, tyres on the wall rack
def tyres(x, y, z, n, dx, yaw=0, room="hall"): prop("prop_rub_tyre_01", x, y, z, yaw, room, repeat={"n": n, "step": dx})
for x0 in (4.2, 19.6): beam([[x0, .35, 3.55], [x0 + 5, .35, 3.55]], .04, "steel"); beam([[x0, .7, 3.55], [x0 + 5, .7, 3.55]], .04, "steel"); tyres(x0 + .3, .55, 3.58, 5, [.32, 0, 0], 90); tyres(x0 + 2.7, .55, 3.58, 4, [.32, 0, 0], 90); prop("prop_rub_tyre_02", x0 + 4.5, .55, 3.58, 90)
def shelf(x, y, z=0, yaw=0, room="hall", goods=0):
    prop("v_ind_cf_shelf", x, y, z, yaw, room); a = math.radians(yaw)
    sets = [["prop_cardbordbox_05a", "prop_jerrycan_01a", "v_ind_cs_toolbox3", "v_ind_cf_crate2", "prop_cardbordbox_03a"], ["v_ind_cf_crate1", "prop_cardbordbox_04a", "v_ind_cs_jerrycan02", "v_ind_cm_paintbckt04", "v_ind_cs_box01"], ["v_ind_cm_lubcan", "v_ind_cs_toolbox4", "prop_cardbordbox_05a", "v_ind_cf_crate", "v_ind_cm_paintbckt03"]]
    for lv, h in enumerate((.10, .70, 1.29, 1.90)):
        for i in range(5):
            if (i * 3 + lv + goods) % 7 == 0: continue
            u = -1.1 + i * .55; prop(sets[(lv + goods) % 3][(i + goods) % 5], x + u * math.cos(a), y + u * math.sin(a), z + h, yaw + (i * 37 + lv * 20) % 25 - 12, room)
shelf(9.3, .55, 0, S, goods=0); shelf(1.0, 1.6, 0, WW, goods=1); shelf(33.45, 2.2, 0, E, goods=2); shelf(33.45, 5.2, 0, E, goods=0); shelf(30.9, 21.5, 0, N, goods=1); shelf(13.4 + 2.2, 21.5, 0, N, goods=2)
for x, y, y0, g in ((.5, 2.2, WW, 0), (.5, 5.2, WW, 2), (30.2, 21.4, N, 1), (33.4, 19.4, E, 0)): shelf(x, y, MZ, y0, goods=g)
prop("prop_toolchest_05", 10.3, 2.0, 0, 200); prop("prop_roadcone02a", 11.5, 1.6); prop("v_ind_cf_bollard", 12.5, 1.2); prop("v_ind_cf_bollard", 18.6, 1.0); prop("prop_roadcone02a", 18.9, 1.7); prop("prop_boxpile_01a", 10.9, 8.0 - .9, 0, 15); prop("prop_jerrycan_01a", 10.2, 7.3, 0, 30)
prop("prop_tool_bench02", .75, 4.1, 0, 0); tyres(.6, 6.5, 0, 1, [0, 0, 0], 90); prop("prop_cardbordbox_03a", .5, 7.05, 0, 80); tyres(.75, 9.1, 0, 2, [.3, 0, 0], 90)
prop("v_ilev_cd_door2", .12, 7.42, .02, 0)
# hall centre: compressor corner by the column
prop("lr_smod_compressor_01_001", 12.2, 9.8, 0, 0); prop("prop_toolchest_02", 11.0, 8.6, 0, 80); prop("prop_roadcone02a", 13.2, 7.7); prop("prop_roadcone02a", 13.8, 7.9); prop("lr_smodd_cm_panelstd_001", 14.0, 9.6, 0, 60); prop("prop_barrel_exp_01b", 10.2, 15.5); tyres(9.6, 15.9, 0, 2, [.3, .1, 0], 70)
# lounge, north-west
prop("prop_couch_lg_08", .75, 17.9, 0, WW); prop("prop_couch_sm1_07", 1.3, 15.6, 0, 150); prop("prop_couch_sm2_07", 6.3, 19.2, 0, -30); prop("prop_boxpile_02d", 3.7, 17.6, 0, 20); prop("v_16_basketball", 3.6, 17.4, 1.1)
shelf(3.0, 21.55, 0, N, goods=1); prop("prop_watercooler", 10.5, 17.3, 0, E); prop("prop_fire_exting_2a", 7.0, 21.75, .3, N); prop("prop_roadcone02a", 1.0, 21.4)
prop("prop_vend_soda_01", .6, 14.9, MZ, WW); prop("prop_vend_soda_02", .6, 13.8, MZ, WW)
# Benny's bay
chair(12.3, 17.2, 165); chair(13.2, 17.15, 195); prop("v_ind_dc_desk03", 12.7, 18.4, 0, 0); prop("p_cs_locker_01_s", 12.0, 21.6, 0, N); prop("p_cs_locker_01_s", 12.55, 21.6, 0, N); prop("lr_smod_compressor_02_001", 17.7, 21.5, 0, N); prop("v_ind_dc_desk03", 19.6, 21.3, 0, N); prop("prop_gascyl_02a", 21.0, 21.7); prop("prop_toolchest_03", 21.9, 21.5, 0, N); prop("prop_toolchest_05", 23.4, 21.45, 0, N); prop("prop_barrel_01a", 24.3, 20.6)
prop("prop_toolchest_05", 21.0, 18.9, 0, 100); prop("lr_smod_toolchest9", 22.0, 18.6, 0, 80); prop("prop_bar_stool_01", 18.9, 20.6); prop("prop_bar_stool_01", 20.2, 20.5); prop("lr_smod_carjack_01", 20.7, 17.6, 0, 40); prop("prop_bin_10b", 25.1, 17.2, 0, 0); prop("prop_toolchest_05", 23.6, 19.2, 0, -90)
# store room, north-east
prop("prop_sacktruck_02b", 27.5, 21.5, 0, N); prop("prop_boxpile_01a", 27.2, 19.0, 0, 90); prop("p_cs_locker_01_s", 33.6, 19.6, 0, E); prop("p_cs_locker_01_s", 33.6, 20.2, 0, E); prop("prop_bucket_01a", 28.6, 21.5); prop("v_ind_cf_crate2", 29.0, 21.4); prop("prop_boxpile_02b", 32.0, 9.4 + 2.2, 0, 10); tyres(33.4, 18.6, 0, 1, [0, 0, 0], 80)
# east side and mezzanine clutter
prop("v_ilev_cd_door2", 33.93, 9.6, 0, -90); prop("prop_boxpile_01a", 13.0, 20.6, MZ, 10); prop("prop_boxpile_02c", 27.0, 20.4, MZ, 0); prop("v_ind_cf_crate1", 25.6, 20.8, MZ, 0); prop("prop_boxpile_01a", 23.6, 20.9, MZ, 80); prop("v_ind_cf_crate2", 21.8, 21.2, MZ, 0); prop("prop_fire_exting_2a", 33.8, 8.0, .4, E); prop("prop_toolchest_05", 32.8, 7.4, 0, E); tyres(33.2, .5, 0, 3, [-.3, 0, 0], 90)

shelf(25.6, 21.5, 0, N, goods=2); shelf(33.45, 11.6 + 1.4, 0, E, goods=1); shelf(.5, 8.2, MZ, WW, goods=1); shelf(6.3, 21.55, 0, N, goods=2)
for x, y, z, a in ((28.3, 18.5, 0, 0), (13.2, 21.2, 0, 10), (24.0, 1.0, 0, 5), (30.0, 1.0, 0, 90), (.8, 10.0 - .6, MZ, 90)): prop("prop_boxpile_01a", x, y, z, a)
for m, x, y, z, a in (("prop_barrel_01a", 22.4, .8, 0, 0), ("prop_barrel_03d", 23.1, .7, 0, 0), ("lr_smod_engine_hoist_001", 26.4, 9.6, 0, 200), ("prop_compressor_03", 31.8, 8.6, 0, 180), ("prop_toolchest_03", 6.7, .75, 0, 180), ("v_ind_cf_boxes", 31.6, 14.6 - 1.2, 0, 0), ("prop_cratepile_07a", 28.6, 20.6, MZ, 0), ("prop_boxpile_02b", 31.3, 18.9, MZ, 90), ("prop_gascyl_03a", 11.8, 20.2, 0, 0), ("prop_table_01", 14.9, 18.6, 0, 0), ("v_club_roc_cab3", .5, 9.0, MZ, 90), ("prop_bin_10a", 33.4, 10.8, 0, -90)): prop(m, x, y, z, a)
tyres(26.0, 18.3, 0, 3, [.3, 0, 0], 90); tyres(.55, 11.6, MZ, 4, [0, .3, 0], 0); prop("prop_laptop_01a", 13.0, 18.4, .81, 20); prop("v_ind_cs_toolbox3", 19.2, 21.2, .81, 10); prop("v_ind_cs_toolbox4", 20.1, 21.3, .81, -10); prop("lr_smodd_cm_weldmachine_001", 21.6, 20.2, 0, 160); prop("prop_beer_neon_01", 10.86, 21.4, 3.2, E); graf(0, 4, 13.6, 21.98, 2.3, 2.4); decal("cargraf", 24.68, 19.6, 1.8, 1.6, 1.6, E); decal("posters", 26.9 - .9, 17.58, 1.1, .7, .8)
for x, y, a, l in ((20.5, 9.5, 20, 7), (19.0, 7.0, -15, 6), (26.0, 13.4, 35, 6), (7.5, 9.0, 60, 5)): decal("skid", x, y, .005, l, .3, a, "hall", [0, .02, 1, .16], True); decal("skid", x - .8, y + 1.3, .005, l, .3, a, "hall", [0, .02, 1, .16], True)

# --- storage room (photo 5)
def tubelight(x, y, room, yaw=0): prop("v_serv_ct_striplight", x, y, 2.62, yaw, room); light(x, y, 2.5, 9, 8, (.92, .97, 1), room)
for r, xs, ys in (("storage", (-7.2, -.2), (0, 9.1)), ("office", (-15.2, -7.4), (0, 7)), ("lockers", (-15.2, -7.4), (7.2, 14.4))):
    for i in range(1, 5): y = ys[0] + (ys[1] - ys[0]) * i / 5; beam([[xs[0], y, 3.08], [xs[1], y, 3.08]], .14, "black", r, h=.24)
    for x in xs:
        for y in ys: cx, cy = (x + (.1 if x == xs[0] else -.1)), (y + (.1 if y == ys[0] else -.1)); box([cx - .1, cy - .1, 0], [cx + .1, cy + .1, 3.2], "black", r)
tubelight(-3.7, 2.6, "storage", 90); tubelight(-3.7, 6.6, "storage", 90); tubelight(-11.3, 2.0, "office"); tubelight(-11.3, 5.2, "office"); tubelight(-11.3, 9.4, "lockers"); tubelight(-11.3, 12.4, "lockers")
for h in (.25, 1.0, 1.75, 2.45): box([-7.1, .4, h - .05], [-6.35, 3.9, h], "black", "storage")
for x in (-7.06, -6.39):
    for y in (.4, 2.15, 3.9): box([x - .04, y - .04, 0], [x + .04, y + .04, 2.9], "black", "storage")
tyres(-6.75, .9, 2.47, 3, [0, .95, 0], 0, "storage"); prop("prop_cardbordbox_05a", -6.7, 3.45, 2.46, 90, "storage")
for y, z, m in ((1.0, .27, "prop_wheel_rim_01"), (2.7, .27, "prop_wheel_rim_03"), (.95, 1.02, "prop_wheel_rim_04"), (1.8, 1.02, "prop_wheel_rim_05"), (2.8, 1.02, "prop_wheel_rim_02")): prop(m, -6.72, y, z, 0, "storage")
prop("prop_car_exhaust_01", -6.7, 3.5, 1.02, 90, "storage"); prop("prop_car_exhaust_01", -6.7, 1.9, .27, 80, "storage"); prop("v_ind_cf_crate", -6.7, 1.0, 1.77, 90, "storage"); prop("v_ind_cs_oilbot05", -6.7, 1.7, 1.77, 0, "storage"); prop("prop_car_exhaust_01", -6.7, 3.3, 1.77, 90, "storage")
prop("prop_roadcone02a", -5.7, .7, 0, 0, "storage"); prop("prop_roadcone02a", -5.72, .72, .12, 20, "storage"); prop("v_ind_dc_desk03", -6.55, 5.0 - .05, 0, 90, "storage"); prop("prop_bar_stool_01", -5.7, 4.7, 0, 0, "storage"); prop("prop_jerrycan_01a", -6.6, 4.1, .81, 60, "storage"); prop("v_ind_cs_toolbox3", -6.7, 4.9, .81, 90, "storage"); prop("v_ind_cs_oilbot03", -6.4, 5.3, .81, 0, "storage"); prop("v_ind_cs_oilbot01", -6.6, 5.4, .81, 0, "storage"); prop("prop_cardbordbox_04a", -6.6, 5.6, 0, 80, "storage")
prop("prop_sacktruck_02a", -2.9, 8.7, 0, N, "storage"); prop("prop_gascyl_02a", -3.6, 8.8, 0, 0, "storage"); prop("prop_boxpile_01a", -1.7, 8.2, 0, 10, "storage"); prop("p_cs_locker_02", -.62, 4.6, 0, E, "storage"); prop("p_cs_locker_01_s", -.62, 3.9, 0, E, "storage"); prop("v_ind_cf_crate1", -.62, 4.6, 1.95, 90, "storage"); prop("prop_cratepile_07a", -1.4, 1.2, 0, 0, "storage"); decal("stickers", -.22, 2.4, 1.5, 1, 1, E, "storage")
for u in (-6.0, -5.5): beam([[u, 8.55, 0], [u + .06, 8.95, 2.1]], .05, "chrome", "storage")
beam([[-6.0, 8.6, .3], [-5.5, 8.6, .3]], .035, "chrome", "storage", repeat={"n": 6, "step": [.01, .06, .3]})
# --- office (photo 6)
whiteshelf(-15.18, 1.5, WW, "office", 0); whiteshelf(-15.18, 3.25, WW, "office", 2); whiteshelf(-15.18, 5.0, WW, "office", 4); prop("v_corp_officedesk", -12.7, 2.4, 0, 90, "office"); prop("v_corp_offchair", -13.6, 2.4, 0, WW, "office")
chair(-11.5, 1.6, 100, "office"); chair(-11.4, 3.2, 75, "office"); prop("prop_water_bottle", -9.7, 6.6, 0, 0, "office"); prop("apa_mp_h_04_liv_sideboard", -11.6 - .1, 6.65, 0, N, "office"); prop("prop_office_desk_01", -13.6, 6.5, 0, N, "office"); prop("prop_off_chair_01", -13.4, 5.6, 0, 200, "office"); prop("prop_couch_sm1_07", -10.6, 6.4, 0, N, "office"); prop("prop_couch_lg_08", -8.0, 5.0, 0, E, "office"); prop("prop_watercooler", -12.0, .4, 0, S, "office"); prop("prop_fire_exting_2a", -9.75, 6.85, .3, N, "office"); prop("v_med_cor_whiteboard", -13.6, 6.93, 1.2, N, "office"); prop("v_ret_gc_clock", -11.4, 6.95, 2.35, N, "office"); decal("posters", -10.6, 6.98, 1.75, .8, 1.1, N, "office"); decal("cargraf", -11.9, 6.98, 1.75, .8, .8, N, "office"); prop("prop_laptop_01a", -12.6, 2.2, .78, 90, "office")
# --- locker room (photo 7)
lockers(-15.18, 11.6, WW, 9, "lockers"); lockers(-13.0, 7.22, S, 6, "lockers"); prop("prop_cs_heist_bag_01", -14.9, 12.2, 1.97, 90, "lockers"); prop("v_res_skateboard", -11.3, 7.5, 0, 0, "lockers")
chair(-12.7, 13.95, 0, "lockers"); chair(-12.1, 13.95, 0, "lockers"); chair(-14.0, 13.9, 30, "lockers"); prop("prop_fire_exting_2a", -13.8, 14.2, .1, N, "lockers"); prop("prop_sink_05", -10.4, 14.2, .75, N, "lockers"); quad([[-10.9, 14.37, 1.3], [-9.9, 14.37, 1.3], [-9.9, 14.37, 2.1], [-10.9, 14.37, 2.1]], "white", [0, -1, 0], "lockers", collide=False); prop("v_ind_dc_desk03", -7.95, 11.6, 0, 90, "lockers"); prop("prop_laptop_01a", -8.0, 11.9, .8, -100, "lockers"); prop("prop_bin_11a", -7.9, 9.6, 0, 0, "lockers"); decal("posters", -13.0, 14.38, 1.85, 1.2, 1.0, N, "lockers"); graf(0, 0, -7.42, 12.0, 2.3, 1.8, E, "lockers"); decal("stickers", -7.42, 9.6, 1.7, .9, .9, E, "lockers")

P["cameras"] = [
    {"name": "p1", "p": [32.3, 7.6, 2.0], "target": [12, 13.2, 2.6], "fov": 88}, {"name": "p2", "p": [19.5, 6.4, 2.0], "target": [1.0, 7.9, 2.7], "fov": 85}, {"name": "p3", "p": [15.6, 6.3, 2.1], "target": [14.6, 21, 2.7], "fov": 100},
    {"name": "p4", "p": [3.3, 1.5, 5.1], "target": [22, 13.4, 1.4], "fov": 90}, {"name": "p5", "p": [-3.4, .5, 1.75], "target": [-4.6, 8.5, 1.15], "fov": 92}, {"name": "p6", "p": [-7.8, 1.0, 1.75], "target": [-14.2, 5.2, 1.1], "fov": 88}, {"name": "p7", "p": [-8.0, 8.0, 1.75], "target": [-13.0, 13.4, 1.2], "fov": 88}]
P["render"] = {"light": 11, "world": .05, "samples": 24}
json.dump(P, open(sys.argv[1], "w"), indent=1)
print(len(P["props"]), "props", len(P["boxes"]), "boxes", len(P["beams"]), "beams", len(P["lights"]), "lights")

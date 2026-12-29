#!/usr/bin/env node
// One command for MLO work. Run scripts/setup-mlo-tools.mjs first.
//   node mlo.mjs catalog                                         index the game's props and textures (once, about 3 minutes)
//   node mlo.mjs find props|texture "regex" [max]                 names, sizes, dictionaries
//   node mlo.mjs sheet props|texture out.png "regex" ["regex"..] [max=48]   picture of the matches: choose by eye
//   node mlo.mjs render plan.json outDir [cam1,cam2]              pictures from the plan's cameras (+ side by side with photos/<cam>.*)
//   node mlo.mjs build plan.json outDir --at x,y,z [--heading 0]  finished resource in outDir/<name>/
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findBlender, findCodeWalker } from "../setup-mlo-tools.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)); const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(n); return i < 0 ? undefined : rest.splice(i, 2)[1]; };
const die = (m) => { console.error("ERROR " + m); process.exit(1); };
const blender = findBlender() ?? die("Blender not found. Run: node scripts/setup-mlo-tools.mjs --install");
const run = (exe, args, opt = {}) => spawnSync(exe, args, { encoding: "utf8", windowsHide: true, maxBuffer: 256 << 20, ...opt });

function inBlender(script, args) {
  const r = run(blender.exe, ["--background", "--python-exit-code", "1", "--python", path.join(here, script), "--", ...args]);
  const lines = (r.stdout + r.stderr).split(/\r?\n/).filter((l) => /^MLO|hits$|^rendered|not found|not readable|Error|Traceback|^  File .*mlo/.test(l));
  console.log(lines.join("\n")); if (r.status !== 0) die(`${script} failed`);
}
function python(args) {
  const v = blender.label; const r = run(path.join(path.dirname(blender.exe), v, "python", "bin", "python.exe"), [path.join(here, "catalog.py"), ...args], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
function compare(out) {
  if (run("ffmpeg", ["-version"]).status !== 0) return;
  const dir = path.join(out, "photos"); if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    const cam = path.parse(f).name, shot = path.join(out, cam + ".png"); if (!fs.existsSync(shot)) continue;
    run("ffmpeg", ["-loglevel", "error", "-y", "-i", path.join(dir, f), "-i", shot, "-filter_complex", "[0]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:-1:-1[a];[1]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:-1:-1[b];[a][b]hstack", path.join(out, `compare_${cam}.png`)]);
  }
  console.log("photo | render pairs: " + path.join(out, "compare_*.png"));
}

function converter() {
  const cw = findCodeWalker() ?? die("CodeWalker.Core not found. Run: node scripts/setup-mlo-tools.mjs --install");
  const out = path.join(os.homedir(), ".fivem-mcp", "tools", "ymapconv"), dll = path.join(out, "ymapconv.dll");
  if (!fs.existsSync(dll) || fs.statSync(dll).mtimeMs < fs.statSync(path.join(here, "ymapconv", "Program.cs")).mtimeMs) {
    const src = path.join(out, "src"); fs.mkdirSync(src, { recursive: true }); for (const f of ["Program.cs", "ymapconv.csproj"]) fs.copyFileSync(path.join(here, "ymapconv", f), path.join(src, f));
    const r = run("dotnet", ["publish", src, "-c", "Release", "-o", out, "-v", "q", "-nologo", `-p:CodeWalker=${cw}`]); if (r.status !== 0) die("converter did not build:\n" + r.stdout.slice(-1500));
  }
  return (...a) => { const r = run("dotnet", [dll, ...a]); if (r.status !== 0) die((r.stderr || r.stdout).slice(-800)); };
}

function pack(out, at, heading) {
  const i = JSON.parse(fs.readFileSync(path.join(out, "info.json"), "utf8")), n = i.name, res = path.join(out, n), stream = path.join(res, "stream"), xml = path.join(out, "xml");
  fs.rmSync(res, { recursive: true, force: true }); fs.mkdirSync(stream, { recursive: true }); fs.mkdirSync(xml, { recursive: true });
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(out, "files"))) if (i.files.includes(path.basename(f)) && path.basename(f).startsWith(n)) fs.copyFileSync(f, path.join(stream, path.basename(f)));
  const [x, y, z] = at, h = (heading * Math.PI) / 360, r = Math.hypot(...[0, 1].map((k) => Math.max(Math.abs(i.min[k]), Math.abs(i.max[k])))) + 2;
  const v = (t, a, b, c) => `<${t} x="${a}" y="${b}" z="${c}" />`; const item = (s) => `<Item>${s}</Item>`; const guid = [...n].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
  fs.writeFileSync(path.join(xml, n + ".ymap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<CMapData><name>${n}_map</name><parent /><flags value="0" /><contentFlags value="73" />
${v("streamingExtentsMin", x - r - 80, y - r - 80, z + i.min[2] - 80)}${v("streamingExtentsMax", x + r + 80, y + r + 80, z + i.max[2] + 80)}
${v("entitiesExtentsMin", x - r, y - r, z + i.min[2] - 1)}${v("entitiesExtentsMax", x + r, y + r, z + i.max[2] + 1)}
<entities><Item type="CMloInstanceDef"><archetypeName>${n}</archetypeName><flags value="1572864" /><guid value="${guid}" />${v("position", x, y, z)}<rotation x="0" y="0" z="${Math.sin(h)}" w="${Math.cos(h)}" />
<scaleXY value="1" /><scaleZ value="1" /><parentIndex value="-1" /><lodDist value="150" /><childLodDist value="0" /><lodLevel>LODTYPES_DEPTH_ORPHANHD</lodLevel><numChildren value="0" /><priorityLevel>PRI_REQUIRED</priorityLevel><extensions />
<ambientOcclusionMultiplier value="255" /><artificialAmbientOcclusion value="255" /><tintValue value="0" /><groupId value="0" /><floorId value="0" /><defaultEntitySets /><numExitPortals value="${i.exitPortals}" /><MLOInstflags value="0" /></Item></entities>
<containerLods /><boxOccluders /><occludeModels /><physicsDictionaries>${item(n)}</physicsDictionaries><instancedData><ImapLink /><PropInstanceList /><GrassInstanceList /></instancedData><timeCycleModifiers /><carGenerators />
<LODLightsSOA><direction /><falloff /><falloffExponent /><timeAndStateFlags /><hash /><coneInnerAngle /><coneOuterAngleOrCapExt /><coronaIntensity /></LODLightsSOA><DistantLODLightsSOA><position /><RGBI /><numStreetLights value="0" /><category value="0" /></DistantLODLightsSOA>
<block><version value="0" /><flags value="0" /><name>${n}_map</name><exportedBy>fivem-mcp</exportedBy><owner /><time /></block></CMapData>`);
  // INTERIOR_DATA must be on the ymap AND on the ytyp. Without the second one the game never registers the interior and crashes near it.
  fs.writeFileSync(path.join(xml, n + ".ymf.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<CPackFileMetaData><MapDataGroups itemType="CMapDataGroup" /><HDTxdBindingArray itemType="CHDTxdAssetBinding" /><imapDependencies itemType="CImapDependency" />
<imapDependencies_2 itemType="CImapDependencies"><Item><imapName>${n}_map</imapName><manifestFlags>INTERIOR_DATA</manifestFlags><itypDepArray>${item(n)}</itypDepArray></Item></imapDependencies_2>
<itypDependencies_2 itemType="CItypDependencies"><Item><itypName>${n}</itypName><manifestFlags>INTERIOR_DATA</manifestFlags><itypDepArray>${i.propTypes.map(item).join("")}</itypDepArray></Item></itypDependencies_2>
<Interiors itemType="CInteriorBoundsFiles"><Item><Name>${n}</Name><Bounds>${item(n)}</Bounds></Item></Interiors></CPackFileMetaData>`);
  const conv = converter(); conv("ymap", path.join(xml, n + ".ymap.xml"), path.join(stream, n + "_map.ymap")); conv("ymf", path.join(xml, n + ".ymf.xml"), path.join(stream, "_manifest.ymf"));
  fs.writeFileSync(path.join(res, "fxmanifest.lua"), `fx_version 'cerulean'\ngame 'gta5'\nthis_is_a_map 'yes'\nfiles { 'stream/${n}.ytyp' }\ndata_file 'DLC_ITYP_REQUEST' 'stream/${n}.ytyp'\n`);
  const kb = walk(res).reduce((a, f) => a + fs.statSync(f).size, 0) / 1024;
  console.log(`resource ready: ${res} (${kb.toFixed(0)} KB). Install it only while the server has no players.${i.problems.length ? ` Fix the ${i.problems.length} problems above first.` : ""}`);
}

if (cmd === "catalog") python(["build"]);
else if (cmd === "find") python([rest[0] === "texture" ? "texture" : "props", ...rest.slice(1)]);
else if (cmd === "sheet") inBlender("contact.py", [rest[0], path.resolve(rest[1]), ...rest.slice(2)]);
else if (cmd === "render") { inBlender("build.py", [path.resolve(rest[0]), path.resolve(rest[1]), rest[2] ? `render=${rest[2]}` : "render"]); compare(path.resolve(rest[1])); }
else if (cmd === "build") {
  const at = (flag("--at") ?? die("give the position: --at x,y,z")).split(",").map(Number), heading = Number(flag("--heading") ?? 0);
  if (at.length !== 3 || at.some(Number.isNaN) || Number.isNaN(heading)) die("--at needs three numbers, --heading one"); const out = path.resolve(rest[1]);
  fs.rmSync(path.join(out, "files"), { recursive: true, force: true }); inBlender("build.py", [path.resolve(rest[0]), out, "export"]); pack(out, at, heading);
} else console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 7).join("\n").replaceAll("//", ""));

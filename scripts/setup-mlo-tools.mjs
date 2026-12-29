#!/usr/bin/env node
// Checks the free tools needed to build MLOs (Blender, Sollumz, PyMateria, .NET SDK, CodeWalker.Core) and installs what is missing.
//   node scripts/setup-mlo-tools.mjs                                        check only, changes nothing
//   node scripts/setup-mlo-tools.mjs --install                              install what is missing
//   node scripts/setup-mlo-tools.mjs --install --accept-pymateria-license   also PyMateria, once the user has accepted its licence
// Safe to re-run. Exit code 0 = everything is ready. Paths can be set with BLENDER_PATH and CODEWALKER_PATH.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BLENDER_ID = "BlenderFoundation.Blender.LTS.4.2"; // the version this was tested with
const SOLLUMZ = {
  url: "https://github.com/Sollumz/Sollumz/releases/download/v2.9.1/Sollumz.zip",
  sha256: "547b996073215b23f087d06a3f7f98f1353c987690bb9ba795a38a0659432e3e",
};
const PYMATERIA_LICENSE = "https://static.cfx.re/PyMateria-License-Agreement.pdf";
// CodeWalker has no packaged download, so its core library is built here from the official source, at a tested commit.
const CODEWALKER_SHA = "485d56bec00262ed7fa472261cce7bbc6202b96e";
const TOOLS = process.env.FIVEM_MCP_TOOLS || path.join(os.homedir(), ".fivem-mcp", "tools");

const install = process.argv.includes("--install");
const accepted = process.argv.includes("--accept-pymateria-license");
if (process.platform !== "win32") { console.error("These tools are only supported on Windows."); process.exit(1); }

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, maxBuffer: 64 << 20, ...opts });
const live = (cmd, args, opts = {}) => run(cmd, args, { stdio: ["ignore", "inherit", "inherit"], ...opts }).status === 0;
const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };

export function findBlender() {
  const local = process.env.LOCALAPPDATA ?? "", pf = process.env.ProgramFiles ?? "C:\\Program Files";
  const candidates = [
    process.env.BLENDER_PATH,
    ...dirs(path.join(pf, "Blender Foundation")).map((d) => path.join(d, "blender.exe")),
    ...dirs(local).flatMap(dirs).filter((d) => /[\\/]blender-\d/i.test(d)).map((d) => path.join(d, "blender.exe")),
    ...(run("where", ["blender"]).stdout ?? "").split(/\r?\n/),
  ].filter((f) => f && fs.existsSync(f));
  const found = [...new Set(candidates)].map((exe) => {
    const v = run(exe, ["--version"]).stdout?.match(/Blender (\d+)\.(\d+)/);
    return v && { exe, version: Number(v[1]) * 100 + Number(v[2]), label: `${v[1]}.${v[2]}` };
  }).filter((b) => b && b.version >= 402);
  if (process.env.BLENDER_PATH) return found.find((b) => b.exe === process.env.BLENDER_PATH) ?? found[0];
  return found.find((b) => b.version === 402) ?? found.sort((a, b) => b.version - a.version)[0];
}

/** Runs Python inside Blender and returns the JSON it prints after "@@". */
function inBlender(exe, python) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mlo-setup-")), "run.py");
  fs.writeFileSync(file, `import json\n${python}\nprint("@@" + json.dumps(out))\n`);
  const r = run(exe, ["--background", "--python-exit-code", "1", "--python", file]);
  const m = r.stdout?.match(/^@@(.*)$/m);
  return m ? JSON.parse(m[1]) : { error: (r.stderr || r.stdout || "Blender did not start").trim().slice(-600) };
}

const MODULE = "bl_ext.user_default.sollumz";
const sollumzState = (exe) => inBlender(exe, `
import importlib, importlib.util, bpy
out = {"sollumz": None, "szio": False, "pymateria": False}
try:
    d = importlib.import_module("${MODULE}.dependencies")
    import addon_utils
    out["sollumz"] = next((".".join(map(str, m.bl_info["version"])) for m in addon_utils.modules() if m.__name__ == "${MODULE}"), "installed")
    out["enabled"] = "${MODULE}" in bpy.context.preferences.addons
    d.mount_dependencies()
    s = {k: v.name for k, v in d.dependencies_available_state().items()}
    out["szio"] = s.get("szio") == "INSTALLED"
    out["pymateria"] = s.get("pymateria") == "INSTALLED"
except ModuleNotFoundError:
    pass`);

export function findCodeWalker() {
  const drives = "CDEFGHIJ".split("").map((d) => `${d}:\\`).filter((d) => fs.existsSync(d));
  return [process.env.CODEWALKER_PATH, path.join(TOOLS, "codewalker"), ...drives.flatMap(dirs).filter((d) => /^codewalker/i.test(path.basename(d)))]
    .find((d) => d && fs.existsSync(path.join(d, "CodeWalker.Core.dll")));
}
const hasDotnet = () => /^(8|9|1\d)\./m.test(run("dotnet", ["--list-sdks"]).stdout ?? "");
function findGame() {
  try {
    const ini = fs.readFileSync(path.join(process.env.LOCALAPPDATA ?? "", "FiveM", "FiveM.app", "CitizenFX.ini"), "utf8");
    const dir = ini.match(/^IVPath=(.+)$/m)?.[1].trim();
    return dir && fs.existsSync(path.join(dir, "GTA5.exe")) ? dir : null;
  } catch { return null; }
}

async function download(url, file, sha256) {
  console.log(`  downloading ${url}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Download failed (${r.status}): ${url}`);
  const data = Buffer.from(await r.arrayBuffer());
  const got = createHash("sha256").update(data).digest("hex");
  if (sha256 && got !== sha256) throw new Error(`Checksum does not match for ${url}. Nothing was installed from it.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
const winget = (id) => {
  if (!live("winget", ["install", "--id", id, "--exact", "--source", "winget", "--silent", "--accept-source-agreements", "--accept-package-agreements"]))
    throw new Error(`winget could not install ${id}. Install it by hand, then run this again.`);
};

function check() {
  const blender = findBlender();
  const s = blender ? sollumzState(blender.exe) : {};
  if (s.error) console.log(`! Blender reported: ${s.error}`);
  const cw = findCodeWalker(), game = findGame();
  const rows = [
    ["Blender 4.2+", blender && `${blender.label} at ${blender.exe}`],
    ["Sollumz", s.sollumz && s.enabled && s.szio && s.sollumz],
    ["PyMateria", s.pymateria && "installed"],
    [".NET SDK 8+", hasDotnet() && "installed"],
    ["CodeWalker.Core", cw],
    ["GTA V", game],
  ];
  for (const [name, ok] of rows) console.log(`${ok ? "OK     " : "MISSING"} ${name.padEnd(16)} ${ok || ""}`);
  return { blender, sollumz: Boolean(rows[1][1]), pymateria: Boolean(s.pymateria), dotnet: Boolean(rows[3][1]), cw, game };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

async function main() {
let st = check();
if (install) {
  if (!st.blender) { console.log("\n> Installing Blender 4.2 LTS"); winget(BLENDER_ID); st.blender = findBlender(); if (!st.blender) throw new Error("Blender was installed but not found. Set BLENDER_PATH to blender.exe."); }
  if (!st.sollumz) {
    console.log("\n> Installing Sollumz");
    const zip = path.join(TOOLS, "downloads", "Sollumz-2.9.1.zip");
    await download(SOLLUMZ.url, zip, SOLLUMZ.sha256);
    if (!live(st.blender.exe, ["--command", "extension", "install-file", "-r", "user_default", "--enable", zip])) throw new Error("Blender could not install Sollumz.");
  }
  const s = sollumzState(st.blender.exe);
  if (!s.szio || (accepted && !s.pymateria)) {
    console.log("\n> Installing the parts Sollumz needs");
    const extra = s.pymateria || accepted ? '{"pymateria"}' : "set()"; // never dropped once present, never added without consent
    const r = inBlender(st.blender.exe, `import importlib\nd = importlib.import_module("${MODULE}.dependencies")\nout = {"ok": d.install_dependencies(online_access_override=True, optional_dependencies_to_install=${extra})}`);
    if (!r.ok) throw new Error(`Sollumz could not install its parts. ${r.error ?? ""}`);
  }
  if (!st.dotnet) { console.log("\n> Installing .NET SDK 8"); winget("Microsoft.DotNet.SDK.8"); }
  if (!st.cw) {
    console.log("\n> Building CodeWalker.Core from the official source");
    const zip = path.join(TOOLS, "downloads", "codewalker-src.zip"), src = path.join(TOOLS, "downloads", "codewalker-src"), dest = path.join(TOOLS, "codewalker");
    await download(`https://codeload.github.com/dexyfex/CodeWalker/zip/${CODEWALKER_SHA}`, zip);
    fs.mkdirSync(src, { recursive: true });
    if (!live(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", src])) throw new Error("Could not unpack the CodeWalker source.");
    // A new SDK is not on this process's PATH yet, so fall back to its fixed folder.
    const dotnet = hasDotnet() ? "dotnet" : path.join(process.env.ProgramFiles ?? "C:\\Program Files", "dotnet", "dotnet.exe");
    if (!live(dotnet, ["publish", path.join(src, `CodeWalker-${CODEWALKER_SHA}`, "CodeWalker.Core", "CodeWalker.Core.csproj"), "-c", "Release", "-o", dest, "-v", "q", "-nologo", "-clp:ErrorsOnly"])) throw new Error("CodeWalker.Core did not build.");
  }
  console.log("\nResult");
  st = check();
}

const missing = !st.blender || !st.sollumz || !st.pymateria || !st.dotnet || !st.cw || !st.game;
if (!st.game) console.log("\nGTA V: install the PC version and start FiveM once. It is a paid game and cannot be installed from here.");
if (!st.pymateria) console.log(`\nPyMateria has its own licence, which the user must accept: ${PYMATERIA_LICENSE}\nAfter they agree, run again with: --install --accept-pymateria-license`);
if (missing && !install) console.log("\nInstall what is missing with: --install");
if (!missing) console.log("\nReady to build MLOs.");
process.exitCode = missing ? 1 : 0;
}

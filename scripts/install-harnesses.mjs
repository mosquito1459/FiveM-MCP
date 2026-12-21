#!/usr/bin/env node
// Installs the fivem-dev skill and registers the fivem MCP server in every agent harness found in the home folder.
// Safe to re-run: only the skill folder and the `fivem` entry are written, and a config is backed up before it changes.
// Secrets stay in mcp-server/.env; no harness config receives them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = path.join(repo, "mcp-server", "dist", "fivem-mcp.mjs").replaceAll("\\", "/");
const home = (...p) => path.join(os.homedir(), ...p);
const say = (name, what) => console.log(`${name.padEnd(28)} ${what}`);

function write(file, text) {
  if (fs.existsSync(file)) fs.copyFileSync(file, file + ".fivem-mcp.bak");
  fs.writeFileSync(file, text);
}

// ---- skill ---------------------------------------------------------------------------------------------------
// ~/.agents/skills is the shared folder read by Codex, DeepSeek Harness, OpenCode and Copilot.
const skillRoots = [".claude", ".agents", ".gemini/config", ".zcode", ".commandcode"];
for (const root of skillRoots) {
  if (!fs.existsSync(home(root))) continue;
  fs.cpSync(path.join(repo, "skills", "fivem-dev"), home(root, "skills", "fivem-dev"), { recursive: true });
  say(root, "skill updated");
}

// ---- MCP: JSON configs -----------------------------------------------------------------------------------------
const stdio = { command: "node", args: [server] };
const jsonConfigs = [
  { name: "Claude Code", file: home(".claude.json"), key: "mcpServers", entry: { type: "stdio", ...stdio, env: {} } },
  { name: "Antigravity", file: home(".gemini", "config", "mcp_config.json"), key: "mcpServers", entry: stdio },
  { name: "Gemini CLI", file: home(".gemini", "settings.json"), key: "mcpServers", entry: stdio },
  { name: "OpenCode", file: home(".config", "opencode", "opencode.jsonc"), key: "mcp", entry: { type: "local", command: ["node", server], enabled: true } },
  { name: "Copilot CLI", dir: home(".copilot"), file: home(".copilot", "mcp-config.json"), key: "mcpServers", entry: { type: "local", ...stdio, tools: ["*"] } },
  { name: "VS Code", dir: path.join(process.env.APPDATA ?? "", "Code", "User"), file: path.join(process.env.APPDATA ?? "", "Code", "User", "mcp.json"), key: "servers", entry: { type: "stdio", ...stdio } },
];
for (const { name, dir, file, key, entry } of jsonConfigs) {
  if (!fs.existsSync(dir ?? file)) continue;
  let config = {};
  try {
    if (fs.existsSync(file)) config = JSON.parse(fs.readFileSync(file, "utf8").trim() || "{}");
  } catch {
    say(name, `SKIPPED: ${file} is not plain JSON, add the server by hand`);
    continue;
  }
  if (JSON.stringify(config[key]?.fivem ?? "").replaceAll("\\\\", "/").includes(server)) {
    say(name, "MCP already registered");
    continue;
  }
  config[key] = { ...config[key], fivem: entry };
  write(file, JSON.stringify(config, null, 2) + "\n");
  say(name, "MCP registered");
}

// ---- MCP: Codex (TOML) ---------------------------------------------------------------------------------------
const codex = home(".codex", "config.toml");
if (fs.existsSync(codex)) {
  const text = fs.readFileSync(codex, "utf8");
  if (/^\[mcp_servers\.fivem\]/m.test(text)) say("Codex", "MCP already registered");
  else {
    write(codex, `${text.trimEnd()}\n\n[mcp_servers.fivem]\ncommand = "node"\nargs = ["${server}"]\ntool_timeout_sec = 120\n`);
    say("Codex", "MCP registered");
  }
}

// ---- MCP: DeepSeek Harness (one patch file per profile) ----------------------------------------------------------
const profiles = home(".dsh", "profiles");
for (const profile of fs.existsSync(profiles) ? fs.readdirSync(profiles) : []) {
  const file = path.join(profiles, profile, "cordis.patch.yml");
  if (!fs.existsSync(file)) continue;
  const name = `DeepSeek Harness (${profile})`;
  const text = fs.readFileSync(file, "utf8");
  if (/id: mcp-fivem\b/.test(text)) {
    say(name, "MCP already registered");
    continue;
  }
  const entry = `- insert:
    - id: mcp-fivem
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: fivem
        transport: stdio
        command: node
        args: ["${server}"]
`;
  write(file, `${text.replace(/^\[\]\s*$/m, "").trimEnd()}\n${entry}`);
  say(name, "MCP registered");
}

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { config } from "./config.js";
import { readClientLog } from "./clientLog.js";
import type { BridgeClient } from "./bridgeClient.js";

const run = promisify(execFile);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = `${config.fxServer.host}:${config.fxServer.port}`;

/** closed -> launching -> connecting -> loading -> in_game. `online` = on the server, but the bridge cannot tell if spawned. */
export type Phase = "closed" | "launching" | "connecting" | "loading" | "online" | "in_game";

/** `tasklist /FO CSV /NH` output -> FiveM processes. The crash reporter outlives a crashed game, so it does not count. */
export function parseTasklist(csv: string): Array<{ name: string; pid: number }> {
  return [...csv.matchAll(/^"(FiveM[^"]*)","(\d+)"/gim)]
    .map((m) => ({ name: m[1], pid: Number(m[2]) }))
    .filter((p) => !/DumpServer/i.test(p.name));
}

export function phaseOf(s: { processes: string[]; players: number; spawned: boolean | null }): Phase {
  if (s.processes.length === 0) return "closed";
  if (!s.processes.some((n) => /GTAProcess/i.test(n))) return "launching";
  if (s.players === 0) return "connecting";
  return s.spawned === null ? "online" : s.spawned ? "in_game" : "loading";
}

async function processes() {
  const { stdout } = await run("tasklist", ["/FO", "CSV", "/NH", "/FI", "IMAGENAME eq FiveM*"], { windowsHide: true });
  return parseTasklist(stdout);
}

/** Players on the server, or null when the server does not answer. */
async function playerCount(): Promise<number | null> {
  try {
    const r = await fetch(`http://${server}/players.json`, { signal: AbortSignal.timeout(3000) });
    return ((await r.json()) as unknown[]).length;
  } catch {
    return null;
  }
}

async function snapshot(bridge: BridgeClient) {
  const [procs, players] = await Promise.all([processes(), playerCount()]);
  let spawned: boolean | null = null;
  if (procs.length && players) {
    try {
      await bridge.getStatus(); // bridge down -> stays null
      const r = await bridge
        .evalClientLua("return NetworkIsPlayerActive(PlayerId()) and not GetIsLoadingScreenActive() and DoesEntityExist(PlayerPedId())", undefined, 3000)
        .catch(() => null); // still loading: the client does not answer yet
      spawned = Boolean(r?.result);
    } catch {}
  }
  const phase = phaseOf({ processes: procs.map((p) => p.name), players: players ?? 0, spawned });
  return { phase, server, serverReachable: players !== null, players: players ?? 0 };
}

const crashLines = async () =>
  (await readClientLog(4, "crash captured|caused FiveM to stop|stopped responding|crash hash")).lines;

async function waitInGame(bridge: BridgeClient, waitMs: number) {
  const end = Date.now() + waitMs;
  let s = await snapshot(bridge);
  let gone = 0; // FiveM.exe can restart itself while updating, so one empty reading is not a crash
  while (s.phase !== "in_game" && s.phase !== "online" && Date.now() < end) {
    await sleep(2000);
    s = await snapshot(bridge);
    gone = s.phase === "closed" ? gone + 1 : 0;
    if (gone >= 3) return { ...s, error: "The game closed or crashed before joining.", log: await crashLines() };
  }
  if (s.phase === "closed" && gone) return { ...s, error: "The game closed or crashed before joining.", log: await crashLines() };
  const hint =
    s.phase === "in_game" ? undefined
    : s.phase === "online" ? "On the server, but ai_dev_bridge is not running, so spawning cannot be confirmed."
    : s.phase === "closed" ? "The game is not running. Call `start`."
    : "Still loading. Call `wait` again; do not start, stop or restart map resources meanwhile.";
  return { ...s, ...(hint && { hint }) };
}

export async function gameSession(bridge: BridgeClient, action: "status" | "start" | "wait" | "stop", waitMs: number) {
  if (process.platform !== "win32") throw new Error("Starting and stopping the game is only supported on Windows.");
  if (action === "status") return snapshot(bridge);
  if (action === "wait") return waitInGame(bridge, waitMs);

  if (action === "stop") {
    const before = await processes();
    const playersBefore = (await playerCount()) ?? 0;
    if (!before.length) return { phase: "closed", method: "already closed", players: playersBefore };
    // Ask the window to close first; FiveM may ignore it, so end what is left.
    await run("taskkill", before.flatMap((p) => ["/PID", String(p.pid)]), { windowsHide: true }).catch(() => {});
    for (let i = 0; i < 4 && (await processes()).length; i++) await sleep(1000);
    const left = await processes();
    if (left.length) {
      await run("taskkill", ["/F", ...left.flatMap((p) => ["/PID", String(p.pid)])], { windowsHide: true }).catch(() => {});
      for (let i = 0; i < 10 && (await processes()).length; i++) await sleep(1000); // the game can take several seconds to die
    }
    const still = await processes();
    if (still.length) throw new Error(`Could not close: ${still.map((p) => p.name).join(", ")}`);
    // The server keeps a closed player for ~35 s. Map resources must not be touched until it lets go.
    let players = await playerCount();
    for (let i = 0; i < 22 && players && players >= playersBefore; i++) {
      await sleep(2000);
      players = await playerCount();
    }
    return {
      phase: "closed",
      method: left.length ? "forced" : "graceful",
      players: players ?? 0,
      ...(players && { hint: "The server still lists a player. Do not start, stop or restart map resources yet." }),
    };
  }

  const now = await snapshot(bridge);
  if (!now.serverReachable) throw new Error(`Server ${server} does not answer. Start FXServer first.`);
  if (now.phase === "connecting") throw new Error("FiveM is open but not on the server. Call `wait` if it is joining, or `stop` and then `start`.");
  if (now.phase === "closed") {
    if (!fs.existsSync(config.fivemExe)) throw new Error(`FiveM.exe not found at ${config.fivemExe}. Set FIVEM_EXE.`);
    spawn(config.fivemExe, [`fivem://connect/${server}`], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 10 && !(await processes()).length; i++) await sleep(500);
  }
  return waitInGame(bridge, waitMs);
}

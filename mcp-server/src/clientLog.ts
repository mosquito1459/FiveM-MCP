import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export interface ClientLogResult {
  file: string;
  lines: string[];
  nextOffset: number;
  reset: boolean;
}

async function newestLogFile(dir: string): Promise<{ name: string; fullPath: string; size: number }> {
  const names = (await fs.readdir(dir)).filter((n) => /^CitizenFX_log_.*\.log$/.test(n));
  if (names.length === 0) throw new Error(`No CitizenFX_log_*.log in ${dir}`);
  const stats = await Promise.all(
    names.map(async (n) => {
      const fullPath = path.join(dir, n);
      const st = await fs.stat(fullPath);
      return { name: n, fullPath, mtimeMs: st.mtimeMs, size: st.size };
    })
  );
  stats.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { name: stats[0].name, fullPath: stats[0].fullPath, size: stats[0].size };
}

/** Fast stat-only cursor snapshot (used before restarting a resource). */
export async function getClientLogCursor(): Promise<{ file: string; offset: number } | null> {
  try {
    const newest = await newestLogFile(config.clientLogDir);
    return { file: newest.name, offset: newest.size };
  } catch {
    return null;
  }
}

/**
 * Reads the newest CitizenFX_log_*.log of the local FiveM client.
 * Pass `sinceOffset` (and optionally `sinceFile`) from the previous call to read ONLY newly appended bytes.
 */
export async function readClientLog(
  lines = 100,
  filter?: string,
  sinceOffset = 0,
  sinceFile?: string
): Promise<ClientLogResult> {
  const newest = await newestLogFile(config.clientLogDir);
  let raw = "";
  let reset = false;

  if (sinceOffset > 0) {
    if ((sinceFile && sinceFile !== newest.name) || sinceOffset > newest.size) {
      reset = true;
      raw = await fs.readFile(newest.fullPath, "utf8");
    } else if (sinceOffset === newest.size) {
      raw = "";
    } else {
      const len = newest.size - sinceOffset;
      const fh = await fs.open(newest.fullPath, "r");
      try {
        const buf = Buffer.alloc(len);
        const { bytesRead } = await fh.read(buf, 0, len, sinceOffset);
        raw = buf.subarray(0, bytesRead).toString("utf8");
      } finally {
        await fh.close();
      }
    }
  } else {
    raw = await fs.readFile(newest.fullPath, "utf8");
  }

  let all = raw ? raw.split(/\r?\n/).filter((l, idx, arr) => !(idx === arr.length - 1 && l === "")) : [];
  if (filter) {
    const re = new RegExp(filter, "i");
    all = all.filter((l) => re.test(l));
  }
  return { file: newest.name, lines: all.slice(-lines), nextOffset: newest.size, reset };
}

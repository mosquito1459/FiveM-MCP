import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { RconClient } from "../rcon.js";
import { BridgeClient } from "../bridgeClient.js";
import { CdpClient } from "../cdpClient.js";
import { getClientLogCursor, readClientLog } from "../clientLog.js";
import { text, json, fail, evalResult } from "./result.js";

const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface TraceEvent {
  name?: string;
  cat?: string;
  ph?: string;
  ts?: number;
  dur?: number;
  tid?: number;
  args?: Record<string, unknown>;
}

function summarizeProfilerTrace(events: TraceEvent[], resourceFilter?: string) {
  const byResource = new Map<string, { totalUs: number; count: number; maxUs: number }>();
  const byScope = new Map<string, { totalUs: number; count: number; maxUs: number }>();
  const openStacks = new Map<string, TraceEvent[]>();

  const recordSpan = (name: string, durUs: number, args?: Record<string, unknown>) => {
    if (!Number.isFinite(durUs) || durUs < 0) return;
    const resFromArgs = typeof args?.resource === "string" ? args.resource : null;
    const resMatch =
      resFromArgs ||
      name.match(/\(([@a-zA-Z0-9_.-]+?)(?::|\/|\))/)?.[1]?.replace(/^@/, "") ||
      name.match(/@([a-zA-Z0-9_.-]+)\//)?.[1] ||
      null;

    if (resourceFilter && resMatch?.toLowerCase() !== resourceFilter.toLowerCase() && !name.toLowerCase().includes(resourceFilter.toLowerCase())) {
      return;
    }

    if (resMatch) {
      const cur = byResource.get(resMatch) ?? { totalUs: 0, count: 0, maxUs: 0 };
      cur.totalUs += durUs;
      cur.count += 1;
      if (durUs > cur.maxUs) cur.maxUs = durUs;
      byResource.set(resMatch, cur);
    }

    const scopeCur = byScope.get(name) ?? { totalUs: 0, count: 0, maxUs: 0 };
    scopeCur.totalUs += durUs;
    scopeCur.count += 1;
    if (durUs > scopeCur.maxUs) scopeCur.maxUs = durUs;
    byScope.set(name, scopeCur);
  };

  for (const ev of events) {
    if (!ev || !ev.name) continue;
    if (ev.ph === "X" && typeof ev.dur === "number") {
      recordSpan(ev.name, ev.dur, ev.args);
    } else if (ev.ph === "B" && typeof ev.ts === "number") {
      const key = `${ev.tid ?? 0}:${ev.name}`;
      const stack = openStacks.get(key) ?? [];
      stack.push(ev);
      openStacks.set(key, stack);
    } else if (ev.ph === "E" && typeof ev.ts === "number") {
      const key = `${ev.tid ?? 0}:${ev.name}`;
      const stack = openStacks.get(key);
      const startEv = stack?.pop();
      if (startEv && typeof startEv.ts === "number") {
        recordSpan(ev.name, ev.ts - startEv.ts, ev.args ?? startEv.args);
      }
    }
  }

  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  const resources = Array.from(byResource.entries())
    .map(([resource, s]) => ({
      resource,
      totalMs: round3(s.totalUs / 1000),
      avgMs: round3(s.totalUs / 1000 / Math.max(s.count, 1)),
      maxSpikeMs: round3(s.maxUs / 1000),
      samples: s.count,
    }))
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 25);

  const hottestScopes = Array.from(byScope.entries())
    .map(([scope, s]) => ({
      scope,
      totalMs: round3(s.totalUs / 1000),
      avgMs: round3(s.totalUs / 1000 / Math.max(s.count, 1)),
      maxSpikeMs: round3(s.maxUs / 1000),
      samples: s.count,
    }))
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 20);

  return { resources, hottestScopes };
}

export function registerServerTools(server: McpServer, rcon: RconClient, bridge: BridgeClient, cdp: CdpClient) {
  server.tool(
    "execute_server_command",
    "Runs a server console command via RCON and returns its console output (e.g. 'refresh', 'ensure my_res', 'status').",
    { command: z.string().describe("Raw server console command.") },
    async ({ command }) => {
      try {
        return text((await rcon.execute(command)).trim() || "(no console output)");
      } catch (err: any) {
        return fail(`RCON error: ${err.message}`);
      }
    }
  );

  server.tool(
    "restart_resource",
    "Runs 'refresh' (so new/renamed resources and fxmanifest changes are picked up) then 'ensure <name>'. Prefer `reload_and_verify` to restart and automatically collect fresh server/client/NUI errors in one call.",
    { resourceName: z.string().describe("Resource folder name.") },
    async ({ resourceName }) => {
      try {
        const refresh = await rcon.execute("refresh");
        const ensure = await rcon.execute(`ensure ${resourceName}`);
        return text(`${refresh.trim()}\n${ensure.trim()}`.trim() || `ensured ${resourceName}`);
      } catch (err: any) {
        return fail(`RCON error: ${err.message}`);
      }
    }
  );

  server.tool(
    "reload_and_verify",
    "One-call dev-loop reload: snapshots log cursors, runs `refresh` + `ensure <resourceName>`, waits `settleMs` for client & NUI startup, then returns the resource state and ONLY newly emitted server console lines, client F8 errors/warnings, NUI console errors, and hanging NUI callbacks.",
    {
      resourceName: z.string().describe("Resource folder name to refresh and ensure."),
      settleMs: z.number().int().min(100).max(10000).default(1000).describe("Milliseconds to wait after ensure so client Lua & NUI finish loading."),
    },
    async ({ resourceName, settleMs }) => {
      try {
        const beforeStatus = await bridge.getStatus().catch(() => null);
        const serverSince = beforeStatus?.consoleSeq ?? 0;
        const clientCursor = await getClientLogCursor();
        const nuiSince = cdp.getLogCursor();

        const refreshOut = (await rcon.execute("refresh")).trim();
        const ensureOut = (await rcon.execute(`ensure ${resourceName}`)).trim();

        await new Promise((r) => setTimeout(r, settleMs));

        const resEsc = escapeRegex(resourceName);
        const errRe = /script error|error|warn|exception|stack traceback|failed|denied/i;
        const resRe = new RegExp(resEsc, "i");

        const [afterStatus, serverCon, clientCon, nuiCon, nuiCbs] = await Promise.all([
          bridge.getStatus().catch(() => null),
          bridge.getConsole(serverSince, 400).catch(() => ({ lines: [], lastSeq: serverSince })),
          readClientLog(200, `SCRIPT ERROR|error during|Warning|Error|${resEsc}`, clientCursor?.offset ?? 0, clientCursor?.file).catch(
            () => null
          ),
          cdp.consoleLogs(resourceName, nuiSince).catch(() => ({ logs: [], lastSeq: nuiSince })),
          cdp.getNuiCallbacks({ resource: resourceName, hangThresholdMs: 3000, limit: 10 }).catch(() => ({
            hanging: [],
            pending: [],
            recent: [],
          })),
        ]);

        const resourceState = afterStatus?.resources.find((r) => r.name.toLowerCase() === resourceName.toLowerCase())?.state ?? "unknown";
        const serverErrors = serverCon.lines
          .filter((l) => errRe.test(l.message))
          .map((l) => `[${l.channel}] ${l.message.trimEnd()}`);
        const serverResourceLogs = serverCon.lines
          .filter((l) => (resRe.test(l.channel) || resRe.test(l.message)) && !errRe.test(l.message))
          .map((l) => `[${l.channel}] ${l.message.trimEnd()}`);
        const clientErrors = (clientCon?.lines ?? []).filter((l) => errRe.test(l));
        const nuiErrors = nuiCon.logs.filter((l) => /error|warn|pageerror/i.test(l.type) || errRe.test(l.text));

        const healthy =
          resourceState === "started" &&
          serverErrors.length === 0 &&
          clientErrors.length === 0 &&
          nuiErrors.length === 0 &&
          nuiCbs.hanging.length === 0;

        return json({
          healthy,
          resourceName,
          resourceState,
          rconOutput: [refreshOut, ensureOut].filter(Boolean).join("\n") || "(no console output)",
          serverErrors,
          serverResourceLogs,
          clientLogs: clientCon?.lines ?? [],
          nuiLogs: nuiCon.logs,
          hangingNuiCallbacks: nuiCbs.hanging,
          cursors: {
            serverLastSeq: serverCon.lastSeq,
            clientLogFile: clientCon?.file ?? clientCursor?.file ?? null,
            clientNextOffset: clientCon?.nextOffset ?? clientCursor?.offset ?? 0,
            nuiLastSeq: nuiCon.lastSeq,
          },
        });
      } catch (err: any) {
        return fail(`reload_and_verify failed: ${err.message}`);
      }
    }
  );

  server.tool(
    "get_server_console",
    "Reads the FXServer console (all resources' prints and SCRIPT ERRORs) from the bridge ring buffer. Pass `since` = lastSeq from the previous call to get only new lines.",
    {
      since: z.number().int().default(0).describe("Only lines with seq > since."),
      limit: z.number().int().default(200).describe("Max lines (newest kept)."),
      filter: z.string().optional().describe("Case-insensitive regex to keep only matching lines, e.g. 'error|warn'."),
    },
    async ({ since, limit, filter }) => {
      try {
        const { lines, lastSeq } = await bridge.getConsole(since, limit);
        const re = filter ? new RegExp(filter, "i") : null;
        const body = lines
          .filter((l) => !re || re.test(l.message))
          .map((l) => `[${l.channel}] ${l.message.trimEnd()}`)
          .join("\n");
        return text(`lastSeq=${lastSeq}\n${body || "(no new lines)"}`);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "eval_server_lua",
    "Runs Lua inside FXServer (global env of ai_dev_bridge; Wait() allowed). Use `return` to get a value; use exports.<res>:<fn>() to reach other resources.",
    { code: z.string().describe("Server Lua, e.g. 'return #GetPlayers()'.") },
    async ({ code }) => {
      try {
        return evalResult(await bridge.evalServerLua(code));
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "get_server_status",
    "Lists connected players (id, name, coords) and every resource with its state.",
    {},
    async () => {
      try {
        return json(await bridge.getStatus());
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "trace_events",
    "Starts, reads, or stops live event & StateBag tracing on FXServer and/or the FiveM client. Captures custom net/local events, OneSync StateBag mutations, and client GTA `gameEventTriggered` events (damage, vehicle entry, etc.). Auto-expires after `durationMs` so listeners never leak.",
    {
      action: z.enum(["start", "read", "stop"]).describe("'start' attaches listeners, 'read' fetches buffered events, 'stop' removes listeners."),
      side: z.enum(["both", "server", "client"]).default("both"),
      events: z.array(z.string()).default([]).describe("Event names to hook on `start`, e.g. ['esx:setJob', 'my_shop:buy']."),
      stateBags: z.boolean().default(true).describe("Capture StateBag changes (`Entity.state`, `Player.state`, `GlobalState`) on `start`."),
      keyFilter: z.string().optional().describe("Optional StateBag key filter on `start`."),
      bagFilter: z.string().optional().describe("Optional StateBag bagName filter (e.g. 'player:1', 'entity:65533') on `start`."),
      gameEvents: z.boolean().default(false).describe("Capture client `gameEventTriggered` events (damage, entering vehicles) on `start`."),
      durationMs: z.number().int().min(1000).max(300000).default(30000).describe("Auto-stop timeout in ms on `start`."),
      clear: z.boolean().default(true).describe("Clear previous trace buffer on `start`."),
      sinceServerSeq: z.number().int().default(0).describe("Cursor for server entries on `read`."),
      sinceClientSeq: z.number().int().default(0).describe("Cursor for client entries on `read`."),
      limit: z.number().int().default(100).describe("Max entries per side on `read`."),
      targetPlayerId: target,
    },
    async ({
      action,
      side,
      events,
      stateBags,
      keyFilter,
      bagFilter,
      gameEvents,
      durationMs,
      clear,
      sinceServerSeq,
      sinceClientSeq,
      limit,
      targetPlayerId,
    }) => {
      try {
        const wantServer = side === "both" || side === "server";
        const wantClient = side === "both" || side === "client";
        const out: Record<string, unknown> = { action, side };

        const makeLuaCall = (isClient: boolean) => {
          if (action === "stop") return "return AiBridgeTraceStop()";
          if (action === "read") {
            const since = isClient ? sinceClientSeq : sinceServerSeq;
            return `return AiBridgeTraceRead(${since}, ${limit})`;
          }
          const opts = { events, stateBags, keyFilter, bagFilter, gameEvents: isClient ? gameEvents : false, durationMs, clear };
          return `return AiBridgeTraceStart(json.decode(${JSON.stringify(JSON.stringify(opts))}))`;
        };

        if (wantServer) {
          const sr = await bridge.evalServerLua(makeLuaCall(false));
          out.server = sr.success ? sr.result : { error: sr.error };
        }
        if (wantClient) {
          const cr = await bridge.evalClientLua(makeLuaCall(true), targetPlayerId).catch((e: any) => ({
            success: false,
            error: e.message,
          }));
          out.client = cr.success ? (cr as any).result : { error: cr.error };
        }
        return json(out);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "profile_performance",
    "Profiles FXServer resource CPU time (records `frames` server ticks via CitizenFX profiler, parses Chrome trace JSON for avg/max/total ms per resource & hottest scopes) and collects live client FPS, frame time ms, and entity pool counts.",
    {
      frames: z.number().int().min(20).max(500).default(100).describe("Number of FXServer ticks to record."),
      resourceFilter: z.string().optional().describe("Optional resource name to focus the server trace summary on."),
      includeClientMetrics: z.boolean().default(true).describe("Also fetch client FPS, frameTimeMs, and entity pool counts."),
      targetPlayerId: target,
    },
    async ({ frames, resourceFilter, includeClientMetrics, targetPlayerId }) => {
      let tempTracePath: string | null = null;
      try {
        const pathRes = await bridge.evalServerLua("return GetResourcePath(GetCurrentResourceName())");
        if (!pathRes.success || typeof pathRes.result !== "string") {
          return fail(`Could not resolve ai_dev_bridge path: ${pathRes.error}`);
        }
        tempTracePath = path.join(pathRes.result, `_mcp_prof_${Date.now()}.json`).replace(/\\/g, "/");

        const clientPromise = includeClientMetrics
          ? bridge.evalClientLua("return AiBridgeClientMetrics()", targetPlayerId).catch((e: any) => ({ success: false, error: e.message }))
          : Promise.resolve(null);

        await rcon.execute(`profiler record ${frames}`);
        const waitRes = await bridge.evalServerLua(
          `local deadline = os.clock() + 25.0
           while ProfilerIsRecording() and os.clock() < deadline do Wait(100) end
           return not ProfilerIsRecording()`,
          30000
        );
        if (!waitRes.success || !waitRes.result) {
          return fail("FXServer profiler did not finish recording within 25s.");
        }

        await rcon.execute(`profiler saveJSON "${tempTracePath}"`);
        await new Promise((r) => setTimeout(r, 250));

        const rawJson = await fs.readFile(tempTracePath, "utf8");
        const parsed = JSON.parse(rawJson);
        const traceEvents: TraceEvent[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.traceEvents) ? parsed.traceEvents : [];
        const summary = summarizeProfilerTrace(traceEvents, resourceFilter);
        const clientRes = await clientPromise;

        return json({
          recordedFrames: frames,
          resourceFilter: resourceFilter ?? null,
          serverCpuByResource: summary.resources,
          serverHottestScopes: summary.hottestScopes,
          clientMetrics: clientRes ? (clientRes.success ? (clientRes as any).result : { error: clientRes.error }) : undefined,
        });
      } catch (err: any) {
        return fail(`profile_performance failed: ${err.message}`);
      } finally {
        if (tempTracePath) {
          await fs.unlink(tempTracePath).catch(() => {});
        }
      }
    }
  );
}

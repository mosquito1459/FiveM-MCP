import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BridgeClient } from "../bridgeClient.js";
import { CdpClient } from "../cdpClient.js";
import { fail, image, json, text } from "./result.js";

const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");
const saveTo = z.string().optional().describe("Also write the image to this file path (extension added if missing).");

async function screenshot(bridge: BridgeClient, cdp: CdpClient, targetPlayerId?: number, includeNui = false) {
  const uri = await bridge.captureScreenshot(targetPlayerId);
  const m = uri.match(/^data:([^;]+);base64,(.*)$/s);
  if (!m) throw new Error(`Unexpected screenshot payload: ${uri.slice(0, 80)}`);
  if (!includeNui) return { mimeType: m[1], base64: m[2], caption: undefined as string | undefined };
  const merged = await cdp.compositeScreenshot(m[2], m[1]);
  return { mimeType: merged.mimeType, base64: merged.base64, caption: merged.note };
}

export function registerVisualTools(server: McpServer, bridge: BridgeClient, cdp: CdpClient) {
  server.tool(
    "capture_game_screenshot",
    "Screenshot of the player's game view via `screencapture` (3D scene, minimap, native DrawText). Set `includeNui: true` to composite the live NUI UI overlay on top so you see the exact full screen the player sees.",
    {
      includeNui: z.boolean().default(false).describe("Composite the transparent NUI overlay onto the 3D game screenshot."),
      targetPlayerId: target,
      saveTo,
    },
    async ({ includeNui, targetPlayerId, saveTo }) => {
      try {
        const s = await screenshot(bridge, cdp, targetPlayerId, includeNui);
        return await image(s.base64, s.mimeType, { saveTo, caption: s.caption });
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "inspect_entities",
    "Finds vehicles/peds/objects around the player. Returns first a plain-text report (player id/name/position/heading, then one line per entity: model, distance in metres, exact position, heading, entity handle, netId, plate, screen position, stateBag keys) — " +
      "trust these numbers over anything read from the image — then the same data as JSON (normalized screen coords 0..1, top-left origin, plus entity StateBags & vehicle health). " +
      "`centerLabel` is the on-screen entity closest to the screen centre (i.e. 'the one in front'). " +
      "By default it also draws an in-game label '[n] model / ent / net / coords' over each entity (native DrawText) and returns a game screenshot showing them.",
    {
      types: z.array(z.enum(["vehicle", "ped", "object"])).default(["vehicle", "ped"]),
      radius: z.number().default(30).describe("Metres around the player."),
      max: z.number().int().default(8).describe("Max entities (closest first)."),
      includeStateBags: z.boolean().default(true).describe("Include Entity(ent).state keys and values."),
      overlay: z.boolean().default(true).describe("Draw labels in-game."),
      durationMs: z.number().int().default(8000).describe("How long labels stay on screen. 0 clears them."),
      screenshot: z.boolean().default(true).describe("Return a game screenshot with the labels."),
      includeNui: z.boolean().default(false).describe("Also composite NUI on the screenshot when `screenshot` is true."),
      targetPlayerId: target,
      saveTo,
    },
    async ({ types, radius, max, includeStateBags, overlay, durationMs, screenshot: wantShot, includeNui, targetPlayerId, saveTo }) => {
      try {
        const opts = { types, radius, max, includeStateBags, durationMs: overlay ? durationMs : 0 };
        const r = await bridge.evalClientLua(`return AiBridgeInspect(json.decode(${JSON.stringify(JSON.stringify(opts))}))`, targetPlayerId);
        if (!r.success) return fail(`inspect failed: ${r.error}`);
        const { report, ...rest } = r.result as { report: string };
        const data = { content: [...text(report).content, ...json(rest).content] };
        if (!wantShot) return data;
        await new Promise((res) => setTimeout(res, 150)); // let the labels render for a few frames
        const s = await screenshot(bridge, cdp, targetPlayerId, includeNui);
        const img = await image(s.base64, s.mimeType, { saveTo, caption: s.caption });
        return { content: [...data.content, ...img.content] };
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "inspect_statebags",
    "Reads FiveM OneSync StateBags (`Player(id).state`, `Entity(netId).state`, `GlobalState`) on both FXServer and the game client, and checks server-vs-client entity position sync delta + ownership.",
    {
      netId: z.number().int().optional().describe("Optional networked entity netId to inspect (`entity:<netId>`) and compare server/client sync."),
      includeGlobal: z.boolean().default(false).describe("Include `GlobalState` keys (can be large on some servers)."),
      compareClient: z.boolean().default(true).describe("Also read the same state bags on the client to detect sync mismatches."),
      keys: z.array(z.string()).optional().describe("Optional explicit StateBag keys to probe in addition to auto-discovered keys."),
      targetPlayerId: target,
    },
    async ({ netId, includeGlobal, compareClient, keys, targetPlayerId }) => {
      try {
        return json(await bridge.inspectStateBags({ targetPlayer: targetPlayerId, netId, includeGlobal, compareClient, keys }));
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );
}

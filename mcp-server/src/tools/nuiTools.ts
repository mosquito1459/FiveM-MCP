import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CdpClient } from "../cdpClient.js";
import { BridgeClient } from "../bridgeClient.js";
import { text, json, fail, image } from "./result.js";

const resource = z.string().describe("Resource whose ui_page to target (e.g. 'bz-phone'), or 'root' for the whole NUI overlay.");
const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");

export function registerNuiTools(server: McpServer, cdp: CdpClient, bridge: BridgeClient) {
  const wrap =
    <A,>(fn: (args: A) => Promise<any>) =>
    async (args: A) => {
      try {
        return await fn(args);
      } catch (err: any) {
        return fail(err.message);
      }
    };

  server.tool(
    "list_nui_frames",
    "Lists NUI frames loaded in the game client (each resource ui_page is an iframe at https://cfx-nui-<resource>/...).",
    {},
    wrap(async () => json(await cdp.listFrames()))
  );

  server.tool(
    "inspect_nui_dom",
    "Returns the live HTML of a resource's NUI (or the outerHTML of one selector). Prefer `inspect_nui_interactive` first for complex UIs to save tokens.",
    { resourceName: resource, selector: z.string().optional() },
    wrap(async ({ resourceName, selector }) => text(await cdp.inspectDOM(resourceName, selector)))
  );

  server.tool(
    "inspect_nui_interactive",
    "Returns a compact list of visible interactive elements (buttons, inputs, links, clickable slots) in a resource's NUI frame with unique CSS selectors, text/values, and bounding boxes. Much smaller and cleaner than raw HTML.",
    {
      resourceName: resource,
      rootSelector: z.string().optional().describe("Optional container selector to scope inspection."),
      maxItems: z.number().int().default(120).describe("Max interactive elements to return."),
    },
    wrap(async ({ resourceName, rootSelector, maxItems }) =>
      json(await cdp.inspectInteractive(resourceName, { rootSelector, maxItems }))
    )
  );

  server.tool(
    "eval_nui_js",
    "Evaluates a JavaScript expression inside a resource's NUI frame and returns the (JSON-serializable) result. Await promises by writing an async IIFE.",
    { resourceName: resource, expression: z.string() },
    wrap(async ({ resourceName, expression }) => json(await cdp.evaluateJS(resourceName, expression)))
  );

  server.tool(
    "capture_nui_screenshot",
    "Screenshot of a resource's NUI frame (or one element) via DevTools. Shows NUI only; use `capture_game_screenshot` with `includeNui: true` to see 3D game + NUI composited together.",
    {
      resourceName: resource,
      selector: z.string().optional(),
      saveTo: z.string().optional().describe("Also write the PNG to this file path."),
    },
    wrap(async ({ resourceName, selector, saveTo }) => image(await cdp.screenshot(resourceName, selector), "image/png", { saveTo }))
  );

  server.tool(
    "simulate_nui_click",
    "Clicks an element inside a resource's NUI frame, even when another resource's page covers it. The agent cursor glides there and shows the button on the player's screen.",
    {
      resourceName: resource,
      selector: z.string(),
      button: z.enum(["left", "right", "middle"]).default("left"),
      clickCount: z.number().int().min(1).max(3).default(1).describe("2 = double click."),
    },
    wrap(async ({ resourceName, selector, button, clickCount }) => {
      await cdp.click(resourceName, selector, button, clickCount);
      return text(`${button}-clicked ${selector}`);
    })
  );

  server.tool(
    "simulate_nui_input",
    "Types text into an input inside a resource's NUI frame.",
    {
      resourceName: resource,
      selector: z.string(),
      text: z.string(),
      clearFirst: z.boolean().default(false).describe("Clear the input's current value before typing."),
    },
    wrap(async ({ resourceName, selector, text: t, clearFirst }) => {
      await cdp.type(resourceName, selector, t, clearFirst);
      return text(`typed into ${selector}`);
    })
  );

  server.tool(
    "simulate_nui_key",
    "Presses a keyboard key (e.g. 'Escape' to close a menu, 'Enter', 'ArrowDown', 'Backspace') inside a resource's NUI frame. Works even when the FiveM window is unfocused.",
    {
      resourceName: resource,
      key: z.string().describe("Key name, e.g. 'Escape', 'Enter', 'Tab', 'ArrowDown', 'Backspace'."),
      selector: z.string().optional().describe("Optional element selector to focus before pressing the key."),
    },
    wrap(async ({ resourceName, key, selector }) => {
      await cdp.pressKey(resourceName, key, selector);
      return text(`pressed '${key}' in ${resourceName}`);
    })
  );

  server.tool(
    "simulate_nui_drag",
    "Drags an element from `sourceSelector` and drops it onto `targetSelector` inside a resource's NUI frame (ideal for inventory item slots and sliders).",
    {
      resourceName: resource,
      sourceSelector: z.string().describe("CSS selector of the element to drag."),
      targetSelector: z.string().describe("CSS selector of the drop target."),
    },
    wrap(async ({ resourceName, sourceSelector, targetSelector }) => {
      const r = await cdp.dragAndDrop(resourceName, sourceSelector, targetSelector);
      return json({ dragged: true, sourceSelector, targetSelector, ...r });
    })
  );

  server.tool(
    "get_nui_console",
    "Reads NUI console messages and uncaught JS/browser errors. Pass `since` = lastSeq from the previous call to see only new messages.",
    {
      resourceName: z.string().optional().describe("Only this resource's frame (uncaught errors are always included)."),
      since: z.number().int().default(0).describe("Only entries with seq > since."),
    },
    wrap(async ({ resourceName, since }) => {
      const { logs, lastSeq } = await cdp.consoleLogs(resourceName, since);
      const body = logs.length
        ? logs.map((l) => `[${l.type}] ${l.text}${l.url ? `  (${l.url})` : ""}`).join("\n")
        : "(no new console messages)";
      return text(`lastSeq=${lastSeq}\n${body}`);
    })
  );

  server.tool(
    "get_nui_callbacks",
    "Inspects NUI -> Lua `RegisterNUICallback` HTTP requests (`https://<resource>/<callback>`) and detects hanging callbacks where Lua errored before calling `cb(...)`.",
    {
      resourceName: z.string().optional().describe("Filter to a single resource."),
      hangThresholdMs: z.number().int().default(4000).describe("Flag in-flight callbacks older than this (ms) as hanging."),
      limit: z.number().int().default(30).describe("Max recent callbacks to return."),
    },
    wrap(async ({ resourceName, hangThresholdMs, limit }) =>
      json(await cdp.getNuiCallbacks({ resource: resourceName, hangThresholdMs, limit }))
    )
  );

  server.tool(
    "reset_nui_focus",
    "Checks `IsNuiFocused()` on the client and calls `SetNuiFocus(false, false)` + `SetNuiFocusKeepInput(false)` so a broken or closed menu doesn't trap the player's mouse/keyboard.",
    { targetPlayerId: target },
    wrap(async ({ targetPlayerId }) => {
      const r = await bridge.evalClientLua(
        `local wasFocused = IsNuiFocused() == true or IsNuiFocused() == 1
         local wasKeep = type(IsNuiFocusKeepingInput) == 'function' and (IsNuiFocusKeepingInput() == true or IsNuiFocusKeepingInput() == 1) or false
         SetNuiFocus(false, false)
         if type(SetNuiFocusKeepInput) == 'function' then SetNuiFocusKeepInput(false) end
         return { wasFocused = wasFocused, wasKeepInput = wasKeep, nowFocused = IsNuiFocused() == true or IsNuiFocused() == 1 }`,
        targetPlayerId
      );
      return r.success ? json(r.result) : fail(r.error ?? "reset_nui_focus failed");
    })
  );
}

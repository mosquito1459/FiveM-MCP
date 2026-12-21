import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BridgeClient } from "../bridgeClient.js";
import { CdpClient } from "../cdpClient.js";
import { BUTTON_LABEL, type Button, type Point } from "../screen.js";
import { fail, image, json } from "./result.js";

const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CLICK: Record<string, { button: Button; count: number; control: string }> = {
  left_click: { button: "left", count: 1, control: "LMB" },
  double_click: { button: "left", count: 2, control: "LMB" },
  right_click: { button: "right", count: 1, control: "RMB" },
  middle_click: { button: "middle", count: 1, control: "MMB" },
};

// Game key names -> the names a browser page expects, so the same names work in menus and in the 3D game.
const PAGE_KEYS: Record<string, string> = {
  SPACE: "Space", ENTER: "Enter", RETURN: "Enter", ESC: "Escape", ESCAPE: "Escape", TAB: "Tab", BACKSPACE: "Backspace", DELETE: "Delete", INSERT: "Insert",
  UP: "ArrowUp", DOWN: "ArrowDown", LEFT: "ArrowLeft", RIGHT: "ArrowRight", HOME: "Home", END: "End", PAGEUP: "PageUp", PAGEDOWN: "PageDown",
  SHIFT: "Shift", LSHIFT: "Shift", CTRL: "Control", LCTRL: "Control", CONTROL: "Control", ALT: "Alt", LALT: "Alt",
};
const pageKey = (k: string) => PAGE_KEYS[k.toUpperCase()] ?? (/^f\d+$/i.test(k) ? k.toUpperCase() : /^[A-Z]$/.test(k) ? k.toLowerCase() : k);

/** 'SHIFT+W' -> ['SHIFT', 'W']; a lone '+' stays a key. */
const splitKeys = (text: string) => (text.length > 1 ? text.split("+").map((k) => k.trim()).filter(Boolean) : [text]);

export function registerScreenTools(server: McpServer, bridge: BridgeClient, cdp: CdpClient) {
  const screen = cdp.screen;

  const lua = async (code: string, targetPlayerId?: number) => {
    const r = await bridge.evalClientLua(code, targetPlayerId);
    if (!r.success) throw new Error(r.error ?? "client Lua failed");
    return r.result as any;
  };

  /** Where a real mouse/keyboard would go right now. */
  const inputTarget = async (targetPlayerId?: number): Promise<"nui" | "world" | "pause"> => {
    if (!(await cdp.inServer())) return "nui"; // FiveM main menu
    return lua(
      `local function on(v) return v == true or v == 1 end
       return on(IsNuiFocused()) and 'nui' or on(IsPauseMenuActive()) and 'pause' or 'world'`,
      targetPlayerId
    );
  };

  const simulate = async (opts: object, targetPlayerId?: number) => {
    const r = await lua(`return AiBridgeSimulateControl(json.decode(${JSON.stringify(JSON.stringify(opts))}))`, targetPlayerId);
    if (r?.ok === false) throw new Error(r.error);
  };

  const look = async (opts: { yaw?: number; pitch?: number; u?: number; v?: number; durationMs?: number }, targetPlayerId?: number) => {
    const r = await lua(`return AiBridgeLook(json.decode(${JSON.stringify(JSON.stringify(opts))}))`, targetPlayerId);
    if (!r?.ok) throw new Error(r?.error ?? "look failed");
    return r as { turnedRight: number; tilted: number; heading: number; pitch: number };
  };

  server.tool(
    "game_computer",
    "Computer-use for the FiveM screen: look, move the mouse, click, drag, scroll and type by pixel coordinates. A visible agent cursor shows the player what is being pressed. " +
      "Runs inside the FiveM process: the Windows cursor, keyboard and focused app are never touched, so the user can keep working in another window. " +
      "Coordinates are pixels of the frame this tool returns (1280 wide). Every action returns a fresh frame of the full screen (3D + NUI). " +
      "Input goes where a real mouse would: the focused menu when NUI has focus, otherwise the 3D game (`mouse_move` centres the view on that point, `mouse_look` turns it by degrees; left click = attack, right click = aim).",
    {
      action: z.enum([
        "screenshot", "mouse_move", "mouse_look", "left_click", "right_click", "double_click", "middle_click", "left_click_drag", "scroll", "type", "key", "key_down", "key_up", "wait",
      ]),
      coordinate: z.array(z.number()).length(2).optional().describe("[x, y] in frame pixels. Drag: the end point."),
      startCoordinate: z.array(z.number()).length(2).optional().describe("[x, y] where a drag starts."),
      text: z.string().optional().describe("Text for `type`, or a key or combo for `key`, `key_down` and `key_up`: 'W', 'SHIFT+W', 'SPACE', 'E', 'F2', 'ENTER', 'ESC', 'CTRL+A'. `key_down` keeps it held (auto-release after 10 s or `durationMs`), e.g. hold W, jump with SPACE, then `key_up` W."),
      scrollY: z.number().default(300).describe("Pixels for `scroll`: positive = down, negative = up."),
      yaw: z.number().min(-360).max(360).default(0).describe("`mouse_look`: degrees to turn, right positive, left negative (180 = look behind)."),
      pitch: z.number().min(-135).max(135).default(0).describe("`mouse_look`: degrees to tilt, up positive, down negative."),
      durationMs: z.number().int().min(0).max(15000).optional().describe("`wait`: how long. Clicks and keys in the 3D game: how long to hold (default 80). `mouse_look`: how long the turn takes (default 350)."),
      returnFrame: z.boolean().default(true).describe("Set false to skip the picture when chaining actions."),
      targetPlayerId: target,
    },
    async ({ action, coordinate, startCoordinate, text, scrollY, yaw, pitch, durationMs, returnFrame, targetPlayerId }) => {
      try {
        const size = await screen.size();
        const toPoint = (c: number[] | undefined, name: string): Point => {
          if (!c) throw new Error(`\`${name}\` is required for ${action}.`);
          if (c[0] < 0 || c[1] < 0 || c[0] >= size.width || c[1] >= size.height)
            throw new Error(`\`${name}\` ${c.join(",")} is outside the ${size.width}x${size.height} frame.`);
          return { x: c[0] * size.scale, y: c[1] * size.scale };
        };

        let where = "";
        if (action === "wait") {
          await sleep(durationMs ?? 1000);
        } else if (action !== "screenshot") {
          const at = await inputTarget(targetPlayerId);
          if (at === "pause") throw new Error("The GTA Pause Menu is open and takes no NUI or camera input. Use `control_pause_menu`.");
          where = at === "nui" ? " in the focused NUI" : " in the 3D game";
          const page = await cdp.rootPage();

          if (action === "type") {
            if (!text) throw new Error("`text` is required for type.");
            if (at === "world") throw new Error("No NUI has focus, so there is nothing to type into. Open the menu or chat first.");
            await screen.label(`Typing "${text}"`);
            await page.keyboard.type(text);
          } else if (action === "key" || action === "key_down" || action === "key_up") {
            if (!text) throw new Error(`\`text\` is required for ${action}.`);
            const keys = splitKeys(text);
            await screen.label(`${{ key: "Key", key_down: "Holding", key_up: "Released" }[action]} ${text}`);
            if (at === "nui") {
              const names = keys.map(pageKey) as any[];
              if (action !== "key_up") for (const k of names) await page.keyboard.down(k);
              if (action === "key") await sleep(durationMs ?? 0);
              if (action !== "key_down") for (const k of names.reverse()) await page.keyboard.up(k);
            } else if (action === "key") await simulate({ controls: keys, holdMs: durationMs ?? 80 }, targetPlayerId);
            else {
              const payload = { action: action === "key_down" ? "down" : "up", keys, maxHoldMs: durationMs };
              const r = await lua(`return AiBridgeKeyboard(json.decode(${JSON.stringify(JSON.stringify(payload))}))`, targetPlayerId);
              if (!r?.ok) throw new Error(r?.error ?? "keyboard failed");
            }
          } else if (action === "mouse_look") {
            if (at === "nui") throw new Error("A menu has the mouse, so it cannot turn the camera. Close the menu first (`key` ESC).");
            const { w, h } = size.viewport;
            const ms = durationMs ?? 350;
            const label = [yaw && `${yaw > 0 ? "right" : "left"} ${Math.abs(yaw)}°`, pitch && `${pitch > 0 ? "up" : "down"} ${Math.abs(pitch)}°`].filter(Boolean);
            await screen.moveTo({ x: w / 2, y: h / 2 }, `Look ${label.join(", ")}`);
            const push = (deg: number, half: number) => Math.max(-0.6, Math.min(0.6, deg / 90)) * half;
            const [r] = await Promise.all([
              look({ yaw, pitch, durationMs: ms }, targetPlayerId),
              screen.moveTo({ x: w / 2 + push(yaw, w / 2), y: h / 2 - push(pitch, h / 2) }, `Look ${label.join(", ")}`),
            ]);
            where = `: turned right ${r.turnedRight.toFixed(1)}°, tilted ${r.tilted.toFixed(1)}°, camera heading ${r.heading.toFixed(1)}°, pitch ${r.pitch.toFixed(1)}°`;
          } else if (action === "left_click_drag") {
            if (at === "world") throw new Error("Dragging needs a focused NUI menu.");
            await screen.drag(page, toPoint(startCoordinate, "startCoordinate"), toPoint(coordinate, "coordinate"));
          } else {
            const p = toPoint(coordinate, "coordinate");
            const click = CLICK[action];
            if (at === "nui") {
              if (click) await screen.click(page, p, click.button, click.count);
              else {
                await screen.moveTo(p, action === "scroll" ? "Scrolling" : "Moving");
                await page.mouse.move(p.x, p.y);
                if (action === "scroll") await page.mouse.wheel({ deltaY: scrollY });
              }
            } else {
              if (action === "scroll") {
                await screen.moveTo(p, "Scrolling");
                await simulate({ input: scrollY > 0 ? "WHEELDOWN" : "WHEELUP" }, targetPlayerId);
              } else {
                await screen.moveTo(p, click ? BUTTON_LABEL[click.button] : "Looking", click?.button);
                await look({ u: p.x / size.viewport.w, v: p.y / size.viewport.h }, targetPlayerId);
                // The point just looked at is now under the crosshair, so the cursor follows it to the centre.
                await screen.moveTo({ x: size.viewport.w / 2, y: size.viewport.h / 2 }, click ? BUTTON_LABEL[click.button] : "Looking", click?.button);
                if (click) {
                  const step = { input: click.control, holdMs: durationMs ?? 80 };
                  await screen.pressing(click.button, () => simulate({ steps: Array(click.count).fill(step) }, targetPlayerId));
                }
              }
            }
          }
          await sleep(150); // let the UI react before the picture
        }

        const done = `${action} done${where}`;
        if (!returnFrame) return json({ ok: true, done });
        const f = await screen.frame(size);
        return await image(f.base64, f.mimeType, {
          caption: `${done}. Frame ${f.width}x${f.height}; NUI viewport ${f.viewport.w}x${f.viewport.h} (element bounds from inspect_nui_interactive / ${f.scale.toFixed(3)} = frame pixels). The blue edge and cursor are the agent overlay.`,
        });
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "watch_game_screen",
    "Watches the player's screen live: returns consecutive frames (3D + NUI) with timestamps, read inside the FiveM process while other apps may cover the window. Use it for motion that one screenshot misses: animations, vehicles, menus opening, flicker. Manages roughly 3 frames per second.",
    {
      frames: z.number().int().min(1).max(12).default(4),
      intervalMs: z.number().int().min(0).max(5000).default(400).describe("Time between frame starts. 0 = as fast as possible."),
    },
    async ({ frames, intervalMs }) => {
      try {
        const size = await screen.size();
        const start = Date.now();
        const content = [];
        for (let i = 0; i < frames; i++) {
          await sleep(Math.max(0, start + i * intervalMs - Date.now()));
          const t = Date.now() - start;
          const f = await screen.frame(size);
          content.push(...(await image(f.base64, f.mimeType, { caption: `frame ${i + 1}/${frames} at ${t} ms` })).content);
        }
        return { content };
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "agent_overlay",
    "Turns the in-game agent cursor and blue working frame on or off. They appear by themselves on every tool call and fade 30 s after the last one; switch them off only for clean screenshots, then back on.",
    { enabled: z.boolean() },
    async ({ enabled }) => {
      screen.enabled = enabled;
      if (!enabled) await screen.hide();
      return json({ enabled });
    }
  );
}

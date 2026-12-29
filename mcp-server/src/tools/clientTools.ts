import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BridgeClient } from "../bridgeClient.js";
import { CdpClient } from "../cdpClient.js";
import { readClientLog } from "../clientLog.js";
import { controlFiveMWindow } from "../processControl.js";
import { gameSession } from "../gameProcess.js";
import { text, json, fail, evalResult } from "./result.js";

const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");

const inputStepSchema = z.object({
  input: z.union([z.string(), z.number()]).optional().describe("Single key/control name (e.g. 'E', 'F2', 'FRONTEND_UP', '+handsup') or GTA control ID."),
  controls: z.array(z.union([z.string(), z.number()])).optional().describe("Chord of controls to hold simultaneously in the same frames (e.g. ['SPRINT', 'W'] or ['AIM', 'ATTACK'])."),
  holdMs: z.number().int().min(0).max(15000).optional().describe("How long to hold in ms (default 80)."),
  waitAfterMs: z.number().int().min(0).max(10000).optional().describe("Pause after releasing before next step (default 50)."),
  pad: z.number().int().optional().describe("Control group: 0 = PLAYER_CONTROL, 2 = FRONTEND_CONTROL (auto-selected when Pause Menu is open)."),
  value: z.number().optional().describe("Control normal intensity (-1.0..1.0, default 1.0)."),
});

export function registerClientTools(server: McpServer, bridge: BridgeClient, cdp: CdpClient) {
  const run = async (code: string, targetPlayerId?: number, timeoutMs?: number) => {
    try {
      return evalResult(await bridge.evalClientLua(code, targetPlayerId, timeoutMs));
    } catch (err: any) {
      return fail(err.message);
    }
  };

  server.tool(
    "eval_client_lua",
    "Runs Lua inside the game client (natives, PlayerPedId(), Wait() allowed). Automatically uses latent net events for larger payloads up to 512 KB so the player is not overflow-kicked.",
    {
      code: z.string().describe("Client Lua, e.g. 'return GetEntityCoords(PlayerPedId())'."),
      targetPlayerId: target,
      timeoutMs: z.number().int().optional().describe("How long the server waits for the client (default 15000)."),
    },
    async ({ code, targetPlayerId, timeoutMs }) => run(code, targetPlayerId, timeoutMs)
  );

  server.tool(
    "trigger_client_event",
    "Triggers a client net event on the player from the server.",
    {
      eventName: z.string(),
      args: z.array(z.any()).default([]),
      targetPlayerId: target,
    },
    async ({ eventName, args, targetPlayerId }) => {
      try {
        return json(await bridge.triggerClientEvent(eventName, targetPlayerId, args));
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "get_player_coords",
    "Player ped position and heading.",
    { targetPlayerId: target },
    async ({ targetPlayerId }) =>
      run("local p = PlayerPedId() local c = GetEntityCoords(p) return { x = c.x, y = c.y, z = c.z, heading = GetEntityHeading(p) }", targetPlayerId)
  );

  server.tool(
    "set_player_coords",
    "Teleports the player ped.",
    { x: z.number(), y: z.number(), z: z.number(), heading: z.number().optional(), targetPlayerId: target },
    async ({ x, y, z: zz, heading, targetPlayerId }) =>
      run(
        `local p = PlayerPedId() SetEntityCoords(p, ${x}+0.0, ${y}+0.0, ${zz}+0.0, false, false, false, false)` +
          (heading === undefined ? "" : ` SetEntityHeading(p, ${heading}+0.0)`) +
          " return true",
        targetPlayerId
      )
  );

  server.tool(
    "spawn_client_vehicle",
    "Spawns a vehicle 5m in front of the player, seats them in it, and registers it for automatic removal via `cleanup_session`.",
    { model: z.string().regex(/^[\w-]+$/).describe("Vehicle model name, e.g. 'adder'."), targetPlayerId: target },
    async ({ model, targetPlayerId }) =>
      run(
        `local hash = GetHashKey("${model}")
         if not IsModelInCdimage(hash) then return { error = "unknown model ${model}" } end
         RequestModel(hash)
         local t = GetGameTimer() + 5000
         while not HasModelLoaded(hash) and GetGameTimer() < t do Wait(50) end
         if not HasModelLoaded(hash) then return { error = "model load timeout" } end
         local p = PlayerPedId()
         local c = GetOffsetFromEntityInWorldCoords(p, 0.0, 5.0, 0.0)
         local veh = CreateVehicle(hash, c.x, c.y, c.z, GetEntityHeading(p), true, false)
         SetPedIntoVehicle(p, veh, -1)
         SetModelAsNoLongerNeeded(hash)
         local netId = AiBridgeTrackEntity(veh, "spawn_client_vehicle:${model}") or NetworkGetNetworkIdFromEntity(veh)
         return { entity = veh, netId = netId, tracked = true }`,
        targetPlayerId
      )
  );

  server.tool(
    "read_client_log",
    "Reads the local FiveM client log (CitizenFX_log_*.log): client script errors, F8 console prints, NUI callback errors. Pass `sinceOffset` + `sinceFile` from the previous call to read ONLY newly written log lines.",
    {
      lines: z.number().int().default(100).describe("Return the last N (matching) lines."),
      filter: z.string().optional().describe("Case-insensitive regex, e.g. 'SCRIPT ERROR|error during|Warning'."),
      sinceOffset: z.number().int().default(0).describe("Byte offset cursor (`nextOffset` from previous call) to read only new bytes."),
      sinceFile: z.string().optional().describe("Log filename from previous call (handles log rotation cleanly)."),
    },
    async ({ lines, filter, sinceOffset, sinceFile }) => {
      try {
        const r = await readClientLog(lines, filter, sinceOffset, sinceFile);
        return text(`file=${r.file} nextOffset=${r.nextOffset}\n${r.lines.join("\n") || "(no new matching lines)"}`);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "simulate_game_input",
    "The game keyboard: any key, combo or held key (WASD to walk or drive, SPACE to jump, SHIFT to sprint, E, F, R, TAB, F1-F12, arrows, numpad, mouse buttons, wheel). Presses 3D gameplay controls, NativeUI/Cellphone arrows, Pause Menu controls, or FiveM `RegisterKeyMapping` keybinds in-game (works even when FiveM is unfocused in Windowed/Borderless mode!). " +
      "In `auto` mode a key does what it does on the player's keyboard: every GTA control bound to it AND any `RegisterKeyMapping` command (`+cmd`/`-cmd` or command). " +
      "To overlap keys, use `action: 'down'` (e.g. hold W), then press others (SPACE, E), then `action: 'up'`. Held keys let go by themselves after `holdMs` (default 10 s, max 60 s).",
    {
      action: z.enum(["press", "down", "up", "release_all"]).default("press").describe("'down' keeps the key held after the call returns; 'up' lets it go."),
      input: z.union([z.string(), z.number()]).optional().describe("Key/control to press, e.g. 'E', 'G', 'F', 'F2', 'SPACE', 'ALT', 'UP', 'ENTER', '+handsup', or control ID 38."),
      controls: z.array(z.union([z.string(), z.number()])).optional().describe("Simultaneous chord of controls to hold together, e.g. ['SPRINT', 'W'] or ['AIM', 'ATTACK']."),
      steps: z.array(inputStepSchema).optional().describe("Optional multi-step sequence of inputs/combos executed in order."),
      holdMs: z.number().int().min(0).max(60000).optional().describe("Milliseconds to hold: default 80, max 15000 for 'press'; for 'down' the safety limit, default 10000."),
      waitAfterMs: z.number().int().min(0).max(10000).default(50).describe("Wait after release in ms."),
      mode: z.enum(["auto", "control", "keymapping", "command", "frontend"]).default("auto"),
      targetPlayerId: target,
    },
    async ({ action, input, controls, steps, holdMs: hold, waitAfterMs, mode, targetPlayerId }) => {
      if (action !== "press") {
        const held = controls ?? (input === undefined ? [] : [input]);
        if (action !== "release_all" && held.length === 0) return fail(`\`input\` or \`controls\` is required for action '${action}'.`);
        void cdp.screen.label(`Key ${action.replace("_", " ")} ${held.join("+")}`.trim());
        const payload = { action, keys: held.map(String), maxHoldMs: hold };
        return run(`return AiBridgeKeyboard(json.decode(${JSON.stringify(JSON.stringify(payload))}))`, targetPlayerId);
      }
      const holdMs = hold ?? 80;
      const opts = { input, controls, steps, holdMs, waitAfterMs, mode };
      const keys = (steps ?? [{ input, controls }]).map((s) => (s.controls?.length ? s.controls.join("+") : s.input)).join(", ");
      void cdp.screen.label(`Key ${keys}`);
      const totalBudget =
        (steps?.reduce((acc, s) => acc + (s.holdMs ?? 80) + (s.waitAfterMs ?? 50), 0) ?? holdMs + waitAfterMs) + 10000;
      return run(`return AiBridgeSimulateControl(json.decode(${JSON.stringify(JSON.stringify(opts))}))`, targetPlayerId, totalBudget);
    }
  );

  server.tool(
    "list_key_mappings",
    "Lists custom FiveM `RegisterKeyMapping` keybinds (e.g. F1 radial menu, F2 inventory, LMENU third-eye) currently bound on the client so you know which keys/commands resources listen to.",
    {
      filterKey: z.string().optional().describe("Optional key name to filter by, e.g. 'F2', 'E', 'ALT', 'K'."),
      targetPlayerId: target,
    },
    async ({ filterKey, targetPlayerId }) =>
      run(`return AiBridgeFindKeyMappings(${filterKey ? JSON.stringify(filterKey) : "nil"})`, targetPlayerId)
  );

  server.tool(
    "navigate_player",
    "Walks, runs, or sprints the player to world `(x, y, z)`, relative `forward`/`right` metres, or an entity (`targetNetId`), or enters/exits a vehicle (`action: 'enter_vehicle' | 'exit_vehicle'`). " +
      "Uses GTA NavMesh pathfinding with automatic straight-line fallback inside custom MLOs and jump-unstuck recovery — works reliably even when the FiveM window is unfocused!",
    {
      action: z.enum(["move", "enter_vehicle", "exit_vehicle", "stop"]).default("move"),
      x: z.number().optional().describe("Target world X coordinate (for `move`)."),
      y: z.number().optional().describe("Target world Y coordinate (for `move`)."),
      z: z.number().optional().describe("Target world Z coordinate (auto-detected from ground if omitted)."),
      forward: z.number().optional().describe("Relative metres forward (+)/backward (-) from player/camera (when x/y omitted)."),
      right: z.number().optional().describe("Relative metres right (+)/left (-) from player/camera (when x/y omitted)."),
      useCameraHeading: z.boolean().default(true).describe("Use camera direction for relative `forward`/`right` movement."),
      targetNetId: z.number().int().optional().describe("Walk to a networked entity's position (`move`), or vehicle netId (`enter_vehicle`)."),
      heading: z.number().optional().describe("Final heading to face upon arrival."),
      gait: z.enum(["walk", "run", "sprint"]).default("run"),
      mode: z.enum(["auto", "navmesh", "straight", "controls"]).default("auto").describe("'auto' = NavMesh + MLO fallback; 'controls' = raw W/Shift keys."),
      stopRange: z.number().default(1.3).describe("Arrival tolerance in metres."),
      seat: z.number().int().default(-1).describe("Seat index for `enter_vehicle` (-1 = driver, 0 = front passenger)."),
      warp: z.boolean().default(false).describe("Teleport directly into/out of vehicle seat."),
      timeoutMs: z.number().int().min(500).max(60000).default(15000),
      targetPlayerId: target,
    },
    async (args) => {
      const { targetPlayerId, ...opts } = args;
      void cdp.screen.label(opts.action === "move" ? `Moving player (${opts.gait})` : opts.action.replace("_", " "));
      return run(
        `return AiBridgeNavigate(json.decode(${JSON.stringify(JSON.stringify(opts))}))`,
        targetPlayerId,
        opts.timeoutMs + 5000
      );
    }
  );

  server.tool(
    "control_camera",
    "Points the player's camera (and optionally rotates the player ped) toward world `(x, y, z)`, a `netId` entity, or explicit `heading`/`pitch`; switches between 1st-person and 3rd-person view modes; and can aim or shoot.",
    {
      x: z.number().optional(),
      y: z.number().optional(),
      z: z.number().optional(),
      netId: z.number().int().optional().describe("Look/aim at this networked entity (targets chest/spine on peds)."),
      heading: z.number().optional().describe("Explicit world yaw heading (0..360) when x/y/z and netId are omitted."),
      pitch: z.number().optional().describe("Explicit vertical pitch (-89..89)."),
      rotatePed: z.boolean().default(true).describe("Also rotate the player ped toward the target (required in 1st-person)."),
      viewMode: z.enum(["third_near", "third_medium", "third_far", "cinematic", "first_person"]).optional(),
      combatAction: z.enum(["none", "aim", "shoot_single", "shoot_auto", "controls_aim", "controls_shoot"]).default("none"),
      durationMs: z.number().int().min(50).max(10000).default(600).describe("Duration in ms for aiming/shooting actions."),
      targetPlayerId: target,
    },
    async (args) => {
      const { targetPlayerId, ...opts } = args;
      return run(
        `return AiBridgeCameraAndAim(json.decode(${JSON.stringify(JSON.stringify(opts))}))`,
        targetPlayerId,
        opts.durationMs + 5000
      );
    }
  );

  server.tool(
    "control_pause_menu",
    "Opens, navigates, inspects, or closes the GTA V Pause Menu & Fullscreen Map (`FE_MENU_VERSION_MP_PAUSE`), or sets/clears the player's GPS waypoint. Client Lua & `capture_game_screenshot` continue working normally while the Pause Menu is open!",
    {
      action: z
        .enum(["status", "open", "open_map", "navigate", "back_kick", "close", "set_waypoint", "clear_waypoint"])
        .default("status"),
      keys: z
        .array(z.string())
        .optional()
        .describe("Optional sequence of Pause Menu keys on `pad = 2`, e.g. ['RB', 'DOWN', 'ACCEPT'] or ['ZOOM_IN', 'RIGHT']."),
      x: z.number().optional().describe("Waypoint X coordinate (for `set_waypoint`)."),
      y: z.number().optional().describe("Waypoint Y coordinate (for `set_waypoint`)."),
      stepDelayMs: z.number().int().min(30).max(2000).default(120),
      targetPlayerId: target,
    },
    async (args) => {
      const { targetPlayerId, ...opts } = args;
      return run(`return AiBridgePauseMenu(json.decode(${JSON.stringify(JSON.stringify(opts))}))`, targetPlayerId, 15000);
    }
  );

  server.tool(
    "control_game_window",
    "Inspects or manages the local Windows FiveM GTA V OS window (`FiveM*GTAProcess`). Use `restore_no_focus` if the user minimized FiveM (un-minimizes via `SW_SHOWNOACTIVATE` so FPS & screenshots un-throttle WITHOUT stealing focus from the user!). Use `send_os_key` when OS-level hardware scancode `SendInput` is required (e.g. `F8` console, or holding OS keys like `W`/`A`/`S`/`D`/`SPACE` via `steps`).",
    {
      action: z.enum(["status", "restore_no_focus", "focus", "send_os_key"]).default("status"),
      key: z.string().optional().describe("Single key for `send_os_key` (e.g. 'F8', 'W'). Brings FiveM to foreground."),
      holdMs: z.number().int().min(20).max(15000).default(60),
      steps: z
        .array(
          z.object({
            keys: z.array(z.string()).min(1).describe("Keys to hold simultaneously, e.g. ['W'] or ['W', 'D'] or ['S', 'SPACE']."),
            holdMs: z.number().int().min(20).max(15000).optional(),
            waitAfterMs: z.number().int().min(0).max(5000).optional(),
          })
        )
        .optional()
        .describe("Multi-step OS hardware scancode sequence for `send_os_key`."),
    },
    async ({ action, key, holdMs, steps }) => {
      try {
        return json(await controlFiveMWindow({ action, key, holdMs, steps }));
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "game_session",
    "Opens and closes the FiveM game on this PC and joins the configured dev server. `start` launches FiveM, connects and waits until the player is in the game; `wait` keeps waiting if it is still loading; `status` reports the phase (closed, launching, connecting, loading, online, in_game); `stop` closes the game. If the game crashes while joining, the reply says so with the crash lines from the log.",
    {
      action: z.enum(["status", "start", "wait", "stop"]).default("status"),
      waitMs: z.number().int().min(0).max(240000).default(50000).describe("Longest wait for `start` and `wait`. If it runs out, call `wait` again."),
    },
    async ({ action, waitMs }) => {
      try {
        const r = await gameSession(bridge, action, waitMs);
        return "error" in r ? { isError: true, ...json(r) } : json(r);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "cleanup_session",
    "One-call test cleanup: deletes all MCP-spawned vehicles/entities (client + server), clears `inspect_entities` 3D labels, closes the Pause Menu if left open, hides the agent cursor and working frame, releases stuck NUI focus (`SetNuiFocus(false, false)`), and stops active event traces.",
    {
      resetNuiFocus: z.boolean().default(true).describe("Release NUI cursor/keyboard focus."),
      stopTraces: z.boolean().default(true).describe("Stop any active server/client event & StateBag traces."),
      netIds: z.array(z.number().int()).default([]).describe("Optional additional entity netIds to delete on the server."),
      targetPlayerId: target,
    },
    async ({ resetNuiFocus, stopTraces, netIds, targetPlayerId }) => {
      try {
        return json(await bridge.cleanupSession({ targetPlayer: targetPlayerId, resetNuiFocus, stopTraces, netIds }));
      } catch (err: any) {
        return fail(err.message);
      } finally {
        await cdp.screen.hide();
      }
    }
  );
}

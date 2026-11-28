---
name: fivem-dev
description: Build, run, drive and verify FiveM (FXServer / GTA V) resources against a live local server and game using the `fivem` MCP tools — reload_and_verify resources, read server console and client errors, run server/client Lua, walk/navigate, press keys & RegisterKeyMapping binds, control camera & Pause Menu, drive NUI menus (click/type/key/drag), inspect entities & StateBags, query ESX/QBCore/DB read-only, profile CPU/FPS, and take composite 3D+NUI screenshots. Use this whenever the user works on FiveM scripts, fxmanifest.lua, client/server Lua, NUI/ui_page, natives, txAdmin/FXServer, or asks to "test it in game".
---

# FiveM dev loop with the `fivem` MCP

These tools are hands and eyes inside a running **local** FXServer and the FiveM client on the same PC.
Use them to prove a change works in the real game instead of guessing from code.

## 0. Check the connection & game window first

Call `get_server_status` once at the start. If screenshots or `Wait(0)` loops time out, check `control_game_window` (`action: "status"`) — if the user minimized FiveM (`isMinimized: true`), call `control_game_window` with `action: "restore_no_focus"` to un-minimize without stealing focus. Keep FiveM in **Windowed** or **Windowed Borderless** mode.

| Symptom | Cause / fix |
| :-- | :-- |
| `Cannot reach .../ai_dev_bridge` | FXServer not running, or the `ai_dev_bridge` resource isn't started (see install below) |
| `503 ... ai_bridge_token` | convar `ai_bridge_token` not set on the server |
| `403 Invalid bridge token` | plugin's bridge token ≠ server convar |
| `No such player online` | nobody is connected; ask the user to join the server |
| `FiveM CEF DevTools not reachable` | the game client isn't running (NUI tools only) |
| `screencapture is not started` | `ensure screencapture` on the server (screenshots only) |
| RCON timeout | wrong `rcon_password`, or server down |

**Installing/updating the server side** (ask before editing the user's server):
copy `${CLAUDE_PLUGIN_ROOT}/fxserver-resources/ai_dev_bridge` into the server's `resources/` folder, add `set ai_bridge_token "<same token as the plugin>"` to a non-committed cfg, then `restart_resource ai_dev_bridge`. Never install it on a public server.

## 1. The fast dev loop

1. **Write** the resource files directly in the server's `resources/` tree (`fxmanifest.lua`, client/server Lua, `html/`).
   - Need DB table/column names? Call `query_database_readonly` (`SHOW TABLES`, `DESCRIBE users`, `SELECT ...`) before guessing SQL columns.
   - Need player job, money, or inventory? Call `get_player_framework_state` (auto-detects ESX, QBCore, Qbox, and `ox_inventory`).
2. **`reload_and_verify <resourceName>`** — snapshots server/client/NUI log cursors, runs `refresh` + `ensure`, waits for client & NUI startup, and returns ONLY fresh server errors, client F8 errors (`SCRIPT ERROR` + `error during NUI callback`), NUI console errors, and hanging NUI callbacks in **one call**.
3. **Exercise the feature like a real player** (all work even when FiveM is unfocused behind other windows!):
   - **Walk / enter vehicles**: `navigate_player` (walks/runs/sprints to `x, y, z`, camera-relative `forward`/`right`, or `targetNetId` using NavMesh + automatic straight-line fallback inside custom MLOs; or `action: "enter_vehicle" | "exit_vehicle"`).
   - **Look / aim / shoot**: `control_camera` (orient camera & ped toward `x, y, z` or `netId`, toggle `first_person`/`third_medium`, aim or shoot).
   - **Press keys, interactions & keybinds**: `simulate_game_input` (e.g. `input: "E"`, `"F2"`, `"ALT"`, chords `controls: ["SPRINT", "W"]`, or sequences). In `auto` mode, pressing `"F2"` fires **both** GTA `SetControlNormal` AND any `RegisterKeyMapping` (`+cmd`/`-cmd` or command) bound to `F2`! Use `list_key_mappings` to see all custom server keybinds.
   - **Pause Menu & Map**: `control_pause_menu` (`open`, `open_map`, `navigate` on `pad = 2` with `["RB", "DOWN", "ACCEPT"]`, `close`, `set_waypoint`).
   - **NUI menus & inventories**: `inspect_nui_interactive` first (compact list of buttons/inputs/selectors, 10x smaller than `inspect_nui_dom`), then `simulate_nui_click`, `simulate_nui_input`, `simulate_nui_key` (`"Escape"`, `"Enter"`), or `simulate_nui_drag` (drag-and-drop inventory slots). If a UI hangs on "Loading…", call `get_nui_callbacks` to spot Lua callbacks that errored before calling `cb(...)`.
4. **Verify with data first, pixels second**:
   - Events & sync: `trace_events` (`action: "start"` -> trigger feature -> `action: "read"` -> `action: "stop"`) and `inspect_statebags` (compares server vs client StateBags & OneSync position delta).
   - Performance: `profile_performance` records FXServer CPU ticks (avg/max spike ms per resource) + client FPS & entity pools.
5. **Clean up in one call**: run `cleanup_session` when done — it deletes MCP-spawned vehicles/entities on client & server, clears 3D `inspect_entities` labels, closes the Pause Menu if open, releases stuck NUI focus (`SetNuiFocus(false, false)`), and stops active traces.

## 2. Seeing the game: text before images

- **`inspect_entities`** returns a plain-text report + JSON (exact coords, distance, `ent`, `netId`, `lineOfSight`, `Entity(ent).state` keys, vehicle health/locks, and `centerLabel` = entity in front of the player) + an annotated screenshot. Always trust numbers from text/JSON over reading small text in images.
- **`capture_game_screenshot`**: pass `includeNui: true` to composite the live transparent NUI overlay onto the 3D game view in a single image! Pass `includeNui: false` (default) for 3D + Scaleform/Pause Menu/DrawText only.
- **`capture_nui_screenshot`**: captures a single resource's `ui_page` or `"root"` overlay as PNG.

## 3. Client Lua and NUI gotchas

- `eval_client_lua` / `eval_server_lua` run inside `ai_dev_bridge`. Reach other resources via `exports.<res>:<fn>()`, StateBags, or events. Client eval automatically switches to `TriggerLatentServerEvent` for payloads > 16 KB (up to 512 KB) and guards against circular table references.
- Natives returning BOOL often give `1`/`false` rather than `true`. Write `x == true or x == 1`.
- Wrap NUI callback bodies in `pcall` and always call `cb(...)`, otherwise `fetch('https://res/cb')` hangs forever (check `get_nui_callbacks`).

## 4. Ground rules

- Dev servers only. Don't run destructive commands (`quit`, stopping unrelated resources, mutating DB writes) without asking.
- Always run `cleanup_session` (or `reset_nui_focus`) when finished so the user's game is left clean and mouse isn't trapped.

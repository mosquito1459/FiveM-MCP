---
name: fivem-dev
description: Build, run, drive and verify FiveM (FXServer / GTA V) resources against a live local server and game using the `fivem` MCP tools — reload_and_verify resources, read server console and client errors, run server/client Lua, walk/navigate, press keys & RegisterKeyMapping binds, control camera & Pause Menu, drive NUI menus (click/type/key/drag), use the game screen like a computer with a visible agent cursor (`game_computer`), watch it live (`watch_game_screen`), inspect entities & StateBags, query ESX/QBCore/DB read-only, profile CPU/FPS, and take composite 3D+NUI screenshots. Use this whenever the user works on FiveM scripts, fxmanifest.lua, client/server Lua, NUI/ui_page, natives, txAdmin/FXServer, or asks to "test it in game".
---

# FiveM dev loop with the `fivem` MCP

These tools are hands and eyes inside a running **local** FXServer and the FiveM client on the same PC.
Use them to prove a change works in the real game instead of guessing from code.

If `local.md` exists next to this file, read it: it holds the paths and rules of the machine you are on.

## 0. Check the connection & game window first

Call `get_server_status` once at the start. If screenshots or `Wait(0)` loops time out, check `control_game_window` (`action: "status"`) — if the user minimized FiveM (`isMinimized: true`), call `control_game_window` with `action: "restore_no_focus"` to un-minimize without stealing focus. Keep FiveM in **Windowed** or **Windowed Borderless** mode.

| Symptom | Cause / fix |
| :-- | :-- |
| `Cannot reach .../ai_dev_bridge` | FXServer not running, or the `ai_dev_bridge` resource isn't started (see install below) |
| `503 ... ai_bridge_token` | convar `ai_bridge_token` not set on the server |
| `403 Invalid bridge token` | plugin's bridge token ≠ server convar |
| `No such player online` | nobody is connected; call `game_session {action: "start"}` to open FiveM and join |
| `FiveM CEF DevTools not reachable` | the game client isn't running (NUI tools only) |
| `screencapture is not started` | `ensure screencapture` on the server (screenshots only) |
| RCON timeout | wrong `rcon_password`, or server down |

**Opening and closing the game**: `game_session` with `start` opens FiveM, joins the configured server and waits; if it answers `connecting` or `loading`, call `wait` until `in_game`. FXServer must already be running.

- If `start` or `wait` reports a crash, read its `log` and fix the cause. Do not start again with the same files.
- `stop` force-closes the game when it does not close by itself. Ask first if the user opened the game or is playing.
- **Map, MLO and stream resources**: start, stop or restart them only while `status` shows `players: 0`. Doing it while someone plays or loads can crash or hang their game. `stop` already waits for the server to drop the player (about 35 s).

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

## 3. Using the screen like a person: `game_computer`

Everything here runs **inside the FiveM process** (CEF DevTools + the game's own back buffer). The Windows cursor, keyboard and focused app are never touched, so the user can work in Chrome while you play. Only `control_game_window` with `focus` or `send_os_key` takes the foreground: avoid it unless nothing else works.

- **Loop**: `game_computer {action: "screenshot"}` -> pick a point -> `left_click` / `right_click` / `double_click` / `left_click_drag` / `scroll` / `type` / `key` / `mouse_look`. Each action returns a fresh full-screen frame (3D + NUI), so you rarely need a separate screenshot.
- **Coordinates** are pixels of that frame (1280 wide). Bounds from `inspect_nui_interactive` use the NUI viewport: divide by the factor in the frame's caption.
- **Where input goes**: to the focused menu if NUI has focus, otherwise to the 3D game, where `mouse_move` centres the camera on that point, left click attacks and right click aims. A left click in the world with a weapon out **fires it**. The Pause Menu needs `control_pause_menu`. FiveM's main menu works too, before joining a server.
- **Walk, run, jump, drive**: every key works by name, alone or combined: `key {text: "SHIFT+W", durationMs: 2000}`, `"SPACE"` jumps, `"F"` gets in or out of the nearest vehicle, `"CTRL"`, `"TAB"`, `"1"`, `"F2"`, `"NUM5"`. To overlap actions, hold with `key_down` ("SHIFT+W"), then `mouse_look` to steer or `key` "SPACE" to jump, then `key_up`. Held keys release themselves after 10 s (`durationMs` up to 15 s here, `holdMs` up to 60 s in `simulate_game_input` with `action: "down"`); `cleanup_session` releases all.
- **Turn the view**: `mouse_look {yaw: 90, pitch: -10}` in degrees (right and up are positive). W walks where the camera looks. The reply gives the resulting heading, so check it instead of guessing. For long trips `navigate_player` is easier than holding W.
- **What keys cannot do**: open the F8 console (use `eval_client_lua` with `ExecuteCommand`), or trigger scripts that poll the raw keyboard (`IsRawKeyDown`, `RegisterRawKeymap`). A key with nothing bound says so in the reply.
- **Selector or pixels?** Prefer `simulate_nui_click` when you have a selector: it is exact and reaches the resource even if another page covers it. Use `game_computer` when testing what a player can really click, or for canvas UIs without selectors.
- **`watch_game_screen`** returns several timestamped frames for motion: animations, vehicles, flicker, a menu opening.
- **What the user sees**: a pulsing blue edge while you work and a blue cursor whose label names the action. It fades 30 s after your last call, and `cleanup_session` hides it at once. It also shows up in NUI screenshots: do not report it as a UI bug. For clean pictures call `agent_overlay {enabled: false}`, then turn it back on.

## 4. Client Lua and NUI gotchas

- `eval_client_lua` / `eval_server_lua` run inside `ai_dev_bridge`. Reach other resources via `exports.<res>:<fn>()`, StateBags, or events. Client eval automatically switches to `TriggerLatentServerEvent` for payloads > 16 KB (up to 512 KB) and guards against circular table references.
- Natives returning BOOL often give `1`/`false` rather than `true`. Write `x == true or x == 1`.
- Wrap NUI callback bodies in `pcall` and always call `cb(...)`, otherwise `fetch('https://res/cb')` hangs forever (check `get_nui_callbacks`).

## 5. Building interiors (MLO)

**Tools first.** MLO work needs Blender, Sollumz, PyMateria, .NET SDK 8 and CodeWalker. Do not ask the user to install them by hand: run the setup script, which installs only what is missing.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup-mlo-tools.mjs"            # check only
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup-mlo-tools.mjs" --install  # install what is missing
```

(Without the plugin, use the `scripts/` folder of the FiveM-MCP repo.)

- Tell the user in one line what will be installed, then run it. Everything comes from winget or the projects' official GitHub.
- **PyMateria has a licence only the user can accept.** The script stops there and prints the link. Show the link, wait for a clear yes, then add `--accept-pymateria-license`. Never add that flag on your own.
- GTA V is a paid game: if it is missing, the user must install it and start FiveM once.
- Other locations: set `BLENDER_PATH` (blender.exe) or `CODEWALKER_PATH` (folder with CodeWalker.Core.dll).
- Installed but not visible in the user's own Blender? Ask them to run the same command in a normal terminal.

**Then read [references/mlo-from-photos.md](references/mlo-from-photos.md)** and follow it. It turns photos or a description into an interior with one plan file and `scripts/mlo/mlo.mjs` (`catalog`, `sheet`, `find`, `render`, `build`); you do not write Blender code. The rules below are what that script already does for you; you need them only when working by hand or when something fails.

**Assets.** Use GTA V models and textures first. Make new geometry when nothing fits (usually walls, floors, ceilings), when the user asks, or to optimize, and say why. Get names and sizes from the game files, never from memory.

**What the working test room has** (loaded in game this way; the `itypDependencies_2` rule was proven by removing only that, and without it the game crashes when the ymap loads):

- `_manifest.ymf` with `INTERIOR_DATA` in **both** `imapDependencies_2` (the ymap, depends on your ytyp) **and** `itypDependencies_2` (your ytyp, depends on the ytyps of the props inside). Leaving out the second one means the interior is never registered.
- An `Interiors` entry naming the MLO and its collision. The ymap has `contentFlags` 73 and lists the collision under `physicsDictionaries`.
- The MLO archetype is `ASSETLESS` with `assetName` set, and its asset in Sollumz is the collision object. Create limbo first with `sollumz.createlimboroom`.
- Portals point from the inside out. Every collision surface carries its room id.
- Sollumz takes a texture's name from the image's **file name**. An image without a file exports with no texture.

**Test in this order.** Render the exported files and look at them. With `players: 0`, place the room far from where the player spawns and start it. Join, then check that `GetInteriorInfo` lists the interior **before** going near. Only then enter, frozen until `IsInteriorReady`. If it is not listed, do not go in: fix the manifest.

**Removing an interior.** `RemoveIpl` hides it, but its collision stays as invisible walls and floors, because that is a separate `.ybn` named after the interior (`v_bahama.ybn` and `hi@v_bahama.ybn` for Bahama Mamas). Stream tiny replacements with the same names from the resource that calls `RemoveIpl`. Check with a grid of downward ray casts before and after, not only a picture: Bahama Mamas went from 75 hits to 0.

## 6. Ground rules

- Dev servers only. Don't run destructive commands (`quit`, stopping unrelated resources, mutating DB writes) without asking.
- Always run `cleanup_session` (or `reset_nui_focus`) when finished so the user's game is left clean and mouse isn't trapped.
- Never print `.env` values, `server.cfg` tokens, or RCON passwords in output. Compare them by length or hash only.

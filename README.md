# FiveM MCP

A Claude Code / MCP plugin that lets an agent **build, drive, and verify FiveM resources against your local FXServer and running game**:
write a resource → `reload_and_verify` → walk, press keys/keymappings, drive NUI & Pause Menu → inspect entities, StateBags, ESX/QBCore state, DB & composite screenshots → `cleanup_session`.

It ships three things:

| Part | What it is |
| :-- | :-- |
| `mcp-server/` | MCP server (single bundled file `dist/fivem-mcp.mjs`, zero native binary dependencies) |
| `fxserver-resources/ai_dev_bridge/` | FXServer resource the MCP talks to (server/client Lua eval with latent overflow guard, console buffer, screenshots, entity & StateBag inspector, navigation, camera, Pause Menu, and event tracer) |
| `skills/fivem-dev/` | Skill that teaches the agent the dev loop and the gotchas |

> **Dev servers only.** `eval_server_lua` / `eval_client_lua` are remote code execution by design. The bridge accepts only localhost requests carrying the token, but never install `ai_dev_bridge` on a public server.

## Requirements

- FXServer and the FiveM client on the **same PC** as your MCP host (keep FiveM in **Windowed** or **Windowed Borderless** mode so frames don't throttle in the background)
- OneSync, the [`screencapture`](https://github.com/itschip/screencapture) resource (for game screenshots), Node.js 20+

## Install

1. **Server side**: copy `fxserver-resources/ai_dev_bridge` into your server's `resources/` and add to your cfg (keep the token out of git):
   ```cfg
   set rcon_password "..."            # probably already set
   set ai_bridge_token "long-random-string"
   ensure screencapture
   ensure ai_dev_bridge
   ```
2. **Claude Code**:
   ```
   /plugin marketplace add mosquito1459/FiveM-MCP
   /plugin install fivem-mcp@fivem-mcp
   ```
   Turn **Return images** off if your model or MCP host can't take image input; every tool still returns its data as text.

3. **Every other harness** (Codex, DeepSeek Harness, OpenCode, Antigravity, Gemini CLI, Copilot, VS Code): fill `mcp-server/.env` (see manual setup), then
   ```
   node scripts/install-harnesses.mjs
   ```
   It installs the skill and registers the MCP server in each harness it finds, backing up configs first. Re-run it after an update. Put notes about your own machine in `skills/fivem-dev/local.md` (git-ignored); they are installed with the skill.

## The agent on screen

It plays with a full keyboard and mouse: WASD, sprint, jump, driving, menus, and turning the view while moving. While an agent works, the player sees a pulsing blue edge around the game and a blue cursor that glides to each target, labelled with what it is doing (left click, right click, dragging, typing). It is drawn in FiveM's own NUI layer and all input goes through CEF DevTools and game natives, so **the Windows cursor, keyboard and focused window are never touched**: keep browsing while the agent plays. Frames are read from the game's back buffer inside the process, so FiveM may be covered by other windows, but not minimized.

## Tools (42 Tools across 6 Layers)

| Layer | Tools |
| :-- | :-- |
| **Server & Diagnostics** | `reload_and_verify` (refresh + ensure + fresh server/client/NUI error diff), `restart_resource`, `execute_server_command` (RCON), `get_server_console`, `eval_server_lua`, `get_server_status`, `trace_events` (live event & StateBag sniffer), `profile_performance` (FXServer CPU profiler + client FPS/pools) |
| **Client & Full Game Control** | `eval_client_lua` (auto-switches to latent events up to 512 KB), `trigger_client_event`, `simulate_game_input` (the full keyboard and mouse buttons: press, hold and release any key or combo, driving every GTA control and `RegisterKeyMapping` bound to it), `list_key_mappings`, `navigate_player` (NavMesh walk/run/sprint + MLO fallback + enter/exit vehicle), `control_camera` (lookAt, 1st/3rd person, aim/shoot), `control_pause_menu` (open/navigate/close MP Pause Menu, Map & GPS waypoint), `game_session` (open or close FiveM, join the dev server and wait until the player is in game, with crash detection), `control_game_window` (check/un-minimize FiveM window without stealing focus, or opt-in OS scancode `SendInput`), `get_player_coords`, `set_player_coords`, `spawn_client_vehicle`, `read_client_log` (incremental byte-offset cursor), `cleanup_session` |
| **NUI (CEF DevTools :13172)** | `list_nui_frames`, `inspect_nui_interactive` (compact interactive element map), `inspect_nui_dom`, `eval_nui_js`, `simulate_nui_click`, `simulate_nui_input`, `simulate_nui_key` (works unfocused), `simulate_nui_drag` (inventory drag-and-drop), `capture_nui_screenshot`, `get_nui_console`, `get_nui_callbacks` (detects hanging Lua callbacks), `reset_nui_focus` |
| **Screen (computer use)** | `game_computer` (screenshot, move, click, drag, scroll and type by pixel, any key or combo such as `SHIFT+W`, `mouse_look` to turn the camera; each returns a fresh 3D + NUI frame), `watch_game_screen` (consecutive live frames), `agent_overlay` (show/hide the cursor and edge) |
| **Vision & Sync** | `capture_game_screenshot` (supports `includeNui: true` to composite 3D game + NUI in one image), `inspect_entities` (includes Entity StateBags & vehicle health), `inspect_statebags` (Server vs Client StateBags & OneSync position delta) |
| **Framework & DB** | `get_player_framework_state` (auto-detects ESX, QBCore, Qbox & `ox_inventory`), `query_database_readonly` (safe read-only `SELECT`/`SHOW`/`DESCRIBE` via `oxmysql` / `mysql-async`) |

## Tools for building interiors (MLO)

`node scripts/setup-mlo-tools.mjs` checks for Blender, Sollumz, PyMateria, .NET SDK 8 and CodeWalker. Add `--install` to install what is missing. PyMateria has its own [licence](https://static.cfx.re/PyMateria-License-Agreement.pdf); once you accept it, add `--accept-pymateria-license`.

Then `node scripts/mlo/mlo.mjs` turns a plan file into a ready MLO resource: it indexes the game's props and textures, draws contact sheets to choose from, renders the plan next to your photos, and writes the models, collision, rooms, portals and manifest. The steps for an agent are in [mlo-from-photos.md](skills/fivem-dev/references/mlo-from-photos.md), with a garage read from seven photos as the example.

![A garage built from photos, in game](docs/superpowers/specs/2026-12-29-bennys-ingame.jpg)

No game files are included. Everything is read from your own GTA V installation.

## Manual MCP setup (without the plugin)

```bash
cd mcp-server && npm install && npm run build
cp .env.example .env    # fill FXSERVER_RCON_PASSWORD and AI_BRIDGE_TOKEN
claude mcp add --scope user fivem -- node /path/to/FiveM-MCP/mcp-server/dist/fivem-mcp.mjs
```

## Development

- `npm run build` typechecks and bundles to `mcp-server/dist/fivem-mcp.mjs`. **Commit that file**, because plugin installs use it as-is.
- Try local changes without installing: `claude --plugin-dir /path/to/FiveM-MCP`
- `claude plugin validate .` before publishing.

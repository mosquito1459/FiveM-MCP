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

## Tools (38 Tools across 5 Layers)

| Layer | Tools |
| :-- | :-- |
| **Server & Diagnostics** | `reload_and_verify` (refresh + ensure + fresh server/client/NUI error diff), `restart_resource`, `execute_server_command` (RCON), `get_server_console`, `eval_server_lua`, `get_server_status`, `trace_events` (live event & StateBag sniffer), `profile_performance` (FXServer CPU profiler + client FPS/pools) |
| **Client & Full Game Control** | `eval_client_lua` (auto-switches to latent events up to 512 KB), `trigger_client_event`, `simulate_game_input` (GTA controls + chords + auto `RegisterKeyMapping` triggers), `list_key_mappings`, `navigate_player` (NavMesh walk/run/sprint + MLO fallback + enter/exit vehicle), `control_camera` (lookAt, 1st/3rd person, aim/shoot), `control_pause_menu` (open/navigate/close MP Pause Menu, Map & GPS waypoint), `control_game_window` (check/un-minimize FiveM window without stealing focus, or opt-in OS scancode `SendInput`), `get_player_coords`, `set_player_coords`, `spawn_client_vehicle`, `read_client_log` (incremental byte-offset cursor), `cleanup_session` |
| **NUI (CEF DevTools :13172)** | `list_nui_frames`, `inspect_nui_interactive` (compact interactive element map), `inspect_nui_dom`, `eval_nui_js`, `simulate_nui_click`, `simulate_nui_input`, `simulate_nui_key` (works unfocused), `simulate_nui_drag` (inventory drag-and-drop), `capture_nui_screenshot`, `get_nui_console`, `get_nui_callbacks` (detects hanging Lua callbacks), `reset_nui_focus` |
| **Vision & Sync** | `capture_game_screenshot` (supports `includeNui: true` to composite 3D game + NUI in one image), `inspect_entities` (includes Entity StateBags & vehicle health), `inspect_statebags` (Server vs Client StateBags & OneSync position delta) |
| **Framework & DB** | `get_player_framework_state` (auto-detects ESX, QBCore, Qbox & `ox_inventory`), `query_database_readonly` (safe read-only `SELECT`/`SHOW`/`DESCRIBE` via `oxmysql` / `mysql-async`) |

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

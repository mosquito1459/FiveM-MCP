fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'ai_dev_bridge'
description 'DEV ONLY: localhost HTTP bridge for the FiveM AI MCP (server/client Lua eval, console buffer, screenshots, entity/statebag inspector, navigation, camera, pause menu & event tracer)'
version '1.4.0'

shared_scripts { 'shared/serialize.lua', 'shared/trace.lua' }
server_script 'server/main.lua'
client_scripts { 'client/main.lua', 'client/controls.lua', 'client/keyboard.lua', 'client/inspect.lua' }

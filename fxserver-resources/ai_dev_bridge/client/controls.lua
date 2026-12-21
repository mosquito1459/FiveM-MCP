-- Full FiveM / GTA V client gameplay, navigation, camera, Pause Menu & keymapping controller.

-- Pad 0 / Gameplay & Cellphone (NativeUI / RageUI / esx_menu_default) control aliases
local CONTROLS = {
    E = 38, CONTEXT = 38, INPUT_CONTEXT = 38,
    G = 47, DETONATE = 47, INPUT_DETONATE = 47,
    F = 23, ENTER_VEHICLE = 23, INPUT_ENTER = 23,
    H = 74, HEADLIGHT = 74,
    Q = 44, COVER = 44,
    R = 45, RELOAD = 45,
    X = 73, VEH_DUCK = 73, HANDS_UP = 73,
    Z = 20, MULTIPLAYER_INFO = 20,
    B = 29, SPECIAL_ABILITY_SECONDARY = 29, POINT = 29,
    C = 26, LOOK_BEHIND = 26,
    V = 0, NEXT_CAMERA = 0,
    U = 303, REPLAY_SCREENSHOT = 303,
    K = 311, REPLAY_SHOWHOTKEY = 311,
    L = 182, CELLPHONE_CAMERA_FOCUS_LOCK = 182,
    M = 244, INTERACTION_MENU = 244,
    N = 249, PUSH_TO_TALK = 249,
    P = 199, PAUSE = 199,
    T = 245, MP_TEXT_CHAT_ALL = 245,
    Y = 246, MP_TEXT_CHAT_TEAM = 246,
    TAB = 37, SELECT_WEAPON = 37,
    SPACE = 22, JUMP = 22, INPUT_JUMP = 22,
    SHIFT = 21, LSHIFT = 21, SPRINT = 21, INPUT_SPRINT = 21,
    CTRL = 36, LCTRL = 36, DUCK = 36, INPUT_DUCK = 36,
    ALT = 19, LMENU = 19, LALT = 19, CHARACTER_WHEEL = 19,
    W = 32, MOVE_UP = 32, MOVE_UP_ONLY = 32,
    S = 33, MOVE_DOWN = 33, MOVE_DOWN_ONLY = 33,
    A = 34, MOVE_LEFT = 34, MOVE_LEFT_ONLY = 34,
    D = 35, MOVE_RIGHT = 35, MOVE_RIGHT_ONLY = 35,
    MOVE_LR = 30, MOVE_UD = 31,
    VEH_ACCELERATE = 71, VEH_BRAKE = 72, VEH_HANDBRAKE = 76,
    LMB = 24, ATTACK = 24, INPUT_ATTACK = 24,
    RMB = 25, AIM = 25, INPUT_AIM = 25,
    HORN = 86, VEH_HORN = 86,
    -- Cellphone / NativeUI / RageUI arrow controls (172..177)
    UP = 172, ARROW_UP = 172, CELLPHONE_UP = 172,
    DOWN = 173, ARROW_DOWN = 173, CELLPHONE_DOWN = 173,
    LEFT = 174, ARROW_LEFT = 174, CELLPHONE_LEFT = 174,
    RIGHT = 175, ARROW_RIGHT = 175, CELLPHONE_RIGHT = 175,
    CELLPHONE_SELECT = 176, CELLPHONE_CANCEL = 177,
    -- True GTA V Frontend / Pause Menu controls (187..208, use pad = 2 when Pause Menu is open)
    FRONTEND_DOWN = 187, INPUT_FRONTEND_DOWN = 187,
    FRONTEND_UP = 188, INPUT_FRONTEND_UP = 188,
    FRONTEND_LEFT = 189, INPUT_FRONTEND_LEFT = 189,
    FRONTEND_RIGHT = 190, INPUT_FRONTEND_RIGHT = 190,
    FRONTEND_PAUSE = 199, INPUT_FRONTEND_PAUSE = 199,
    FRONTEND_PAUSE_ALTERNATE = 200, FRONTEND_PAUSE_ALT = 200,
    ENTER = 201, RETURN = 201, FRONTEND_ACCEPT = 201, INPUT_FRONTEND_ACCEPT = 201,
    ESC = 202, ESCAPE = 202, BACKSPACE = 202, FRONTEND_CANCEL = 202, INPUT_FRONTEND_CANCEL = 202,
    FRONTEND_X = 203, FRONTEND_Y = 204,
    FRONTEND_LB = 205, LB = 205,
    FRONTEND_RB = 206, RB = 206,
    FRONTEND_LT = 207, LT = 207, PAGEUP = 208,
    FRONTEND_RT = 208, RT = 208, PAGEDOWN = 207,
    -- Function & number slot keys
    F1 = 288, F2 = 289, F3 = 170, F5 = 166, F6 = 167, F7 = 168, F9 = 56, F10 = 57, F11 = 344,
    ['1'] = 157, ['2'] = 158, ['3'] = 160, ['4'] = 164, ['5'] = 165,
    ['6'] = 159, ['7'] = 161, ['8'] = 162, ['9'] = 163,
}

-- Pause Menu directional remap when IsPauseMenuActive() is true
local PAUSE_MENU_MAP = {
    UP = 188, ARROW_UP = 188, FRONTEND_UP = 188, W = 188,
    DOWN = 187, ARROW_DOWN = 187, FRONTEND_DOWN = 187, S = 187,
    LEFT = 189, ARROW_LEFT = 189, FRONTEND_LEFT = 189, A = 189,
    RIGHT = 190, ARROW_RIGHT = 190, FRONTEND_RIGHT = 190, D = 190,
    ENTER = 201, RETURN = 201, ACCEPT = 201, FRONTEND_ACCEPT = 201,
    ESC = 202, ESCAPE = 202, BACKSPACE = 202, CANCEL = 202, BACK = 202, FRONTEND_CANCEL = 202,
    LB = 205, Q = 205, PREV_TAB = 205, FRONTEND_LB = 205,
    RB = 206, E = 206, NEXT_TAB = 206, FRONTEND_RB = 206,
    LT = 207, ZOOM_OUT = 207, FRONTEND_LT = 207,
    RT = 208, ZOOM_IN = 208, FRONTEND_RT = 208,
    X = 203, FRONTEND_X = 203,
    Y = 204, FRONTEND_Y = 204,
}

-- Register two internal sentinel keymappings on unused function keys (F23 / F24).
-- CitizenFX's `GetControlInstructionalButton` leaves its internal static char buffer untouched when
-- queried with a command hash that was NOT registered via `RegisterKeyMapping`!
-- By priming the buffer with sentinel A (and B if a bind actually uses F23) before probing each command,
-- we distinguish 100% real `RegisterKeyMapping` commands with zero false positives.
RegisterCommand('__ai_bridge_sentinel_a', function() end, false)
RegisterCommand('__ai_bridge_sentinel_b', function() end, false)
RegisterKeyMapping('__ai_bridge_sentinel_a', 'MCP Sentinel A', 'keyboard', 'F23')
RegisterKeyMapping('__ai_bridge_sentinel_b', 'MCP Sentinel B', 'keyboard', 'F24')

local function keymapSignedHash(name)
    local u = (GetHashKey(name) & 0xFFFFFFFF) | 0x80000000
    return u >= 0x80000000 and (u - 0x100000000) or u
end

local SENTINEL_A_HASH = keymapSignedHash('__ai_bridge_sentinel_a')
local SENTINEL_B_HASH = keymapSignedHash('__ai_bridge_sentinel_b')

-- Friendly names for common FiveM b_* instructional button codes
local BUTTON_CODE_ALIASES = {
    B_1000 = 'LSHIFT', B_1001 = 'RSHIFT', B_1002 = 'TAB', B_1003 = 'ENTER',
    B_1004 = 'BACKSPACE', B_1009 = 'PAGEUP', B_1010 = 'PAGEDOWN', B_1012 = 'CAPSLOCK',
    B_1013 = 'LCTRL', B_1014 = 'RCTRL', B_1015 = 'LALT', B_1016 = 'RALT',
    B_170 = 'F1', B_171 = 'F2', B_172 = 'F3', B_173 = 'F4', B_174 = 'F5',
    B_175 = 'F6', B_176 = 'F7', B_177 = 'F8', B_178 = 'F9', B_179 = 'F10',
    B_180 = 'F11', B_181 = 'F12', B_199 = 'ESCAPE', B_2000 = 'SPACE',
}

-- Discovers ONLY true FiveM `RegisterKeyMapping` bindings (zero unmapped static-buffer leaks).
function AiBridgeFindKeyMappings(filterKey)
    local cmds = GetRegisteredCommands()
    local out = {}
    local want = filterKey and tostring(filterKey):upper():gsub('^%s+', ''):gsub('%s+$', '') or nil
    local altWant = nil
    if want == 'ALT' or want == 'LMENU' then altWant = 'LALT'
    elseif want == 'SHIFT' then altWant = 'LSHIFT'
    elseif want == 'CTRL' or want == 'LCONTROL' then altWant = 'LCTRL'
    elseif want == 'ESC' then altWant = 'ESCAPE'
    elseif want == 'RETURN' then altWant = 'ENTER'
    end

    local _, sentA = pcall(GetControlInstructionalButton, 2, SENTINEL_A_HASH, true)
    local _, sentB = pcall(GetControlInstructionalButton, 2, SENTINEL_B_HASH, true)

    for _, c in ipairs(cmds) do
        local name = c.name
        if type(name) == 'string' and name ~= '' and name:sub(1, 1) ~= '-'
           and name ~= '__ai_bridge_sentinel_a' and name ~= '__ai_bridge_sentinel_b' then
            local shash = keymapSignedHash(name)
            -- Prime static buffer with Sentinel A, then probe candidate
            pcall(GetControlInstructionalButton, 2, SENTINEL_A_HASH, true)
            local ok, btn = pcall(GetControlInstructionalButton, 2, shash, true)
            local isReal = ok and type(btn) == 'string' and btn ~= '' and btn ~= 't_' and btn ~= sentA
            if ok and btn == sentA and sentA ~= sentB then
                -- Edge case: candidate might genuinely be bound to F23; verify against Sentinel B
                pcall(GetControlInstructionalButton, 2, SENTINEL_B_HASH, true)
                local ok2, btn2 = pcall(GetControlInstructionalButton, 2, shash, true)
                if ok2 and btn2 == sentA then
                    btn = btn2
                    isReal = true
                end
            end

            if isReal then
                local rawUpper = btn:upper()
                local stripped = btn:gsub('^t_', ''):upper()
                local friendly = BUTTON_CODE_ALIASES[rawUpper] or stripped
                if not want or friendly == want or stripped == want or rawUpper == want
                   or (altWant and (friendly == altWant or stripped == altWant)) then
                    out[#out + 1] = {
                        command = name,
                        isHold = (name:sub(1, 1) == '+'),
                        releaseCommand = (name:sub(1, 1) == '+') and ('-' .. name:sub(2)) or nil,
                        key = friendly,
                        rawButton = btn,
                    }
                end
            end
        end
    end
    return out
end

local function normalizeKeyName(ctrl)
    if type(ctrl) ~= 'string' then return nil end
    return ctrl:upper():gsub('^%s+', ''):gsub('%s+$', ''):gsub('[-%s]+', '_')
end

local function resolveControlId(ctrl, pauseActive)
    if type(ctrl) == 'number' then return math.floor(ctrl) end
    local key = normalizeKeyName(ctrl)
    if not key then return nil end
    local asNum = tonumber(key)
    if asNum then return math.floor(asNum) end
    if pauseActive and PAUSE_MENU_MAP[key] then return PAUSE_MENU_MAP[key] end
    return CONTROLS[key]
end

-- Unified input simulator: handles GTA CControl (pad 0 or pad 2 Frontend), chorded simultaneous controls,
-- AND FiveM `RegisterKeyMapping` (+cmd/-cmd or one-shot commands) in a single call.
function AiBridgeSimulateControl(opts)
    opts = opts or {}
    local mode = opts.mode or 'auto' -- 'auto' | 'control' | 'keymapping' | 'command' | 'frontend'
    local steps = opts.steps
    if type(steps) ~= 'table' or #steps == 0 then
        steps = { {
            control = opts.input or opts.control,
            controls = opts.controls,
            holdMs = opts.holdMs,
            pad = opts.pad,
            value = opts.value,
            waitAfterMs = opts.waitAfterMs,
        } }
    end

    local executed = {}
    for idx, step in ipairs(steps) do
        local holdMs = math.min(math.max(tonumber(step.holdMs) or 80, 0), 15000)
        local waitAfter = math.min(math.max(tonumber(step.waitAfterMs) or 50, 0), 10000)
        local val = (tonumber(step.value) or 1.0) + 0.0
        local pauseActive = (IsPauseMenuActive() == true or IsPauseMenuActive() == 1) or mode == 'frontend'
        local defaultPad = pauseActive and 2 or 0
        local pad = tonumber(step.pad) or defaultPad

        local rawInputs = {}
        if type(step.controls) == 'table' and #step.controls > 0 then
            for _, c in ipairs(step.controls) do rawInputs[#rawInputs + 1] = c end
        elseif step.input ~= nil or step.control ~= nil then
            rawInputs[1] = step.input ~= nil and step.input or step.control
        end

        if #rawInputs == 0 then
            return { ok = false, error = ('Missing control/input at step %d'):format(idx) }
        end

        -- Real keys (all of them, in auto mode) go through the keyboard, which knows every control bound to each key.
        local allKeys = mode == 'auto' and not step.value and not step.pad
        for _, inp in ipairs(rawInputs) do allKeys = allKeys and AiBridgeKeyName(inp) ~= nil end

        if allKeys and not pauseActive then
            local start, pressed = GetGameTimer(), {}
            for _, inp in ipairs(rawInputs) do pressed[#pressed + 1] = AiBridgeKeyDown(inp, holdMs + 1000) end
            Wait(math.max(holdMs, 50))
            for i = #rawInputs, 1, -1 do AiBridgeKeyUp(rawInputs[i]) end
            executed[#executed + 1] = { step = idx, keys = pressed, heldMs = GetGameTimer() - start }
            if waitAfter > 0 then Wait(waitAfter) end
        -- Direct command mode or explicit '+cmd' string
        elseif mode == 'command' or (type(rawInputs[1]) == 'string' and rawInputs[1]:sub(1, 1) == '+') then
            local cmd = tostring(rawInputs[1])
            ExecuteCommand(cmd)
            if cmd:sub(1, 1) == '+' then
                Wait(math.max(holdMs, 50))
                ExecuteCommand('-' .. cmd:sub(2))
            end
            if waitAfter > 0 then Wait(waitAfter) end
            executed[#executed + 1] = { step = idx, mode = 'command', command = cmd, heldMs = holdMs }
        else
            local controlIds = {}
            local keyMappingsToFire = {}

            for _, inp in ipairs(rawInputs) do
                if mode == 'auto' or mode == 'control' or mode == 'frontend' then
                    local cid = resolveControlId(inp, pauseActive)
                    if cid and cid >= 0 and cid <= 360 then
                        controlIds[#controlIds + 1] = cid
                    elseif mode == 'control' or mode == 'frontend' then
                        return { ok = false, error = ('Unknown control "%s" at step %d'):format(tostring(inp), idx) }
                    end
                end
                if (mode == 'auto' or mode == 'keymapping') and type(inp) == 'string' and not pauseActive then
                    local matches = AiBridgeFindKeyMappings(inp)
                    for _, m in ipairs(matches) do
                        keyMappingsToFire[#keyMappingsToFire + 1] = m
                    end
                end
            end

            if #controlIds == 0 and #keyMappingsToFire == 0 then
                return { ok = false, error = ('No GTA control or RegisterKeyMapping found for "%s" at step %d'):format(tostring(rawInputs[1]), idx) }
            end

            local triggeredCommands = {}
            for _, m in ipairs(keyMappingsToFire) do
                ExecuteCommand(m.command)
                triggeredCommands[#triggeredCommands + 1] = m.command
            end

            local start = GetGameTimer()
            local frames = 0
            if #controlIds > 0 then
                repeat
                    for _, cid in ipairs(controlIds) do
                        EnableControlAction(pad, cid, true)
                        SetControlNormal(pad, cid, val)
                    end
                    frames = frames + 1
                    Wait(0)
                until frames >= 2 and (GetGameTimer() - start) >= holdMs
            elseif #keyMappingsToFire > 0 then
                Wait(math.max(holdMs, 50))
            end

            for _, m in ipairs(keyMappingsToFire) do
                if m.isHold and m.releaseCommand then
                    ExecuteCommand(m.releaseCommand)
                end
            end

            if waitAfter > 0 then Wait(waitAfter) end
            executed[#executed + 1] = {
                step = idx,
                pad = pad,
                controlIds = controlIds,
                triggeredKeyMappings = triggeredCommands,
                frames = frames,
                heldMs = GetGameTimer() - start,
            }
        end
    end

    return { ok = true, pauseMenuWasActive = IsPauseMenuActive() == true or IsPauseMenuActive() == 1, steps = executed }
end

-- Navigates the player ped on foot (NavMesh with automatic straight-line MLO fallback + jump unstuck watchdog,
-- or camera-relative forward/right movement, or raw W/Shift controls) and handles entering/exiting vehicles.
function AiBridgeNavigate(opts)
    opts = opts or {}
    local ped = PlayerPedId()
    local action = opts.action or 'move' -- 'move' | 'enter_vehicle' | 'exit_vehicle' | 'stop'
    local timeoutMs = math.min(math.max(tonumber(opts.timeoutMs) or 15000, 500), 60000)

    if action == 'stop' then
        ClearPedTasks(ped)
        local p = GetEntityCoords(ped)
        return { ok = true, action = 'stop', pos = { x = p.x, y = p.y, z = p.z } }
    end

    if action == 'exit_vehicle' then
        local veh = GetVehiclePedIsIn(ped, false)
        if veh == 0 then
            return { ok = true, action = 'exit_vehicle', alreadyOnFoot = true }
        end
        TaskLeaveVehicle(ped, veh, opts.warp and 16 or 0)
        local deadline = GetGameTimer() + timeoutMs
        while IsPedInAnyVehicle(ped, false) and GetGameTimer() < deadline do Wait(100) end
        local p = GetEntityCoords(ped)
        return { ok = not IsPedInAnyVehicle(ped, false), action = 'exit_vehicle', pos = { x = p.x, y = p.y, z = p.z } }
    end

    if action == 'enter_vehicle' then
        local veh = 0
        if opts.netId and NetworkDoesNetworkIdExist(tonumber(opts.netId)) then
            veh = NetworkGetEntityFromNetworkId(tonumber(opts.netId))
        elseif opts.entity and DoesEntityExist(tonumber(opts.entity)) then
            veh = tonumber(opts.entity)
        else
            local myPos = GetEntityCoords(ped)
            local bestDist = tonumber(opts.searchRadius) or 25.0
            for _, v in ipairs(GetGamePool('CVehicle')) do
                local d = #(GetEntityCoords(v) - myPos)
                if d < bestDist then bestDist, veh = d, v end
            end
        end
        if veh == 0 or not DoesEntityExist(veh) then
            return { ok = false, error = 'No target vehicle found nearby' }
        end
        local seat = opts.seat ~= nil and tonumber(opts.seat) or -1
        local speed = opts.gait == 'walk' and 1.0 or 2.0
        if opts.warp then
            SetPedIntoVehicle(ped, veh, seat)
        else
            TaskEnterVehicle(ped, veh, timeoutMs, seat, speed, 1, 0)
            local deadline = GetGameTimer() + timeoutMs
            while GetVehiclePedIsIn(ped, false) ~= veh and GetGameTimer() < deadline do Wait(100) end
        end
        local inside = GetVehiclePedIsIn(ped, false) == veh
        return {
            ok = inside,
            action = 'enter_vehicle',
            vehicleEntity = veh,
            vehicleNetId = NetworkGetEntityIsNetworked(veh) and NetworkGetNetworkIdFromEntity(veh) or nil,
            seat = seat,
        }
    end

    -- Foot movement ('move')
    local gaitMap = { walk = 1.0, run = 2.0, sprint = 3.0 }
    local speed = gaitMap[opts.gait or 'run'] or tonumber(opts.speed) or 2.0
    local stopRange = tonumber(opts.stopRange) or 1.3
    local mode = opts.mode or 'auto' -- 'auto' | 'navmesh' | 'straight' | 'controls'

    local tx, ty, tz
    if opts.targetNetId and NetworkDoesNetworkIdExist(tonumber(opts.targetNetId)) then
        local ent = NetworkGetEntityFromNetworkId(tonumber(opts.targetNetId))
        if ent ~= 0 and DoesEntityExist(ent) then
            local c = GetEntityCoords(ent)
            tx, ty, tz = c.x, c.y, c.z
        end
    elseif opts.targetEntity and DoesEntityExist(tonumber(opts.targetEntity)) then
        local c = GetEntityCoords(tonumber(opts.targetEntity))
        tx, ty, tz = c.x, c.y, c.z
    elseif opts.x ~= nil and opts.y ~= nil then
        tx, ty = tonumber(opts.x) + 0.0, tonumber(opts.y) + 0.0
        if opts.z ~= nil then
            tz = tonumber(opts.z) + 0.0
        else
            local found, gz = GetGroundZFor_3dCoord(tx, ty, GetEntityCoords(ped).z + 50.0, false)
            tz = found and gz or GetEntityCoords(ped).z
        end
    elseif opts.forward ~= nil or opts.right ~= nil then
        local distFwd = (tonumber(opts.forward) or 0.0) + 0.0
        local distRight = (tonumber(opts.right) or 0.0) + 0.0
        local refHeading = opts.useCameraHeading ~= false and GetGameplayCamRot(2).z or GetEntityHeading(ped)
        local rad = math.rad(refHeading)
        local p = GetEntityCoords(ped)
        tx = p.x + (-math.sin(rad) * distFwd) + (math.cos(rad) * distRight)
        ty = p.y + (math.cos(rad) * distFwd) + (math.sin(rad) * distRight)
        local found, gz = GetGroundZFor_3dCoord(tx, ty, p.z + 2.5, false)
        tz = found and gz or p.z
    else
        return { ok = false, error = 'Provide x/y, forward/right, or targetNetId/targetEntity' }
    end

    local target = vector3(tx, ty, tz)
    local finalHeading = opts.heading ~= nil and (tonumber(opts.heading) + 0.0) or GetEntityHeading(ped)
    local start = GetGameTimer()

    if mode == 'controls' then
        -- Set initial heading once (never call SetEntityHeading per-frame or GTA resets root-motion velocity!)
        local startPos = GetEntityCoords(ped)
        local initH = math.deg(math.atan2(-(target.x - startPos.x), target.y - startPos.y))
        if initH < 0.0 then initH = initH + 360.0 end
        SetEntityHeading(ped, initH)
        SetGameplayCamRelativeHeading(0.0)
        Wait(0)

        while (GetGameTimer() - start) < timeoutMs do
            local pos = GetEntityCoords(ped)
            local dx, dy = target.x - pos.x, target.y - pos.y
            local dist2d = math.sqrt(dx * dx + dy * dy)
            if dist2d <= stopRange then
                ResetPlayerInputGait(PlayerId())
                if opts.heading ~= nil then SetEntityHeading(ped, finalHeading) end
                return {
                    ok = true, modeUsed = 'controls', arrived = true,
                    distanceRemaining = math.floor(dist2d * 100) / 100,
                    elapsedMs = GetGameTimer() - start,
                    pos = { x = pos.x, y = pos.y, z = pos.z, heading = GetEntityHeading(ped) },
                }
            end
            local desiredH = math.deg(math.atan2(-dx, dy))
            if desiredH < 0.0 then desiredH = desiredH + 360.0 end
            -- Steer smoothly via camera relative heading + SimulatePlayerInputGait + INPUT_MOVE_UD (-1.0 = forward)
            local relH = desiredH - GetEntityHeading(ped)
            while relH > 180.0 do relH = relH - 360.0 end
            while relH < -180.0 do relH = relH + 360.0 end
            SetGameplayCamRelativeHeading(relH)

            local gaitAmount = speed >= 2.5 and 1.0 or (speed >= 1.5 and 0.75 or 0.35)
            SimulatePlayerInputGait(PlayerId(), gaitAmount, 100, 1.0, true, false)
            EnableControlAction(0, 31, true)
            SetControlNormal(0, 31, -1.0) -- INPUT_MOVE_UD: -1.0 = Forward (W)
            EnableControlAction(0, 32, true)
            SetControlNormal(0, 32, 1.0)  -- INPUT_MOVE_UP_ONLY (W)
            if speed >= 2.5 then
                EnableControlAction(0, 21, true)
                SetControlNormal(0, 21, 1.0)
            end
            Wait(0)
        end
        ResetPlayerInputGait(PlayerId())
        local endPos = GetEntityCoords(ped)
        return {
            ok = false, reason = 'timeout', modeUsed = 'controls', arrived = false,
            distanceRemaining = math.floor(#(endPos - target) * 100) / 100,
            elapsedMs = GetGameTimer() - start,
            pos = { x = endPos.x, y = endPos.y, z = endPos.z, heading = GetEntityHeading(ped) },
        }
    end

    ClearPedTasks(ped)
    local activeMode = (mode == 'straight') and 'straight' or 'navmesh'
    if activeMode == 'navmesh' then
        RequestCollisionAtCoord(tx, ty, tz)
        TaskFollowNavMeshToCoord(ped, tx, ty, tz, speed, timeoutMs, stopRange, 4, finalHeading)
    else
        TaskGoStraightToCoord(ped, tx, ty, tz, speed, timeoutMs, finalHeading, 0.5)
    end

    local lastCheckPos = GetEntityCoords(ped)
    local lastProgressAt = start
    local jumpedOnce = false

    while (GetGameTimer() - start) < timeoutMs do
        Wait(150)
        local pos = GetEntityCoords(ped)
        local dist2d = #(vector2(pos.x, pos.y) - vector2(tx, ty))
        local dist3d = #(pos - target)

        if dist2d <= stopRange and math.abs(pos.z - tz) <= 2.8 then
            ClearPedTasks(ped)
            if opts.heading ~= nil then SetEntityHeading(ped, finalHeading) end
            return {
                ok = true, modeUsed = activeMode, arrived = true,
                distanceRemaining = math.floor(dist3d * 100) / 100,
                elapsedMs = GetGameTimer() - start,
                pos = { x = pos.x, y = pos.y, z = pos.z, heading = GetEntityHeading(ped) },
            }
        end

        if activeMode == 'navmesh' and (GetGameTimer() - start) > 400 then
            local routeRes = GetNavmeshRouteResult(ped)
            if routeRes == 2 and mode == 'auto' then
                activeMode = 'straight'
                TaskGoStraightToCoord(ped, tx, ty, tz, speed, timeoutMs - (GetGameTimer() - start), finalHeading, 0.5)
                lastProgressAt = GetGameTimer()
            end
        end

        local taskHash = activeMode == 'navmesh' and `SCRIPT_TASK_FOLLOW_NAV_MESH_TO_COORD` or `SCRIPT_TASK_GO_STRAIGHT_TO_COORD`
        if (GetGameTimer() - start) > 600 and GetScriptTaskStatus(ped, taskHash) == 7 then
            if mode == 'auto' and activeMode == 'navmesh' and dist2d > stopRange then
                activeMode = 'straight'
                TaskGoStraightToCoord(ped, tx, ty, tz, speed, timeoutMs - (GetGameTimer() - start), finalHeading, 0.5)
            else
                break
            end
        end

        if #(pos - lastCheckPos) >= 0.20 then
            lastCheckPos = pos
            lastProgressAt = GetGameTimer()
        elseif (GetGameTimer() - lastProgressAt) > 1500 then
            if not jumpedOnce and opts.jumpIfStuck ~= false then
                jumpedOnce = true
                TaskJump(ped, true)
                Wait(850)
                activeMode = 'straight'
                TaskGoStraightToCoord(ped, tx, ty, tz, speed, timeoutMs - (GetGameTimer() - start), finalHeading, 0.5)
                lastProgressAt = GetGameTimer()
            else
                ClearPedTasks(ped)
                return {
                    ok = false, reason = 'stuck', modeUsed = activeMode, arrived = false,
                    distanceRemaining = math.floor(dist3d * 100) / 100,
                    elapsedMs = GetGameTimer() - start,
                    pos = { x = pos.x, y = pos.y, z = pos.z, heading = GetEntityHeading(ped) },
                }
            end
        end
    end

    ClearPedTasks(ped)
    local endPos = GetEntityCoords(ped)
    local finalDist2d = #(vector2(endPos.x, endPos.y) - vector2(tx, ty))
    local arrived = finalDist2d <= (stopRange + 0.4)
    return {
        ok = arrived,
        reason = not arrived and 'timeout' or nil,
        modeUsed = activeMode,
        arrived = arrived,
        distanceRemaining = math.floor(#(endPos - target) * 100) / 100,
        elapsedMs = GetGameTimer() - start,
        pos = { x = endPos.x, y = endPos.y, z = endPos.z, heading = GetEntityHeading(ped) },
    }
end

-- Controls gameplay camera orientation, view mode (1st/3rd person), and aiming/shooting.
function AiBridgeCameraAndAim(opts)
    opts = opts or {}
    local ped = PlayerPedId()

    local viewModes = { third_near = 0, third_medium = 1, third_far = 2, cinematic = 3, first_person = 4 }
    if opts.viewMode and viewModes[opts.viewMode] ~= nil then
        local vm = viewModes[opts.viewMode]
        if IsPedInAnyVehicle(ped, false) then
            SetFollowVehicleCamViewMode(vm)
        else
            SetFollowPedCamViewMode(vm)
        end
        Wait(50)
    end

    local tx, ty, tz, targetEnt = nil, nil, nil, nil
    if opts.netId and NetworkDoesNetworkIdExist(tonumber(opts.netId)) then
        targetEnt = NetworkGetEntityFromNetworkId(tonumber(opts.netId))
    elseif opts.entity and DoesEntityExist(tonumber(opts.entity)) then
        targetEnt = tonumber(opts.entity)
    end

    if targetEnt and targetEnt ~= 0 and DoesEntityExist(targetEnt) then
        if IsEntityAPed(targetEnt) then
            local b = GetPedBoneCoords(targetEnt, 24818, 0.0, 0.0, 0.0)
            tx, ty, tz = b.x, b.y, b.z
        else
            local c = GetEntityCoords(targetEnt)
            tx, ty, tz = c.x, c.y, c.z
        end
    elseif opts.x ~= nil and opts.y ~= nil and opts.z ~= nil then
        tx, ty, tz = tonumber(opts.x) + 0.0, tonumber(opts.y) + 0.0, tonumber(opts.z) + 0.0
    end

    local worldHeading, pitch
    if tx and ty and tz then
        local camPos = GetGameplayCamCoord()
        local dx, dy, dz = tx - camPos.x, ty - camPos.y, tz - camPos.z
        local dist2d = math.sqrt(dx * dx + dy * dy)
        worldHeading = math.deg(math.atan2(-dx, dy))
        if worldHeading < 0.0 then worldHeading = worldHeading + 360.0 end
        pitch = math.deg(math.atan2(dz, math.max(dist2d, 0.001)))
    elseif opts.heading ~= nil or opts.pitch ~= nil then
        worldHeading = opts.heading ~= nil and (tonumber(opts.heading) + 0.0) or GetEntityHeading(ped)
        pitch = opts.pitch ~= nil and (tonumber(opts.pitch) + 0.0) or GetGameplayCamRelativePitch()
    end

    local curViewMode = IsPedInAnyVehicle(ped, false) and GetFollowVehicleCamViewMode() or GetFollowPedCamViewMode()
    if worldHeading ~= nil then
        if opts.rotatePed ~= false or curViewMode == 4 then
            if not IsPedInAnyVehicle(ped, false) then
                SetEntityHeading(ped, worldHeading)
                Wait(0)
            end
            SetGameplayCamRelativeHeading(0.0)
        else
            local relH = worldHeading - GetEntityHeading(ped)
            while relH > 180.0 do relH = relH - 360.0 end
            while relH < -180.0 do relH = relH + 360.0 end
            SetGameplayCamRelativeHeading(relH)
        end
    end
    if pitch ~= nil then
        SetGameplayCamRelativePitch(pitch, 1.0)
    end

    local combat = opts.combatAction or 'none' -- 'none' | 'aim' | 'shoot_single' | 'shoot_auto' | 'controls_aim' | 'controls_shoot'
    local durationMs = math.min(math.max(tonumber(opts.durationMs) or 600, 50), 10000)

    if combat ~= 'none' then
        if combat == 'aim' and tx then
            if targetEnt then TaskAimGunAtEntity(ped, targetEnt, durationMs, true)
            else TaskAimGunAtCoord(ped, tx, ty, tz, durationMs, true, true) end
            Wait(durationMs)
        elseif (combat == 'shoot_single' or combat == 'shoot_auto') and tx then
            local pattern = combat == 'shoot_auto' and `FIRING_PATTERN_FULL_AUTO` or `FIRING_PATTERN_SINGLE_SHOT`
            if targetEnt then TaskShootAtEntity(ped, targetEnt, durationMs, pattern)
            else TaskShootAtCoord(ped, tx, ty, tz, durationMs, pattern) end
            Wait(durationMs)
        elseif combat == 'controls_aim' or combat == 'controls_shoot' then
            local start = GetGameTimer()
            repeat
                EnableControlAction(0, 25, true)
                SetControlNormal(0, 25, 1.0)
                if combat == 'controls_shoot' then
                    EnableControlAction(0, 24, true)
                    SetControlNormal(0, 24, 1.0)
                end
                Wait(0)
            until (GetGameTimer() - start) >= durationMs
        end
    end

    local camRot = GetGameplayCamRot(2)
    local camCoord = GetGameplayCamCoord()
    return {
        ok = true,
        viewMode = curViewMode,
        pedHeading = GetEntityHeading(ped),
        cameraCoords = { x = camCoord.x, y = camCoord.y, z = camCoord.z },
        cameraRotation = { pitch = camRot.x, roll = camRot.y, yaw = camRot.z },
        combatAction = combat,
    }
end

-- Opens, navigates, inspects, and closes the GTA V Pause Menu / Fullscreen Map & manages GPS Waypoints.
function AiBridgePauseMenu(opts)
    opts = opts or {}
    local action = opts.action or 'status'
    -- 'status' | 'open' | 'open_map' | 'navigate' | 'back_kick' | 'close' | 'set_waypoint' | 'clear_waypoint'

    if action == 'set_waypoint' then
        if opts.x == nil or opts.y == nil then return { ok = false, error = 'Missing waypoint x / y' } end
        SetNewWaypoint(tonumber(opts.x) + 0.0, tonumber(opts.y) + 0.0)
    elseif action == 'clear_waypoint' then
        SetWaypointOff()
    elseif action == 'close' then
        SetFrontendActive(false)
        local deadline = GetGameTimer() + 2500
        while (IsPauseMenuActive() == true or IsPauseMenuActive() == 1) and GetGameTimer() < deadline do
            Wait(25)
        end
    elseif action == 'open' or action == 'open_map' then
        if not (IsPauseMenuActive() == true or IsPauseMenuActive() == 1) then
            ActivateFrontendMenu(GetHashKey('FE_MENU_VERSION_MP_PAUSE'), false, -1)
            local deadline = GetGameTimer() + 3000
            while ((not (IsPauseMenuActive() == true or IsPauseMenuActive() == 1)) or GetPauseMenuState() ~= 15) and GetGameTimer() < deadline do
                Wait(25)
            end
        end
        if action == 'open_map' and (IsPauseMenuActive() == true or IsPauseMenuActive() == 1) then
            Wait(100)
            PauseMenuceptionGoDeeper(0)
            Wait(150)
        end
    elseif action == 'back_kick' then
        if IsPauseMenuActive() == true or IsPauseMenuActive() == 1 then
            PauseMenuceptionTheKick()
            Wait(100)
        end
    end

    local navigated = {}
    if type(opts.keys) == 'table' and #opts.keys > 0 then
        for _, k in ipairs(opts.keys) do
            local cid = resolveControlId(k, true)
            if not cid then
                return { ok = false, error = ('Unknown Pause Menu key "%s"'):format(tostring(k)) }
            end
            for _ = 1, 3 do
                EnableControlAction(2, cid, true)
                SetControlNormal(2, cid, 1.0)
                Wait(0)
            end
            Wait(tonumber(opts.stepDelayMs) or 120)
            navigated[#navigated + 1] = { key = k, controlId = cid }
        end
    end

    local wpBlip = GetFirstBlipInfoId(8)
    local waypoint = nil
    if wpBlip ~= 0 and DoesBlipExist(wpBlip) then
        local wc = GetBlipInfoIdCoord(wpBlip)
        waypoint = { x = wc.x, y = wc.y, z = wc.z }
    end

    local active = IsPauseMenuActive() == true or IsPauseMenuActive() == 1
    local lastMenuId, selectedUniqueId = nil, nil
    if active then
        local okSel, mId, uId = pcall(function()
            return Citizen.InvokeNative(0x36C1451A88A09630, Citizen.PointerValueInt(), Citizen.PointerValueInt())
        end)
        if okSel then lastMenuId, selectedUniqueId = mId, uId end
    end

    return {
        ok = true,
        action = action,
        active = active,
        pauseMenuState = GetPauseMenuState(),
        lastMenuId = lastMenuId,
        selectedUniqueId = selectedUniqueId,
        navigated = #navigated > 0 and navigated or nil,
        waypoint = waypoint,
    }
end

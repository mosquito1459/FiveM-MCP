-- A keyboard for the agent. A key does what the same key on the player's own keyboard does: every GTA control the game
-- has bound to it (read live, so rebinding is respected) plus every RegisterKeyMapping command. Works while unfocused.

-- Action names and spellings -> key
local KEY_ALIASES = {
    MOVE_UP = 'W', MOVE_UP_ONLY = 'W', MOVE_DOWN = 'S', MOVE_DOWN_ONLY = 'S',
    MOVE_LEFT = 'A', MOVE_LEFT_ONLY = 'A', MOVE_RIGHT = 'D', MOVE_RIGHT_ONLY = 'D',
    JUMP = 'SPACE', INPUT_JUMP = 'SPACE', SPACEBAR = 'SPACE', SPRINT = 'LSHIFT', INPUT_SPRINT = 'LSHIFT', SHIFT = 'LSHIFT',
    CTRL = 'LCTRL', CONTROL = 'LCTRL', LCONTROL = 'LCTRL', DUCK = 'LCTRL', INPUT_DUCK = 'LCTRL', RCONTROL = 'RCTRL',
    ALT = 'LALT', LMENU = 'LALT', RMENU = 'RALT', RETURN = 'ENTER', ESC = 'ESCAPE', BACK = 'BACKSPACE', DEL = 'DELETE', INS = 'INSERT',
    ARROW_UP = 'UP', ARROW_DOWN = 'DOWN', ARROW_LEFT = 'LEFT', ARROW_RIGHT = 'RIGHT',
    ARROWUP = 'UP', ARROWDOWN = 'DOWN', ARROWLEFT = 'LEFT', ARROWRIGHT = 'RIGHT',
    MOUSE_LEFT = 'LMB', MOUSE_RIGHT = 'RMB', MOUSE_MIDDLE = 'MMB',
}

-- Key -> the code GetControlInstructionalButton reports. Letters, digits and punctuation are 't_<char>'.
local KEY_CODES = {
    LSHIFT = 'b_1000', RSHIFT = 'b_1001', TAB = 'b_1002', ENTER = 'b_1003', BACKSPACE = 'b_1004',
    HOME = 'b_1008', PAGEUP = 'b_1009', PAGEDOWN = 'b_1010', CAPSLOCK = 'b_1012',
    LCTRL = 'b_1013', RCTRL = 'b_1014', LALT = 'b_1015', RALT = 'b_1016', SPACE = 'b_2000',
    F1 = 'b_170', F2 = 'b_171', F3 = 'b_172', F4 = 'b_173', F5 = 'b_174', F6 = 'b_175',
    F7 = 'b_176', F8 = 'b_177', F9 = 'b_178', F10 = 'b_179', F11 = 'b_180', F12 = 'b_181',
    UP = 'b_194', DOWN = 'b_195', LEFT = 'b_196', RIGHT = 'b_197', DELETE = 'b_198', ESCAPE = 'b_199', INSERT = 'b_200',
    NUMMINUS = 'b_130', NUMPLUS = 'b_131', NUMENTER = 'b_135',
    NUM0 = 'b_136', NUM1 = 'b_137', NUM2 = 'b_138', NUM3 = 'b_139', NUM4 = 'b_140',
    NUM5 = 'b_141', NUM6 = 'b_142', NUM7 = 'b_143', NUM8 = 'b_144', NUM9 = 'b_145',
    LMB = 'b_100', RMB = 'b_101', MMB = 'b_102', WHEELUP = 'b_115', WHEELDOWN = 'b_116',
}

local MAX_HOLD_MS = 60000
local held = {} -- key -> { controls = { [id] = value }, release = { cmd... }, untilMs = game time }
local running = false

local function on(v) return v == true or v == 1 end

-- Returns the key's canonical name and button code, or nil when it is not a key (e.g. a control id or 'FRONTEND_X').
function AiBridgeKeyName(input)
    if type(input) ~= 'string' then return nil end
    local key = input:upper():gsub('^%s+', ''):gsub('%s+$', '')
    if input == ' ' then key = 'SPACE' end
    key = KEY_ALIASES[key] or key
    if KEY_CODES[key] then return key, KEY_CODES[key]:lower() end
    if #key == 1 then return key, ('t_' .. key):lower() end
    return nil
end

-- Axis controls are reported as 't_D%t_A': the first key pushes +1, the second -1 (walking and steering are axes).
local function controlsFor(code)
    local out = {}
    for id = 0, 360 do
        local ok, button = pcall(GetControlInstructionalButton, 0, id, true)
        if ok and type(button) == 'string' then
            button = button:lower()
            local plus, minus = button:match('^(.-)%%(.+)$')
            if button == code or plus == code then out[id] = 1.0
            elseif minus == code then out[id] = -1.0 end
        end
    end
    return out
end

-- Scripts see simulated jump and enter/exit controls, but the game's own ped code ignores them.
-- For those two keys the ped is given the matching task as well.
local function jump()
    local ped = PlayerPedId()
    if IsPedInAnyVehicle(ped, false) or on(IsPauseMenuActive()) or not on(IsControlEnabled(0, 22)) then return end
    if on(IsPedJumping(ped)) or on(IsPedFalling(ped)) or on(IsPedRagdoll(ped)) or on(IsPedSwimming(ped)) then return end
    TaskJump(ped, true)
end

local function enterOrExitVehicle()
    local ped = PlayerPedId()
    if on(IsPauseMenuActive()) then return end
    local current = GetVehiclePedIsIn(ped, false)
    if current ~= 0 then
        if on(IsControlEnabled(0, 75)) then TaskLeaveVehicle(ped, current, 0) end
        return
    end
    if not on(IsControlEnabled(0, 23)) or GetVehiclePedIsTryingToEnter(ped) ~= 0 then return end
    local here, nearest, best = GetEntityCoords(ped), nil, 6.0
    for _, veh in ipairs(GetGamePool('CVehicle')) do
        local d = #(GetEntityCoords(veh) - here)
        if d < best then nearest, best = veh, d end
    end
    if not nearest then return end
    local seat, driver = -1, GetPedInVehicleSeat(nearest, -1)
    if driver ~= 0 and on(IsPedAPlayer(driver)) then
        for i = 0, GetVehicleMaxNumberOfPassengers(nearest) - 1 do
            if on(IsVehicleSeatFree(nearest, i)) then seat = i break end
        end
        if seat == -1 then return end
    end
    TaskEnterVehicle(ped, nearest, 10000, seat, 1.0, 1, 0)
end

local function release(key)
    local h = held[key]
    if not h then return false end
    held[key] = nil
    for _, cmd in ipairs(h.release) do ExecuteCommand(cmd) end
    return true
end

local function run()
    if running then return end
    running = true
    CreateThread(function()
        while next(held) do
            local pad = on(IsPauseMenuActive()) and 2 or 0
            local values = {}
            for key, h in pairs(held) do
                if GetGameTimer() >= h.untilMs then
                    release(key)
                else
                    for id, v in pairs(h.controls) do values[id] = (values[id] or 0.0) + v end
                end
            end
            for id, v in pairs(values) do SetControlNormal(pad, id, math.max(-1.0, math.min(1.0, v))) end
            -- A simulated sprint control alone leaves the ped walking, so ask for sprint pace directly.
            if held.LSHIFT and (held.W or held.A or held.S or held.D) and pad == 0 and on(IsControlEnabled(0, 21)) then
                SetPedMinMoveBlendRatio(PlayerPedId(), 3.0)
            end
            Wait(0)
        end
        running = false
    end)
end

-- Holds a key until AiBridgeKeyUp or the safety timeout, so a lost agent cannot leave the player walking forever.
function AiBridgeKeyDown(input, maxHoldMs)
    local key, code = AiBridgeKeyName(input)
    if not key then return nil, ('Unknown key "%s"'):format(tostring(input)) end
    local untilMs = GetGameTimer() + math.min(math.max(tonumber(maxHoldMs) or 10000, 0), MAX_HOLD_MS)
    if held[key] then
        held[key].untilMs = untilMs
        return { key = key, alreadyHeld = true }
    end
    local h = { controls = controlsFor(code), release = {}, untilMs = untilMs }
    held[key] = h
    local ids, commands = {}, {}
    for id in pairs(h.controls) do ids[#ids + 1] = id end
    table.sort(ids)
    if not on(IsPauseMenuActive()) then
        for _, m in ipairs(AiBridgeFindKeyMappings(key)) do
            commands[#commands + 1] = m.command
            if m.releaseCommand then h.release[#h.release + 1] = m.releaseCommand end
            ExecuteCommand(m.command)
        end
    end
    run()
    if key == 'SPACE' then jump() elseif key == 'F' then enterOrExitVehicle() end
    return {
        key = key, controlIds = ids, triggeredKeyMappings = commands,
        note = (#ids == 0 and #commands == 0) and 'Nothing in the game is bound to this key.' or nil,
    }
end

-- Releases one key, or every held key when `input` is nil. Returns the released key names.
function AiBridgeKeyUp(input)
    local out = {}
    if input ~= nil then
        local key = AiBridgeKeyName(input)
        if key and release(key) then out[1] = key end
        return out
    end
    for key in pairs(held) do out[#out + 1] = key end
    for _, key in ipairs(out) do release(key) end
    return out
end

-- opts: action = 'down' | 'up' | 'release_all', keys = { 'W', 'SHIFT' }, maxHoldMs
function AiBridgeKeyboard(opts)
    if opts.action == 'release_all' then return { ok = true, released = AiBridgeKeyUp() } end
    local out = {}
    for _, k in ipairs(opts.keys or {}) do
        if opts.action == 'up' then
            for _, name in ipairs(AiBridgeKeyUp(k)) do out[#out + 1] = name end
        else
            local r, err = AiBridgeKeyDown(k, opts.maxHoldMs)
            if not r then return { ok = false, error = err } end
            out[#out + 1] = r
        end
    end
    local still = {}
    for key in pairs(held) do still[#still + 1] = key end
    return { ok = true, keys = out, held = still }
end

-- Turns the camera the way moving a mouse does: smoothly, and without touching the ped, so a held W walks where you look.
-- opts: yaw / pitch = degrees to turn (right / up are positive), or u / v = screen point (0..1) to centre; durationMs.
function AiBridgeLook(opts)
    if on(IsPauseMenuActive()) then return { ok = false, error = 'The Pause Menu is open.' } end
    local ped = PlayerPedId()
    local from = GetGameplayCamRot(2)
    -- The camera settles a few degrees away from the relative pitch it is given: measure that once and compensate.
    SetGameplayCamRelativePitch(from.x, 1.0)
    Wait(0) Wait(0) -- it takes two frames to show
    local pitchBias = from.x - GetGameplayCamRot(2).x
    local turn, tilt = -(tonumber(opts.yaw) or 0.0), tonumber(opts.pitch) or 0.0
    if opts.u and opts.v then
        local _, dir = GetWorldCoordFromScreenCoord(opts.u + 0.0, opts.v + 0.0)
        turn = (math.deg(math.atan(-dir.x, dir.y)) - from.z + 540.0) % 360.0 - 180.0
        tilt = math.deg(math.asin(math.max(-1.0, math.min(1.0, dir.z)))) - from.x
    end
    local duration = math.min(math.max(tonumber(opts.durationMs) or 350, 0), 15000)
    local start = GetGameTimer()
    repeat
        Wait(0)
        local t = duration > 0 and math.min((GetGameTimer() - start) / duration, 1.0) or 1.0
        local s = t * t * (3.0 - 2.0 * t)
        local yaw = from.z + turn * s
        local pitch = math.max(-75.0, math.min(60.0, from.x + tilt * s)) + pitchBias
        local inVehicle = IsPedInAnyVehicle(ped, false)
        local firstPerson = (inVehicle and GetFollowVehicleCamViewMode() or GetFollowPedCamViewMode()) == 4
        if firstPerson and not inVehicle then SetEntityHeading(ped, yaw % 360.0) end -- the first-person camera follows the body
        SetGameplayCamRelativeHeading((yaw - GetEntityHeading(ped) + 540.0) % 360.0 - 180.0)
        SetGameplayCamRelativePitch(pitch, 1.0)
    until t >= 1.0
    Wait(0) Wait(0)
    local now = GetGameplayCamRot(2)
    return { ok = true, turnedRight = -((now.z - from.z + 540.0) % 360.0 - 180.0), tilted = now.x - from.x, heading = now.z % 360.0, pitch = now.x }
end

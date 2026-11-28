-- Shared ring-buffer event & StateBag tracer for both FXServer and FiveM client.
-- Handlers auto-expire after durationMs so forgotten traces never leak memory or CPU.
local MAX_TRACE = 500
local IS_SERVER = IsDuplicityVersion() == 1 or IsDuplicityVersion() == true

local traceEntries = {}
local traceSeq = 0
local eventCookies = {}
local stateCookies = {}
local activeUntil = 0
local timerGeneration = 0

local function nowMs()
    if IS_SERVER then return math.floor(os.clock() * 1000) end
    return GetGameTimer()
end

local function pushTrace(kind, name, meta, payload)
    traceSeq = traceSeq + 1
    traceEntries[#traceEntries + 1] = {
        seq = traceSeq,
        side = IS_SERVER and 'server' or 'client',
        kind = kind,
        name = name,
        meta = meta,
        payload = AiBridgePlain(payload),
        timeMs = nowMs(),
    }
    if #traceEntries > MAX_TRACE then table.remove(traceEntries, 1) end
end

function AiBridgeTraceStop()
    for _, c in ipairs(eventCookies) do
        pcall(RemoveEventHandler, c)
    end
    for _, c in ipairs(stateCookies) do
        pcall(RemoveStateBagChangeHandler, c)
    end
    eventCookies = {}
    stateCookies = {}
    activeUntil = 0
    return { active = false, lastSeq = traceSeq, buffered = #traceEntries }
end

-- opts: { events = {'esx:setJob', ...}, stateBags = bool, keyFilter = '', bagFilter = '', gameEvents = bool, durationMs = 30000, clear = bool }
function AiBridgeTraceStart(opts)
    opts = opts or {}
    AiBridgeTraceStop()
    if opts.clear then
        traceEntries = {}
    end

    local duration = math.min(math.max(tonumber(opts.durationMs) or 30000, 1000), 300000)
    activeUntil = nowMs() + duration
    timerGeneration = timerGeneration + 1
    local gen = timerGeneration

    SetTimeout(duration, function()
        if gen == timerGeneration then
            AiBridgeTraceStop()
        end
    end)

    local watchedEvents = {}
    if type(opts.events) == 'table' then
        for _, evName in ipairs(opts.events) do
            if type(evName) == 'string' and evName ~= '' then
                if IS_SERVER then pcall(RegisterNetEvent, evName) else pcall(RegisterNetEvent, evName) end
                local cookie = AddEventHandler(evName, function(...)
                    local src = IS_SERVER and source or nil
                    pushTrace('event', evName, src and { source = src } or nil, { ... })
                end)
                eventCookies[#eventCookies + 1] = cookie
                watchedEvents[#watchedEvents + 1] = evName
            end
        end
    end

    if not IS_SERVER and opts.gameEvents then
        local cookie = AddEventHandler('gameEventTriggered', function(name, args)
            pushTrace('gameEvent', tostring(name), nil, args)
        end)
        eventCookies[#eventCookies + 1] = cookie
    end

    if opts.stateBags then
        local keyFilter = type(opts.keyFilter) == 'string' and opts.keyFilter or ''
        local bagFilter = type(opts.bagFilter) == 'string' and opts.bagFilter or ''
        local cookie = AddStateBagChangeHandler(keyFilter ~= '' and keyFilter or nil, bagFilter ~= '' and bagFilter or nil, function(bagName, key, value, reserved, replicated)
            -- Ignore internal FiveM routing noise unless explicitly filtered
            if key == 'routingBucket' then return end
            pushTrace('stateBag', bagName .. '.' .. tostring(key), { bag = bagName, key = key, replicated = replicated }, value)
        end)
        stateCookies[#stateCookies + 1] = cookie
    end

    return {
        active = true,
        side = IS_SERVER and 'server' or 'client',
        durationMs = duration,
        watchedEvents = watchedEvents,
        stateBags = not not opts.stateBags,
        gameEvents = not IS_SERVER and not not opts.gameEvents or false,
        lastSeq = traceSeq,
    }
end

function AiBridgeTraceRead(since, limit)
    since = tonumber(since) or 0
    limit = tonumber(limit) or 100
    local out = {}
    for i = #traceEntries, 1, -1 do
        local e = traceEntries[i]
        if e.seq <= since or #out >= limit then break end
        table.insert(out, 1, e)
    end
    return {
        active = activeUntil > nowMs() and (#eventCookies > 0 or #stateCookies > 0),
        side = IS_SERVER and 'server' or 'client',
        lastSeq = traceSeq,
        entries = out,
    }
end

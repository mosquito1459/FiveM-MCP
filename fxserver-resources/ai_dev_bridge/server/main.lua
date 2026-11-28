-- ai_dev_bridge: localhost-only HTTP API at http://127.0.0.1:30120/ai_dev_bridge/*
-- DEV SERVERS ONLY: /eval is remote code execution by design.
local pending = {} -- reqId -> { res = res, target = playerId, cb = optional fn(ok, result, ms) }
local nextReqId = 0
local serverTrackedNetIds = {} -- netId -> true

function AiBridgeTrackServerEntity(ent)
    if not ent or ent == 0 or not DoesEntityExist(ent) then return nil end
    local netId = NetworkGetNetworkIdFromEntity(ent)
    if netId and netId ~= 0 then serverTrackedNetIds[netId] = true end
    return netId
end

-- Server console ring buffer (everything printed to the server console, incl. other resources' errors)
local MAX_LINES = 2000
local consoleLines, consoleSeq = {}, 0
RegisterConsoleListener(function(channel, message)
    -- never print() in here: it would recurse
    consoleSeq = consoleSeq + 1
    consoleLines[#consoleLines + 1] = { seq = consoleSeq, channel = channel, message = message }
    if #consoleLines > MAX_LINES then table.remove(consoleLines, 1) end -- ponytail: O(n) shift, fine at 2k lines
end)

local function sendJson(res, status, data)
    res.writeHead(status, { ['Content-Type'] = 'application/json' })
    res.send(json.encode(data))
end

local function isLocal(address)
    address = address or ''
    return address:find('^127%.0%.0%.1') ~= nil or address:find('^%[?::1') ~= nil
end

local function authorized(req, res)
    local token = GetConvar('ai_bridge_token', '') -- read per request: secrets.cfg may be exec'd after ensure
    if token == '' then
        sendJson(res, 503, { error = 'Set convar ai_bridge_token in server.cfg to enable ai_dev_bridge' })
        return false
    end
    if not isLocal(req.address) then
        sendJson(res, 403, { error = 'ai_dev_bridge only accepts localhost requests' })
        return false
    end
    local auth = req.headers['Authorization'] or req.headers['authorization'] or ''
    if auth:gsub('^Bearer%s+', '') ~= token then
        sendJson(res, 403, { error = 'Invalid bridge token' })
        return false
    end
    return true
end

-- Explicit target, else the first connected player (server IDs are not always 1).
local function resolveTarget(requested)
    if requested then
        local id = tostring(requested)
        return GetPlayerName(id) and id or nil
    end
    return GetPlayers()[1]
end

local function startPending(res, target, timeoutMs, customFinish)
    nextReqId = nextReqId + 1
    local reqId = tostring(nextReqId)
    pending[reqId] = { res = res, target = target, cb = customFinish }
    SetTimeout(timeoutMs, function()
        local p = pending[reqId]
        if p then
            pending[reqId] = nil
            if p.cb then
                p.cb(false, ('Player %s did not respond within %dms'):format(target, timeoutMs), timeoutMs)
            else
                sendJson(p.res, 504, { error = ('Player %s did not respond within %dms'):format(target, timeoutMs) })
            end
        end
    end)
    return reqId
end

local function finishPending(reqId, status, data)
    local p = pending[reqId]
    if not p then return end
    pending[reqId] = nil
    sendJson(p.res, status, data)
end

local function deliverClientEval(reqId, ok, result, ms)
    local p = pending[reqId]
    if not p then return end
    if p.cb then
        pending[reqId] = nil
        p.cb(ok, result, ms)
        return
    end
    finishPending(reqId, 200, { success = ok, result = ok and result or nil, error = not ok and result or nil, executionTimeMs = ms })
end

local routes = {}

routes['GET /status'] = function(_, res)
    local players = {}
    for _, id in ipairs(GetPlayers()) do
        local ped = GetPlayerPed(id)
        local coords = ped ~= 0 and GetEntityCoords(ped) or vector3(0, 0, 0)
        players[#players + 1] = {
            id = tonumber(id), name = GetPlayerName(id), ping = GetPlayerPing(id),
            coords = { x = coords.x, y = coords.y, z = coords.z },
        }
    end
    local resources = {}
    for i = 0, GetNumResources() - 1 do
        local name = GetResourceByFindIndex(i)
        if name then resources[#resources + 1] = { name = name, state = GetResourceState(name) } end
    end
    sendJson(res, 200, { players = players, resources = resources, consoleSeq = consoleSeq })
end

-- body: { since = <seq>, limit = <n> } -> lines newer than `since` (newest `limit` of them)
routes['POST /console'] = function(_, res, data)
    local since = tonumber(data.since) or 0
    local limit = tonumber(data.limit) or 200
    local out = {}
    for i = #consoleLines, 1, -1 do
        local line = consoleLines[i]
        if line.seq <= since or #out >= limit then break end
        table.insert(out, 1, line)
    end
    sendJson(res, 200, { lines = out, lastSeq = consoleSeq })
end

routes['POST /eval'] = function(_, res, data)
    if type(data.code) ~= 'string' or data.code == '' then return sendJson(res, 400, { error = 'Missing "code"' }) end
    -- run in a thread so the code may use Wait()
    CreateThread(function()
        local ok, result, ms = AiBridgeEval(data.code, '=ai_eval_server', os.clock)
        sendJson(res, 200, { success = ok, result = ok and result or nil, error = not ok and result or nil, executionTimeMs = ms * 1000 })
    end)
end

routes['POST /client-eval'] = function(_, res, data)
    if type(data.code) ~= 'string' or data.code == '' then return sendJson(res, 400, { error = 'Missing "code"' }) end
    local target = resolveTarget(data.targetPlayer)
    if not target then return sendJson(res, 404, { error = 'No such player online (is the game connected?)' }) end
    local reqId = startPending(res, target, tonumber(data.timeoutMs) or 15000)
    TriggerClientEvent('ai_dev_bridge:client:eval', target, reqId, data.code)
end

routes['POST /client-trigger'] = function(_, res, data)
    if type(data.event) ~= 'string' then return sendJson(res, 400, { error = 'Missing "event"' }) end
    local target = resolveTarget(data.targetPlayer)
    if not target then return sendJson(res, 404, { error = 'No such player online' }) end
    local args = data.args or {}
    TriggerClientEvent(data.event, target, table.unpack(args, 1, #args))
    sendJson(res, 200, { success = true, event = data.event, targetPlayer = tonumber(target) })
end

-- Uses the `screencapture` resource's server export; returns a base64 data URI.
routes['POST /screenshot'] = function(_, res, data)
    if GetResourceState('screencapture') ~= 'started' then
        return sendJson(res, 503, { error = 'Resource "screencapture" is not started' })
    end
    local target = resolveTarget(data.targetPlayer)
    if not target then return sendJson(res, 404, { error = 'No such player online' }) end
    local reqId = startPending(res, target, 20000)
    exports.screencapture:serverCapture(tonumber(target), {
        -- webp: ~90KB at 720p. 'jpg' is silently encoded as PNG by the canvas (~1.4MB), don't use it.
        encoding = data.encoding or 'webp',
        maxWidth = data.maxWidth or 1280,
        maxHeight = data.maxHeight or 720,
    }, function(image)
        finishPending(reqId, 200, { success = true, image = image })
    end, 'base64')
end

-- Cleans up tracked entities on client + server, resets NUI focus, clears overlays, and stops traces.
routes['POST /cleanup'] = function(_, res, data)
    local stopTraces = data.stopTraces ~= false
    if stopTraces and type(AiBridgeTraceStop) == 'function' then
        AiBridgeTraceStop()
    end

    local function deleteServerNetIds(extraIds)
        local deletedServer = 0
        local toDelete = {}
        for netId in pairs(serverTrackedNetIds) do toDelete[netId] = true end
        if type(extraIds) == 'table' then
            for _, netId in ipairs(extraIds) do toDelete[tonumber(netId) or netId] = true end
        end
        serverTrackedNetIds = {}
        for netId in pairs(toDelete) do
            local ent = NetworkGetEntityFromNetworkId(netId)
            if ent and ent ~= 0 and DoesEntityExist(ent) then
                DeleteEntity(ent)
                deletedServer = deletedServer + 1
            end
        end
        return deletedServer
    end

    local target = resolveTarget(data.targetPlayer)
    if not target then
        local deletedServer = deleteServerNetIds(data.netIds)
        return sendJson(res, 200, {
            success = true,
            playerOnline = false,
            deletedServerEntities = deletedServer,
            serverTraceStopped = stopTraces,
        })
    end

    local optsJson = json.encode({ resetNuiFocus = data.resetNuiFocus ~= false, stopTraces = stopTraces })
    local reqId = startPending(res, target, 10000, function(ok, clientRes)
        local extra = (ok and type(clientRes) == 'table') and clientRes.remainingNetIds or nil
        if type(data.netIds) == 'table' then
            extra = extra or {}
            for _, id in ipairs(data.netIds) do extra[#extra + 1] = id end
        end
        local deletedServer = deleteServerNetIds(extra)
        sendJson(res, 200, {
            success = ok,
            playerOnline = true,
            client = ok and clientRes or nil,
            clientError = not ok and clientRes or nil,
            deletedServerEntities = deletedServer,
            serverTraceStopped = stopTraces,
        })
    end)
    TriggerClientEvent('ai_dev_bridge:client:eval', target, reqId, ('return AiBridgeCleanup(json.decode(%q))'):format(optsJson))
end

-- Reads server & client StateBags + OneSync entity sync comparison.
routes['POST /statebags'] = function(_, res, data)
    local keys = type(data.keys) == 'table' and data.keys or nil
    local target = resolveTarget(data.targetPlayer)
    local netId = tonumber(data.netId)
    local includeGlobal = data.includeGlobal == true

    local serverReport = {}
    if includeGlobal then
        serverReport.global = (AiBridgeReadStateBag('global', keys))
    end
    if target then
        serverReport.player = (AiBridgeReadStateBag('player:' .. tostring(target), keys))
    end
    if netId then
        serverReport.entity = (AiBridgeReadStateBag('entity:' .. tostring(netId), keys))
        local sEnt = NetworkGetEntityFromNetworkId(netId)
        if sEnt and sEnt ~= 0 and DoesEntityExist(sEnt) then
            local c = GetEntityCoords(sEnt)
            serverReport.entitySync = {
                exists = true,
                handle = sEnt,
                ownerServerId = NetworkGetEntityOwner(sEnt),
                coords = { x = c.x, y = c.y, z = c.z },
                heading = GetEntityHeading(sEnt),
            }
        else
            serverReport.entitySync = { exists = false }
        end
    end

    if not target or data.compareClient == false then
        return sendJson(res, 200, { success = true, server = serverReport })
    end

    local clientCode = ([[
        local keys = json.decode(%q)
        local netId = %s
        local includeGlobal = %s
        local out = {}
        if includeGlobal then out.global = (AiBridgeReadStateBag('global', keys)) end
        out.player = (AiBridgeReadStateBag('player:' .. tostring(GetPlayerServerId(PlayerId())), keys))
        if netId then
            out.entity = (AiBridgeReadStateBag('entity:' .. tostring(netId), keys))
            if NetworkDoesNetworkIdExist(netId) then
                local ent = NetworkGetEntityFromNetworkId(netId)
                if ent ~= 0 and DoesEntityExist(ent) then
                    local c = GetEntityCoords(ent)
                    out.entitySync = { exists = true, handle = ent, coords = { x = c.x, y = c.y, z = c.z }, heading = GetEntityHeading(ent) }
                else
                    out.entitySync = { exists = false, streamedIn = false }
                end
            else
                out.entitySync = { exists = false, streamedIn = false }
            end
        end
        return out
    ]]):format(json.encode(keys or {}), netId and tostring(netId) or 'nil', includeGlobal and 'true' or 'false')

    local reqId = startPending(res, target, 10000, function(ok, clientRes)
        local syncDeltaMeters = nil
        if ok and type(clientRes) == 'table' and serverReport.entitySync and serverReport.entitySync.coords and clientRes.entitySync and clientRes.entitySync.coords then
            local sc, cc = serverReport.entitySync.coords, clientRes.entitySync.coords
            syncDeltaMeters = math.sqrt((sc.x - cc.x) ^ 2 + (sc.y - cc.y) ^ 2 + (sc.z - cc.z) ^ 2)
            syncDeltaMeters = math.floor(syncDeltaMeters * 1000 + 0.5) / 1000
        end
        sendJson(res, 200, {
            success = true,
            targetPlayer = tonumber(target),
            syncDeltaMeters = syncDeltaMeters,
            server = serverReport,
            client = ok and clientRes or { error = clientRes },
        })
    end)
    TriggerClientEvent('ai_dev_bridge:client:eval', target, reqId, clientCode)
end

SetHttpHandler(function(req, res)
    local route = routes[req.method .. ' ' .. (req.path:gsub('%?.*$', ''))]
    if not route then return sendJson(res, 404, { error = 'Unknown endpoint ' .. req.method .. ' ' .. req.path }) end
    if not authorized(req, res) then return end
    if req.method == 'GET' then return route(req, res) end
    req.setDataHandler(function(body)
        route(req, res, json.decode(body or '') or {})
    end)
end)

RegisterNetEvent('ai_dev_bridge:server:clientResult', function(reqId, ok, result, ms)
    local p = pending[reqId]
    if not p or tostring(source) ~= tostring(p.target) then return end -- only the targeted client may answer
    deliverClientEval(reqId, ok, result, ms)
end)

RegisterNetEvent('ai_dev_bridge:server:clientLatentResult', function(reqId, payload)
    local p = pending[reqId]
    if not p or tostring(source) ~= tostring(p.target) then return end
    local decodedOk, decoded = pcall(json.decode, payload or '')
    if not decodedOk or type(decoded) ~= 'table' then
        deliverClientEval(reqId, false, 'Invalid latent JSON payload from client', 0)
        return
    end
    deliverClientEval(reqId, decoded.ok, decoded.result, decoded.ms)
end)

print('^2[ai_dev_bridge]^7 v1.3.0 ready at /ai_dev_bridge/* (localhost only, needs convar ai_bridge_token)')

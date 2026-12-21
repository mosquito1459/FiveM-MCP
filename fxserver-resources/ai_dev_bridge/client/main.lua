-- ai_dev_bridge client: runs Lua sent by the server bridge, guards net-event payload sizes,
-- and tracks spawned test entities for one-call cleanup.
local INLINE_MAX_BYTES = 16384    -- <= 16 KB: fast regular net event
local LATENT_MAX_BYTES = 524288   -- <= 512 KB: latent event @ 256 KB/s (prevents client overflow kick)
local LATENT_BPS = 262144

local trackedEntities = {} -- list of { entity = handle, netId = netId|nil, tag = string }

function AiBridgeTrackEntity(ent, tag)
    if not ent or ent == 0 or not DoesEntityExist(ent) then return nil end
    SetEntityAsMissionEntity(ent, true, true)
    local netId = NetworkGetEntityIsNetworked(ent) and NetworkGetNetworkIdFromEntity(ent) or nil
    trackedEntities[#trackedEntities + 1] = { entity = ent, netId = netId, tag = tag or 'mcp' }
    return netId
end

function AiBridgeGetTrackedEntities()
    local alive = {}
    for _, item in ipairs(trackedEntities) do
        if DoesEntityExist(item.entity) then
            alive[#alive + 1] = item
        end
    end
    trackedEntities = alive
    return alive
end

-- Cleans up MCP-spawned entities, clears 3D inspect labels, closes Pause Menu if open, and releases NUI focus.
function AiBridgeCleanup(opts)
    opts = opts or {}
    local me = PlayerPedId()
    local deletedClient = 0
    local remainingNetIds = {}

    for _, item in ipairs(trackedEntities) do
        local ent = item.entity
        if DoesEntityExist(ent) then
            if IsEntityAVehicle(ent) and GetVehiclePedIsIn(me, false) == ent then
                ClearPedTasksImmediately(me)
                Wait(0)
            end
            NetworkRequestControlOfEntity(ent)
            SetEntityAsMissionEntity(ent, true, true)
            DeleteEntity(ent)
            if DoesEntityExist(ent) and item.netId then
                remainingNetIds[#remainingNetIds + 1] = item.netId
            else
                deletedClient = deletedClient + 1
            end
        elseif item.netId then
            remainingNetIds[#remainingNetIds + 1] = item.netId
        end
    end
    trackedEntities = {}

    if type(AiBridgeClearOverlay) == 'function' then
        AiBridgeClearOverlay()
    end

    local releasedKeys = AiBridgeKeyUp()
    local wasPauseActive = IsPauseMenuActive() == true or IsPauseMenuActive() == 1
    if wasPauseActive and opts.closePauseMenu ~= false then
        SetFrontendActive(false)
    end

    local wasNuiFocused = IsNuiFocused() == true or IsNuiFocused() == 1
    local nuiCleared = false
    if opts.resetNuiFocus ~= false then
        SetNuiFocus(false, false)
        if type(SetNuiFocusKeepInput) == 'function' then
            SetNuiFocusKeepInput(false)
        end
        nuiCleared = true
    end

    local traceStopped = false
    if opts.stopTraces ~= false and type(AiBridgeTraceStop) == 'function' then
        AiBridgeTraceStop()
        traceStopped = true
    end

    return {
        deletedClientEntities = deletedClient,
        remainingNetIds = remainingNetIds,
        wasPauseMenuActive = wasPauseActive,
        wasNuiFocused = wasNuiFocused,
        nuiFocusReset = nuiCleared,
        overlayCleared = true,
        releasedKeys = releasedKeys,
        clientTraceStopped = traceStopped,
    }
end

function AiBridgeClientMetrics()
    local frameTime = GetFrameTime()
    local fps = frameTime > 0 and (1.0 / frameTime) or 0.0
    return {
        fps = math.floor(fps * 10 + 0.5) / 10,
        frameTimeMs = math.floor(frameTime * 100000 + 0.5) / 100,
        pauseMenuActive = IsPauseMenuActive() == true or IsPauseMenuActive() == 1,
        nuiFocused = IsNuiFocused() == true or IsNuiFocused() == 1,
        nuiKeepInput = type(IsNuiFocusKeepingInput) == 'function' and (IsNuiFocusKeepingInput() == true or IsNuiFocusKeepingInput() == 1) or false,
        pools = {
            vehicles = #GetGamePool('CVehicle'),
            peds = #GetGamePool('CPed'),
            objects = #GetGamePool('CObject'),
            pickups = #GetGamePool('CPickup'),
        },
        trackedEntities = #AiBridgeGetTrackedEntities(),
        bridgeLuaMemoryKb = math.floor(collectgarbage('count') * 10 + 0.5) / 10,
    }
end

RegisterNetEvent('ai_dev_bridge:client:eval', function(reqId, code)
    local ok, result, ms = AiBridgeEval(code, '=ai_eval_client', GetGameTimer)
    local encodedOk, payload = pcall(json.encode, { ok = ok, result = result, ms = ms })
    if not encodedOk or not payload then
        TriggerServerEvent('ai_dev_bridge:server:clientResult', reqId, false, 'Failed to JSON-encode client result', ms)
        return
    end
    local bytes = #payload
    if bytes <= INLINE_MAX_BYTES then
        TriggerServerEvent('ai_dev_bridge:server:clientResult', reqId, ok, result, ms)
    elseif bytes <= LATENT_MAX_BYTES then
        TriggerLatentServerEvent('ai_dev_bridge:server:clientLatentResult', LATENT_BPS, reqId, payload)
    else
        TriggerServerEvent(
            'ai_dev_bridge:server:clientResult',
            reqId,
            false,
            ('Client eval payload too large (%d bytes > %d max). Filter or summarize data on the client before returning.'):format(bytes, LATENT_MAX_BYTES),
            ms
        )
    end
end)

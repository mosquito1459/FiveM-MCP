-- Turns eval results into something json/msgpack can carry (vectors, nested tables, functions)
-- while guarding against circular references (e.g. ESX xPlayer / _G) and huge table blowups.
local MAX_DEPTH = 8
local MAX_KEYS = 2500

function AiBridgePlain(v, depth, ancestors, budget)
    depth = depth or 0
    local t = type(v)
    if t == 'vector2' then return { x = v.x, y = v.y } end
    if t == 'vector3' then return { x = v.x, y = v.y, z = v.z } end
    if t == 'vector4' then return { x = v.x, y = v.y, z = v.z, w = v.w } end
    if t == 'table' then
        ancestors = ancestors or {}
        budget = budget or { count = 0 }
        if ancestors[v] then return '<circular>' end
        if depth > MAX_DEPTH then return '<max depth>' end
        if budget.count >= MAX_KEYS then return '<truncated: max keys>' end
        ancestors[v] = true
        local out = {}
        for k, val in pairs(v) do
            budget.count = budget.count + 1
            if budget.count > MAX_KEYS then
                out['__truncated'] = '<max keys reached>'
                break
            end
            local key = (type(k) == 'string' or type(k) == 'number') and k or tostring(k)
            out[key] = AiBridgePlain(val, depth + 1, ancestors, budget)
        end
        ancestors[v] = nil
        return out
    end
    if t == 'function' or t == 'userdata' or t == 'thread' then return tostring(v) end
    return v
end

-- Reads all keys (via GetStateBagKeys when available) plus any explicit keys from a FiveM StateBag.
function AiBridgeReadStateBag(bagName, extraKeys)
    local keys, seen = {}, {}
    if type(GetStateBagKeys) == 'function' then
        local ok, list = pcall(GetStateBagKeys, bagName)
        if ok and type(list) == 'table' then
            for _, k in ipairs(list) do
                if type(k) == 'string' and not seen[k] then
                    seen[k] = true
                    keys[#keys + 1] = k
                end
            end
        end
    end
    if type(extraKeys) == 'table' then
        for _, k in ipairs(extraKeys) do
            if type(k) == 'string' and not seen[k] then
                seen[k] = true
                keys[#keys + 1] = k
            end
        end
    end
    local out, count = {}, 0
    for _, k in ipairs(keys) do
        local ok, val = pcall(GetStateBagValue, bagName, k)
        if ok and val ~= nil then
            out[k] = AiBridgePlain(val)
            count = count + 1
        end
    end
    return out, count
end

-- Compiles and runs code; returns ok, result (multiple returns become an array), elapsed ms.
function AiBridgeEval(code, chunkName, clock)
    local fn, compileErr = load(code, chunkName, 't', _G)
    if not fn then return false, 'Compile error: ' .. tostring(compileErr), 0 end
    local start = clock()
    local r = table.pack(pcall(fn))
    local elapsed = clock() - start
    if not r[1] then return false, tostring(r[2]), elapsed end
    if r.n <= 2 then return true, AiBridgePlain(r[2]), elapsed end
    return true, AiBridgePlain({ table.unpack(r, 2, r.n) }), elapsed
end

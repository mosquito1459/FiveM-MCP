-- /bennys : go to the garage, and again to go back. Waits for the interior before letting go, so nobody falls through.
local INSIDE <const> = vector4(-2582.0, -2590.0, 61.0, 90.0)
local back

local function go(to)
    local ped = PlayerPedId()
    DoScreenFadeOut(300) Wait(350)
    FreezeEntityPosition(ped, true)
    SetEntityCoordsNoOffset(ped, to.x, to.y, to.z, false, false, false)
    SetEntityHeading(ped, to.w)
    local untilTime = GetGameTimer() + 10000
    while GetGameTimer() < untilTime do
        local interior = GetInteriorAtCoords(to.x, to.y, to.z)
        if (interior == 0 or IsInteriorReady(interior)) and HasCollisionLoadedAroundEntity(ped) then break end
        Wait(50)
    end
    Wait(500)
    FreezeEntityPosition(ped, false)
    DoScreenFadeIn(300)
end

RegisterCommand('bennys', function()
    local ped = PlayerPedId()
    if IsPedInAnyVehicle(ped, false) then return end
    if back then
        local to = back
        back = nil
        go(to)
    else
        local c = GetEntityCoords(ped)
        back = vector4(c.x, c.y, c.z, GetEntityHeading(ped))
        go(INSIDE)
    end
end, false)

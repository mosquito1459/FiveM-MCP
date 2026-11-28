import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BridgeClient } from "../bridgeClient.js";
import { json, fail } from "./result.js";

const target = z.number().int().optional().describe("Server ID of the player. Omit to use the first connected player.");

const FORBIDDEN_SQL =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|RENAME|GRANT|REVOKE|CALL|EXEC|EXECUTE|LOAD_FILE|OUTFILE|DUMPFILE|SLEEP|BENCHMARK|LOCK\s+TABLES|UNLOCK\s+TABLES|SET\s+GLOBAL|SET\s+SESSION)\b/i;

export function validateReadOnlySql(rawSql: string, maxRows: number): { ok: true; sql: string } | { ok: false; reason: string } {
  // Strip block and line comments, then mask single/double quoted string literals for structural inspection
  const noComments = rawSql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .replace(/#[^\r\n]*/g, " ")
    .trim();

  if (!noComments) return { ok: false, reason: "Empty SQL query." };

  const withoutTrailingSemi = noComments.replace(/;\s*$/, "").trim();
  const maskedStrings = withoutTrailingSemi
    .replace(/'(?:''|\\'|[^'])*'/g, "''")
    .replace(/"(?:""|\\"|[^"])*"/g, '""');

  if (maskedStrings.includes(";")) {
    return { ok: false, reason: "Multiple SQL statements (';') are not allowed." };
  }
  if (!/^(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN)\b/i.test(maskedStrings)) {
    return { ok: false, reason: "Only read-only queries starting with SELECT, SHOW, DESCRIBE, or EXPLAIN are allowed." };
  }
  const bad = maskedStrings.match(FORBIDDEN_SQL);
  if (bad) {
    return { ok: false, reason: `Forbidden SQL keyword '${bad[0]}' in read-only query.` };
  }

  let finalSql = rawSql.trim().replace(/;\s*$/, "");
  if (/^SELECT\b/i.test(maskedStrings) && !/\bLIMIT\s+\d+/i.test(maskedStrings)) {
    finalSql = `${finalSql} LIMIT ${maxRows}`;
  }
  return { ok: true, sql: finalSql };
}

export function registerFrameworkTools(server: McpServer, bridge: BridgeClient) {
  server.tool(
    "get_player_framework_state",
    "Auto-detects ESX (`es_extended`), QBCore (`qb-core`), Qbox (`qbx_core`), and `ox_inventory` on FXServer and returns the player's job/grade, accounts (cash/bank/black_money), inventory items, health/armour, routing bucket, and StateBag in one call.",
    { targetPlayerId: target },
    async ({ targetPlayerId }) => {
      try {
        const lua = `
          local reqTarget = ${targetPlayerId !== undefined ? String(targetPlayerId) : "nil"}
          local src = reqTarget and tostring(reqTarget) or GetPlayers()[1]
          if not src or not GetPlayerName(src) then
            return { error = "No such player online" }
          end
          local numSrc = tonumber(src)
          local ped = GetPlayerPed(src)
          local coords = ped ~= 0 and GetEntityCoords(ped) or vector3(0, 0, 0)
          local out = {
            serverId = numSrc,
            name = GetPlayerName(src),
            ping = GetPlayerPing(src),
            routingBucket = GetPlayerRoutingBucket(src),
            coords = { x = coords.x, y = coords.y, z = coords.z, heading = ped ~= 0 and GetEntityHeading(ped) or 0.0 },
            health = ped ~= 0 and GetEntityHealth(ped) or nil,
            armour = ped ~= 0 and GetPedArmour(ped) or nil,
            framework = "standalone",
          }

          if type(AiBridgeReadStateBag) == "function" then
            local bag, count = AiBridgeReadStateBag("player:" .. src)
            if count > 0 then out.stateBag = bag end
          end

          -- 1) ESX (es_extended)
          if GetResourceState("es_extended") == "started" then
            local ok, ESX = pcall(function() return exports["es_extended"]:getSharedObject() end)
            if ok and ESX and ESX.GetPlayerFromId then
              local xPlayer = ESX.GetPlayerFromId(numSrc)
              if xPlayer then
                out.framework = "esx"
                out.identifier = xPlayer.identifier or (xPlayer.getIdentifier and xPlayer.getIdentifier())
                out.characterName = xPlayer.getName and xPlayer.getName() or nil
                out.group = xPlayer.getGroup and xPlayer.getGroup() or xPlayer.group
                local job = xPlayer.getJob and xPlayer.getJob() or xPlayer.job
                if job then
                  out.job = {
                    name = job.name, label = job.label,
                    grade = job.grade, gradeName = job.grade_name, gradeLabel = job.grade_label,
                    onDuty = job.onDuty,
                  }
                end
                if xPlayer.getAccounts then
                  local accs = {}
                  for _, a in ipairs(xPlayer.getAccounts()) do
                    accs[a.name] = a.money
                  end
                  out.accounts = accs
                end
                if xPlayer.getInventory then
                  local inv = {}
                  for _, it in ipairs(xPlayer.getInventory()) do
                    local cnt = it.count or it.amount or 0
                    if cnt > 0 and #inv < 60 then
                      inv[#inv + 1] = { name = it.name, label = it.label, count = cnt, slot = it.slot, metadata = it.metadata or it.info }
                    end
                  end
                  out.inventory = inv
                end
              end
            end
          end

          -- 2) QBCore / Qbox
          if out.framework == "standalone" and GetResourceState("qb-core") == "started" then
            local ok, QBCore = pcall(function() return exports["qb-core"]:GetCoreObject() end)
            if ok and QBCore and QBCore.Functions and QBCore.Functions.GetPlayer then
              local Player = QBCore.Functions.GetPlayer(numSrc)
              if Player and Player.PlayerData then
                local pd = Player.PlayerData
                out.framework = GetResourceState("qbx_core") == "started" and "qbox" or "qbcore"
                out.citizenid = pd.citizenid
                out.characterName = pd.charinfo and ((pd.charinfo.firstname or "") .. " " .. (pd.charinfo.lastname or "")) or nil
                out.job = pd.job and {
                  name = pd.job.name, label = pd.job.label,
                  grade = pd.job.grade and pd.job.grade.level, gradeName = pd.job.grade and pd.job.grade.name,
                  onDuty = pd.job.onduty,
                } or nil
                out.gang = pd.gang and { name = pd.gang.name, label = pd.gang.label, grade = pd.gang.grade and pd.gang.grade.level } or nil
                out.accounts = pd.money
                out.metadata = pd.metadata and {
                  hunger = pd.metadata.hunger, thirst = pd.metadata.thirst, stress = pd.metadata.stress,
                  isdead = pd.metadata.isdead, inlaststand = pd.metadata.inlaststand,
                } or nil
                if type(pd.items) == "table" then
                  local inv = {}
                  for slot, it in pairs(pd.items) do
                    local cnt = it and (it.amount or it.count) or 0
                    if cnt > 0 and #inv < 60 then
                      inv[#inv + 1] = { name = it.name, label = it.label, count = cnt, slot = it.slot or slot, info = it.info or it.metadata }
                    end
                  end
                  out.inventory = inv
                end
              end
            end
          end

          -- 3) StateBag-driven custom frameworks (e.g. bz-framework: player:name, player:job, player:identity, player:groups)
          if out.framework == "standalone" and out.stateBag then
            local sb = out.stateBag
            if sb["player:identity"] or sb["player:job"] or GetResourceState("bz-framework") == "started" then
              out.framework = GetResourceState("bz-framework") == "started" and "bz-framework" or "statebag-custom"
              out.characterName = sb["player:name"] or out.characterName
              out.identity = sb["player:identity"]
              out.job = sb["player:job"]
              out.groups = sb["player:groups"]
            end
          end

          -- 4) ox_inventory override / enrichment if started
          if GetResourceState("ox_inventory") == "started" then
            local ok, items = pcall(function() return exports.ox_inventory:GetInventoryItems(numSrc) end)
            if ok and type(items) == "table" then
              local inv = {}
              for slot, it in pairs(items) do
                if type(it) == "table" and (it.count or 0) > 0 and #inv < 60 then
                  inv[#inv + 1] = { name = it.name, label = it.label, count = it.count, slot = it.slot or slot, metadata = it.metadata }
                end
              end
              out.oxInventory = inv
            end
          end

          return out
        `;
        const r = await bridge.evalServerLua(lua);
        if (!r.success) return fail(r.error ?? "get_player_framework_state failed");
        const res = r.result as any;
        if (res?.error) return fail(res.error);
        return json(res);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );

  server.tool(
    "query_database_readonly",
    "Executes a strictly read-only SQL query (`SELECT`, `SHOW TABLES`, `DESCRIBE <table>`, `EXPLAIN`) through `oxmysql` or `mysql-async` on FXServer. Blocks all mutating or multi-statement queries so you can safely inspect schemas and verify database rows.",
    {
      query: z.string().describe("Read-only SQL query (SELECT, SHOW, DESCRIBE, EXPLAIN)."),
      params: z.array(z.any()).default([]).describe("Optional positional '?' parameters."),
      maxRows: z.number().int().min(1).max(250).default(50).describe("Auto-appended LIMIT for SELECT queries without a LIMIT."),
    },
    async ({ query, params, maxRows }) => {
      const checked = validateReadOnlySql(query, maxRows);
      if (!checked.ok) return fail(`Rejected SQL: ${checked.reason}`);

      try {
        const lua = `
          local sql = ${JSON.stringify(checked.sql)}
          local params = json.decode(${JSON.stringify(JSON.stringify(params))})

          if GetResourceState("oxmysql") == "started" then
            local rows = exports.oxmysql:query_async(sql, params)
            return { driver = "oxmysql", sql = sql, count = type(rows) == "table" and #rows or 0, rows = rows }
          elseif GetResourceState("mysql-async") == "started" then
            local done, rows, err = false, nil, nil
            exports["mysql-async"]:mysql_fetch_all(sql, params, function(res)
              rows = res
              done = true
            end)
            local deadline = os.clock() + 10.0
            while not done and os.clock() < deadline do Wait(25) end
            if not done then error("mysql-async query timed out after 10s") end
            return { driver = "mysql-async", sql = sql, count = type(rows) == "table" and #rows or 0, rows = rows }
          else
            error("Neither 'oxmysql' nor 'mysql-async' resource is started on FXServer.")
          end
        `;
        const r = await bridge.evalServerLua(lua);
        if (!r.success) return fail(`Database query failed: ${r.error}`);
        return json(r.result);
      } catch (err: any) {
        return fail(err.message);
      }
    }
  );
}

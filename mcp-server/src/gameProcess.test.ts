// Run: npx tsx src/gameProcess.test.ts
import assert from "node:assert/strict";
import { parseTasklist, phaseOf } from "./gameProcess.js";

const csv = '"FiveM.exe","72792","Console","17","1 K"\r\n"FiveM_DumpServer","94112","Console","17","1 K"\r\n"FiveM_b3258_GTAProcess.exe","9956","Console","17","1 K"\r\n';
assert.deepEqual(parseTasklist(csv), [{ name: "FiveM.exe", pid: 72792 }, { name: "FiveM_b3258_GTAProcess.exe", pid: 9956 }]);
assert.deepEqual(parseTasklist("INFO: No tasks are running which match the specified criteria.\r\n"), []);
// only the crash reporter left = the game is gone
assert.deepEqual(parseTasklist('"FiveM_DumpServer","1","Console","17","1 K"'), []);

const game = ["FiveM.exe", "FiveM_b3258_GTAProcess.exe"];
assert.equal(phaseOf({ processes: [], players: 1, spawned: null }), "closed"); // someone else online is not us
assert.equal(phaseOf({ processes: ["FiveM.exe"], players: 0, spawned: null }), "launching");
assert.equal(phaseOf({ processes: game, players: 0, spawned: null }), "connecting");
assert.equal(phaseOf({ processes: game, players: 1, spawned: false }), "loading");
assert.equal(phaseOf({ processes: game, players: 1, spawned: null }), "online");
assert.equal(phaseOf({ processes: game, players: 1, spawned: true }), "in_game");
console.log("ok");

// 1.1.15：組隊練功中開始藏寶圖＝組隊暫停不拆隊、打完照遊戲現在的隊長接回；遊戲隊長在隊上另一隻就叫它轉回（node tools/test-team-treasure-hold.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..", "content");
const ver = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
const main = fs.readFileSync(path.join(root, ver, "main.js"), "utf8");
const cut = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a + 1); assert.ok(a > 0 && b > a, "main.js 找不到 " + from); return main.slice(a, b); };
const hold = cut("// 組隊練功中按「開始自動藏寶圖」", "// 組隊全滅（使用者 2026-12-08）");
const roles = cut("/** 把第 group 組現在的隊長／隊員身分送給每隻桌寵", "// 轉移隊長（使用者 2026-11-30");
const hook = fs.readFileSync(path.join(root, ver, "game-hook.js"), "utf8");
assert.ok(hook.includes("samePartyWait([me, team.leader])") && hook.includes("treasureSkip: undefined"), "game-hook 沒有同隊不重組／套用不被藏寶圖擋");
assert.ok(main.includes('if(tg){const held=!!teamSlot(tg).current.hold;teamHold(tg,"開始自動藏寶圖")'), "treasureBegin 沒有改成暫停組隊");

function setup() {
  let now = 1e6;
  const pets = new Map();
  const fake = (id, name) => ({ accountId: id, logs: [], says: [], team: "x", leave: null, stopped: 0, xfer: [],
    info: { accountId: id, name, status: "ingame", huntMaps: [{ id: "M1" }], party: { leader: "甲", members: ["甲", "乙", "丙"] }, treasure: { job: null, inside: false, run: null } },
    teamInfo() { return this.info; }, log(t) { this.logs.push(t); }, say(t) { this.says.push(t); },
    setTeam(t, leave) { this.team = t; this.leave = leave; }, treasureCall(a) { if (a === "stop") { this.stopped++; this.info.treasure.job = null; } return {}; },
    partyTransfer(n) { this.xfer.push(n); return {}; } });
  pets.set("A", fake("A", "甲")); pets.set("B", fake("B", "乙")); pets.set("C", fake("C", "丙"));
  const groups = [null, { current: { leaderId: "A", memberIds: ["B", "C"], mapId: "M1", mapName: "一", room: { kind: "private", rev: 0 } } }, { current: null }];
  const ctx = { pets, Date: { now: () => now }, Promise, Set, Map, Array, Object, JSON, console,
    teamSlot: (g) => groups[g], teamIds: (t) => t ? [t.leaderId, ...(t.memberIds || [])] : [], sendTeamStatus() {}, saveTeam() {}, treasureChain: null, treasureAfter: null };
  vm.runInNewContext(hold + roles + "\nthis.hold=teamHold;this.tick=teamHoldTick;this.sync=teamLeaderSyncTick;this.cancel=teamTreasureCancel;this.of=teamGroupOf;", ctx);
  return { ctx, pets, groups, step: (ms) => { now += ms; } };
}

(async () => {
  let t = setup();
  assert.equal(t.ctx.of("B"), 1);
  t.ctx.hold(1, "開始自動藏寶圖");
  for (const k of ["A", "B", "C"]) { assert.equal(t.pets.get(k).team, null); assert.equal(t.pets.get(k).leave, false, "暫停不能離開遊戲隊伍"); }
  t.pets.get("A").info.treasure.job = { phase: "清怪" };
  t.step(60000); t.ctx.tick(); assert.ok(t.groups[1].current.hold, "打藏寶圖中不接回");
  t.pets.get("A").info.treasure.job = null; t.ctx.tick();
  t.step(10000); t.ctx.tick(); assert.ok(t.groups[1].current.hold, "結束 15 秒內先不接回");
  t.step(6000); t.ctx.tick();
  assert.ok(!t.groups[1].current.hold, "打完要接回");
  assert.equal(t.pets.get("A").team.role, "leader"); assert.equal(t.pets.get("B").team.leader, "甲");
  assert.ok(t.pets.get("A").team.treasureSkip, "接回帶 treasureSkip（不再被藏寶圖擋）");
  console.log("PASS 組隊中開藏寶圖：暫停不離隊、打完 15 秒接回");

  // 依序使用把遊戲隊長轉給乙 → 接回時照現在的隊長
  t = setup(); t.ctx.hold(1, "開始自動藏寶圖");
  for (const k of ["A", "B", "C"]) t.pets.get(k).info.party = { leader: "乙", members: ["甲", "乙", "丙"] };
  t.step(16000); t.ctx.tick();
  const c = t.groups[1].current;
  assert.equal(c.leaderId, "B"); assert.deepEqual([...c.memberIds].sort(), ["A", "C"]);
  assert.equal(t.pets.get("B").team.role, "leader"); assert.equal(t.pets.get("A").team.leader, "乙");
  console.log("PASS 接回時照遊戲裡現在的隊長，不重組");

  // 組隊中（沒暫停）遊戲隊長在隊上另一隻 → 叫那隻轉回組隊隊長
  t = setup();
  for (const k of ["A", "B", "C"]) t.pets.get(k).info.party = { leader: "丙", members: ["甲", "乙", "丙"] };
  t.ctx.sync(); assert.deepEqual(t.pets.get("C").xfer, ["甲"]);
  t.ctx.sync(); assert.equal(t.pets.get("C").xfer.length, 1, "15 秒內不重複");
  for (const k of ["A", "B", "C"]) t.pets.get(k).info.party.leader = "路人"; t.step(20000); t.ctx.sync(); assert.equal(t.pets.get("C").xfer.length, 1, "隊長不是自己的桌寵不轉");
  console.log("PASS 同一隊只是隊長不對：轉隊長而不是離隊");

  // 套用：停掉藏寶圖、依序使用
  t = setup(); t.pets.get("B").info.treasure.job = { phase: "x" };
  t.ctx.treasureChain = { order: ["B", "A"] };
  await t.ctx.cancel(["A", "B", "C"]);
  assert.equal(t.pets.get("B").stopped, 1); assert.equal(t.pets.get("A").stopped, 0);
  console.log("PASS 套用：停掉這一組的藏寶圖");
  console.log("ALL PASS test-team-treasure-hold");
})().catch((e) => { console.error(e); process.exit(1); });

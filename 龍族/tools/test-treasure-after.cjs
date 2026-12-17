// 1.1.14／1.1.16：藏寶圖用光後接回組隊／單人練功、掛生活技能並關閉（node tools/test-treasure-after.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..", "content");
const ver = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
const main = fs.readFileSync(path.join(root, ver, "main.js"), "utf8");
const a = main.indexOf("// 藏寶圖用光後（使用者 2026-12-17）"), b = main.indexOf("// 藏寶圖頁「拉進隊伍」", a);
assert.ok(a > 0 && b > a, "main.js 找不到藏寶圖用光後段落");

function setup() {
  let now = 1e6;
  const pets = new Map(), started = [];
  const fakePet = (id, name, extra = {}) => ({ accountId: id, logs: [], says: [], solo: null, closed: 0,
    info: { accountId: id, name, status: "ingame", huntMaps: [{ id: "M1", name: "地圖一", monsters: [{ no: 7, name: "怪" }] }], huntMap: "M1", lastHuntMap: null, huntMob: 7, bossFirst: true, spot: true, huntRoom: { kind: "public" },
      treasure: { party: { leader: "甲", members: ["甲", "乙", "丙"] }, job: null, last: null, inside: false }, ...extra },
    teamInfo() { return this.info; }, log(t) { this.logs.push(t); }, say(t) { this.says.push(t); },
    goSolo(o) { this.solo = o; }, async closeAfterOfflineLife() { this.closed++; return { ok: true }; } });
  pets.set("A", fakePet("A", "甲")); pets.set("B", fakePet("B", "乙")); pets.set("C", fakePet("C", "丙"));
  const teamGroups = [null, { current: null, pending: null }, { current: null, pending: null }];
  const ctx = { pets, Date: { now: () => now }, console, Promise, Set, Map, Array, Number, Object, JSON,
    teamSlot: (g) => teamGroups[g], teamConflict: () => null, teamIds: (t) => t ? [t.leaderId, ...(t.memberIds || [])] : [], lastTeams: [null, null, null],
    startTeamReq: (g, req) => { started.push([g, req]); return {}; }, sendTeamStatus() {}, treasureChain: null };
  vm.runInNewContext(main.slice(a, b) + "\nthis.set=treasureAfterSet;this.tick=treasureAfterTick;this.get=()=>treasureAfter;this.clear=()=>{treasureAfter=null;};", ctx);
  return { ctx, pets, started, step: (ms) => { now += ms; }, now: () => now };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  // 單隻用光 → 全部（用圖的人＋同隊）接回單人練功
  let t = setup();
  t.ctx.set("solo", t.pets.get("A"), false, null);
  assert.equal(t.ctx.get().ids.join(), "A,B,C");
  t.pets.get("A").info.treasure.job = { phase: "清怪" }; t.step(5000); t.ctx.tick();
  assert.ok(t.ctx.get() && !t.ctx.get().doneAt, "還在打不能動作");
  t.pets.get("A").info.treasure.job = null; t.pets.get("A").info.treasure.last = { ok: true, at: t.now() }; t.ctx.tick();
  assert.ok(t.ctx.get().doneAt, "用光要記下時間");
  t.step(5000); t.ctx.tick(); assert.equal(t.pets.get("B").solo, null, "15 秒內先不動");
  t.step(11000); t.ctx.tick(); await flush();
  for (const k of ["A", "B", "C"]) { const s = t.pets.get(k).solo; assert.equal(s.mapId, "M1"); assert.equal(s.mob, 7); assert.equal(s.bossFirst, true); }
  assert.equal(t.ctx.get(), null);
  console.log("PASS 用光 → 全隊接回單人練功（等 15 秒）");

  // 停止（last.ok=false）不做
  t = setup(); t.ctx.set("life", t.pets.get("A"), false, null);
  t.step(3000); t.pets.get("A").info.treasure.last = { ok: false, at: t.now() }; t.ctx.tick();
  assert.equal(t.ctx.get(), null); t.step(30000); t.ctx.tick(); await flush();
  assert.equal(t.pets.get("A").closed, 0);
  console.log("PASS 按停止／失敗不執行");

  // 生活技能：等隊員出藏寶圖後全部回城掛生產並關閉
  t = setup(); t.ctx.set("life", t.pets.get("A"), false, null);
  t.step(3000); t.pets.get("A").info.treasure.last = { ok: true, at: t.now() }; t.pets.get("C").info.treasure.inside = true; t.ctx.tick();
  t.step(20000); t.ctx.tick(); await flush(); assert.equal(t.pets.get("A").closed, 0, "隊員還在藏寶圖裡要等");
  t.pets.get("C").info.treasure.inside = false; t.ctx.tick(); await flush();
  assert.deepEqual(["A", "B", "C"].map((k) => t.pets.get(k).closed), [1, 1, 1]);
  console.log("PASS 用光 → 全部回城掛生活技能並關閉");

  // 組隊：用上次解散前的設定開團；找不到設定就提示
  t = setup(); t.ctx.lastTeams[2] = { leaderId: "B", memberIds: ["A", "C"], mapId: "M1", mob: 0, bossFirst: false, spot: true, room: { kind: "private", tier: 1 } };
  t.ctx.set("team", t.pets.get("A"), false, null);
  t.step(3000); t.pets.get("A").info.treasure.last = { ok: true, at: t.now() }; t.ctx.tick(); t.step(16000); t.ctx.tick(); await flush();
  assert.equal(t.started.length, 1); assert.equal(t.started[0][0], 2); assert.equal(t.started[0][1].leaderId, "B");
  t = setup(); t.ctx.set("team", t.pets.get("A"), false, null);
  t.step(3000); t.pets.get("A").info.treasure.last = { ok: true, at: t.now() }; t.ctx.tick(); t.step(16000); t.ctx.tick(); await flush();
  assert.equal(t.started.length, 0); assert.ok(t.pets.get("A").logs.some((l) => /找不到/.test(l)));
  console.log("PASS 用光 → 接回上次的組隊練功；沒有設定時提示");
  // 1.1.16：沒有上次設定、但遊戲裡已經同一隊 → 照遊戲隊伍（隊長＝遊戲隊長）開團，不要求重新組隊
  t = setup();
  for (const k of ["A", "B", "C"]) t.pets.get(k).info.party = { leader: "丙", members: ["甲", "乙", "丙"] };
  t.pets.get("C").info.huntMap = ""; t.pets.get("C").info.lastHuntMap = { id: "M1", name: "地圖一" };
  t.ctx.set("team", t.pets.get("A"), false, null);
  t.step(3000); t.pets.get("A").info.treasure.last = { ok: true, at: t.now() }; t.ctx.tick(); t.step(16000); t.ctx.tick(); await flush();
  assert.equal(t.started.length, 1, "要照遊戲隊伍開團");
  assert.equal(t.started[0][1].leaderId, "C"); assert.equal(t.started[0][1].memberIds.join(), "A,B"); assert.equal(t.started[0][1].mapId, "M1");
  assert.ok(!t.pets.get("A").logs.some((l) => /找不到/.test(l)));
  console.log("PASS 沒有上次設定：照遊戲裡現在的隊伍接回組隊");

  // 依序使用：要等整個依序結束（doneAt 由 treasureChainNext 設）；被停掉就取消；中途改成不勾就不做
  t = setup(); t.ctx.treasureChain = { idx: 0 }; t.ctx.set("solo", t.pets.get("A"), true, ["A", "B"]);
  t.step(60000); t.ctx.tick(); assert.ok(t.ctx.get(), "依序中不動");
  t.ctx.treasureChain = null; t.ctx.tick(); assert.equal(t.ctx.get(), null, "依序被停掉要取消");
  t = setup(); t.ctx.set("solo", t.pets.get("A"), true, ["A", "B"]); t.ctx.get().doneAt = t.now(); t.ctx.get().mode = "";
  t.step(16000); t.ctx.tick(); await flush(); assert.equal(t.pets.get("A").solo, null); assert.equal(t.ctx.get(), null);
  console.log("PASS 依序使用：等全部用完、停掉取消、改成不勾不做");
  console.log("ALL PASS test-treasure-after");
})().catch((e) => { console.error(e); process.exit(1); });

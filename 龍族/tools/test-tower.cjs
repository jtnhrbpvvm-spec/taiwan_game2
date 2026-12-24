// 試煉之塔＋金庫限制（game-hook.js 的 TOWER-BEGIN～TOWER-END）離線測試：node tools/test-tower.cjs（安卓版：加參數 android/content）
// 用假的遊戲函式跑：單人進塔、組隊集合（隊長發起、自動確認、enter 補送）、立即開始、打到指定層數離開、結束接回練功、取消、金庫平日擋住。
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const base = process.argv[2] || "content";
const version = JSON.parse(fs.readFileSync(path.join(project, base, "manifest.json"))).version;
const src = fs.readFileSync(path.join(project, base, version, "game-hook.js"), "utf8");
const seg = src.slice(src.indexOf("  // TOWER-BEGIN"), src.indexOf("  // TOWER-END"));
assert.ok(seg.length > 1000, "找不到 TOWER 段落");
// autoTick 有接塔、onMessage 有接 towerMatch、金庫在 huntMaps 有標記
assert.ok(/if \(towerIn\(\) \|\| \(towerJob && !S\.dead\)\) \{\s*busy = true;\s*try \{ await towerTick\(\); \}/.test(src), "autoTick 沒接試煉之塔");
assert.ok(src.includes('case "towerMatch":\n        towerNote(msg);'), "onMessage 沒接 towerMatch");
assert.ok(src.includes("...(m.id === VAULT_MAP ? { vault: true, closed: vaultBlock(m.id) || \"\" } : {})"), "huntMaps 沒標金庫");
for (const guard of ["!wbIn() && !towerIn()) { deathTimes", "if (towerIn()) { bossNativeFilter(G(),[]); seekPending = false;", "!wbIn()&&!towerIn()&&!wbWant()", "|| wbIn() || towerIn()) return { skip: true }"])
  assert.ok(src.includes(guard), "缺少塔內保護：" + guard);

const same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m); // vm 裡的物件原型不同，比內容
const WED = Date.UTC(2026, 11, 9, 4), SAT = Date.UTC(2026, 11, 12, 4); // 台灣時間 12/9（三）、12/12（六）中午
function make(opts = {}) {
  const sent = [], joins = [], logs = [], backs = [];
  const st = { character: { id: 7, name: opts.name || "隊長", level: opts.level ?? 137 }, ops: { trialTowerOpen: 1 }, auto: { mode: "auto" },
    party: opts.party || null, room: { status: "in" }, roomMeta: { name: "毒洞窟", mapId: "SKY2" } };
  const ctx = {
    now: opts.now || WED, S: { status: "ingame", dead: false, selfId: 99, lastHuntMap: { id: "SKY2", name: "錫克之塔" } }, AUTO: { supply: {} }, PAUSED: false, LIFE_ONLY: false, treasureJob: null, breathRepeat: null, inBreath: () => false, TEAM: null,
    console, Promise, JSON, Math, Number, String, Array, Object, Error, Infinity, setTimeout, clearTimeout,
  };
  ctx.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [ctx.now])); } static now() { return ctx.now; } };
  const game = {
    state: () => st,
    net: { supports: () => true, serverNow: () => ctx.now,
      request: async (b) => { sent.push(b); if (b.op === "slimeQuota") return { towerDiffs: opts.diffs || [{ floor: 0, claims: 0 }, { floor: 0, claims: 0 }, { floor: 7, claims: 1 }] }; return { op: b.op }; },
      post: (b) => sent.push(b) },
    joinRoom: async (mapId, o) => { joins.push([mapId, o]); return opts.joinErr || undefined; },
  };
  ctx.window = { __rajaGame: game };
  Object.assign(ctx, {
    G: () => game, log: (t, l) => logs.push([t, l]), schedulePost: () => {}, errText: (e) => (e && (e.code || e.message)) || String(e),
    timed: (p) => Promise.resolve(p), roomMetaNow: () => (st.room.status === "in" ? st.roomMeta : null), wbIn: () => false, wbWant: () => false,
    myName: () => st.character.name, autoOn: () => sent.push({ op: "setAuto", locked: false }), huntTarget: () => ({ id: "SKY2", name: "錫克之塔" }),
    backToHunt: async (t, mode, what) => { backs.push([t && t.id, mode, what]); }, setInterval: () => 0,
  });
  vm.createContext(ctx);
  vm.runInContext(seg.replace(/Object\.defineProperty\(window, "__rajaPetTower",/, "ctx_api = (") + "\n;this.api={towerTick,towerNote,towerStatus,vaultBlock,vaultWrap,towerIn,get job(){return towerJob}};", ctx);
  return { ctx, st, game, sent, joins, logs, backs, api: ctx.api, tower: ctx.ctx_api.value };
}
const inTower = (t, name, extra = {}) => { t.st.roomMeta = { name, mapId: "DESERT2", id: 555, host: 99, members: [[99]], ...extra }; };

(async () => {
  // ── 金庫：平日擋、週五 22:30～週六放行、等級不足擋 ──
  {
    const t = make();
    assert.match(t.api.vaultBlock("RELIC_HOLLOW"), /週五 22:30～週六 24:00/);
    assert.equal(t.api.vaultBlock("SKY2"), "");
    t.api.vaultWrap();
    assert.match(await t.game.joinRoom("RELIC_HOLLOW", {}), /週五 22:30～週六 24:00/);
    assert.equal(t.joins.length, 0, "平日不能送進金庫");
    await t.game.joinRoom("SKY2", {});
    assert.equal(t.joins.length, 1);
    t.ctx.now = SAT;
    assert.equal(t.api.vaultBlock("RELIC_HOLLOW"), "");
    await t.game.joinRoom("RELIC_HOLLOW", {});
    assert.equal(t.joins.length, 2, "週六可以進金庫");
    t.ctx.now = Date.UTC(2026, 11, 13, 16, 30); // 台灣 12/14（一）00:30
    assert.match(t.api.vaultBlock("RELIC_HOLLOW"), /週五 22:30～週六 24:00/, "週一不開");
    // v1.3.5446：週五 22:30 開、週日 0:00 關（台灣時間）
    for (const [d, h, m, open] of [[11, 14, 29, false], [11, 14, 30, true], [12, 15, 59, true], [12, 16, 0, false], [13, 4, 0, false]]) {
      t.ctx.now = Date.UTC(2026, 11, d, h, m);
      assert.equal(!t.api.vaultBlock("RELIC_HOLLOW"), open, `12/${d} UTC ${h}:${m}`);
    }
    const low = make({ now: SAT, level: 100 });
    assert.match(low.api.vaultBlock("RELIC_HOLLOW"), /Lv110/);
    console.log("PASS 金庫：台灣時間週五 22:30～週六 24:00 才放行，其他時間與 Lv110 以下在 joinRoom 前擋下");
  }
  // ── 單人：檢查、進場、立即開始、結束離開、接回練功 ──
  {
    const t = make();
    assert.match((await t.tower.start({ role: "solo", diff: 2, floor: 11 })).error, /第 11 層還不能/);
    assert.ok((await t.tower.start({ id: "a", role: "solo", diff: 2, floor: 6, until: 0 })).ok);
    assert.match((await t.tower.start({ role: "solo", diff: 2, floor: 1 })).error, /已經在準備/);
    await t.api.towerTick();
    same(t.joins[0], ["DESERT2", { towerDiff: 2, slime: 122 }], "第 6 層用 121+1");
    inTower(t, "試煉之塔・第 6 層・進場準備", { towerBoard: { floor: 6, prepareUntil: t.ctx.now + 30000 } });
    await t.api.towerTick();
    assert.ok(t.sent.some((b) => b.op === "towerStartNow" && b.room === 555), "單人進場就立即開始");
    const n = t.sent.length; await t.api.towerTick();
    assert.equal(t.sent.filter((b) => b.op === "towerStartNow").length, 1, "同一層只按一次");
    t.st.auto.mode = "locked"; await t.api.towerTick(); t.ctx.now += 5000; await t.api.towerTick();
    assert.ok(t.sent.some((b) => b.op === "setAuto"), "塔裡自動戰鬥被關會打開");
    t.st.auto.mode = "auto";
    inTower(t, "試煉之塔・挑戰結束", { towerBoard: { floor: 9 }, raidExitAt: t.ctx.now + 10000 });
    await t.api.towerTick();
    assert.equal(t.joins.length, 1, "倒數中不自己離開");
    t.ctx.now += 26000; await t.api.towerTick();
    same(t.joins[1], ["DESERT2", { slime: 0 }], "倒數過了還在就離開");
    t.st.roomMeta = { name: "沙漠", mapId: "DESERT2", id: 1 };
    await t.api.towerTick();
    assert.equal(t.api.job, null);
    same(t.backs[0], ["SKY2", "auto", "試煉之塔結束"], "出塔接回原本練功圖");
    assert.equal(t.ctx.S.lastHuntMap.id, "SKY2", "最後練功圖不被沙漠蓋掉");
    assert.match(t.api.towerStatus().last.result, /挑戰結束（到第 9 層）/);
    console.log("PASS 單人：樓層碼、立即開始一次、塔裡維持自動戰鬥、結束倒數後離開、接回練功圖");
  }
  // ── 單人但在遊戲隊伍裡、等級不足、沒開放 ──
  {
    const t = make({ party: { leader: "隊長", members: [["隊長"], ["隊員"]] } });
    assert.match((await t.tower.start({ role: "solo", diff: 0, floor: 1 })).error, /先離開隊伍/);
    const low = make({ level: 80 });
    assert.match((await low.tower.start({ role: "solo", diff: 1, floor: 1 })).error, /未達 Lv90/);
    const off = make(); off.st.ops = {};
    assert.match((await off.tower.start({ role: "solo", diff: 0, floor: 1 })).error, /沒有開放/);
    console.log("PASS 檢查：隊伍中不單人進、等級不足、遊戲沒開放都擋下");
  }
  // ── 組隊：隊長發起、確認、enter 15 秒補送、人到齊立即開始、打到指定層離開 ──
  {
    const party = { leader: "隊長", members: [["隊長"], ["隊員一"], ["隊員二"]] };
    const L = make({ party }), M = make({ party, name: "隊員一" });
    assert.ok((await M.tower.start({ id: "p", role: "member", diff: 2, floor: 1, until: 5, size: 3, leader: "隊長" })).ok);
    assert.match((await M.tower.start({ role: "leader", diff: 2, floor: 1 })).error, /已經在準備/);
    const M2 = make({ party, name: "隊員一" });
    assert.match((await M2.tower.start({ role: "leader", diff: 2, floor: 1 })).error, /不是遊戲隊伍的隊長/);
    assert.ok((await L.tower.start({ id: "p", role: "leader", diff: 2, floor: 1, until: 5, size: 3 })).ok);
    await L.api.towerTick();
    same(L.sent.find((b) => b.op === "towerMatch"), { op: "towerMatch", act: "party", floor: 1, assist: false, id: "", diff: 2 });
    await M.api.towerTick();
    assert.ok(!M.sent.some((b) => b.op === "towerMatch"), "隊員不發起");
    const ready = { op: "towerMatch", phase: "ready", id: "m1", floor: 1, diff: 2, names: ["隊長", "隊員一", "隊員二"], ready: [], confirmed: false };
    for (const t of [L, M]) { t.api.towerNote(ready); await t.api.towerTick(); await t.api.towerTick(); }
    for (const t of [L, M]) assert.equal(t.sent.filter((b) => b.op === "towerMatch" && b.act === "ready" && b.id === "m1").length, 1, "每人確認一次");
    M.api.towerNote({ ...ready, phase: "enter" });
    await M.api.towerTick();
    assert.equal(M.joins.length, 0, "enter 先讓遊戲自己進場");
    M.ctx.now += 16000; await M.api.towerTick();
    same(M.joins[0], ["DESERT2", { slime: 131, towerMatchId: "m1", towerDiff: 2 }], "15 秒沒進就自己送");
    inTower(L, "試煉之塔・第 1 層・進場準備", { members: [[99], [2]], towerBoard: { floor: 1, prepareUntil: 1 } });
    await L.api.towerTick();
    assert.ok(!L.sent.some((b) => b.op === "towerStartNow"), "人還沒到齊、還沒 12 秒不開始");
    L.st.roomMeta.members.push([3]); await L.api.towerTick();
    assert.ok(L.sent.some((b) => b.op === "towerStartNow"), "人到齊立即開始");
    inTower(M, "試煉之塔・第 1 層", { host: 1, towerBoard: { floor: 1, prepareUntil: 1 } });
    await M.api.towerTick();
    assert.ok(!M.sent.some((b) => b.op === "towerStartNow"), "隊員不按立即開始");
    inTower(M, "試煉之塔・第 5 層", { host: 1, towerBoard: { floor: 5 } }); await M.api.towerTick();
    assert.equal(M.joins.length, 1, "第 5 層還在打");
    inTower(M, "試煉之塔・第 6 層", { host: 1, towerBoard: { floor: 6 } }); await M.api.towerTick();
    same(M.joins[1], ["DESERT2", { slime: 0 }], "打完第 5 層就出來");
    console.log("PASS 組隊：隊長發起、全員自動確認一次、enter 補送、人到齊立即開始、打到指定層數離開");
  }
  // ── 集合取消、停止、逾時 ──
  {
    const party = { leader: "隊長", members: [["隊長"], ["隊員一"]] };
    const L = make({ party });
    await L.tower.start({ id: "c", role: "leader", diff: 0, floor: 1, size: 2 });
    await L.api.towerTick();
    L.api.towerNote({ op: "towerMatch", phase: "closed", note: "隊員取消了" });
    await L.api.towerTick();
    assert.equal(L.api.job, null);
    assert.match(L.api.towerStatus().last.result, /集合取消：隊員取消了/);
    const M = make({ party, name: "隊員一" });
    await M.tower.start({ id: "s", role: "member", diff: 0, floor: 1, size: 2 });
    M.api.towerNote({ op: "towerMatch", phase: "ready", id: "x", floor: 1, names: ["隊長", "隊員一"], ready: [], confirmed: true });
    await M.tower.stop();
    assert.ok(M.sent.some((b) => b.act === "cancel" && b.id === "x"), "停止會取消集合");
    assert.equal(M.api.job, null);
    const T = make({ party, name: "隊員一" }); assert.ok((await T.tower.start({ id: "t", role: "member", diff: 0, floor: 1, size: 2 })).ok);
    T.ctx.now += 4 * 60000; await T.api.towerTick();
    assert.match(T.api.towerStatus().last.result, /等太久/);
    const S = make(); inTower(S, "試煉之塔・第 3 層", { towerBoard: { floor: 3 } });
    assert.ok((await S.tower.stop()).leaving);
    await S.api.towerTick();
    same(S.joins[0], ["DESERT2", { slime: 0 }], "塔裡按停止就離開");
    const P = make(); inTower(P, "試煉之塔・第 3 層", { towerBoard: { floor: 3 } }); P.st.auto.mode = "locked";
    await P.api.towerTick(); P.ctx.now += 5000; await P.api.towerTick();
    assert.equal(P.joins.length, 0, "玩家自己進的塔不替玩家離開");
    assert.ok(P.sent.some((b) => b.op === "setAuto"), "玩家自己進的塔也維持自動戰鬥");
    console.log("PASS 取消：集合被取消、停止取消集合、進場逾時、塔裡停止離開、玩家自己進的塔不干涉");
  }
  console.log(`ALL PASS test-tower ${base}/${version}`);
})().catch((e) => { console.error(e); process.exit(1); });

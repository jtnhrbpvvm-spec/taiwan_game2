// 1.1.2：維護預告剩 1 分鐘全部回城掛生產、組隊全滅立即全部回城（node tools/test-maint-wipe.cjs）
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..", "content");
const ver = process.env.RAJA_TEST_VERSION || JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;

// ── game-hook：__rajaPetWipe、S.maint ──
const hookCode = fs.readFileSync(path.join(root, ver, "game-hook.js"), "utf8")
  .replace("// ---------- 掛 WebSocket ----------", "globalThis.testHook = {S, post, setAuto: a => { AUTO = a; }, busy: v => { busy = v; }};\n// ---------- 掛 WebSocket ----------");
assert.ok(hookCode.includes("globalThis.testHook"), "接點沒插進去");
function makeHook() {
  const joins = [], logs = [], posts = [];
  const st = { character: { id: "c1", name: "法師", classId: "mage" }, room: { status: "in" }, roomMeta: { code: "r1", mapId: "HUNT1" }, auto: { mode: "auto" },
    maintenance: { start: Date.now() + 30 * 60000, end: Date.now() + 90 * 60000, text: "例行維護", active: false } };
  const api = {
    state: () => st, towns: [{ mapId: "RENES_C", name: "雷諾斯市", nation: 4, npcs: [] }], net: { request: async () => ({}), post() {} },
    joinRoom: async (mapId, opt) => { joins.push({ mapId, ...opt }); if (opt.town) { ctx.testHook.S.town = true; ctx.testHook.S.mapId = mapId; } },
  };
  const window = { RajaPotionSupply: {}, __rajaGame: api, addEventListener() {}, WebSocket: class {},
    postMessage: (e) => { if (e.__rajaPetLog) logs.push(e.__rajaPetLog.text); if (e.__rajaPet) posts.push(e.__rajaPet); } };
  const mem = new Map(); window.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const ctx = { window, localStorage: window.localStorage, location: { origin: "https://fixture.invalid" }, TextDecoder, setTimeout: () => 1, clearTimeout() {}, setInterval() {}, console, document: { querySelector: () => null } };
  vm.runInNewContext(hookCode, ctx);
  return { ctx, h: ctx.testHook, window, joins, logs, posts, st };
}
(async () => {
  {
    const t = makeHook();
    t.h.S.status = "ingame"; t.h.S.nation = 4; t.h.S.town = false; t.h.S.mapId = "HUNT1";
    t.h.post();
    const m = t.posts.at(-1).maint;
    assert.equal(m.text, "例行維護"); assert.equal(m.active, false); assert.equal(m.start, t.st.maintenance.start);
    // 活著：不回城
    t.h.S.dead = false;
    assert.deepEqual({ ...t.window.__rajaPetWipe() }, { skip: true });
    // 倒下在練功圖：立即回城
    t.h.S.dead = true;
    assert.equal(t.window.__rajaPetWipe().ok, true);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(t.joins, [{ mapId: "RENES_C", town: true }]);
    assert.ok(t.logs.some((l) => /組隊全部倒下：立即回「雷諾斯市」/.test(l)), t.logs.join("\n"));
    // 已在主城：不再送
    assert.equal(t.window.__rajaPetWipe().skip, true);
    assert.equal(t.joins.length, 1);
    console.log("PASS game-hook 全滅回城、維護預告回報");
  }
  {
    // 忙碌中：先記著，autoTick 輪到時執行
    const t = makeHook();
    t.h.S.status = "ingame"; t.h.S.nation = 4; t.h.S.town = false; t.h.S.dead = true;
    t.h.setAuto({ revive: { enabled: true } }); t.h.busy(true);
    assert.equal(t.window.__rajaPetWipe().ok, true);
    assert.equal(t.joins.length, 0);
    console.log("PASS game-hook 忙碌時排隊");
  }

  // ── main.js：teamWipeTick、maintTick ──
  const main = fs.readFileSync(path.join(root, ver, "main.js"), "utf8");
  const a = main.indexOf("// 組隊全滅（使用者 2026-12-08）"), b = main.indexOf("// 舊版單組 team.json", a);
  assert.ok(a > 0 && b > a, "main.js 找不到新段落");
  const pets = new Map();
  const fakePet = (id, info, maint) => ({ id, info, maint, logs: [], says: [], wipes: 0,
    teamInfo() { return this.info; }, maintInfo() { return this.maint; }, log(t) { this.logs.push(t); }, say(t) { this.says.push(t); },
    wipeRecall() { this.wipes++; return Promise.resolve({ ok: true }); } });
  const slots = [null, { current: { leaderId: "L", memberIds: ["M1", "M2"] } }, { current: null }];
  const ctx = { pets, quitting: false, allOfflineRunning: false, offlineCalls: 0, Date,
    teamSlot: (g) => slots[g], teamIds: (t) => (t ? [t.leaderId, ...(t.memberIds || [])] : []) };
  ctx.offlineAllPets = () => { ctx.offlineCalls++; };
  vm.runInNewContext(main.slice(a, b) + "\nthis.teamWipeTick=teamWipeTick;this.maintTick=maintTick;", ctx);
  const alive = { status: "ingame", dead: false, town: false };
  pets.set("L", fakePet("L", { ...alive }, null));
  pets.set("M1", fakePet("M1", { ...alive }, null));
  pets.set("M2", fakePet("M2", { ...alive }, null));
  ctx.teamWipeTick();
  assert.equal([...pets.values()].reduce((s, p) => s + p.wipes, 0), 0);
  pets.get("L").info.dead = true; pets.get("M1").info.dead = true;
  ctx.teamWipeTick();
  assert.equal([...pets.values()].reduce((s, p) => s + p.wipes, 0), 0, "還有人活著不該回城");
  pets.get("M2").info.dead = true;
  ctx.teamWipeTick(); ctx.teamWipeTick();
  assert.deepEqual([...pets.values()].map((p) => p.wipes), [1, 1, 1], "全滅只叫一次");
  // 有人活過來再全滅：再叫一次
  pets.get("M1").info.dead = false; ctx.teamWipeTick();
  pets.get("M1").info.dead = true; ctx.teamWipeTick();
  assert.deepEqual([...pets.values()].map((p) => p.wipes), [2, 2, 2]);
  // 有隊員不在線：不判斷
  pets.get("M2").info.status = "connecting"; pets.get("M1").info.dead = false; ctx.teamWipeTick();
  pets.get("M1").info.dead = true; ctx.teamWipeTick();
  assert.deepEqual([...pets.values()].map((p) => p.wipes), [2, 2, 2]);
  console.log("PASS main 組隊全滅立即全部回城");

  const start = Date.now() + 10 * 60000;
  pets.get("L").maint = { start, end: start + 3600000, active: false, text: "維護" };
  ctx.maintTick();
  assert.equal(ctx.offlineCalls, 0);
  assert.ok(pets.get("M1").logs.some((l) => /維護預告/.test(l)), "要先提醒");
  pets.get("L").maint = { ...pets.get("L").maint, start: Date.now() + 59000 };
  ctx.maintTick(); ctx.maintTick();
  assert.equal(ctx.offlineCalls, 1, "剩 1 分鐘只做一次");
  pets.get("L").maint = { ...pets.get("L").maint, active: true };
  ctx.maintTick();
  assert.equal(ctx.offlineCalls, 1, "維護中不再做");
  console.log("PASS main 維護剩 1 分鐘全部回城掛生產");
})().catch((e) => { console.error(e); process.exit(1); });

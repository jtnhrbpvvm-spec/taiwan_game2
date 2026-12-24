// 安卓版單隻自動藏寶圖（1.1.24）離線測試：node tools/test-android-treasure.cjs
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, ".."), J = (x) => JSON.parse(JSON.stringify(x));
const dir = path.join(project, "android/content", JSON.parse(fs.readFileSync(path.join(project, "android/content/manifest.json"))).version);
const src = fs.readFileSync(path.join(dir, "game-hook.js"), "utf8");
// 借電腦版測試的假遊戲，換成安卓的程式段落
const t0 = fs.readFileSync(path.join(__dirname, "test-treasure.cjs"), "utf8");
let fake = t0.slice(t0.indexOf("const PLACES ="), t0.indexOf("(async () => {"));
fake = fake.replace("vm.createContext(ctx);", "const ls = {}; Object.assign(ctx, { towerIn: () => !!opts.tower, localStorage: { getItem: (k) => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; } }, document: { querySelectorAll: () => opts.dialogs || [] }, setInterval: (f) => { ctx.popup = f; return 0; }, PAUSED: !!opts.paused, LIFE_ONLY: !!opts.life });\n  vm.createContext(ctx);");
const seg = src.slice(src.indexOf("  // TREASURE-BEGIN"), src.indexOf("  // TREASURE-END"));
const make = new Function("vm", "seg", "assert", fake + "\nreturn make;")(vm, seg, assert);

assert.ok(src.includes("info.treasure === undefined && info.borderWar !== true"), "藏寶圖地點不能記成最後練功圖");
const bth = src.slice(src.indexOf("  async function backToHunt("));
assert.ok(bth.indexOf("treasureRejoin(`${what}") > 0 && bth.indexOf("treasureRejoin(`${what}") < bth.indexOf("const soloRoom"), "補給、復活後要先回藏寶圖");
const tick = src.slice(src.indexOf("  async function autoTick() {"), src.indexOf("  setInterval(autoTick, 5000);"));
const at = (s) => { const i = tick.indexOf(s); assert.ok(i > 0, s); return i; };
assert.ok(at("await wbTick()") < at("await treasureTick()") && at("const lifeWatchNow") < at("await treasureTick()"), "世界王優先");
assert.ok(at("await treasureTick()") < at("if (watching && !reviveNow") && at("await treasureTick()") < at("await supplyRun(sup)"), "看著遊戲也照跑、排在補給前");

(async () => {
  for (const [o, re] of [[{ closed: true }, /沒有開放/], [{ level: 100 }, /Lv110/], [{ team: {} }, /停止此組/], [{ paused: true }, /繼續練功/], [{ life: true }, /生活技能/], [{ tower: true }, /試煉之塔/], [{ bag: [[1, 1]] }, /沒有可以打/]])
    assert.match((await make(o).t.start({})).error, re);
  // 單張鑑定 → 出發 → 交給練功 → 過關 → 回主城 → 打完回練功圖
  let h = make();
  assert.deepEqual(J(await h.t.start({ pick: "high" })), { ok: true });
  assert.deepEqual(J(h.t.status().prefs), { identify: true, pick: "high" });
  await h.api.treasureTick(); assert.equal(h.sent.at(-1).op, "useItem");
  await h.api.treasureTick(); assert.deepEqual(J(h.joins.at(-1)), ["ABYSS_1", { treasure: [3, 10277, 103, 0, 0, 0, 1] }]);
  assert.equal(await h.api.treasureTick(), false);
  h.run(55, 2, 300); await h.api.treasureTick(); h.ctx.now += 2000; await h.api.treasureTick();
  assert.deepEqual(J(h.joins.at(-1)), ["RENES_C", { town: true }]);
  h.st.roomMeta = { town: true, mapId: "RENES_C" }; h.ctx.S.town = true; h.ctx.S.mapId = "RENES_C"; h.ctx.now += 31000;
  await h.api.treasureTick(); assert.equal(h.api.job, null); assert.equal(h.backs.at(-1)[0], "SKY2"); assert.equal(h.t.status().last.ok, true);
  // 補給／復活後回同一張
  h = make({ bag: [[10277, 101], [10277, 102]] }); await h.t.start({}); await h.api.treasureTick();
  h.st.roomMeta = { town: true, mapId: "RENES_C" }; h.st.room.mapId = "RENES_C"; await h.api.treasureTick();
  assert.deepEqual(J(h.joins.at(-1)), ["RENES_C", { treasure: [], room: 55 }]);
  // 批量鑑定
  h = make({ bag: [[], [10279, 5], [10281, 2], [], []] }); h.game.trackedItems = () => []; h.game.treasureUnid = [10279, 10281, 10282, 10283];
  h.game.net.request = async (b) => { h.sent.push(b); h.inv.b[1] = [10277, 101]; h.inv.b[2] = []; return { op: "identified", maps: Array.from({ length: 7 }, () => [10277, 101]) }; };
  await h.t.start({}); await h.api.treasureTick();
  assert.deepEqual(J(h.sent.at(-1)), { op: "identifyMaps", items: [[10279, 5], [10281, 2]] }); assert.equal(h.api.job.identified, 7);
  // 說明視窗：只有自動跑的時候才替玩家關
  let clicked = 0; const btn = { getAttribute: () => "關閉", textContent: "", click: () => clicked++ };
  h = make({ bag: [[10277, 101]], dialogs: [{ getAttribute: () => "藏寶圖說明", querySelectorAll: () => [btn] }] });
  h.ctx.popup(); assert.equal(clicked, 0); await h.t.start({}); h.ctx.popup(); assert.equal(clicked, 1);
  assert.deepEqual(J(h.t.stop()), { ok: true }); assert.ok(!h.t.party && !h.t.follow);
  // 指令通道：App 外殼放行的 forge.get／forge.run
  { const calls = [], w = { addEventListener() {}, __rajaPetTreasure: { status: () => ({ a: 1 }), start: (o) => (calls.push(o), { ok: true }), stop: () => (calls.push("stop"), { ok: true }) }, __rajaPetForge: { get: () => "forge", run: (j) => j } };
    vm.runInNewContext(fs.readFileSync(path.join(dir, "mobile-game.js"), "utf8"), { window: w, location: {} });
    const c = (method, args) => w.__rajaMobile.call({ method, args });
    assert.deepEqual(J(await c("forge.get", { treasure: 1 })), { treasure: { a: 1 } }); assert.equal(await c("forge.get", {}), "forge");
    await c("forge.run", { treasure: "start", opts: { pick: "low" } }); await c("forge.run", { treasure: "stop" });
    assert.deepEqual(J(calls), [{ pick: "low" }, "stop"]); assert.deepEqual(J(await c("forge.run", { job: { action: "x" } })), { action: "x" }); }
  console.log("PASS 安卓藏寶圖：開始前檢查、單張／批量鑑定、出發、過關回城、回練功圖、補給復活後接回、視窗、指令通道");
})().catch((e) => { console.error(e); process.exit(1); });

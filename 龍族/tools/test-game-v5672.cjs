// 1.1.26：遊戲 v1.3.5672（人物立繪接點改寫、龍息改 2 分鐘、四副新坐騎鞍、掉落資料格式）的離線測試：node tools/test-game-v5672.cjs [boot 檔 session 檔]
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const verOf = (b) => JSON.parse(fs.readFileSync(path.join(project, b, "manifest.json"))).version;
const read = (b, f) => fs.readFileSync(path.join(project, b, verOf(b), f), "utf8");
const { patchBoot } = require(path.join(project, "content", verOf("content"), "game-patch.js"));
const defs = JSON.parse(read("android/content", "patch-finders.json"));
const android = (code) => { const o = {}; for (const f of defs) for (const re of f.res || [f.re]) { const m = code.match(new RegExp(re)); if (m) { f.keys.forEach((k, i) => (o[k] = m[i + 1])); break; } } return o; };
// 立繪：舊寫法、新寫法都要接得到
const OLD = "(0,J.jsx)(rO,{height:150,equipKey:kn.equip.map(", NEW = "(0,Y.jsx)(sO,{height:154,direction:Ue,fight:Ge,equipKey:wn.equip.map(";
for (const f of [(c) => patchBoot(c).found, android]) { assert.equal(f(OLD).heroFigure, "rO"); assert.equal(f(NEW).heroFigure, "sO"); }
// 帶遊戲檔時：舊版接得到的，新版都要在（gearSlotsOf 是更舊版遊戲用的，不算）
if (process.argv.length > 2) {
  const code = process.argv.slice(2).map((p) => fs.readFileSync(p, "utf8"));
  const { FINDERS } = require(path.join(project, "content", verOf("content"), "game-patch.js"));
  const d = Object.assign({}, ...code.map((c) => patchBoot(c).found)), a = Object.assign({}, ...code.map(android));
  for (const [name, got, list] of [["電腦", d, FINDERS], ["安卓", a, defs]]) for (const k of list.flatMap((f) => f.keys)) if (k !== "gearSlotsOf") assert.ok(got[k], `${name}接不到 ${k}`);
  console.log("PASS 新版遊戲檔：電腦與安卓全部接點都在");
}
const NEW_SADDLES = [8328, 8329, 8330, 8331];
for (const b of ["content", "android/content"]) {
  const nos = JSON.parse(read(b, "game-hook.js").match(/const SADDLE_NOS = (\[[^\]]+\])/)[1]);
  assert.ok(NEW_SADDLES.every((n) => nos.includes(n)), b + " 新坐騎鞍");
  const w = { module: { exports: {} } }; w.window = w.self = w; vm.runInNewContext(read(b, "codex-data.js"), w);
  const codex = w.module.exports.items ? w.module.exports : w.RajaCodex; assert.equal(codex.gameVersion, "release-v1.3.5672");
  for (const n of [9852, 9853, 9854, 9855]) assert.ok(codex.items.find((i) => i.no === n)?.unique?.effect, "獨特 " + n);
  assert.ok(codex.items.every((i) => !i.src?.drops || i.src.drops.every((x) => typeof x[0] === "string" && x[1].every((m) => typeof m === "string"))), "掉落怪物要是名稱");
  assert.ok(read(b, "ui/idle.html").includes("會改成賣店"));
}
const w = {}; vm.runInNewContext(read("content", "ui/codex-mount.js"), { window: w });
const M = w.RajaMountSaddles; assert.equal(M.items.length, 16);
for (const k of ["saddlePower", "movpStep", "saddleHp", "riderLevels"]) assert.equal(M.config[k].length, 17, k);
assert.deepEqual([...M.items.filter((i) => NEW_SADDLES.includes(i.no)).map((i) => i.need.level)], [105, 110, 115, 120]);
assert.ok(!M.items.find((i) => i.no === 8331).sources.some((s) => s[0] === "瓦南邊境戰") && M.items.find((i) => i.no === 8327).sources.some((s) => s[0] === "瓦南邊境戰"));
assert.ok(read("content", "ui/tower.html").includes("撐滿 2 分鐘"));
console.log("ALL PASS test-game-v5672");

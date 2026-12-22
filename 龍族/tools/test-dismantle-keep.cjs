// 1.1.19：自動分解也照「保留不賣」不拆，跟自動販售共用同一份清單（node tools/test-dismantle-keep.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const ver = process.env.RAJA_VER || JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"), "utf8")).version;

for (const file of ["content/" + ver + "/game-hook.js", "android/content/" + ver + "/game-hook.js"]) {
  const src = fs.readFileSync(path.join(project, file), "utf8");
  const a0 = src.indexOf("  function ruleMatcher(s) {"), b0 = src.indexOf("  const freeSlots =", a0);
  const c0 = src.indexOf("  const DISMANTLE_MAX"), d0 = src.indexOf("  async function dismantleTick", c0);
  assert.ok(a0 > 0 && b0 > a0 && c0 > 0 && d0 > c0, file + " 找不到程式段落");
  // 背包：0 白劍、1 藍劍、2 白盔、3 白戒指（都可分解）
  const bag = [[1, "普通"], [1, "稀有"], [2, "普通"], [3, "普通"]];
  const wear = { 1: 2, 2: 3, 3: 6 }, rarIdx = { 普通: 0, 稀有: 1 };
  const run = (AUTO, cfg = { rarities: [true, true, false, false] }) => {
    const ctx = { AUTO, rawBag: () => bag, metaOf: (s) => 1 | (rarIdx[s[1]] << 9), enhOf: () => 0,
      itemCatOf: (no) => (no === 1 ? ["weapon", "劍"] : no === 2 ? ["armor", "頭盔"] : ["armor", "戒指"]), itemLabel: (s) => ({ name: "物" + s[0], rarityName: s[1] }),
      trackedItemsNow: () => [], G: () => ({ item: (no) => ({ wearAble: wear[no] }), state: () => ({ character: { id: 1 } }), tracked: () => [], keepList: () => [], canDismantle: () => true }),
      Set, Array, JSON };
    vm.runInNewContext(src.slice(a0, b0) + src.slice(c0, d0) + "\nthis.list=dismantleList;this.slots=dismantleSlots;", ctx);
    return { slots: [...ctx.slots(cfg)], list: ctx.list() };
  };
  assert.deepEqual(run({ sellRules: [] }).slots, [0, 1, 2, 3], file + "：沒有保留規則全拆");
  // 電腦版：主程式送 keepRules（販售沒開也送）
  let r = run({ sellRules: [], keepRules: [{ kind: "item", no: 1, name: "劍", keep: true, rar: ["稀有"] }] });
  assert.deepEqual(r.slots, [0, 2, 3], "保留劍的稀有：藍劍不拆、白劍照拆");
  assert.match(r.list[1].why, /保留不賣（劍：稀有）/);
  assert.deepEqual(run({ keepRules: [{ kind: "cat", cat: "armor", sub: "頭盔", label: "防具＞頭盔", keep: true }] }).slots, [0, 1, 3], "整類（小類）保留");
  assert.deepEqual(run({ keepRules: [{ kind: "cat", cat: "weapon", sub: "", keep: true }, { kind: "item", no: 3, keep: true }] }).slots, [2], "多條保留");
  assert.deepEqual(run({ keepRules: [{ kind: "item", no: 2, keep: false }] }).slots, [0, 1, 2, 3], "不是保留規則不算");
  // 安卓版沒有 keepRules：從 sellRules／sell.rules 挑 keep
  assert.deepEqual(run({ sellRules: [], sell: { rules: [{ kind: "item", no: 3, keep: true }] } }).slots, [0, 1, 2], "安卓：sell.rules 的保留");
  assert.deepEqual(run({ sellRules: [{ kind: "item", no: 2 }, { kind: "item", no: 1, keep: true }] }).slots, [2, 3], "安卓：sellRules 的保留");
  console.log("PASS " + file);
}

// 電腦版 companion：keepRules 不管販售開關、套用全部桌寵時一起帶
const comp = fs.readFileSync(path.join(project, "content", ver, "companion.js"), "utf8");
const k0 = comp.indexOf("function keepRules() {"), k1 = comp.indexOf("\n}\n", k0) + 3;
assert.ok(k0 > 0, "companion 找不到 keepRules");
const { cleanRules } = require(path.join(project, "content", ver, "sell-rules.js"));
const mk = (sell, global) => new Function("settings", "sellGlobal", "cleanRules", comp.slice(k0, k1) + "return keepRules();")({ auto: { sell } }, global, cleanRules);
const own = [{ kind: "item", no: 1, name: "劍", keep: true }, { kind: "item", no: 2, name: "盔" }];
const glob = { enabled: false, rules: [{ kind: "item", no: 3, name: "戒", keep: true }] };
assert.deepEqual(mk({ enabled: false, useGlobal: true, rules: own }, glob).map((r) => r.no), [1, 3], "販售沒開也保留、全部桌寵的一起");
assert.deepEqual(mk({ enabled: true, useGlobal: false, rules: own }, glob).map((r) => r.no), [1], "不套用全部桌寵就只有自己的");
assert.ok(/keepRules: keepRules\(\)/.test(comp), "auto:settings 要送 keepRules");
console.log("ALL PASS test-dismantle-keep");

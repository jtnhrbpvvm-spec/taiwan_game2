// 1.1.22：物品欄「賣」標記要跟實際販售（sellPlan）一致，包含品階（node tools/test-sell-mark.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "../content"), ver = process.env.RAJA_VER || JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).version;
const hook = fs.readFileSync(path.join(dir, ver, "game-hook.js"), "utf8"), ui = fs.readFileSync(path.join(dir, ver, "ui/inv.js"), "utf8");
const rules = require(path.join(dir, ver, "sell-rules.js"));
// [編號, 品階, 遊戲貴重標記]
const bag = [["普通", []], ["史詩", ["史詩"]], ["高級", ["高級"]], ["稀有", ["稀有", "+4"]], ["史詩", ["史詩", "追蹤"]], ["獨特", ["獨特"]], null].map((x, i) => (x ? [i + 1, ...x] : []));
const ctx = { AUTO: { supply: {}, sellRules: rules.cleanRules(["weapon", "armor"].map((cat) => ({ kind: "cat", cat, sub: "", rar: ["普通", "稀有", "高級"], precious: true }))) },
  rawBag: () => bag, itemCatOf: () => ["armor", "鎧甲"], itemLabel: (s) => ({ rarityName: s[1] }),
  trackedItemsNow: () => [], G: () => ({ uniqueOf: (no) => no === 6, sellCheck: (s) => ({ sell: true, price: 1, precious: s[2] }), item: () => ({ name: "袍" }), state: () => ({ character: { id: 1 } }), tracked: () => [] }) };
const a = hook.indexOf("  function ruleMatcher(s) {");
vm.runInNewContext(hook.slice(a, hook.indexOf("  const freeSlots =", a)) + "\nthis.plan=sellPlan;", ctx);
const render = (sellNow) => {
  let rows;
  const grid = { render() {} }, u = { picked: new Map(), focusSlot: null, focusSig: "", closeMenu() {}, renderFigure() {}, $: () => ({}), esc: String, itemTip: (x) => x.name, CLASS_NAMES: {}, EQUIP_SHORT: [],
    grids: { left: grid, right: grid, back: grid, bag: { render: (_, r) => { rows = r; } } } };
  const s = ui.indexOf("function renderInv(p) {");
  vm.runInNewContext(ui.slice(s, ui.indexOf("// ── 點背包物品", s)) + "\nthis.go=renderInv;", u);
  u.go({ status: "ingame", accountId: 1, sellNow, inv: { gold: 0, equip: [], bag: bag.map((x, i) => (x.length ? { slot: i, no: x[0], name: "袍", n: 1, sig: String(i), tags: x[2] } : null)) } });
  return rows;
};
const plan = ctx.plan({ sellPrecious: true }), rows = render(JSON.parse(JSON.stringify({ slots: plan.slots, keptWhy: plan.keptWhy })));
assert.deepEqual([...plan.slots], [0, 2], "實際只賣普通、高級");
assert.deepEqual([...rows.flatMap((r, i) => (r.mark ? [i] : []))], [0, 2], "標記跟實際販售一樣，史詩不標");
assert.equal(rows[1].note, "", "史詩不顯示會自動賣");
assert.match(rows[3].note, /不賣：.*\+4/);
assert.equal(render(null).some((r) => r.mark), false, "沒有販售資料就不標");
assert.match(hook, /slots: p \? p\.slots : \[\]/); // 有送到介面
console.log("ALL PASS test-sell-mark");

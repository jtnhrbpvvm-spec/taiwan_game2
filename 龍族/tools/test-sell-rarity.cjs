// 1.1.16：自動販售整類規則可選品階（武器＋普通＝白色武器全賣）（node tools/test-sell-rarity.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const ver = process.env.RAJA_VER || JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"), "utf8")).version;
const rules = require(path.join(project, "content", ver, "sell-rules.js"));

// 整理規則：只有武器／防具留 rar、照固定順序、不認得的拿掉、全勾＝不分品階；不同品階算不同規則
const a = rules.cleanRule({ kind: "cat", cat: "weapon", sub: "", label: "武器", rar: ["稀有", "普通", "亂寫"] });
assert.deepEqual(a.rar, ["普通", "稀有"]);
assert.equal(rules.cleanRule({ kind: "cat", cat: "material", sub: "", label: "材料", rar: ["普通"] }).rar, undefined);
assert.equal(rules.cleanRule({ kind: "cat", cat: "armor", sub: "", label: "防具", rar: rules.SELL_RARITY }).rar.length, 6); // 1.1.21：販售全勾要留著（才知道勾了獨特）
assert.equal(rules.cleanRule({ kind: "cat", cat: "armor", sub: "", label: "防具", rar: rules.SELL_RARITY, keep: true }).rar, undefined);
assert.equal(rules.cleanRules([{ kind: "cat", cat: "weapon", sub: "", rar: ["普通"] }, { kind: "cat", cat: "weapon", sub: "", rar: ["稀有"] }, { kind: "cat", cat: "weapon", sub: "", rar: ["普通"] }]).length, 2);
// 1.1.17 保留不賣：keep 留著、單件規則可帶品階、跟販售規則不同 key
const k = rules.cleanRule({ kind: "item", no: 1, name: "劍", rar: ["史詩"], keep: true });
assert.deepEqual([k.keep, k.rar], [true, ["史詩"]]);
assert.equal(rules.cleanRules([{ kind: "item", no: 1, name: "劍" }, { kind: "item", no: 1, name: "劍", keep: true }]).length, 2);
console.log("PASS sell-rules：品階整理、保留不賣");

for (const file of ["content/" + ver + "/game-hook.js", "android/content/" + ver + "/game-hook.js"]) {
  const src = fs.readFileSync(path.join(project, file), "utf8");
  const a0 = src.indexOf("  function ruleMatcher(s) {") > 0 ? src.indexOf("  function ruleMatcher(s) {") : src.indexOf("  function sellPlan(cfg) {"), b0 = src.indexOf("  const freeSlots =", a0);
  assert.ok(a0 > 0 && b0 > a0, file + " 找不到 sellPlan");
  // 背包：0 白劍、1 藍劍（遊戲標貴重：稀有）、2 白盔、3 +5 白劍（貴重：+強化）、4 黃劍（貴重：高級）
  const bag = [[1, "普通"], [1, "稀有"], [2, "普通"], [1, "普通"], [1, "高級"]];
  const precious = [[], ["稀有"], [], ["+強化"], ["高級"]];
  const make = (sellRules) => {
    const ctx = { AUTO: { sellRules, supply: {} }, rawBag: () => bag,
      itemCatOf: (no) => (no === 1 ? ["weapon", "劍"] : ["armor", "頭盔"]), itemLabel: (s) => ({ rarityName: s[1] }),
      trackedItemsNow: () => [], G: () => ({ sellCheck: (s, t) => ({ sell: true, price: 10, precious: precious[bag.indexOf(s)] }), item: (no) => ({ name: "物" + no }), state: () => ({ character: { id: 1 } }), tracked: () => [] }),
      Set, Array };
    vm.runInNewContext(src.slice(a0, b0) + "\nthis.plan=sellPlan;", ctx);
    return (cfg) => [...ctx.plan(cfg || {}).slots];
  };
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "", rar: ["普通"] }])(), [0], file + "：武器＋普通只賣白劍（+強化的仍保護）");
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "", rar: ["普通"] }])({ sellPrecious: true }), [0, 3], "勾允許貴重才賣 +強化");
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "", rar: ["稀有"] }])(), [1], "勾了稀有＝稀有不算貴重保護");
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "" }])(), [0], "不分品階：照舊（稀有、高級受保護）");
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "劍", rar: ["普通", "高級"] }, { kind: "cat", cat: "armor", sub: "", rar: ["稀有"] }])(), [0, 4], "子類＋多品階；防具沒有稀有的");
  // 保留不賣優先：武器整類賣，但劍（no 1）普通保留 → 白劍不賣，高級照賣（允許貴重時）
  assert.deepEqual(make([{ kind: "cat", cat: "weapon", sub: "", rar: ["普通", "高級"] }, { kind: "item", no: 1, keep: true, rar: ["普通"] }])(), [4], "保留劍的普通");
  assert.deepEqual(make([{ kind: "cat", cat: "armor", sub: "" }, { kind: "cat", cat: "weapon", sub: "" }, { kind: "cat", cat: "weapon", sub: "", keep: true }])(), [2], "整類保留");
  assert.deepEqual(make([{ kind: "item", no: 1, rar: ["稀有"] }])(), [1], "單件＋品階販售");
  console.log("PASS " + file + "：依品階賣、保留不賣");
}
console.log("ALL PASS test-sell-rarity");

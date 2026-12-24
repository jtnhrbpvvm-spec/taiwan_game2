// 1.1.21：獨特裝備不會被整類販售、合成、修理材料用掉（node tools/test-sell-unique.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const ver = process.env.RAJA_VER || JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"), "utf8")).version;
const rules = require(path.join(project, "content", ver, "sell-rules.js"));
for (const file of ["content/" + ver + "/game-hook.js", "android/content/" + ver + "/game-hook.js"]) {
  const src = fs.readFileSync(path.join(project, file), "utf8");
  const a0 = src.indexOf("  function ruleMatcher(s) {"), b0 = src.indexOf("  const freeSlots =", a0);
  const p0 = src.indexOf("  const metaOf = (s)"), p1 = src.indexOf("  const isDamaged", p0), m0 = src.indexOf("  function plainMaterial("), m1 = src.indexOf("  const repairSkip", m0);
  // 0 白劍、1 獨特（只有編號和數量，沒有詞綴資料）、2 獨特（旗標看起來是普通）、3 白劍
  const bag = [[1, 1, 0, 0, 0, 1], [9, 1], [9, 1, 0, 0, 0, 1], [1, 1, 0, 0, 0, 1]];
  for (const hooked of [true, false]) {
    const ctx = { AUTO: {}, rawBag: () => bag, itemCatOf: () => ["weapon", "劍"], enhOf: () => 0,
      itemLabel: (s) => (s.length === 2 ? {} : { rarityName: "普通" }), // 模擬判斷不出獨特
      trackedItemsNow: () => [], G: () => ({ ...(hooked ? { uniqueOf: (no) => no === 9 } : {}), fuseCandidates: () => [0, 1, 2, 3],
        sellCheck: (s) => ({ sell: true, price: 1, precious: s[0] === 9 ? ["獨特"] : [] }), item: () => ({ name: "劍" }), state: () => ({ character: { id: 1 } }), tracked: () => [] }) };
    vm.runInNewContext(src.slice(a0, b0) + src.slice(p0, p1) + src.slice(m0, m1) + "\nthis.plan=sellPlan;this.cands=fuseCands;this.plain=plainMaterial;", ctx);
    const sell = (r, precious = true) => { ctx.AUTO = { sellRules: rules.cleanRules(r), supply: {} }; return [...ctx.plan({ sellPrecious: precious }).slots]; };
    const cat = { kind: "cat", cat: "weapon", sub: "" };
    assert.deepEqual(sell([cat]), [0, 3], "整類＋貴重的也賣：獨特不賣");
    assert.equal(ctx.plan({ sellPrecious: true }).kept.length, 2, "列出獨特不賣的原因");
    assert.deepEqual(sell([{ ...cat, rar: ["普通", "稀有"] }]), [0, 3], "勾普通、稀有：獨特不賣");
    assert.deepEqual(sell([{ ...cat, rar: ["獨特"] }], false), [1, 2], "明確勾獨特才賣");
    assert.deepEqual(sell([{ ...cat, rar: rules.SELL_RARITY }], false), [0, 1, 2, 3], "全勾含獨特");
    assert.deepEqual(sell([{ ...cat, rar: rules.SELL_RARITY }, { ...cat, rar: ["獨特"], keep: true }]), [0, 3], "保留獨特優先");
    assert.deepEqual(sell([{ kind: "item", no: 9 }], false), [], "指定那件、沒勾貴重：仍保護");
    assert.deepEqual(sell([{ kind: "item", no: 9 }]), [1, 2], "指定那件＋貴重的也賣");
    assert.deepEqual([...ctx.cands(bag, 0)], [0, 3], "合成候選不含獨特");
    assert.equal(ctx.plain([9, 1, 0, 0, 0, 1], bag[2]), false, "修理材料不拿獨特");
    assert.equal(ctx.plain(bag[0], bag[3]), true);
  }
  console.log("PASS " + file);
}
console.log("ALL PASS test-sell-unique");

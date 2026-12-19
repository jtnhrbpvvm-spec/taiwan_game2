// 1.1.17：自動販售把坐騎鞍獨立成「坐騎鞍」一類，不再算防具＞鞋子（node tools/test-sell-mount.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const ver = JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"), "utf8")).version;
const rules = require(path.join(project, "content", ver, "sell-rules.js"));
assert.ok(rules.SELL_CATS.includes("mount"));
assert.equal(rules.cleanRule({ kind: "cat", cat: "mount", sub: "", label: "坐騎鞍", rar: ["普通"] }).cat, "mount");
assert.equal(rules.cleanRule({ kind: "cat", cat: "mount", sub: "", label: "坐騎鞍", rar: ["普通"] }).rar, undefined);
for (const file of ["content/" + ver + "/game-hook.js", "android/content/" + ver + "/game-hook.js"]) {
  const src = fs.readFileSync(path.join(project, file), "utf8");
  const a0 = src.indexOf("  const CAT_NAMES ="), b0 = src.indexOf("  let catalogSent", a0);
  assert.ok(a0 > 0 && b0 > a0, file);
  const defs = { 8023: { itemNo: 8023, name: "靴子", wearAble: 7, itemKind: 83 }, 8041: { itemNo: 8041, name: "馬鞍", wearAble: 7, itemKind: 110 },
    8327: { itemNo: 8327, name: "爪黃飛電之鞍", wearAble: 7, itemKind: 110 }, 8044: { itemNo: 8044, name: "霜鬃之鞍", wearAble: 7 } };
  const posted = [];
  const ctx = { codex: { slots: { 7: "鞋子" }, itemNames: { 8023: "靴子", 8041: "馬鞍" } }, location: { origin: "x" },
    window: { postMessage: (m) => posted.push(m) },
    isUnique: () => false, G: () => ({ item: (no) => defs[no], itemCat: (d) => "armor", itemSub: () => "" }), Set, Array, Object, Number };
  vm.runInNewContext(src.slice(a0, b0) + "\nthis.cat=itemCatOf;this.post=postCatalog;", ctx);
  assert.deepEqual([...ctx.cat(8023)], ["armor", "鞋子"], "靴子仍是防具＞鞋子");
  assert.deepEqual([...ctx.cat(8041)], ["mount", ""], "馬鞍");
  assert.deepEqual([...ctx.cat(8044)], ["mount", ""], "新鞍沒有 itemKind 也認得");
  assert.ok(ctx.post());
  const items = posted[0].__rajaPetCatalog.items;
  assert.equal(posted[0].__rajaPetCatalog.cats.mount, "坐騎鞍");
  assert.ok(items.some((r) => r[0] === 8327 && r[2] === "mount"), "清單補上 codex 沒有的名駒");
  assert.ok(items.some((r) => r[0] === 8023 && r[2] === "armor"));
  console.log("PASS " + file);
}
console.log("ALL PASS test-sell-mount");

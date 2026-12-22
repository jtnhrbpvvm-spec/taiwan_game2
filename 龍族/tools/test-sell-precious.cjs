// 1.1.20：自動販售、自動分解辨識「貴重」＋勾選後貴重的也賣／也拆；組隊「儲存設定」與藏寶圖用光接回（node tools/test-sell-precious.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const ver = process.env.RAJA_VER || JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"), "utf8")).version;
const rules = require(path.join(project, "content", ver, "sell-rules.js"));

// sell-rules：precious 標記保留、不同 key；全部桌寵設定記得 sellPrecious
assert.equal(rules.cleanRule({ kind: "item", no: 1, name: "劍", precious: true }).precious, true);
assert.equal(rules.cleanRule({ kind: "item", no: 1, name: "劍", precious: true, keep: true }).precious, undefined, "保留規則不帶 precious");
assert.equal(rules.cleanRules([{ kind: "item", no: 1 }, { kind: "item", no: 1, precious: true }]).length, 2);
assert.equal(rules.cleanGlobal({ enabled: true, rules: [], sellPrecious: true }).sellPrecious, true);
assert.equal(rules.cleanGlobal({}).sellPrecious, false);
console.log("PASS sell-rules：precious");

// companion sellRules：這隻勾了只管自己的規則、全部桌寵勾了只管全部桌寵的規則
const comp = fs.readFileSync(path.join(project, "content", ver, "companion.js"), "utf8");
const s0 = comp.indexOf("function sellRules() {"), s1 = comp.indexOf("\n}\n", s0) + 3;
const sr = (sell, global) => new Function("settings", "sellGlobal", "cleanRules", comp.slice(s0, s1) + "return sellRules();")({ auto: { sell } }, global, rules.cleanRules);
let list = sr({ enabled: true, useGlobal: true, sellPrecious: true, rules: [{ kind: "item", no: 1, name: "a" }, { kind: "item", no: 9, name: "k", keep: true }] }, { enabled: true, sellPrecious: false, rules: [{ kind: "item", no: 2, name: "b" }] });
assert.deepEqual(list.map((r) => [r.no, !!r.precious, !!r.keep]), [[1, true, false], [9, false, true], [2, false, false]]);
list = sr({ enabled: true, useGlobal: true, sellPrecious: false, rules: [{ kind: "item", no: 1, name: "a" }] }, { enabled: true, sellPrecious: true, rules: [{ kind: "item", no: 2, name: "b" }] });
assert.deepEqual(list.map((r) => [r.no, !!r.precious]), [[1, false], [2, true]]);
assert.ok(/precious: !!d\?\.precious/.test(comp), "cleanDismantle 要留 precious");
console.log("PASS companion：允許販售貴重照規則來源");

for (const file of ["content/" + ver + "/game-hook.js", "android/content/" + ver + "/game-hook.js"]) {
  const src = fs.readFileSync(path.join(project, file), "utf8");
  const a0 = src.indexOf("  function ruleMatcher(s) {"), b0 = src.indexOf("  const freeSlots =", a0);
  const c0 = src.indexOf("  const DISMANTLE_MAX"), d0 = src.indexOf("  async function dismantleTick", c0);
  assert.ok(a0 > 0 && b0 > a0 && c0 > 0 && d0 > c0, file + " 找不到程式段落");
  // 販售：0 白劍、1 +5 白劍（貴重）、2 藍劍（貴重：稀有）
  const bag = [[1, "普通"], [1, "普通"], [1, "稀有"]];
  const precious = [[], ["+5"], ["稀有"]];
  const sell = (sellRules, cfg = {}) => {
    const ctx = { AUTO: { sellRules, supply: {} }, rawBag: () => bag,
      itemCatOf: () => ["weapon", "劍"], itemLabel: (s) => ({ rarityName: s[1] }),
      trackedItemsNow: () => [], G: () => ({ sellCheck: (s) => ({ sell: true, price: 10, precious: precious[bag.indexOf(s)] }), item: (no) => ({ name: "劍" }), state: () => ({ character: { id: 1 } }), tracked: () => [] }),
      Set, Array, JSON };
    vm.runInNewContext(src.slice(a0, b0) + "\nthis.plan=sellPlan;", ctx);
    const p = ctx.plan(cfg);
    return { slots: [...p.slots], kept: [...p.kept] };
  };
  let r = sell([{ kind: "cat", cat: "weapon", sub: "" }]);
  assert.deepEqual(r.slots, [0], file + "：貴重的不賣");
  assert.deepEqual(r.kept, ["劍（+5，一律不賣）", "劍（稀有）"], "記下貴重不賣的原因");
  assert.deepEqual(sell([{ kind: "cat", cat: "weapon", sub: "" }], { sellPrecious: true }).slots, [0, 2], "勾這隻的允許貴重（+強化仍不賣）");
  assert.deepEqual(sell([{ kind: "cat", cat: "weapon", sub: "", precious: true }]).slots, [0, 2], "規則帶 precious（全部桌寵有勾）");
  precious[2] = ["稀有", "G2"]; assert.deepEqual(sell([{ kind: "cat", cat: "weapon", sub: "", rar: ["稀有"] }], { sellPrecious: true }).slots, [], "G2 以上一律不賣"); precious[2] = ["稀有"];
  assert.ok(/preciousNames: p \? p\.kept\.slice/.test(src), "狀態要送貴重不賣的清單");

  // 分解：0 白劍、1 +3 白劍（遊戲貴重 +3）、2 白劍 ★詞綴、3 鎖定白劍、4 獨特
  const dbag = [[1], [1], [1, 0, 0, 0, 0, 0, 1 | 32768], [1, 0, 0, 0, 1], [1]];
  const gp = [[], ["+3"], [], [], ["獨特", "普通"]];
  // 遊戲沒標的 ★ 詞綴由桌寵補；遊戲標了「滿值」就不重複
  const dis = (cfg, withSellCheck = true) => {
    const ctx = { AUTO: { sellRules: [], keepRules: [] }, rawBag: () => dbag, metaOf: () => 1, enhOf: () => 0,
      itemCatOf: () => ["weapon", "劍"], itemLabel: () => ({ name: "劍", rarityName: "普通" }),
      trackedItemsNow: () => [], G: () => ({ item: () => ({ wearAble: 2 }), state: () => ({ character: { id: 1 } }), tracked: () => [], keepList: () => [], canDismantle: () => true,
        ...(withSellCheck ? { sellCheck: (s) => ({ sell: true, precious: gp[dbag.indexOf(s)] }) } : {}) }),
      Set, Array, JSON };
    vm.runInNewContext(src.slice(a0, b0) + src.slice(c0, d0) + "\nthis.list=dismantleList;this.slots=dismantleSlots;", ctx);
    return { slots: [...ctx.slots({ rarities: [true, true, true, true], ...cfg })], list: ctx.list() };
  };
  r = dis({});
  assert.deepEqual(r.slots, [0], file + "：分解預設不拆貴重");
  assert.equal(r.list[1].why, "有強化值或 G2 以上（+3），一律不分解");
  assert.equal(r.list[2].why, "貴重（★／滿值詞綴）");
  assert.equal(r.list[3].why, "鎖定");
  assert.equal(r.list[4].why, "", "獨特自成一類（1.1.21），不算貴重原因");
  assert.equal(r.list[4].rarity, 4);
  assert.deepEqual(dis({ precious: true }).slots, [0, 2], "沒勾獨特：勾了貴重也不拆獨特");
  assert.deepEqual(dis({ rarities: [true, true, true, true, true] }).slots, [0, 4], "勾獨特才拆");
  assert.deepEqual(dis({ precious: true, rarities: [true, true, true, true, true] }).slots, [0, 2, 4], "勾了貴重的也分解（鎖定、+強化的仍不拆）");
  gp[4] = ["獨特", "G3"]; assert.deepEqual(dis({ precious: true }).slots, [0, 2], "G2 以上不拆"); gp[4] = ["獨特", "普通"];
  gp[2] = ["滿值"]; assert.equal(dis({}).list[2].why, "貴重（滿值）", "不重複原因"); gp[2] = [];
  assert.deepEqual(dis({}, false).slots, [0, 1, 4], "沒有 sellCheck 時只認 ★詞綴（enhOf 假資料都是 0）");
  console.log("PASS " + file);
}

// 組隊：儲存設定、開始組隊記住、藏寶圖用光時組隊已在跑不報錯
const main = fs.readFileSync(path.join(project, "content", ver, "main.js"), "utf8");
assert.ok(/ipcMain\.handle\("team:save"/.test(main), "main 要有 team:save");
assert.ok(/lastTeams\[group\]=\{leaderId:req\.leaderId,memberIds:memberIds\.slice\(\)/.test(main), "開始組隊要記住");
assert.ok(/組隊練功已在進行，接著打組隊地圖/.test(main), "用光時組隊已在跑");
for (const f of ["training-preload.js", "team-preload.js"]) assert.ok(/save:req=>ipcRenderer\.invoke\("team:save"/.test(fs.readFileSync(path.join(project, "content", ver, f), "utf8")), f);
const html = fs.readFileSync(path.join(project, "content", ver, "ui/team.html"), "utf8");
assert.ok(/id="save"/.test(html) && /id="savedHint"/.test(html), "組隊頁要有儲存按鈕");
assert.ok(/after:afterMode\(\)/.test(fs.readFileSync(path.join(project, "content", ver, "ui/tower.js"), "utf8")), "藏寶圖頁要記住用光後勾選");
console.log("ALL PASS test-sell-precious");

// 藏寶圖使用順序（1.1.20）：照稀有度挑最低／最高等
{
  const src = fs.readFileSync(path.join(project, "content", ver, "game-hook.js"), "utf8");
  const a = src.indexOf("    let pick = -1, info = null, best = null;"), b = src.indexOf("    if (pick < 0) {", a);
  assert.ok(a > 0 && b > a, "找不到出發挑圖");
  const TREASURE_MAPS = [10990, 10277, 10276, 10278];
  const bag = [[10277, 5], null, [10990, 3], [10278, 1], [10990, 7]];
  const run = (p) => new Function("bag", "j", "treasureIsMap", "treasureInfo", "TREASURE_MAPS", src.slice(a, b) + "return pick;")(bag, { pick: p, bad: new Set() }, (no) => TREASURE_MAPS.includes(no), () => ({ place: "X" }), TREASURE_MAPS);
  assert.equal(run(""), 0, "背包順序");
  assert.equal(run("low"), 2, "最低等先（同稀有度照背包順序）");
  assert.equal(run("high"), 3, "最高等先");
  const main = fs.readFileSync(path.join(project, "content", ver, "main.js"), "utf8");
  assert.ok(/treasureBegin\(p,c\.identify,c\.pick\)/.test(main) && /treasureCall\("start",\{identify,pick\}\)/.test(main), "main 要帶 pick");
  console.log("PASS 藏寶圖使用順序");
}

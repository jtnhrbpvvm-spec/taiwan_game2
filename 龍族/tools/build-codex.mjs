// 從龍族爬蟲抓下來的遊戲資料產生 codex-data.js（小百科、自動配點共用的資料）。
//
//   node tools/build-codex.mjs [爬蟲輸出資料夾]
//
// 沒給資料夾就用 C:\Users\a2095\Desktop\爬蟲\龍族爬蟲\raja-crawl 裡最新的一份。
// 遊戲改版時：先跑爬蟲，再跑這個，看輸出的差異。
//
// 讀法：直接 import 遊戲的 app/game-data-*.js（它是一般的 ES module，export 一堆資料表），
// 職業建議比例只在主程式 app/boot-*.js 裡，用程式長相找。
// game-data 的 export 名字是壓縮過的單一字母，每版可能換，所以每一張表都用「內容長相」找，不靠名字。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CRAWL = "C:\\Users\\a2095\\Desktop\\爬蟲\\龍族爬蟲\\raja-crawl";

function latestCrawl() {
  const audits = path.join(ROOT, "可行性測試");
  const roots = [CRAWL, ...(fs.existsSync(audits) ? fs.readdirSync(audits).filter(n=>n.startsWith("update-audit-")).map(n=>path.join(audits,n,"raja-crawl")) : [])].filter(p=>fs.existsSync(p));
  const dirs = roots.flatMap(base => fs.readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_") && fs.existsSync(path.join(base, d.name, "app")))
    .map((d) => ({ dir: path.join(base, d.name), t: fs.statSync(path.join(base, d.name)).mtimeMs })))
    .sort((a, b) => b.t - a.t);
  if (!dirs.length) throw new Error(`${CRAWL} 裡沒有爬蟲輸出`);
  return dirs[0].dir;
}

const dir = process.argv[2] || latestCrawl();
const appDir = path.join(dir, "app");
const pick = (re) => {
  const f = fs.readdirSync(appDir).find((n) => re.test(n));
  if (!f) throw new Error(`${appDir} 裡找不到 ${re}`);
  return path.join(appDir, f);
};
const gameDataFile = pick(/^game-data-.*\.js$/);
const bootFile = pick(/^boot-.*\.js$/);
const version="release-v1.3.5672";

const mod = await import(pathToFileURL(gameDataFile).href);
const values = Object.values(mod);
const find = (what, test) => {
  const hit = values.find((v) => { try { return test(v); } catch { return false; } });
  if (!hit) throw new Error(`遊戲資料裡找不到「${what}」，遊戲可能改版了`);
  return hit;
};

// ── 找資料表 ──
const STAT_KEYS = find("能力清單", (v) => Array.isArray(v) && v.length >= 10 && v[0] === "str" && v.includes("wsps"));
const ITEMS = find("道具表", (v) => Array.isArray(v) && v.length > 500 && v[0]?.itemNo !== undefined && v[0]?.need && v[0]?.classes);
const CLASSES = find("職業表", (v) => Array.isArray(v) && v.length === 5 && v[0]?.baseAbilities && v[0]?.id);
const CAPS = find("職業能力上限", (v) => v && !Array.isArray(v) && Array.isArray(v.mage) && v.mage[0]?.int >= 100 && v.mage[0]?.str !== undefined);
// （beta-v1.2.2989 多了一張同樣長相、數值很小的職業表，所以上限要求 int >= 100，才不會抓錯）
// 生活技能：製作技能 {skill,name,group,tool}、採集技能、配方 [號, 成品, 數量, 技能, 最低等級, 最高等級, k1, k2, 工具種類, 要學會, 材料[[道具,數量]]]
const CRAFT_SKILLS = find("製作技能", (v) => Array.isArray(v) && v.length >= 8 && v[0]?.skill !== undefined && v[0]?.group !== undefined && v[0]?.abilityFix !== undefined && v[0]?.resource === undefined);
const GATHER_SKILLS = find("採集技能", (v) => Array.isArray(v) && v[0]?.skill !== undefined && v[0]?.resource !== undefined && v[0]?.produceFix !== undefined);
const RECIPES = find("配方", (v) => Array.isArray(v) && v.length > 200 && Array.isArray(v[0]) && v[0].length === 11 && Array.isArray(v[0][10]));
const TOWNS = find("主城表", (v) => Array.isArray(v) && v[0]?.mapId && v[0]?.nation !== undefined && v[0]?.saveX !== undefined);
// 魔法表（法師、祭司各一張）：掛機設置要用 magicType 判斷互相覆蓋的魔法（21 保護、32 物理加攻、33 魔法增幅）和攻擊魔法（50～59）
const MAGIC = values.filter((v) => Array.isArray(v) && v.length > 10 && v.every((x) => x && typeof x === "object" && "magicType" in x && "spellType" in x)).flat();
if (MAGIC.length < 50) throw new Error("遊戲資料裡找不到「魔法表」，遊戲可能改版了");

// 職業建議比例（遊戲「能力」頁的「推薦」）：Va={warrior:{str:5,con:3,dex:2},…}
const boot = fs.readdirSync(appDir).filter((n) => /^(boot|session)-.*\.js$/.test(n)).map((n) => fs.readFileSync(path.join(appDir, n), "utf8")).join("\n");
const rec = boot.match(/=(\{warrior:\{[a-z]+:\d+(?:,[a-z]+:\d+)*\}(?:,[a-z]+:\{[a-z]+:\d+(?:,[a-z]+:\d+)*\})+\})/);
if (!rec) throw new Error("主程式裡找不到職業建議比例");
const RECOMMEND = Function(`return ${rec[1]}`)();

// ── 名稱（從遊戲主程式裡抄的固定字）──
const STAT_NAMES = { str: "力量", dex: "敏捷", con: "體質", wis: "智慧", int: "智力", cha: "魅力", movp: "移動力", endu: "耐力", mor: "道德", wsps: "魔法力量", luck: "運氣" };
// 裝備位置（wearAble）：遊戲 V={rightHand:2,leftHand:3,head:4,body:5,neck:6,shoes:7,unique:8,belt:9,twoHand:10}
const SLOTS = { 2: "單手武器", 10: "雙手武器", 3: "副手（盾、箭袋）", 4: "頭盔", 5: "盔甲、衣服", 6: "項鍊", 7: "鞋子", 8: "飾品" };
// 武器熟練（skillAbility - 88）
const SKILLS = ["徒手搏擊", "單手劍術", "箭術", "西洋劍術", "單手重型武器", "刺擊類武器", "棍術", "投擲類武器", "格檔術", "雙手劍術", "雙手重型武器", "冥思", "祈禱"];
const CLASS_KEY = { warrior: "warrior", rogue: "thief", archer: "archer", mage: "wizard", priest: "priest" }; // 道具 classes 欄位用的名字
const CLASS_ORDER = ["warrior", "rogue", "archer", "mage", "priest"];
const RESIST_NAMES = { poison: "毒", stone: "石化", magic: "魔法", fire: "火", ice: "冰", lightning: "電" };

// 國家：道具 need.nation 是三位數，百位＝nation 3、十位＝nation 4、個位＝nation 6（遊戲 Ts() 的判斷）
const nationTowns = {};
for (const t of TOWNS) (nationTowns[t.nation] ||= []).push(t.name);
const NATIONS = Object.fromEntries(Object.entries(nationTowns).map(([n, names]) => [n, names[0]]));
const nationOk = (code) => code === 0 ? null : [3, 4, 6].filter((n) => (n === 3 ? Math.trunc(code % 1000 / 100) : n === 4 ? Math.trunc(code % 100 / 10) : code % 10) !== 0);

// ── 使用遊戲主程式已調整的實際道具表 ──
// 含動態新增道具、世界王項鍊及見習者裝備；避免只複製底子而漏掉覆寫數值。
const tmp = fs.mkdtempSync(path.join(ROOT, "build", "codex-"));
let adjusted, runtimeSources, extras;
try {
  const nosFile=path.join(tmp,"nos.json"), srcFile=path.join(tmp,"src.json");
  fs.writeFileSync(nosFile,JSON.stringify(ITEMS.map(i=>i.itemNo)));
  const electron=createRequire(import.meta.url)("electron");
  const result=spawnSync(electron,[path.join(ROOT,"tools","build-sources.cjs"),dir,srcFile,nosFile],{stdio:"inherit",timeout:180000,windowsHide:true});
  if(result.status!==0||!fs.existsSync(srcFile+".items.json"))throw new Error("擷取遊戲執行時道具失敗");
  adjusted=JSON.parse(fs.readFileSync(srcFile+".items.json","utf8"));
  runtimeSources=JSON.parse(fs.readFileSync(srcFile,"utf8"));
  extras=JSON.parse(fs.readFileSync(srcFile+".extras.json","utf8"));
  if(adjusted.length<ITEMS.length||new Set(adjusted.map(i=>i.itemNo)).size!==adjusted.length)throw new Error("執行時道具表不完整或重複");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }

// 補回遊戲獨特能力說明，數值仍使用上面的執行時資料。
for (const u of extras.uniques || []) {
  const item=adjusted.find(i=>i.itemNo===u.no);
  if(item)item.uniqueInfo={power:u.power,effect:u.effect,base:u.base};
}

// ── 裝備 ──
const wearable = (e) => (e.type === 7 || e.hasEquipRow) && SLOTS[e.wearAble] !== undefined;
function classesOf(e) {
  if (e.type === 5 || e.type === 7 || e.itemKind === 16 || e.itemKind === 139) return CLASS_ORDER.slice();
  if (e.itemKind >= 122 && e.itemKind <= 137) return [CLASS_ORDER[e.classes.warrior]].filter(Boolean);
  return CLASS_ORDER.filter((c) => e.classes[CLASS_KEY[c]] !== 0);
}
const nonZero = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));

const items = adjusted.filter(wearable).map((e) => {
  const need = nonZero(e.need);
  const out = { no: e.itemNo, name: e.name, slot: e.wearAble, type: e.type, kind: e.itemKind };
  if (e.icon) out.icon = e.icon;
  if (e.type === 6 && e.skillAbility >= 88) out.skill = e.skillAbility - 88;
  if (e.type === 7) out.thrown = 1;
  for (const k of ["damage", "damageRandom", "hitRate", "ar", "defenseRate", "lifeMax", "manaMax", "divineMax", "weight", "maxDuration"]) if (e[k]) out[k] = e[k];
  if (e.mouseMRD > 1) out.skillNeed = e.mouseMRD;
  if (Object.keys(need).length) out.need = need;
  if (need.nation) { const ok = nationOk(need.nation); if (ok.length < 3) out.nations = ok; delete need.nation; if (!Object.keys(need).length) delete out.need; }
  const bonus = nonZero(e.bonus);
  if (Object.keys(bonus).length) out.bonus = bonus;
  const resist = nonZero(e.resist);
  if (Object.keys(resist).length) out.resist = resist;
  const cls = classesOf(e);
  if (cls.length !== CLASS_ORDER.length) out.classes = cls;
  if (e.uniqueInfo) out.unique = { power: e.uniqueInfo.power, effect: e.uniqueInfo.effect, base: adjusted.find((b) => b.itemNo === e.uniqueInfo.base)?.name };
  return out;
});

// ── 取得方式：用遊戲自己「如何取得」的函式算（tools/build-sources.cjs，開一個看不見的 Electron 跑爬蟲抓的遊戲）──
{
  const src = runtimeSources;
  for (const boss of extras.worldBosses || []) {
    const no = boss.rewardNo ?? boss.necklaceNo;
    if (Number.isInteger(no)) src[no] = { ...src[no], worldBoss: { name: boss.name, arena: boss.arena.name, note: "討伐結算時有機會獲得，獎勵寄至信箱。" } };
  }
  let n = 0;
  // 遊戲「如何取得」查不到、改由伺服器決定掉落的兩件（文字照官方 17raja.com/items/accessories/，遊戲自己算得到就用遊戲的）
  const SITE_SOURCES = {
    9997: "任何練功地圖的怪都有機會掉；黑暗洞窟3的閃電魔神機率最高（官網資料）",
    9998: "任何練功地圖的怪都有機會掉；螞蟻洞窟的死神騎士機率最高（官網資料）",
  };
  for (const [no, text] of Object.entries(SITE_SOURCES)) if (!src[no] || src[no].error || !Object.keys(src[no]).length) src[no] = { unique: text };
  for (const it of items) if (src[it.no] && !src[it.no].error) { it.src = src[it.no]; n++; }
  const bad = Object.entries(src).filter(([, v]) => v.error);
  if (bad.length) console.warn(`取得方式算失敗 ${bad.length} 件，例如 ${bad[0][0]}：${bad[0][1].error}`);
  console.log(`取得方式：${n} 件有，${items.length - n} 件遊戲沒有固定的取得方式`);
}

const classes = CLASSES.map((c) => ({
  id: c.id, name: c.name, base: c.baseAbilities, bonus: c.bonus,
  caps: CAPS[c.id], // [轉職階段 0..5] 各能力上限
  recommend: RECOMMEND[c.id] || {},
}));

// ── 分解（遊戲 beta-v1.2.2989 背包「分解」；分解視窗 ui/dismantle.html 用）──
// 設定只在主程式：{maxSlots, baseMin, baseMax, rarityMaterialMult[稀有度], upPercentByRarity[稀有度]=[跳檔%,…], tierLevels, pools[檔次]=[道具號…], scrap, sealPercentByRarity, sealMinLevel, sealPercentMax…}
// 實際抽什麼是伺服器決定的，這裡只是遊戲自己的設定表。
const DISMANTLE = (() => {
  const m = boot.match(/=\{(maxSlots:\d+,(?:autoDailyMax:[\de.]+,)?baseMin:[\d.]+,[^]*?),maxSell:/);
  if (!m || !/^[{}\w:,.[\]\s-]+$/.test(m[1])) throw new Error("主程式裡找不到分解設定（maxSlots…），遊戲可能改版了");
  const cfg = Function(`"use strict";return({${m[1]}})`)();
  for (const k of ["pools", "tierLevels", "rarityMaterialMult", "upPercentByRarity", "sealPercentByRarity"]) if (!Array.isArray(cfg[k])) throw new Error(`分解設定少了 ${k}`);
  // 印記：武器分解出 10059、其他 10058（遊戲 Vd(r)===1 ? Vo : Ho）
  const seal = boot.match(/([\w$]+)=(\d{5}),([\w$]+)=(\d{5}),[\w$]+=\[\[0,0\],\[100,1\]/);
  const names = Object.fromEntries(adjusted.map((e) => [e.itemNo, e.name]));
  return { ...cfg, seals: seal ? { weapon: Number(seal[2]), other: Number(seal[4]) } : null, itemNames: Object.fromEntries([...cfg.pools.flat(), ...(cfg.scrap || []), ...(seal ? [Number(seal[2]), Number(seal[4])] : [])].map((n) => [n, names[n] || `#${n}`])) };
})();
// 怪物名稱 → 最低等級（分解視窗「掉落怪物等級」參考用）
const MONSTERS = find("怪物表", (v) => Array.isArray(v) && v.length > 50 && v[0]?.tableLevelMin !== undefined && typeof v[0]?.name === "string");
const monsterLevels = {};
for (const mo of MONSTERS) if (mo.name && Number.isFinite(mo.levelMin)) monsterLevels[mo.name] = Math.min(monsterLevels[mo.name] ?? Infinity, mo.levelMin);

const data = {
  gameVersion: version,
  titles: extras.titles, worldBosses: extras.worldBosses,
  dismantle: DISMANTLE, monsterLevels,
  builtAt: new Date().toISOString().slice(0, 10),
  statKeys: STAT_KEYS, statNames: STAT_NAMES, slots: SLOTS, skills: SKILLS, resistNames: RESIST_NAMES,
  nations: NATIONS, classes, items,
  // 生活技能（ui/life.html、game-hook 的 lifeRun 用）
  craftSkills: CRAFT_SKILLS.map((s) => ({ skill: s.skill, name: s.name, group: s.group, tool: s.tool })),
  gatherSkills: GATHER_SKILLS.map((s) => ({ skill: s.skill, name: s.name, group: s.group, tool: s.tool })),
  // 魔法 → magicType（掛機設置：互相覆蓋的魔法、攻擊魔法）
  magicTypes: Object.fromEntries(MAGIC.map((m) => [m.id, m.magicType])),
  recipes: RECIPES.filter((r) => CRAFT_SKILLS.some((s) => s.skill === r[3])),
  // 工具種類（道具 itemKind）→ 名稱：配方要的工具（toolKind）、技能固定工具（tool）
  toolNames: Object.fromEntries([...new Set([...RECIPES.map((r) => r[8]), ...CRAFT_SKILLS.map((s) => s.tool), ...GATHER_SKILLS.map((s) => s.tool)].filter((k) => k > 0))]
    .map((k) => [k, (adjusted.find((e) => e.itemKind === k && e.type === 5) || adjusted.find((e) => e.itemKind === k))?.name || `工具${k}`])),
  itemKinds: Object.fromEntries(adjusted.filter((e) => e.type === 5).map((e) => [e.itemNo, e.itemKind])),
  // 全部道具的名稱（物品欄顯示用；遊戲函式接不到時的備用）
  itemNames: Object.fromEntries(adjusted.map((e) => [e.itemNo, e.name])),
};

const body = `// 自動產生（tools/build-codex.mjs，遊戲 ${version}），不要手改。小百科、自動配點共用。
(function (root) {
  "use strict";
  const data = ${JSON.stringify(data)};
  if (typeof module === "object" && module.exports) module.exports = data;
  else root.RajaCodex = data;
})(globalThis);
`;
const outFile = path.join(ROOT, "codex-data.js");
fs.writeFileSync(outFile, body);
console.log(`遊戲 ${version}：裝備 ${items.length} 件、職業 ${classes.length} 個 → ${outFile}（${(body.length / 1024).toFixed(0)} KB）`);
console.log("建議比例：", JSON.stringify(RECOMMEND));
// 網頁版小百科（GitHub 龍族資料夾的 龍族網頁版小百科.html）跟著更新

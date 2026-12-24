// 自動販售規則的整理（companion.js 每隻桌寵的規則、main.js「全部桌寵」的規則共用）。
// 一條規則：{kind:"item", no, name} 這種道具；{kind:"cat", cat, sub, label, rar} 商店分類的一整類（sub 空白＝整個大類）。
// rar（1.1.16，使用者 2026-12-17）：武器／防具整類只賣這幾種品階（遊戲的稀有度名稱），空的＝不分品階。
// keep（1.1.17，使用者 2026-12-17）：「保留不賣」規則，符合的（品項或整類＋品階）一律不賣，優先於販售規則。單件規則也可以帶 rar。
"use strict";
const codex = require("./codex-data");
const SELL_CATS = ["weapon", "armor", "mount", "potion", "material", "tool", "other"]; // mount＝坐騎鞍（1.1.17）
const SELL_RARITY = ["普通", "稀有", "高級", "傳說", "史詩", "獨特"]; // 獨特（1.1.21）：不分品階的整類規則不含獨特，要明確勾

function cleanRule(r) {
  const extra = (out, rarOk) => {
    const rar = rarOk && Array.isArray(r.rar) ? SELL_RARITY.filter((n) => r.rar.includes(n)) : [];
    if (rar.length && (rar.length < SELL_RARITY.length || !r.keep)) out.rar = rar; // 販售全勾也要留著，才知道有勾獨特
    if (r.keep) out.keep = true;
    if (r.precious && !r.keep) out.precious = true; // 1.1.20：這條規則來自有勾「允許販售貴重」的設定（主程式合併時加的）
    return out;
  };
  if (r?.kind === "item" && Number.isInteger(r.no) && r.no > 0 && r.no < 100000) return extra({ kind: "item", no: r.no, name: String(r.name || codex.itemNames?.[r.no] || r.no).slice(0, 40) }, true);
  if (r?.kind === "cat" && SELL_CATS.includes(r.cat)) {
    return extra({ kind: "cat", cat: r.cat, sub: typeof r.sub === "string" ? r.sub.slice(0, 30) : "", label: String(r.label || r.cat).slice(0, 60) }, r.cat === "weapon" || r.cat === "armor");
  }
  return null;
}
const ruleKey = (r) => `${r.keep ? "k" : ""}${r.precious ? "p" : ""}${r.kind === "item" ? `i${r.no}` : `c${r.cat}/${r.sub}`}${r.rar ? "/" + r.rar.join(",") : ""}`;
function cleanRules(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanRule).filter((r) => r && !seen.has(ruleKey(r)) && seen.add(ruleKey(r))).slice(0, 200);
}
const num = (v, min, max) => Math.max(min, Math.min(max, Math.floor(Number(v)) || 0));
/** 每隻桌寵自己的販售設定。 */
function cleanSell(s) {
  return { enabled: !!s?.enabled, rules: cleanRules(s?.rules), useGlobal: s?.useGlobal !== false, freeSlots: num(s?.freeSlots ?? 10, 0, 90), sellPrecious: !!s?.sellPrecious };
}
/** 全部桌寵共用的販售設定。 */
function cleanGlobal(g) {
  return { enabled: !!g?.enabled, rules: cleanRules(g?.rules), sellPrecious: !!g?.sellPrecious };
}

module.exports = { SELL_CATS, SELL_RARITY, cleanRule, cleanRules, ruleKey, cleanSell, cleanGlobal };

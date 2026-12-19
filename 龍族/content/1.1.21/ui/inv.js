"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const codex = window.RajaCodex;
const key = (id) => (id === null ? "null" : String(id));
const unkey = (k) => (k === "null" ? null : k);
const EQUIP_SHORT = ["武器", "盾牌", "頭盔", "鎧甲", "項鍊", "鞋子", "飾品", "飾品", "背部"]; // 跟遊戲背包的空格一樣（第 9 格背部＝披風／翅膀，遊戲 2026-12 新增）
const time = (t) => new Date(t).toLocaleTimeString("zh-TW", { hour12: false });

let latest = null, current = null; // current＝目前看的桌寵 key
const picked = new Map(); // slot → {slot, sig, name, n}（只對 current 那隻）

/** 裝備的基本能力（小百科資料）做成滑鼠提示。 */
function itemTip(it) {
  const c = codex?.items.find((x) => x.no === it.no);
  if (!c) return it.name;
  const parts = [it.name];
  if (c.damage) parts.push(`攻擊 ${c.damage}${c.damageRandom ? `+${c.damageRandom}` : ""}`);
  if (c.ar) parts.push(`AC ${c.ar}`);
  const need = Object.entries(c.need || {}).map(([k, v]) => `${codex.statNames[k] || ({ level: "等級", dualStep: "轉職", ws: "魔法力量", ps: "魔法力量", fame: "名聲", gender: "性別" })[k] || k} ${v}`);
  if (need.length) parts.push(`需求：${need.join("、")}`);
  return parts.join("\n");
}
const amount = (it) => (it.n > 1 ? `×${it.n.toLocaleString()}` : "");

function renderTabs(st) {
  if (!current || !st.pets.some((p) => key(p.accountId) === current)) current = key(st.pets[0]?.accountId ?? null);
  $("tabs").replaceChildren(...st.pets.map((p) => {
    const b = document.createElement("button");
    b.textContent = `${p.name || "（未登入）"}${p.level ? ` Lv.${p.level}` : ""}`;
    b.title = p.label;
    b.className = key(p.accountId) === current ? "on" : "";
    b.onclick = () => { if (current !== key(p.accountId)) { current = key(p.accountId); picked.clear(); closeMenu(); render(latest); } };
    return b;
  }));
}

const grids = {
  left: createItemGrid($("eq-left"), { col: true, where: "equip" }),
  right: createItemGrid($("eq-right"), { col: true, where: "equip" }),
  back: createItemGrid($("eq-back"), { col: true, where: "equip" }),
  bag: createItemGrid($("bag-grid"), { where: "bag", onClick: (r, cell) => clickItem(r.key, cell) }),
};
let focusSlot = null; // 背包最近點的那格（跳出選單的那格）
const figures = new Map(); // 桌寵 → { key, html }
const figureRoot = $("figure").attachShadow({ mode: "open" });
/** 立繪：換桌寵、換裝備才重畫。 */
async function renderFigure(p) {
  const k = key(p.accountId), sig = JSON.stringify(p.inv.equip.map((it) => it && it.sig));
  let f = figures.get(k);
  if (!f) figures.set(k, (f = {}));
  if (f.sig !== sig && !f.busy && window.invApi.figure && Date.now() - (f.at || 0) > 5000) {
    f.busy = true; f.at = Date.now();
    try { const r = await window.invApi.figure(p.accountId); if (r?.html) { f.html = r.html; f.sig = sig; } } catch {} finally { f.busy = false; }
  }
  if (current === k && figureRoot.host.dataset.html !== (f.html ? k + sig : "")) {
    figureRoot.host.dataset.html = f.html ? k + sig : "";
    figureRoot.innerHTML = `<style>span{display:block}:host>span{display:flex;justify-content:center;align-items:flex-end;filter:drop-shadow(0 6px 6px #0009)}img{height:100%;width:auto;max-width:100%;object-fit:contain;image-rendering:pixelated}[data-hero-figure=portrait]>span{border-radius:50%;overflow:hidden;background:#0009}</style>${f.html || ""}`;
  }
}
const CLASS_NAMES = Object.fromEntries((codex?.classes || []).map((c) => [c.id, c.name]));
function renderInv(p) {
  const ready = !!p && p.status === "ingame" && !!p.inv;
  $("inv-body").hidden = !ready;
  if (!p) { $("inv-head").textContent = "沒有開著的桌寵。"; return; }
  if (!ready) { $("inv-head").innerHTML = `<span class="warn">${esc(p.label)} 還沒進到遊戲，進遊戲後會顯示物品欄。</span>`; return; }
  const bag = p.inv.bag.filter(Boolean);
  // 背包換了內容（撿到、用掉）：選的格子內容不一樣就取消選擇
  for (const [slot, it] of picked) if (!bag.some((b) => b.slot === slot && b.sig === it.sig)) picked.delete(slot);
  const where = p.dead ? `<span class="bad">倒下中</span>` : p.town ? "在主城" : "在練功地圖";
  $("inv-head").innerHTML = `${esc(p.name)}（${esc(p.label)}）・${where}${p.watching ? `・<span class="warn">遊戲視窗開著</span>` : ""}　金幣 <b style="color:#f2d9a6">${p.inv.gold.toLocaleString()}</b>`;
  const eq = (i) => { const it = p.inv.equip[i]; return { key: `e${i}`, label: EQUIP_SHORT[i], ...(it ? { sig: it.sig, name: it.name, n: it.n, tip: itemTip(it) } : {}) }; };
  grids.left.render(p.accountId, [0, 1, 2, 3].map(eq));
  grids.right.render(p.accountId, [4, 5, 6, 7].map(eq));
  grids.back.render(p.accountId, p.inv.equip.length > 8 ? [eq(8)] : []); // 舊版遊戲沒有背部格就不顯示
  $("hero-name").textContent = p.name || "";
  $("hero-class").textContent = `Lv ${p.level ?? "?"}　${CLASS_NAMES[p.classId] || ""}`;
  renderFigure(p);
  $("bag-count").textContent = `${bag.length}／${p.inv.bag.length} 格・點物品選要做什麼`;
  grids.bag.render(p.accountId, p.inv.bag.map((it, i) => {
    if (!it) return { key: i };
    const hit = ruleHit(p, it.no), hard = it.tags.some((x) => /^\+\d+$/.test(x) || /^G\d+$/.test(x)), keep = hit && it.tags.length && (hit !== 2 || hard); // +強化、G2 以上一律不賣
    return { key: i, sig: it.sig, name: it.name, n: it.n, tip: `${itemTip(it)}${it.tags.length ? `\n${it.tags.join("・")}` : ""}`, sel: picked.has(i), focus: focusSlot === i,
      mark: hit && !keep ? "賣" : "", note: keep ? "符合販售規則，但貴重不賣" : hit ? "會自動賣" : "" };
  }));
  // 選單開著時那格換了東西：關掉
  if (focusSlot !== null && p.inv.bag[focusSlot]?.sig !== focusSig) closeMenu();
}
// ── 點背包物品：跳出「與玩家交易／自動販售／存倉」，按了右邊跳到那一頁 ──
let focusSig = "";
function closeMenu() {
  window.itemTipOff = false;
  $("itemmenu").hidden = true;
  if (focusSlot === null) return;
  focusSlot = null; focusSig = "";
  if (latest) render(latest);
}
function clickItem(slot, cell) {
  const p = curPet(), it = p?.inv?.bag[slot];
  if (!it) return;
  // 在「指定交易」頁：點一下就是加選／取消，方便一次選很多件
  if (tabNow() === "trade") { togglePick(slot, it, !picked.has(slot)); closeMenu(); render(latest); return; }
  if (tabNow() === "warehouse") window.WarehouseUI?.choose(slot, it.sig);
  focusSlot = slot; focusSig = it.sig;
  const m = $("itemmenu");
  m.innerHTML = `<div class="name">${esc(it.name)}${it.n > 1 ? ` <span class="muted">×${it.n.toLocaleString()}</span>` : ""}</div>` +
    `<button type="button" role="menuitem" data-go="trade">與玩家交易</button><button type="button" role="menuitem" data-go="sell">自動販售</button><button type="button" role="menuitem" data-go="warehouse">存倉</button>`;
  m.hidden = false;
  window.itemTipOff = true; // 選單開著時不跳裝備卡片，免得蓋住
  const c = cell.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(8, c.right + 6 + w <= innerWidth ? c.right + 6 : c.left - 6 - w)}px`;
  m.style.top = `${Math.max(8, Math.min(c.top, innerHeight - h - 8))}px`;
  render(latest);
}
function togglePick(slot, it, on) {
  if (!on) picked.delete(slot);
  else if (picked.size < 20) picked.set(slot, { slot, sig: it.sig, name: it.name, n: it.n });
}
$("itemmenu").addEventListener("click", (e) => {
  const go = e.target.dataset?.go, slot = focusSlot, it = slot === null ? null : curPet()?.inv?.bag[slot];
  if (!go || !it) return;
  togglePick(slot, it, go === "trade"); // 改做別的事就不留在交易清單
  closeMenu();
  showTab(go);
  if (go === "sell") pickSell(it);
  else if (go === "warehouse") window.WarehouseUI?.choose(slot, it.sig);
  render(latest);
  const box = $(go === "warehouse" ? "warehouse-put-box" : go === "sell" ? "sell-add" : "pane-trade").closest("section") || $("pane-trade").querySelector("section");
  box.scrollIntoView({ block: "nearest" });
  box.classList.remove("flash"); void box.offsetWidth; box.classList.add("flash");
});
document.addEventListener("pointerdown", (e) => { if (!$("itemmenu").hidden && !e.composedPath().includes($("itemmenu")) && !e.composedPath().includes($("bag-grid"))) closeMenu(); });
addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
$("left").addEventListener("scroll", () => { if (!$("itemmenu").hidden) closeMenu(); });

function renderTrade(st, p) {
  const others = st.pets.filter((x) => key(x.accountId) !== current);
  const sel = $("to");
  const want = sel.value;
  sel.replaceChildren(...(others.length ? others.map((x) => new Option(`${x.name || "（未登入）"}${x.level ? ` Lv.${x.level}` : ""}・${x.label}`, key(x.accountId))) : [new Option("（要再開一隻桌寵）", "")]));
  if ([...sel.options].some((o) => o.value === want)) sel.value = want;
  $("goldHave").textContent = p?.inv ? `（有 ${p.inv.gold.toLocaleString()}）` : "";
  $("picked").innerHTML = picked.size ? `要給的物品（${picked.size} 格）：<br />${[...picked.values()].map((it) => `<div>・${esc(it.name)}${it.n > 1 ? ` ×${it.n}` : ""}</div>`).join("")}` : "還沒選物品。";
  const t = st.trade;
  $("go").disabled = !!t || !others.length;
  $("cancel").hidden = !t;
  if (t) {
    const g = st.pets.find((x) => key(x.accountId) === key(t.fromId)), r = st.pets.find((x) => key(x.accountId) === key(t.toId));
    const step = (x) => (x?.trade?.id === t.id ? esc(x.trade.step) : "準備中");
    $("now").innerHTML = `<b>${esc(t.fromName)}</b> → <b>${esc(t.toName)}</b>：${t.items.map((i) => esc(i.label)).join("、") || "（沒有物品）"}${t.gold ? `、金幣 ${t.gold.toLocaleString()}` : ""}<br />` +
      `${esc(t.fromName)}：${step(g)}<br />${esc(t.toName)}：${step(r)}<br /><span class="muted">${time(t.startedAt)} 開始</span>`;
  } else $("now").textContent = "沒有進行中的交易。";
  const lines = st.pets.flatMap((x) => (x.log || []).map((l) => `${l.slice(0, 8)} [${x.name || x.label}] ${l.slice(9)}`)).sort().reverse();
  $("log").textContent = lines.join("\n");
  $("hist").innerHTML = st.history.length ? st.history.map((h) => `<div><span class="${h.result === "ok" ? "ok" : h.result === "canceled" ? "muted" : "bad"}">${h.result === "ok" ? "成功" : h.result === "canceled" ? "取消" : "失敗"}</span>　${time(h.at)}　${esc(h.from)} → ${esc(h.to)}：${h.items.map(esc).join("、") || "（沒有物品）"}${h.gold ? `、金幣 ${h.gold.toLocaleString()}` : ""}${h.result === "ok" ? "" : `（${esc(h.text)}）`}</div>`).join("") : "（還沒有）";
}

// ── 自動販售 ──
let catalog = null, catMap = new Map(); // 道具編號 → [名稱, 大類, 小類]
const scope = () => document.querySelector("input[name=scope]:checked").value; // "global" | "pet"
const curPet = () => latest?.pets.find((x) => key(x.accountId) === current);
/** 這隻實際會用的規則有沒有包含這種道具（顯示「會自動賣」用；實際賣不賣還要看貴重、鎖定）。 */
function ruleHit(p, no) {
  if (!p || !latest) return false;
  // 規則帶 precious＝來源設定有勾「允許販售貴重」（1.1.20）
  const mark = (rules, on) => (rules || []).map((r) => (on && !r.keep ? { ...r, precious: true } : r));
  const rules = [...(p.sell?.enabled ? mark(p.sell.rules, p.sell.sellPrecious) : []), ...(latest.sellGlobal?.enabled && p.sell?.useGlobal ? mark(latest.sellGlobal.rules, latest.sellGlobal.sellPrecious) : [])];
  const c = catMap.get(no);
  const match = (r) => (r.kind === "item" ? r.no === no : !!c && c[1] !== "potion" && r.cat === c[1] && (!r.sub || r.sub === c[2]));
  if (rules.some((r) => r.keep && !r.rar && match(r))) return false; // 保留不賣（不分品階）
  // 獨特（c[3]，1.1.21）：整類規則要明確勾「獨特」才會賣
  const uniOk = (r) => !c || !c[3] || (r.rar && r.rar.length ? r.rar.includes("獨特") : r.kind === "item");
  const hits = rules.filter((r) => !r.keep && match(r) && uniOk(r));
  return !hits.length ? 0 : hits.some((r) => r.precious) ? 2 : 1; // 2＝貴重的也會賣
}
function cfgNow() {
  const p = curPet();
  return scope() === "global" ? latest.sellGlobal : p?.sell;
}
async function saveCfg(cfg) {
  const r = await window.invApi.sellSet(scope() === "global" ? "global" : current, cfg);
  $("sell-msg").className = r?.error ? "hint bad" : "hint ok";
  $("sell-msg").textContent = r?.error || "已儲存";
  render(await window.invApi.get());
}
function addRule(rule) {
  const cfg = cfgNow();
  if (!cfg) return;
  saveCfg({ ...cfg, enabled: true, rules: [...cfg.rules, rule] }); // 加了規則就是要用：順便打開這個範圍
}
function fillCats() {
  const catSel = $("cat");
  if (!catalog) { catSel.replaceChildren(new Option("（遊戲連上後才有分類清單）", "")); $("sub").replaceChildren(); $("item").replaceChildren(); return; }
  if (!catSel.options.length || catSel.options[0].value === "") catSel.replaceChildren(...Object.entries(catalog.cats).map(([k, v]) => new Option(v, k)));
  fillSubs();
}
function fillSubs() {
  const cat = $("cat").value;
  const subs = [...new Set(catalog.items.filter((r) => r[2] === cat && r[3]).map((r) => r[3]))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
  $("sub").replaceChildren(new Option(subs.length ? "（整個大類）" : "—", ""), ...subs.map((s) => new Option(s, s)));
  $("sub").disabled = !subs.length;
  fillItems();
}
/** 武器、防具才顯示品階勾選（1.1.16 整類；1.1.17 單一品項也可以，給「保留不賣」用）。 */
function showRar() {
  const on = ($("cat").value === "weapon" || $("cat").value === "armor") && !!$("item").value;
  $("rar-row").hidden = !on; $("rar-hint").hidden = !on;
}
function fillItems() {
  const cat = $("cat").value, sub = $("sub").value;
  const list = catalog.items.filter((r) => r[2] === cat && (!sub || r[3] === sub)).sort((a, b) => a[1].localeCompare(b[1], "zh-Hant"));
  const all = cat === "potion" ? [] : [new Option(`（這一類全部，共 ${list.length} 種）`, "all")];
  $("item").replaceChildren(...all, ...list.map((r) => new Option(r[1], String(r[0]))));
  showRar();
}
function renderSell(st) {
  const p = curPet();
  $("scope-name").textContent = p ? p.name || p.label : "";
  const g = scope() === "global", cfg = cfgNow();
  const opts = $("scope-opts");
  if (!cfg) { opts.innerHTML = `<div class="warn">這隻桌寵還沒準備好。</div>`; $("rules").textContent = ""; return; }
  const sig = JSON.stringify([g, cfg, current]);
  if (opts.dataset.sig !== sig) {
    opts.dataset.sig = sig;
    opts.innerHTML = g
      ? `<div class="row"><label><input type="checkbox" data-k="enabled" ${cfg.enabled ? "checked" : ""} /> 啟用「全部桌寵」的規則</label></div><div class="row"><label><input type="checkbox" data-k="sellPrecious" ${cfg.sellPrecious ? "checked" : ""} /> <span class="warn">稀有、追蹤詞綴等「貴重」的也賣（只管「全部桌寵」的規則；+強化、G2 以上一律不賣）</span></label></div><div class="hint">每隻桌寵可以在「只有這隻」裡取消套用全部桌寵的規則。</div>`
      : `<div class="row"><label><input type="checkbox" data-k="enabled" ${cfg.enabled ? "checked" : ""} /> 啟用這隻自己的規則</label></div>
         <div class="row"><label><input type="checkbox" data-k="useGlobal" ${cfg.useGlobal ? "checked" : ""} /> 也套用「全部桌寵」的規則${st.sellGlobal.enabled ? "" : `<span class="muted">（全部桌寵的規則目前沒開）</span>`}</label></div>
         <div class="row">背包剩 <input type="number" data-k="freeSlots" min="0" max="90" value="${cfg.freeSlots}" style="width:70px" /> 格以下就回城賣<span class="muted">（平常在練功地圖直接賣，遊戲不讓就地賣時才回城）</span></div>
         <div class="row"><label><input type="checkbox" data-k="sellPrecious" ${cfg.sellPrecious ? "checked" : ""} /> <span class="warn">稀有、追蹤詞綴等「貴重」的也賣（只管這隻自己的規則；+強化、G2 以上一律不賣）</span></label></div>`;
  }
  $("rules-title").textContent = g ? "全部桌寵的規則" : `${p.name || p.label} 自己的規則`;
  $("rules").innerHTML = cfg.rules.length ? cfg.rules.map((r, i) => `<div><span>${r.keep ? '<span class="keeptag">保留不賣</span>' : ""}${r.kind === "item" ? esc(r.name) + (r.rar && r.rar.length ? `（${r.keep ? "" : "只賣"}${esc(r.rar.join("、"))}）` : "") : `<b>${esc(r.label)}</b>（${r.rar && r.rar.length ? (r.keep ? "" : "只賣") + esc(r.rar.join("、")) : "整類"}）`}</span><button type="button" class="small" data-del="${i}">移除</button></div>`).join("") : "（沒有）";
  const now = p?.sellNow;
  $("sell-now").innerHTML = !p || p.status !== "ingame" ? "遊戲還沒連上。" :
    `背包空格 ${now?.free ?? "?"} 格・實際套用 ${p.sellActive} 條規則<br />` +
    (now?.count ? `現在符合、會賣的：${now.count} 件（約 ${now.gold.toLocaleString()} 金幣）<br /><span class="muted">${now.names.map(esc).join("、")}${now.count > now.names.length ? "…" : ""}</span>` : "背包裡現在沒有要賣的。") +
    (now?.precious ? `<br /><span class="warn">符合規則但「貴重」不賣：${now.precious} 件</span>（要賣請勾上面的「貴重的也賣」）<br /><span class="muted">${(now.preciousNames || []).map(esc).join("、")}${now.precious > (now.preciousNames || []).length ? "…" : ""}</span>` : "") +
    (now?.error ? `<br /><span class="bad">上次沒賣成：${esc(now.error)}</span>` : "");
}

function render(st) {
  latest = st;
  renderTabs(st);
  const p = st.pets.find((x) => key(x.accountId) === current);
  renderInv(p);
  renderTrade(st, p);
  renderSell(st);
  window.WarehouseUI?.update(p,!$("pane-warehouse").hidden);
}
/** 自動販售頁帶入這件物品（範圍選好再按「加入」）。 */
function pickSell(it) {
  const c = catMap.get(it.no), msg = $("sell-msg");
  if (!c) { msg.className = "hint bad"; msg.textContent = catalog ? `遊戲的販售分類裡沒有「${it.name}」，不能設定自動販售` : "遊戲連上後才有分類清單，請稍後再試"; return; }
  $("cat").value = c[1]; fillSubs();
  $("sub").value = c[2] || ""; fillItems();
  $("item").value = String(it.no);
  const has = (cfgNow()?.rules || []).some((x) => x.kind === "item" && x.no === it.no);
  msg.className = "hint warn";
  msg.textContent = has ? `「${c[0]}」已經在${scope() === "global" ? "全部桌寵" : "這隻"}的規則裡` : `已帶入「${c[0]}」：選好上面的規則範圍，按「加入販售」就會自動賣，按「保留不賣」就一律不賣、也不會被自動分解`;
}
// 右邊分頁：指定交易／自動販售／倉庫
const tabNow = () => [...$("rtabs").children].find((b) => b.classList.contains("on"))?.dataset.tab;
function showTab(t) {
  for (const b of $("rtabs").children) b.classList.toggle("on", b.dataset.tab === t);
  $("pane-trade").hidden = t !== "trade";
  $("pane-sell").hidden = t !== "sell";
  $("pane-warehouse").hidden = t !== "warehouse";
  window.WarehouseUI?.update(curPet(),t==="warehouse",true);
}
$("rtabs").addEventListener("click", (e) => { if (e.target.dataset?.tab) { closeMenu(); showTab(e.target.dataset.tab); } });
for (const r of document.querySelectorAll("input[name=scope]")) r.addEventListener("change", () => latest && renderSell(latest));
$("scope-opts").addEventListener("change", (e) => {
  const k = e.target.dataset?.k;
  if (!k) return;
  const cfg = cfgNow();
  saveCfg({ ...cfg, [k]: e.target.type === "checkbox" ? e.target.checked : Number(e.target.value) || 0 });
});
$("cat").addEventListener("change", fillSubs);
$("sub").addEventListener("change", fillItems);
$("item").addEventListener("change", showRar);
function addFromForm(keep) {
  if (!catalog) return;
  const cat = $("cat").value, sub = $("sub").value, v = $("item").value;
  const rar = !$("rar-row").hidden ? [...document.querySelectorAll("#rar-row input:checked")].map((x) => x.dataset.rar) : [];
  const extra = { ...(rar.length ? { rar } : {}), ...(keep ? { keep: true } : {}) };
  if (v === "all") addRule({ kind: "cat", cat, sub, label: `${catalog.cats[cat]}${sub ? `＞${sub}` : ""}`, ...extra });
  else if (v) addRule({ kind: "item", no: Number(v), name: $("item").selectedOptions[0].text, ...extra });
}
$("add").addEventListener("click", () => addFromForm(false));
$("keep").addEventListener("click", () => addFromForm(true)); // 保留不賣（1.1.17，使用者 2026-12-17）
$("rules").addEventListener("click", (e) => {
  const i = e.target.dataset?.del;
  if (i === undefined) return;
  const cfg = cfgNow();
  saveCfg({ ...cfg, rules: cfg.rules.filter((_, k) => k !== Number(i)) });
});
async function loadCatalog() {
  catalog = await window.invApi.catalog();
  catMap = new Map((catalog?.items || []).map((r) => [r[0], [r[1], r[2], r[3], r[4]]]));
  fillCats();
}
loadCatalog();
setInterval(() => { if (!catalog) loadCatalog(); }, 10000);

$("clear").addEventListener("click", () => { picked.clear(); latest && render(latest); });
$("go").addEventListener("click", async () => {
  const r = await window.invApi.trade({ fromId: unkey(current), toId: unkey($("to").value), items: [...picked.values()].map(({ slot, sig }) => ({ slot, sig })), gold: Number($("gold").value) || 0 });
  $("msg").className = r?.error ? "bad" : "ok";
  $("msg").textContent = r?.error || "已開始";
  if (!r?.error) { picked.clear(); $("gold").value = 0; }
  render(await window.invApi.get());
});
$("cancel").addEventListener("click", async () => { await window.invApi.cancel(); render(await window.invApi.get()); });
window.invApi.onStatus(render);
window.invApi.get().then(render);

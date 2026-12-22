"use strict";
// 裝備強化視窗（使用者 2026-12-06）：身上的裝備，強化、提升稀有度全自動；洗鍊可指定詞綴種類，升階可指定目標；重擲品質按一次做一次。
// 資料從桌寵的遊戲視窗來（game-hook.js 的 __rajaPetForge：遊戲自己算的成功率、材料），按鈕送跟遊戲裝備頁一樣的封包。
const $ = (id) => document.getElementById(id);
const api = window.forgeApi;
const RAR = ["普通", "稀有", "高級", "史詩"];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const money = (n) => (n >= 1e4 ? `${Math.floor(n / 1e4).toLocaleString()} 萬` : Number(n || 0).toLocaleString());
let info = null, pick = null, filledFor = "", submitting = false; // pick＝{ bag, slot }：身上（bag false）或背包那一格
const EQUIP_SHORT = ["武器", "盾牌", "頭盔", "鎧甲", "項鍊", "鞋子", "飾品", "飾品", "背部"]; // 跟遊戲背包的空格一樣（第 9 格背部＝披風／翅膀）
// 選中那件的完整資料（遊戲那邊照 pick 算好送回來）；格子換了東西就當沒選
const gearAt = () => { const p = info?.pick; return p && pick && p.bag === pick.bag && p.slot === pick.slot ? p : null; };
// 跟遊戲卡片一樣顯示實際數值，後面附可洗區間與品質；舊資料（沒有 text）退回只顯示品質
const affText = (a) => `${a.greater ? "★ " : ""}${a.text
  ? `${a.text}${a.fixed ? "（固定）" : a.range ? `（${a.range}・品質 ${a.q}%）` : `（品質 ${a.q}%）`}`
  : `${a.name} ${a.fixed ? "（固定）" : `品質 ${a.q}%`}`}`;

// ── 裝備欄＋物品欄（遊戲自己的格子圖示、滑鼠移上去是遊戲的裝備卡片） ──
const choose = (bag, r) => { const c = (bag ? info?.bagCells : info?.equip)?.[Number(r.key.slice(1))]; if (!c?.gear) return; pick = { bag, slot: c.slot, sig: c.sig }; filledFor = ""; refresh(); };
const grids = {
  left: createItemGrid($("eq-left"), { col: true, where: "equip", onClick: (r) => choose(false, r) }),
  right: createItemGrid($("eq-right"), { col: true, where: "equip", onClick: (r) => choose(false, r) }),
  back: createItemGrid($("eq-back"), { col: true, where: "equip", onClick: (r) => choose(false, r) }),
  bag: createItemGrid($("bag-grid"), { where: "bag", onClick: (r) => choose(true, r) }),
};
const figureRoot = $("figure").attachShadow({ mode: "open" });
let figureSig = null, figureAt = 0;
async function renderFigure() {
  const sig = JSON.stringify((info?.equip || []).map((c) => c.sig || ""));
  if (sig === figureSig || Date.now() - figureAt < 5000) return;
  figureAt = Date.now();
  try {
    const r = await window.invApi.figure();
    if (r?.html === undefined) return;
    figureSig = sig;
    figureRoot.innerHTML = `<style>span{display:block}:host>span{display:flex;justify-content:center;align-items:flex-end;height:100%;filter:drop-shadow(0 6px 6px #0009)}img{height:100%;width:auto;max-width:100%;object-fit:contain;image-rendering:pixelated}[data-hero-figure=portrait]>span{border-radius:50%;overflow:hidden;background:#0009}</style>${r.html || ""}`;
  } catch {}
}
// 跟遊戲定位使用相同規則：原詞綴保留時，整理換格／稀有度新增詞綴仍是指定的那件。
function priorityMatches(p, wanted) {
  if (!p || !wanted || p.bag !== !!wanted.bag) return false;
  if (!wanted.bag) return p.slot === wanted.slot;
  try {
    const a = JSON.parse(wanted.sig), b = JSON.parse(p.sig);
    return Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a.slice(6, 10).every((v, i) => !v || b[6 + i] === v);
  } catch { return false; }
}
// 優先升級的那件在哪一格；找不到背包主件時不把「優」標到已被別件佔用的舊格。

function priorityAt() {
  if (!fp) return null;
  const p = info?.fuse?.priority;
  if (priorityMatches(p, fp)) return { bag: p.bag, slot: p.slot };
  if (!fp.bag) return fp.sig || fp.name || fp.enabled ? { bag: false, slot: fp.slot } : null;
  const cells = info?.bagCells || [];
  const same = c => c?.gear && priorityMatches({ bag: true, slot: c.slot, sig: c.sig }, fp);
  const c = same(cells[fp.slot]) ? cells[fp.slot] : cells.find(same);
  return c ? { bag: true, slot: c.slot } : null;
}

function cellRow(c, bag, label) {
  const on = !!pick && !pick.missing && pick.bag === bag && pick.slot === c.slot;
  if (!c.sig) return { key: `${bag ? "b" : "e"}${c.slot}`, label };
  const pr = priorityAt(), isPri = !!pr && pr.bag === bag && pr.slot === c.slot;
  return { key: `${bag ? "b" : "e"}${c.slot}`, sig: c.sig, name: `${c.enhance ? `+${c.enhance} ` : ""}${c.name}`, n: 1, tip: c.name,
    focus: on, sel: on, dim: !c.gear, mark: c.damaged ? "壞" : isPri ? "優" : "" };
}

// ── 掛機自動合成（使用者 2026-12-06：從「補給、合成與配點」整個搬過來；勾了、改了就自動記住） ──
let fp = null, fuseFilled = false, fuseSaving = Promise.resolve(), savedTimer = 0, fuseRevision = 0;
function fillFuse() {
  const f = info?.fuse;
  if (!f) return;
  if (!fuseFilled) {
    fuseFilled = true;
    (f.fuse || []).forEach((x, i) => { $(`f${i}-on`).checked = !!x.enabled; $(`f${i}-n`).value = x.count; });
    $("fp-on").checked = !!f.fusePriority?.enabled;
    $("fp-target").value = String(f.fusePriority?.target || 3);
    fp = f.fusePriority ? { ...f.fusePriority } : null;
  }
  const p = f.priority, found = priorityMatches(p, fp);
  const name = found ? p.name : fp?.name;
  $("fp-name").textContent = fp && (fp.name || fp.sig || fp.enabled) ? `${fp.bag ? "背包" : `身上・${EQUIP_SHORT[fp.slot] || ""}`}${name ? `：${name}` : ""}${found ? `（${RAR[p.rarity] || ""}）` : ""}` : "（還沒指定）";
  $("fp-name").className = found ? `r${p.rarity}` : "";
  $("fp-info").textContent = found ? `　目前可用材料 ${p.have}／${p.need} 件，成功率 ${p.rate}%。` : fp?.bag && fp.sig && info?.ok && !priorityAt() ? "　背包裡找不到指定的那件（賣掉、合成掉或拿去當材料了），請重新指定。" : "";
  const parts = [];
  if (info?.ok && !f.fuseOk) parts.push("這一版遊戲找不到合成要用的函式，自動合成停用。");
  if (f.fusable) parts.push(`目前可合：普通 ${f.fusable[0]} 件、稀有 ${f.fusable[1]} 件、高級 ${f.fusable[2]} 件`);
  $("af-state").textContent = parts.join("　");
  showFuseSkip(f.fuseSkipped);
}
function saveFuse() {
  const revision = fuseRevision;
  const fuse = [0, 1, 2].map((i) => ({ enabled: $(`f${i}-on`).checked, count: Math.min(96, Math.max(5, Number($(`f${i}-n`).value) || 5)) }));
  const fusePriority = { enabled: $("fp-on").checked, bag: !!fp?.bag, slot: fp?.slot ?? 0, sig: fp?.sig || "", name: fp?.name || "", target: Number($("fp-target").value) || 3 };
  fuseSaving = fuseSaving.catch(() => false).then(async () => {
    if (revision !== fuseRevision) return false;
    const r = await api.fuseSet({ fuse, fusePriority }).catch(() => null);
    if (revision !== fuseRevision) return false;
    if (!r?.ok || r?.stale || r?.error) { $("af-saved").textContent = r?.error || "指定沒有儲存成功，請重試"; return false; }
    if (info?.fuse) { info.fuse.fuse = fuse; info.fuse.fusePriority = fusePriority; }
    $("af-saved").textContent = "已自動記住";
    clearTimeout(savedTimer); savedTimer = setTimeout(() => ($("af-saved").textContent = ""), 1500);
    return true;
  });
  return fuseSaving;
}
for (const i of [0, 1, 2]) {
  $(`f${i}-on`).addEventListener("change", saveFuse);
  $(`f${i}-n`).addEventListener("change", () => { $(`f${i}-n`).value = Math.min(96, Math.max(5, Number($(`f${i}-n`).value) || 5)); saveFuse(); });
}
// 啟用時明確指定目前選中的裝備；瀏覽其他格子不會重設既有目標。
function selectPriority() {
  const g = gearAt();
  const c = g && (g.bag ? info?.bagCells : info?.equip)?.[g.slot];
  if (!g || !c?.sig || c.sig !== g.sig) { $("af-saved").textContent = "請先選一件裝備，等資料載入完成後再指定"; return false; }
  if (g.rarity >= 3) { $("af-saved").textContent = "這件已是史詩，不需要提升稀有度"; return false; }
  fp = { bag: g.bag, slot: g.slot, sig: c.sig, name: g.name };
  $("fp-on").checked = true;
  if (Number($("fp-target").value) <= g.rarity) $("fp-target").value = "3";
  const chosen = fp;
  saveFuse().then(ok => {
    if (fp !== chosen) return; // 已切換角色或另選目標時，不覆寫新畫面
    if (!ok) fuseFilled = false; // 儲存失敗時還原真正已儲存的目標與勾選
    render();
  });
  render();
  return true;
}
$("fp-on").addEventListener("change", () => {
  if ($("fp-on").checked) { if (!selectPriority()) $("fp-on").checked = false; }
  else { saveFuse(); render(); }
});
$("fp-pick").addEventListener("click", selectPriority);
$("fp-target").addEventListener("change", saveFuse);
// 背包裡沒進自動合成的裝備（名稱含前綴）和原因，可搜尋
let fuseSkipRows = [];
function renderFuseSkip() {
  const q = $("fuse-skip-q").value.trim();
  const rows = fuseSkipRows.filter((r) => !q || r.name.includes(q) || r.why.includes(q));
  $("fuse-skip-list").replaceChildren(...rows.map((r) => el("div", { textContent: `${r.name}${r.rarity ? `（${r.rarity}）` : ""}${r.n > 1 ? ` ×${r.n}` : ""}：${r.why}` })));
  if (!rows.length) $("fuse-skip-list").textContent = q ? "沒有符合的" : "沒有";
}
function showFuseSkip(list) {
  const box = $("fuse-skip");
  box.hidden = !list;
  if (!list) return;
  const key = JSON.stringify(list);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  fuseSkipRows = list;
  const sum = (f) => fuseSkipRows.filter(f).reduce((a, r) => a + r.n, 0);
  box.querySelector("summary").textContent = `沒進合成的裝備 ${sum((r) => !r.mainOnly)} 件、只能當主件 ${sum((r) => r.mainOnly)} 件（點開看原因）`;
  renderFuseSkip();
}
$("fuse-skip-q").addEventListener("input", renderFuseSkip);
function renderGear() {
  const eq = info?.equip || [], bag = info?.bagCells || [];
  // 沒選或選的那格不是裝備了：改選遊戲回來的那件（預設身上第一件）
  if (info?.pick && !gearAt()) pick = { bag: info.pick.bag, slot: info.pick.slot };
  grids.left.render(null, [0, 1, 2, 3].map((i) => cellRow(eq[i] || { slot: i }, false, EQUIP_SHORT[i])));
  grids.right.render(null, [4, 5, 6, 7].map((i) => cellRow(eq[i] || { slot: i }, false, EQUIP_SHORT[i])));
  grids.back.render(null, eq.length > 8 ? [cellRow(eq[8] || { slot: 8 }, false, EQUIP_SHORT[8])] : []); // 舊版遊戲沒有背部格
  grids.bag.render(null, bag.map((c) => cellRow(c, true, "")));
  $("bag-count").textContent = bag.length ? `${bag.filter((c) => c.sig).length}／${bag.length} 格` : "";
  $("hero-name").textContent = info?.name || "";
  renderFigure();
  const none = !info?.pick;
  $("none").hidden = !none;
  $("none-text").textContent = pick?.missing ? "選中的背包裝備已不存在，請重新選取" : info?.ok === false ? "還沒連上遊戲（角色進遊戲後才會列出）" : "身上和背包都沒有可以點的裝備";
  renderHave();
}
function renderHave() {
  const h = info?.have;
  $("have").textContent = h ? `金幣 ${money(info.gold)}・藍色印記（武器）${h.sealWeapon}・紅色印記（其他）${h.sealOther}・守護捲軸 ${h.guard}・纏絲瑪瑙 ${h.agate}・封印之石的破片 ${h.stone}` : "";
}

function renderPanel() {
  const g = gearAt();
  $("panel").hidden = !g;
  if (!g) return;
  $("p-title").textContent = `${g.bag ? "背包" : "身上"}${g.part ? `・${g.part}` : ""}：${g.enhance ? `+${g.enhance} ` : ""}${g.name}`;
  $("p-title").className = `r${g.rarity}`;
  $("p-sub").textContent = `${RAR[g.rarity]}・G${g.grade}${g.damaged ? "・損壞" : ""}${g.locked ? "・鎖定" : ""}${g.rerolls ? `・洗過 ${g.rerolls} 次` : ""}`;
  const affKey = JSON.stringify(g.affixes);
  if ($("pick-aff").dataset.key !== affKey) {
    $("pick-aff").dataset.key = affKey;
    $("pick-aff").replaceChildren(...g.affixes.map((a) => el("div", { className: `aff${a.greater ? " star" : ""}`, textContent: affText(a) })));
  }
  $("en-repair-hint").textContent = g.bag ? "（背包裡的修好留在背包）" : "";
  const busy = submitting || !!info?.job;
  // 換了一件才重填預設值，免得蓋掉正在改的
  const key = `${g.bag ? "b" : "e"}${g.slot}:${g.no}`;
  if (filledFor !== key) {
    filledFor = key;
    $("en-target").value = Math.min(20, g.enhance + 1);
    $("up-target").value = Math.min(10, g.grade + 1);
    $("rr-target").value = "0"; delete $("rr-target").dataset.key;
    $("fu-target").value = String(Math.min(3, Math.max(1, g.rarity + 1)));
    delete $("rr-line").dataset.key;
  }
  const lineKey = JSON.stringify(g.affixes);
  if ($("rr-line").dataset.key !== lineKey) { // 詞綴變了才重建（下拉選單開著時重建會被關掉）
    const keep = $("rr-line").dataset.key ? $("rr-line").value : "0";
    $("rr-line").dataset.key = lineKey;
    $("rr-line").replaceChildren(...g.affixes.map((a) => new Option(`第 ${a.line + 1} 條：${affText(a)}`, String(a.line))));
    $("rr-line").value = keep;
  }
  // 強化
  const e = g.enhance_;
  if (g.damaged) $("en-info").innerHTML = `<span class="bad">這件損壞了，要先修理。</span>`;
  else if (!e) $("en-info").textContent = "這一版遊戲找不到強化的檢查函式，送出後由伺服器判斷。";
  else if (e.error && !e.next) $("en-info").textContent = e.error;
  else $("en-info").textContent = `下一次 +${g.enhance} → +${e.next}：成功率 ${e.rate}%・${e.seal === 10059 ? "藍色" : "紅色"}印記 ${e.cost}（有 ${e.have}）${e.fee ? `・手續費 ${money(e.fee)}` : ""}${e.risky ? `・失敗 ${e.dropChance}% 掉級` : "・失敗不掉級"}${e.breakChance ? `・失敗 ${e.breakChance}% 損壞` : ""}${e.ok ? "" : `（${e.error || "現在不能強化"}）`}`;
  renderSeal(g);
  // 提升稀有度
  const f = g.fuse_;
  $("fu-go").disabled = busy || !f;
  const pr = priorityAt(), isPri = !!pr && pr.bag === g.bag && pr.slot === g.slot;
  $("fp-this").disabled = !f || (isPri && $("fp-on").checked);
  $("fp-pick").disabled = !f || busy;
  $("fp-this-hint").textContent = !f ? "" : isPri ? ($("fp-on").checked ? "已經是掛機優先升級的那件。" : "已指定這件，但下面「優先升級指定裝備」沒勾。") : "按了就改成這件並打勾，自動記住。";
  $("fu-info").textContent = !f ? "已經是最高（史詩），不能再提升。" : `下一次 ${RAR[g.rarity]} → ${RAR[g.rarity + 1]}：成功率 ${f.rate}%・每次用 ${f.need} 件${RAR[g.rarity]}材料（照自動合成規則可用 ${f.plain} 件，連 ★、強化過的算進去 ${f.have} 件）・失敗只吃材料，主件保留。`;
  // 洗鍊、重擲品質
  const a = g.affixes[Number($("rr-line").value) || 0];
  const r = g.reroll_ || {};
  const occupied = new Set(g.affixes.map(x => x.kind));
  const possible = (g.pool || []).filter(x => !occupied.has(x.kind));
  const total = possible.reduce((n,x) => n + x.weight, 0);
  const options = (g.pool || []).filter(x => x.kind === a?.kind || !occupied.has(x.kind));
  const poolKey = JSON.stringify([g.no, a?.line, options]);
  if ($("rr-target").dataset.key !== poolKey) {
    const keep = $("rr-target").value;
    $("rr-target").replaceChildren(new Option("不指定（洗一次）", "0"), ...options.map(x => new Option(x.name + (x.kind === a?.kind ? "（目前已是）" : total > 0 ? `（${(x.weight / total * 100).toFixed(1)}%）` : ""), String(x.kind))));
    $("rr-target").value = options.some(x => String(x.kind) === keep) ? keep : "0";
    $("rr-target").dataset.key = poolKey;
  }
  $("rr-pool").textContent = total > 0 ? "目前可能洗出：" + possible.map(x => `${x.name} ${(x.weight / total * 100).toFixed(1)}%`).join("、") : "無可用洗鍊機率資料";
  $("rr-go").textContent = Number($("rr-target").value) ? "開始洗到指定詞綴" : "洗鍊這一條";
  $("rr-info").textContent = a ? `洗鍊：把「${a.name}」換成這個部位隨機的一條（破片 ${r.stones} 顆、${money(r.gold)} 金幣；同一件每洗一次多 1 顆，最多 5 顆）。重擲品質：${a.fixed ? "這條是固定數值，不能擲。" : a.q >= 100 ? "品質已經 100%。" : `在${a.range ? `「${a.range}」` : "可洗區間"}裡重擲「${a.name}」的數值${a.text ? `（現在 ${a.text}）` : ""}，品質比 ${a.q}% 高才會變（${money(500000 + a.q * 10000)} 金幣）。`}` : "這件沒有詞綴。";
  $("rr-go").disabled = busy || !a || (a.greater && !$("rr-star").checked);
  $("qt-go").disabled = busy || !a || a.fixed || a.q >= 100;
  // 升階
  const u = g.upgrade_;
  $("up-info").textContent = !u ? "這一版遊戲找不到升階的檢查函式，送出後由伺服器判斷。" : u.error && !u.nextGrade ? u.error : `G${g.grade} → G${u.nextGrade}：成功率 ${u.rate}%・纏絲瑪瑙 ${u.cost}（有 ${u.have}）・${u.dropChance > 0 ? `失敗 ${u.dropChance}% 掉一階` : "失敗不掉階"}${u.ok ? "" : `（${u.error || "現在不能升階"}）`}`;
  $("up-guard").disabled = !(u && u.guardOk);
  $("en-go").disabled = busy || g.damaged;
  $("up-go").disabled = busy || !u || !u.ok;
}

/** 照本週已買數量算買 n 顆要多少錢（印記每週越買越貴） */
function sealCost(rows, bought, n) {
  let sum = 0, k = bought;
  for (const r of rows) {
    if (n <= 0) break;
    const top = r.upTo == null ? Infinity : r.upTo;
    if (k >= top) continue;
    const m = Math.min(n, top - k);
    sum += m * r.price; k += m; n -= m;
  }
  return sum;
}
function renderSeal(g) {
  const box = $("en-seal-info"), e = g && g.enhance_;
  box.hidden = !$("en-seal").checked;
  if (box.hidden) return;
  if (!e || !e.cost) { box.textContent = "選中的裝備現在不能強化，沒辦法試算。"; return; }
  const times = Math.max(1, Number($("en-max").value) || 50), per = e.cost, have = e.have || 0;
  const need = Math.max(0, times * per - have);
  const color = e.seal === 10059 ? "藍色" : "紅色";
  const shop = e.sealShop;
  const head = `注意：印記每週越買越貴（照本週已買的數量換價格，每週重置），買越多單價越高。印記不夠時會回主城找商人買，一次最多買 50 次強化的用量、保留 10 次手續費的金幣，買完回原本練功的地方。`;
  const calc = `試算：${times} 次 × 每次 ${per} 顆 − 身上 ${have} 顆 ＝ 要買 ${need} 顆${color}印記`;
  if (!shop) { box.textContent = `${head}\n${calc}（這一版遊戲找不到印記價格，無法算金額）`; return; }
  const tiers = shop.rows.map((r, i) => `${i ? shop.rows[i - 1].upTo + 1 : 1}${r.upTo == null ? " 顆以上" : `～${r.upTo} 顆`} ${money(r.price)}`).join("、");
  if (shop.bought == null) { box.textContent = `${head}\n${calc}（本週已買數量讀取中…）\n本週價格：${tiers}`; return; }
  const cost = sealCost(shop.rows, shop.bought, need);
  box.textContent = `${head}\n${calc}，約 ${money(cost)} 金幣（本週已買 ${shop.bought} 顆；身上金幣 ${money(info?.gold || 0)}${cost > (info?.gold || 0) ? "，不夠" : ""}）\n本週價格：${tiers}\n※ 照下一次的印記用量估算，強化值越高每次可能用更多；手續費另計（這次 ${money(e.fee || 0)}）。`;
}

function render() {
  fillFuse();
  renderGear();
  renderPanel();
  renderChaos();
  const job = info?.job;
  $("stop").disabled = !job;
  if (job?.waiting) $("msg").textContent = `等待目前的自動工作結束，再${job.label}「${job.name}」（可按停止取消）`;
  else if (job) $("msg").textContent = `${job.auto ? "自動合成中：" : ""}正在${job.label}「${job.name}」…（第 ${job.tries + 1} 次）`;
  $("log").textContent = (info?.log || []).length ? info.log.slice().reverse().join("\n") : "還沒有紀錄";
  $("status").textContent = info?.name ? `角色：${info.name}` : info?.status === "ingame" ? "" : "桌寵還沒連上遊戲";
}

// ── 混沌熔爐（手動）：選 3 件、確認、送一次；不重複、不自動 ──
let cfPicks = []; // [{slot, sig}]，照模式清空
const cfMode = () => Number(document.querySelector('input[name="cf-mode"]:checked').value);
const cfGrid = createItemGrid($("cf-grid"), { where: "bag", onClick: (r) => {
  const i = cfPicks.findIndex((p) => p.sig === r.sig && `c${p.slot}` === r.key);
  if (i >= 0) cfPicks.splice(i, 1);
  else if (cfPicks.length < 3) cfPicks.push({ slot: Number(r.key.slice(1)), sig: r.sig });
  else $("cf-msg").textContent = "已經選了 3 件，要換請先點掉一件";
  renderChaos();
} });
const cfTag = (t) => [t.grown ? "強化、升階、★ 或滿值" : "", t.keep].filter(Boolean).join("、");
function renderChaos() {
  const c = info?.chaos;
  $("chaos").hidden = !c;
  if (!c) return;
  c.modes.forEach((m) => { $(`cf-name${m.mode}`).textContent = `${m.name}（可用 ${m.items.length} 件）`; });
  const m = c.modes[cfMode()];
  cfPicks = cfPicks.filter((p) => m.items.some((t) => t.slot === p.slot && t.sig === p.sig)); // 背包變了就取消那件
  const picked = cfPicks.map((p) => m.items.find((t) => t.slot === p.slot));
  $("cf-info").textContent = `${m.mode === 0 ? "放 3 件史詩（獨特不行；沒有合成材料標記的不列）" : "放 3 件獨特"}，每次 ${money(m.cost)} 金幣（身上 ${money(info.gold)}）${c.town ? "" : "・現在不在主城，要先回主城"}${m.items.length ? "" : "・背包裡沒有可以放的裝備"}`;
  cfGrid.render(null, m.items.map((t) => ({ key: `c${t.slot}`, sig: t.sig, name: t.name, n: 1, tip: t.name, note: cfTag(t) ? `注意：${cfTag(t)}` : "", sel: cfPicks.some((p) => p.slot === t.slot), mark: t.keep ? "留" : t.grown ? "貴" : "" })));
  const same = m.mode === 0 && picked.length === 3 && picked.every((t) => t.part === picked[0].part);
  $("cf-picked").textContent = picked.length ? `已選 ${picked.length}／3：${picked.map((t) => `${t.enhance ? `+${t.enhance} ` : ""}${t.name}（${t.part}）`).join("、")}${same ? "・三件同部位，出裝備時會是同部位" : ""}${picked.some((t) => t.bound) ? "・有綁定的，結果也會綁定" : ""}` : "還沒選裝備";
  $("cf-rates").textContent = m.rates.map((r) => `${r.name} ${r.rate}%${[r.guard && `守護捲軸 ${r.guard}`, r.agate && `纏絲瑪瑙 ${r.agate}`, r.shard && `破片 ${r.shard}`].filter(Boolean).map((x, i) => (i ? "、" : "：") + x).join("")}`).join("\n");
  const busy = submitting || !!info?.job;
  $("cf-auto").disabled = busy || m.auto.length !== 3;
  $("cf-clear").disabled = busy || !cfPicks.length;
  $("cf-go").disabled = busy || picked.length !== 3 || !c.town || info.gold < m.cost;
}
for (const r of document.querySelectorAll('input[name="cf-mode"]')) r.addEventListener("change", () => { cfPicks = []; $("cf-msg").textContent = ""; renderChaos(); });
$("cf-auto").addEventListener("click", () => { const m = info?.chaos?.modes[cfMode()]; if (!m) return; cfPicks = m.auto.map((s) => { const t = m.items.find((x) => x.slot === s); return { slot: s, sig: t.sig }; }); $("cf-msg").textContent = ""; renderChaos(); });
$("cf-clear").addEventListener("click", () => { cfPicks = []; renderChaos(); });
$("cf-go").addEventListener("click", async () => {
  const m = info?.chaos?.modes[cfMode()];
  if (!m || cfPicks.length !== 3 || submitting || info.job) return;
  const picked = cfPicks.map((p) => m.items.find((t) => t.slot === p.slot)), risky = picked.filter((t) => cfTag(t));
  if (!confirm(`${m.name}：投入這 3 件，付 ${money(m.cost)} 金幣？\n${picked.map((t) => `・${t.enhance ? `+${t.enhance} ` : ""}${t.name}`).join("\n")}\n裝備會永久消失，結果是隨機的。`)) return;
  if (risky.length && !confirm(`再確認一次，這幾件是貴重或你標記要留的：\n${risky.map((t) => `・${t.name}（${cfTag(t)}）`).join("\n")}\n真的要投入嗎？`)) return;
  submitting = true; renderChaos();
  $("cf-msg").textContent = "投入中…";
  try {
    const r = await api.run({ action: "chaos", mode: m.mode, picks: cfPicks, precious: risky.length > 0 });
    if (r?.stale) { $("cf-msg").textContent = "已切換角色，沒有顯示結果，請看紀錄"; return; }
    $("cf-msg").textContent = r?.error ? `沒有完成：${r.error}` : r?.done || "完成";
    cfPicks = [];
    await refresh();
  } catch (e) { $("cf-msg").textContent = `無法取得結果：${e?.message || e}，請先到背包確認。`; }
  finally { submitting = false; render(); }
});

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  let s;
  const asked = pick;
  try { s = await api.get(pick); } finally { refreshing = false; }
  if (asked !== pick) return refresh(); // 等回應時又點了別件：用新的那件再問一次，免得被舊回應蓋回去
  if (!s || s.stale) return;
  document.body.dataset.petSettingsReady = "true"; window.dispatchEvent(new Event("petsettings:loaded"));
  if (asked?.bag && asked.sig && s.ok && !s.job) {
    const cells = s.bagCells || [];
    const same = c => c?.gear && priorityMatches({ bag: true, slot: c.slot, sig: c.sig }, asked);
    const located = same(cells[asked.slot]) ? cells[asked.slot] : cells.find(same);
    if (located && located.slot !== asked.slot) { pick = { bag: true, slot: located.slot, sig: located.sig }; return refresh(); }
    if (!located) { s.pick = null; pick = { ...asked, missing: true }; }
  }
  info = s;
  if (s.pick) pick = { bag: s.pick.bag, slot: s.pick.slot, sig: s.pick.sig };
  render();
}

async function go(job, ask) {
  if (!gearAt() || submitting || info?.job) return;
  if (ask && !confirm(ask)) return;
  submitting = true;
  renderPanel();
  $("msg").textContent = "送出中…";
  try {
    const p = api.run({ bag: pick.bag, slot: pick.slot, sig: gearAt().sig, ...job });
    setTimeout(refresh, 600); // 等待背景工作時也會回報進度，並可按停止取消
    const r = await p;
    if (r?.stale) return;
    $("msg").textContent = r?.error ? `沒有完成：${r.error}` : r?.done || "完成";
    if (r?.selection) pick = r.selection;
    await refresh(); // 操作後依實際主件的新格與新詞綴重新讀取，不顯示舊格的另一件物品
  } catch (e) {
    $("msg").textContent = `無法取得操作結果：${e?.message || e}，請查看目前進度。`;
  } finally { submitting = false; renderPanel(); }
}

$("en-go").addEventListener("click", () => {
  const g = gearAt(), target = Number($("en-target").value) || 0;
  if (!g || target <= g.enhance) { $("msg").textContent = "目標要比現在的強化值高"; return; }
  const autoSeal = $("en-seal").checked;
  go({ action: "enhance", target, max: Number($("en-max").value) || 50, guard: $("en-guard").checked, autoSeal, repair: document.querySelector('input[name="en-repair"]:checked').value },
    `把「${g.name}」從 +${g.enhance} 強化到 +${target}？\n+5 以上失敗可能掉級，+8 以上失敗可能損壞（會照設定付金幣修）。會用掉印記和金幣。${autoSeal ? "\n印記不夠會自動回主城買（每週越買越貴）。" : ""}`);
});
$("en-seal").addEventListener("change", () => renderSeal(gearAt()));
$("en-max").addEventListener("input", () => renderSeal(gearAt()));
$("fu-go").addEventListener("click", () => {
  const g = gearAt(), target = Number($("fu-target").value) || 3;
  if (!g || target <= g.rarity) { $("msg").textContent = "目標要比現在的稀有度高"; return; }
  go({ action: "fuse", target, max: Number($("fu-max").value) || 30, useStar: $("fu-star").checked },
    `把「${g.name}」提升到${RAR[target]}？\n每次用掉 4 件同稀有度的裝備當材料，失敗只吃材料。`);
});
$("rr-go").addEventListener("click", () => {
  const g = gearAt(), a = g && g.affixes[Number($("rr-line").value) || 0];
  if (!a) return;
  const targetKind = Number($("rr-target").value) || 0, max = Number($("rr-max").value) || 50;
  go({ action: "reroll", line: a.line, allowStar: $("rr-star").checked, targetKind, max }, targetKind ? `連續洗鍊「${g.name}」第 ${a.line + 1} 條，直到指定詞綴或最多 ${max} 次？每次會消耗破片與金幣；只指定種類，不限制數值。${a.greater ? "目前的 ★ 詞綴會失去。" : ""}` : a.greater ? `確定洗掉 ★「${a.name}」？洗掉就沒了。` : "");
});
$("qt-go").addEventListener("click", () => {
  const g = gearAt(), a = g && g.affixes[Number($("rr-line").value) || 0];
  if (a) go({ action: "quality", line: a.line });
});
$("up-go").addEventListener("click", () => {
  const g = gearAt(), target = Number($("up-target").value), max = Number($("up-max").value) || 50;
  if (!g || !Number.isInteger(target) || target <= g.grade || target > 10) { $("msg").textContent = "升階目標須高於目前階級，最高 G10"; return; }
  go({ action: "upgrade", target, max, guard: $("up-guard").checked }, `把「${g.name}」從 G${g.grade} 升到 G${target}，最多 ${max} 次？會消耗纏絲瑪瑙，失敗可能掉階。`);
});
$("rr-target").addEventListener("change", renderPanel);
$("fp-this").addEventListener("click", selectPriority);

$("rr-line").addEventListener("change", renderPanel);
$("rr-star").addEventListener("change", renderPanel);
$("stop").addEventListener("click", async () => { const waiting = !!info?.job?.waiting; await api.stop(); $("msg").textContent = waiting ? "已要求取消等待，不會開始操作" : "做完這一次就停"; });
window.addEventListener("petsettings:change", () => { fuseRevision++; info = null; pick = null; filledFor = ""; fp = null; fuseFilled = false; cfPicks = []; $("cf-msg").textContent = ""; delete $("fuse-skip").dataset.key; $("msg").textContent = ""; refresh(); });
refresh();
setInterval(refresh, 1500);

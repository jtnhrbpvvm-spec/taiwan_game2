"use strict";
const $ = (id) => document.getElementById(id);
const codex = window.RajaCodex, statAlloc = window.RajaStatAlloc;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const className = (id) => codex.classes.find((c) => c.id === id)?.name || id;
const STAT_LABELS = new Set([...Object.values(codex.statNames), "智慧或智力"]);
const BONUS_NAMES = { ...codex.statNames, ws: "魔法力量（法師）", ps: "魔法力量（祭司）" };
const SPECIAL_NAMES = { lifeMax: "HP 上限", manaMax: "MP 上限", divineMax: "神力上限", hitRate: "命中", defenseRate: "防禦率" };

// 網頁版（tools/build-web-codex.mjs 包成單一 HTML，放 GitHub 龍族資料夾）沒有桌寵：不連角色、沒有配點目標
const WEB = !window.codexApi;
let me = null; // 角色（game-hook 的 auto.char）
let alloc = null; // 配點目標、紀錄（主程式 allocInfo()）
let sortKey = "level", sortDir = 1, selected = null, category = "all";
const specialEquipment = window.RajaSpecialEquipment;
// 坐騎鞍（1.1.17）：獨立分類，不列在全部裝備；資料在 codex-mount.js（含 codex-data 沒有的新鞍、三國名駒）
const mount = window.RajaMountSaddles;
const CATEGORIES = ["all", "special", "mount"];
const pool = () => category === "mount" ? mount.items : codex.items.filter((it) => !mount.isSaddle(it));
const itemByNo = (no) => mount.items.find((x) => x.no === no) || codex.items.find((x) => x.no === no);
const myMovp = () => me ? me.ab[codex.statKeys.indexOf("movp")] ?? null : null;
const moveOf = (it) => mount.moveBonus(it.tier, myMovp() ?? 0);
const specialClassText = it => { const list = specialEquipment.classes(it); return list.length === codex.classes.length ? "通用" : list.map(className).join("、"); };

/** 角色能力（物件）：照 statKeys 把 ab 陣列轉成 {str:…} */
function charForCheck() {
  if (!me) return null;
  const abilities = Object.fromEntries(codex.statKeys.map((k, i) => [k, me.ab[i] ?? 0]));
  return { ...me, abilities };
}

/** 檢查結果：ok＝能用；points＝只差能力點、可分配點數夠；no＝不能用。 */
function judge(item) {
  const ch = charForCheck();
  if (!ch) return { state: "", checks: [] };
  const checks = statAlloc.check(codex, item, ch);
  const bad = checks.filter((c) => !c.ok);
  if (!bad.length) return { state: "ok", checks };
  const statOnly = bad.every((c) => STAT_LABELS.has(c.label) || c.label === "魔法力量");
  const need = bad.reduce((s, c) => s + Math.max(0, Number(c.short) || 0), 0);
  return { state: statOnly && need <= (me.point || 0) ? "points" : "no", checks, need, statOnly };
}

const levelOf = (it) => it.need?.level || 0;
const slotName = (it) => it.thrown ? "投擲" : it.skill !== undefined && (it.slot === 2 || it.slot === 10) ? `${it.slot === 10 ? "雙手" : "單手"}・${codex.skills[it.skill]}` : codex.slots[it.slot];

function statusText(j) {
  if (!j.state) return "";
  if (j.state === "ok") return `<span class="ok">能用</span>`;
  const bad = j.checks.filter((c) => !c.ok);
  const txt = bad.map((c) => (c.short > 0 ? `${c.label} 差 ${c.short}` : c.label)).join("、");
  return `<span class="${j.state === "points" ? "near" : "bad"}">${esc(txt)}</span>`;
}

function fillFilters() {
  $("slot").append(...Object.entries(codex.slots).map(([v, n]) => new Option(n, v)), new Option("投擲武器", "thrown"));
  $("cls").append(...codex.classes.map((c) => new Option(c.name, c.id)));
  const kinds = new Set(codex.items.flatMap(sourceKinds)); // 只列這版資料裡真的有的
  $("src").append(...Object.entries(SOURCE_KINDS).filter(([v]) => kinds.has(v)).map(([v, n]) => new Option(n, v)));
  $("ver").textContent = `遊戲資料 ${codex.gameVersion}（${codex.builtAt} 整理）`;
}

function filtered() {
  const q = $("q").value.trim();
  const slot = $("slot").value, cls = $("cls").value, usable = $("usable").value, src = $("src").value;
  return pool().map((it) => ({ it, j: judge(it) })).filter(({ it, j }) => {
    if (category === "special" && !specialEquipment.isSpecial(it)) return false;
    const search = category === "special" ? [it.name, it.unique?.power, it.unique?.effect, it.no === 9817 ? "治療燈" : ""].join(" ") : it.name;
    if (q && !search.includes(q)) return false;
    if (slot === "thrown" ? !it.thrown : slot && String(it.slot) !== slot) return false;
    if (cls && (category === "special" ? !specialEquipment.classes(it).includes(cls) : it.classes && !it.classes.includes(cls))) return false;
    if (src && category !== "mount" && !sourceKinds(it).includes(src)) return false;
    if (usable === "ok" && j.state !== "ok") return false;
    if (usable === "points" && j.state !== "points") return false;
    if (usable === "no" && j.state === "ok") return false;
    return true;
  });
}

function sortRows(rows) {
  const order = { ok: 0, points: 1, no: 2, "": 3 };
  const val = ({ it, j }) => sortKey === "name" ? it.name : sortKey === "slot" ? it.slot * 100 + (it.skill ?? 0) :
    sortKey === "damage" ? it.damage || 0 : sortKey === "ar" ? it.ar || 0 : sortKey === "hp" ? it.lifeMax || 0 : sortKey === "move" ? moveOf(it) : sortKey === "status" ? order[j.state] : levelOf(it);
  return rows.sort((a, b) => {
    const x = val(a), y = val(b);
    return (typeof x === "string" ? x.localeCompare(y, "zh-Hant") : x - y) * sortDir || levelOf(a.it) - levelOf(b.it) || a.it.no - b.it.no;
  });
}

function renderList() {
  const rows = sortRows(filtered());
  if (selected && !rows.some(row => row.it.no === selected)) {
    selected = null;
    $("detail").innerHTML = '<div class="muted">點選裝備查看特殊效果、穿戴限制與取得方式。</div>';
  }
  for (const node of document.querySelectorAll("th[data-special-column]")) node.hidden = category !== "special";
  for (const node of document.querySelectorAll("th[data-mount-column]")) node.hidden = category !== "mount";
  for (const node of document.querySelectorAll("th[data-normal-column]")) node.hidden = category === "special";
  $("count").textContent = `${rows.length} 件`;
  const body = $("rows");
  body.replaceChildren(...rows.slice(0, 600).map(({ it, j }) => {
    const tr = document.createElement("tr");
    tr.className = `item${selected === it.no ? " sel" : ""}`;
    tr.dataset.no = it.no;
    tr.innerHTML = `<td>${esc(it.name)}${alloc?.target?.itemNo === it.no ? `<span class="target-tag">配點目標</span>` : ""}</td><td>${esc(slotName(it))}</td><td data-special-column${category === "special" ? "" : " hidden"}>${esc(specialClassText(it))}</td><td data-special-column${category === "special" ? "" : " hidden"}>${esc(it.unique?.power || "")}</td><td class="num">${levelOf(it) || ""}</td>` +
      `<td class="num" data-normal-column${category === "special" ? " hidden" : ""}>${it.damage ? `${it.damage}${it.damageRandom ? `+${it.damageRandom}` : ""}` : ""}</td><td class="num" data-normal-column${category === "special" ? " hidden" : ""}>${it.ar || ""}</td>` +
      (category === "mount" ? `<td class="num">${it.lifeMax}</td><td class="num">+${moveOf(it)}</td><td>Lv ${it.looks.join("、")}</td>` : "") + `<td>${statusText(j)}</td>`;
    return tr;
  }));
  if (rows.length > 600) $("count").textContent += "（只列前 600 件，請用搜尋或篩選縮小範圍）";
}

function renderDetail(no) {
  const it = itemByNo(no);
  if (!it) return;
  if (it.saddle) return renderMountDetail(it);
  const j = judge(it);
  const rows = (pairs) => `<table>${pairs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("")}</table>`;
  let html = `<h2>${esc(it.name)}</h2><div class="muted">編號 ${it.no}・${esc(slotName(it))}</div>`;
  const base = [];
  if (it.damage) base.push(["攻擊力", `${it.damage}${it.damageRandom ? `（浮動 +${it.damageRandom}）` : ""}`]);
  if (it.ar) base.push(["AC（防禦）", it.ar]);
  for (const k of ["hitRate", "defenseRate", "lifeMax", "manaMax", "divineMax"]) if (it[k]) base.push([SPECIAL_NAMES[k], `+${it[k]}`]);
  if (it.maxDuration && !it.thrown) base.push(["耐久", it.maxDuration]);
  if (it.weight) base.push(["重量", it.weight]);
  html += `<h3>基本能力</h3>${base.length ? rows(base) : `<div class="muted">沒有</div>`}`;
  if (it.unique) html += `<h3>獨特能力</h3><div class="hint"><b>${esc(it.unique.power)}</b>：${esc(it.unique.effect)}</div>` +
    `<div class="muted">外型底子：${esc(it.unique.base || "")}。獨特裝備沒有能力點需求，到等級就能穿。</div>`;
  html += sourceBlock(it);
  const bonus = Object.entries(it.bonus || {}).map(([k, v]) => [BONUS_NAMES[k] || k, `${v > 0 ? "+" : ""}${v}`]);
  const resist = Object.entries(it.resist || {}).map(([k, v]) => [`${codex.resistNames[k] || k}抵抗`, `${v > 0 ? "+" : ""}${v}`]);
  if (bonus.length || resist.length) html += `<h3>穿上後加的能力</h3>${rows([...bonus, ...resist])}`;
  html += `<h3>使用限制</h3>`;
  const limits = [];
  limits.push(["職業", it.classes ? it.classes.map(className).join("、") : "全部職業"]);
  if (it.nations) limits.push(["國家", it.nations.map((n) => codex.nations[n] || n).join("、")]);
  if (j.checks.length) {
    html += rows(limits) + `<table>${j.checks.map((c) => `<tr><td>${esc(c.label)}</td><td class="${c.ok ? "ok" : "bad"}">需要 ${esc(c.need)}・你 ${esc(c.have)}${c.ok ? " ✓" : c.short > 0 ? `（差 ${c.short}）` : ""}</td></tr>`).join("")}</table>`;
    if (j.state === "ok") html += `<div class="hint ok">現在就能裝備。</div>`;
    else if (j.state === "points") html += `<div class="hint near">只差能力點，共 ${j.need} 點，目前可分配點數 ${me.point} 點就夠了（到「能力」頁配點，或用自動配點）。</div>`;
    else if (j.statOnly) html += `<div class="hint bad">只差能力點，共差 ${j.need} 點（目前可分配 ${me?.point ?? 0} 點）。</div>`;
  } else {
    const need = it.need || {};
    for (const k of ["str", "dex", "con", "endu", "cha", "mor", "movp", "luck", "wis", "int"]) if (need[k]) limits.push([codex.statNames[k], need[k]]);
    if (need.ws) limits.push(["魔法力量（法師）", need.ws]);
    if (need.ps) limits.push(["魔法力量（祭司）", need.ps]);
    if (it.skillNeed > 1) limits.push([`${codex.skills[it.skill]}熟練`, it.skillNeed]);
    if (need.level) limits.push(["等級", need.level]);
    if (need.dualStep) limits.push(["轉職", `${need.dualStep} 轉`]);
    if (need.fame) limits.push(["名聲", need.fame]);
    if (need.gender) limits.push(["性別", need.gender === 1 ? "男" : "女"]);
    html += rows(limits) + (WEB ? "" : `<div class="hint">遊戲連上、進到角色後，會標出你能不能用、差多少。</div>`);
  }
  html += targetBlock(it, j);
  $("detail").innerHTML = html;
}

// ── 坐騎鞍詳細頁 ──
function renderMountDetail(it) {
  const j = judge(it);
  const rows = (pairs) => `<table>${pairs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("")}</table>`;
  let html = `<h2>${esc(it.name)}</h2><div class="muted">編號 ${it.no}・鞋子格・${esc(it.group)}（第 ${it.tier} 階）</div>`;
  const base = [];
  if (it.damage) base.push(["攻擊力", `${it.damage}${it.damageRandom ? `（浮動 +${it.damageRandom}）` : ""}`]);
  if (it.ar) base.push(["AC（防禦）", it.ar]);
  base.push(["HP 上限", `+${it.lifeMax}`], ["耐久", it.maxDuration], ["重量", it.weight]);
  html += `<h3>基本能力</h3>${rows(base)}`;
  const mv = myMovp();
  html += `<h3>騎乘移動力</h3><div class="calc"><label>移動力 <input type="number" id="mount-movp" min="0" max="999" value="${mv ?? 10}" /></label>` +
    `<label>強化 +<input type="number" id="mount-enh" min="0" max="99" value="0" /></label><b id="mount-out"></b></div>` +
    `<div class="hint">${mv !== null ? "移動力預設帶入你角色的移動力（不含裝備與狀態加成）。" : "連上遊戲後會自動帶入你角色的移動力。"}移動力 ${mount.config.movpCap} 以上不再增加。</div>` +
    rows([10, 100, 200, mount.config.movpCap].map((m) => [`移動力 ${m}`, `+${mount.moveBonus(it.tier, m)}（+10 強化：+${mount.moveBonus(it.tier, m, 10)}）`]));
  const look = [["穿戴等級", `Lv ${it.need.level}`], ["外觀第二階", `Lv ${it.looks[0]}`], ["外觀第三階", `Lv ${it.looks[1]}`]];
  if (it.glow) look.push(["光效", `${esc(it.glow)}`]);
  if (me) look.push(["你現在", `第 ${mount.lookStage(it.tier, me.level)} 階外觀（Lv ${me.level}）`]);
  html += `<h3>外觀</h3>${rows(look)}`;
  html += `<h3>取得方式</h3><ul class="src">${it.sources.map(([k, v]) => `<li><b>${esc(k)}</b>：${esc(v)}</li>`).join("")}</ul>`;
  html += `<h3>使用限制</h3>`;
  if (j.checks.length) html += `<table>${j.checks.map((c) => `<tr><td>${esc(c.label)}</td><td class="${c.ok ? "ok" : "bad"}">需要 ${esc(c.need)}・你 ${esc(c.have)}${c.ok ? " ✓" : c.short > 0 ? `（差 ${c.short}）` : ""}</td></tr>`).join("")}</table>` + (j.state === "ok" ? `<div class="hint ok">現在就能裝備。</div>` : "");
  else html += rows([["職業", "全部職業"], ["等級", it.need.level]]);
  $("detail").innerHTML = html;
  const calc = () => { $("mount-out").textContent = `騎乘移動力 +${mount.moveBonus(it.tier, Number($("mount-movp").value) || 0, Number($("mount-enh").value) || 0)}`; };
  $("mount-movp").addEventListener("input", calc); $("mount-enh").addEventListener("input", calc); calc();
}

// ── 取得方式（遊戲「如何取得」同一套算法，tools/build-sources.cjs 整理）──
const SOURCE_KINDS = { shop: "商店買", craft: "製作", drop: "打怪掉落", unique: "獨特裝備掉落", worldBoss: "世界王", gather: "採集", none: "沒有固定取得方式" };
function sourceKinds(it) {
  const s = it.src || {};
  const k = [];
  if (s.shop) k.push("shop");
  if (s.craft) k.push("craft");
  if (s.drops || s.pelts || s.wild) k.push("drop");
  if (s.unique) k.push("unique");
  if (s.worldBoss) k.push("worldBoss");
  if (s.gather) k.push("gather");
  return k.length ? k : ["none"];
}
function sourceBlock(it) {
  const s = it.src;
  let html = `<h3>取得方式</h3>`;
  if (!s) return html + `<div class="muted">目前沒有固定的取得方式（活動或 GM 發放才有）。</div>`;
  const li = [];
  if (s.worldBoss) li.push(`<b>世界王</b>：${esc(s.worldBoss.name)}（${esc(s.worldBoss.arena)}）。${esc(s.worldBoss.note)}`);
  if (s.shop) li.push(`<b>商店買</b>：主城的「${esc(s.shop)}」有賣。`);
  if (s.unique) li.push(`<b>獨特裝備掉落</b>：${esc(s.unique)}`);
  if (s.gather) li.push(`<b>採集</b>：在主城帶著工具掛「${esc(s.gather.name)}」，技能 Lv ${s.gather.level} 以上採得到。`);
  if (s.craft) li.push(`<b>製作</b>：生活→製作→${esc(s.craft.skill)}（Lv ${s.craft.min} 起），材料：${s.craft.materials.map(([n, a]) => `${esc(n)}×${a}`).join("、")}。`);
  // 遊戲 v1.3.4238 新增：整張野外地圖的怪都可能掉（基本機率 1%）
  if (s.wild) li.push(`<b>野外掉落</b>：${esc(s.wild)}的怪物有機會掉落，基本機率 1%。`);
  if (s.pelts) li.push(`<b>打怪掉落（皮、毛、羽毛）</b>：${s.pelts.map(esc).join("、")}`);
  if (s.drops) {
    // 桌寵裡：地圖、怪物可以點，開組隊練功頁帶入（網頁版沒有桌寵，只顯示字）
    const link = (text, map, mob = "") => WEB ? esc(text) : `<a href="#" class="go" data-map="${esc(map)}" data-mob="${esc(mob)}" title="開組隊練功，帶入這張地圖${mob ? "和這隻怪" : ""}">${esc(text)}</a>`;
    const line = ([map, mobs]) => `<div class="src-map"><span class="src-mapname">${link(map, map)}</span>：${mobs.map((m) => link(m, map, m)).join("、")}</div>`;
    const shown = s.drops.slice(0, 6).map(line).join("");
    const more = s.drops.length > 6 ? `<details class="src-more"><summary>還有 ${s.drops.length - 6} 張圖</summary>${s.drops.slice(6).map(line).join("")}</details>` : "";
    li.push(`<b>打怪掉落</b>（${s.drops.length} 張圖）${WEB ? "" : `<span class="hint" style="margin-left:6px">點地圖或怪物 → 組隊練功／自己打</span>`}${shown}${more}`);
  }
  return html + `<ul class="src">${li.map((x) => `<li>${x}</li>`).join("")}</ul>`;
}

// ── 配點目標 ──
const RESULT_NAMES = { done: "達成", canceled: "取消", replaced: "換成別件" };
const when = (t) => (t ? new Date(t).toLocaleString("zh-TW", { hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const shortText = (short) => codex.statKeys.map((k, i) => (short[i] > 0 ? `${codex.statNames[k]} ${short[i]}` : "")).filter(Boolean).join("、");

/** 裝備詳細頁下面的「設為配點目標」區塊。 */
function targetBlock(it, j) {
  if (WEB) return "";
  const isTarget = alloc?.target?.itemNo === it.no;
  const hasStatNeed = ["str", "dex", "con", "endu", "cha", "mor", "movp", "luck", "wis", "int", "ws", "ps"].some((k) => it.need?.[k] > 0);
  let html = `<h3>配點目標</h3>`;
  if (!hasStatNeed) return html + `<div class="muted">這件沒有能力需求，不用配點。</div>`;
  if (isTarget) {
    html += `<div class="near">這件是目前的配點目標。</div>`;
    html += `<button type="button" class="small" data-act="cancel">取消目標</button>`;
  } else {
    let note = "";
    if (me) {
      const t = statAlloc.targetShort(codex, it, me);
      if (it.classes && !it.classes.includes(me.classId)) note = `<span class="bad">你的職業不能用這件。</span>`;
      else if (t.overCap.length) note = `<span class="bad">${esc(t.overCap.join("、"))}的需求超過你目前的能力上限，配點配不到。</span>`;
      else if (!t.total) note = `<span class="ok">能力已經夠了，不用再配點。</span>`;
      else note = `還差 ${esc(shortText(t.short))}，共 ${t.total} 點（目前可分配 ${me.point} 點）。`;
    }
    html += `<div>${note}</div><button type="button" data-act="set" data-no="${it.no}">設為配點目標</button>`;
    if (alloc?.target) html += `<div class="hint">會取代目前的目標「${esc(alloc.target.name)}」。</div>`;
  }
  html += `<span id="target-msg"></span>`;
  html += `<div class="hint">設成目標後，有可分配點數時桌寵會先把點數配到<b>剛好</b>能用這件（點數不夠就先配一部分，之後升級拿到點數再繼續），達成後自動清掉目標並記到紀錄。<br />` +
    `剩下的點數：「自動配點」有勾就照比例分，沒勾就留著。等級、轉職、熟練這些配點補不了的條件要自己練。</div>`;
  return html;
}

function renderTargetBar() {
  const t = alloc?.target;
  if (!t) $("target").innerHTML = `配點目標：<span class="muted">（沒有。在下面的裝備詳細頁按「設為配點目標」）</span>`;
  else {
    const rest = t.short ? (t.short.total ? `還差 ${esc(shortText(t.short.short))}，共 ${t.short.total} 點` : "能力已經夠了") : "連上遊戲後會算還差多少";
    $("target").innerHTML = `配點目標：<b>${esc(t.name)}</b>（${when(t.setAt)} 設定）　${rest}${alloc.enabled ? "" : `　<span class="muted">（比例配點沒開：達成目標後剩下的點數會留著）</span>`}`;
  }
  $("target-show").hidden = !t;
  $("target-cancel").hidden = !t;
  const hist = alloc?.history || [];
  $("hist").querySelector("summary").textContent = `目標紀錄（${hist.length}）`;
  $("hist-list").replaceChildren(...(hist.length ? hist.map((h) => {
    const d = document.createElement("div");
    d.innerHTML = `<span class="${h.result === "done" ? "ok" : "muted"}">${RESULT_NAMES[h.result]}</span>　${esc(h.name)}　${when(h.setAt)} → ${when(h.endAt)}`;
    return d;
  }) : [Object.assign(document.createElement("div"), { textContent: "（還沒有）" })]));
}

async function setTarget(itemNo) {
  const r = await window.codexApi.setTarget(itemNo);
  await refreshMe(true);
  const msg = $("target-msg");
  if (msg && r?.error) { msg.className = "bad"; msg.textContent = r.error; }
}

async function refreshMe(force = false) {
  try {
    const r = await window.codexApi.char();
    const next = r?.char || null;
    const changed = force || JSON.stringify(next) !== JSON.stringify(me) || JSON.stringify(r?.alloc) !== JSON.stringify(alloc);
    me = next;
    alloc = r?.alloc || null;
    renderTargetBar();
    if (me) {
      const cls = codex.classes.find((c) => c.id === me.classId);
      const ab = codex.statKeys.map((k, i) => `${codex.statNames[k]} ${me.ab[i]}`).join("、");
      $("me").textContent = `${r.name || "角色"}：${cls?.name || me.classId} Lv.${me.level}${me.ds ? `・${me.ds} 轉` : ""}・可分配點數 ${me.point}　｜　${ab}`;
      if (!$("cls").dataset.touched) $("cls").value = me.classId;
    } else $("me").textContent = "遊戲還沒連上（或還沒進到角色），先列出全部裝備；連上後會標出能不能用。";
    if (changed) { renderList(); if (selected) renderDetail(selected); }
  } catch {}
}

function renderExtraInfo() {
  if (!(codex.worldBosses?.length || codex.titles?.length)) return;
  const box=document.createElement("details");
  box.id="extra-info";
  box.innerHTML='<summary>世界王與稱號資料</summary><div class="extra-content"><h2>世界王</h2><div id="boss-info"></div><p class="hint">守護捲軸可由世界王獎勵、打怪及賭石取得。領獎條件與時段以遊戲畫面為準。</p><h2>角色稱號</h2><input type="search" id="title-q" placeholder="搜尋稱號或取得條件" aria-label="搜尋稱號或取得條件" /><span id="title-count" class="hint"></span><div id="title-info"></div></div>';
  document.querySelector('header').append(box);
  $("boss-info").innerHTML=(codex.worldBosses||[]).map(b=>'<p><b>'+esc(b.name)+'・'+esc(b.subtitle)+'</b>（'+esc(b.arena.name)+'）<br />獎勵裝備：'+esc(b.rewardName || b.necklaceName || codex.itemNames[b.rewardNo ?? b.necklaceNo] || '依遊戲結算')+'<br /><span class="hint">'+esc(b.hint)+'</span></p>').join('');
  const draw=()=>{const q=$("title-q").value.trim(),list=(codex.titles||[]).filter(t=>!q||t.name.includes(q)||t.rule.includes(q));$("title-count").textContent=' '+list.length+' 個稱號';$("title-info").innerHTML=list.map(t=>'<p><b>'+esc(t.name)+'</b>：'+esc(t.rule)+'</p>').join('');};
  $("title-q").addEventListener('input',draw);draw();
}

function setCategory(next) {
  category = CATEGORIES.includes(next) ? next : "all";
  $("mount-how").hidden = category !== "mount";
  for (const button of document.querySelectorAll("[data-category]")) {
    const active = button.dataset.category === category;
    button.setAttribute("aria-selected", String(active)); button.tabIndex = active ? 0 : -1;
    if (active) $("list").setAttribute("aria-labelledby", button.id);
  }
  $("q").placeholder = category === "special" ? "搜尋名稱或特殊技能" : "搜尋名稱";
  renderList();
}
for (const button of document.querySelectorAll("[data-category]")) button.addEventListener("click", () => setCategory(button.dataset.category));
document.querySelector(".catalog-tabs").addEventListener("keydown", e => {
  if (!e.target.matches("[data-category]") || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const buttons = [...document.querySelectorAll("[data-category]")], at = buttons.indexOf(e.target), index = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (at + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length;
  buttons[index].focus(); setCategory(buttons[index].dataset.category);
});

renderExtraInfo();
$("mount-how").innerHTML = `<details open><summary>坐騎怎麼運作（遊戲 ${mount.gameVersion}）</summary><ul>${mount.how.map((x) => `<li>${x}</li>`).join("")}</ul></details>`;
fillFilters();
for (const id of ["q", "slot", "cls", "usable", "src"]) $(id).addEventListener("input", () => { if (id === "cls") $("cls").dataset.touched = "1"; renderList(); });
document.querySelector("#list thead").addEventListener("click", (e) => {
  const k = e.target.dataset?.sort;
  if (!k) return;
  sortDir = sortKey === k ? -sortDir : 1;
  sortKey = k;
  renderList();
});
$("rows").addEventListener("click", (e) => {
  const tr = e.target.closest("tr.item");
  if (!tr) return;
  selected = Number(tr.dataset.no);
  for (const r of $("rows").querySelectorAll("tr.sel")) r.classList.remove("sel");
  tr.classList.add("sel");
  renderDetail(selected);
});
$("detail").addEventListener("click", (e) => {
  const go = e.target.closest?.("a.go");
  if (go) { e.preventDefault(); window.codexApi?.openTeam?.(go.dataset.map, go.dataset.mob || ""); return; }
  const act = e.target.dataset?.act;
  if (act === "set") setTarget(Number(e.target.dataset.no));
  else if (act === "cancel") setTarget(null);
});
$("target-cancel").addEventListener("click", () => setTarget(null));
$("target-show").addEventListener("click", () => {
  if (!alloc?.target) return;
  const target = itemByNo(alloc.target.itemNo) || {};
  if (mount.isSaddle(target)) setCategory("mount");
  else if (category === "mount" || (category === "special" && !specialEquipment.isSpecial(target))) setCategory("all");
  selected = alloc.target.itemNo;
  renderList();
  renderDetail(selected);
});
renderList();
if (WEB) {
  for (const id of ["target-bar", "usable"]) $(id).hidden = true;
  document.body.classList.add("web"); // 沒有角色：「能不能用」那欄藏起來
  $("me").textContent = "共 " + (codex.items.filter((it) => !mount.isSaddle(it)).length + mount.items.length) + " 件裝備（坐騎鞍 " + mount.items.length + " 副另列一類）。點一件看能力、使用限制和取得方式。";
  for (const el of document.querySelectorAll(".app-only")) el.hidden = true;
} else {
  refreshMe();
  setInterval(refreshMe, 5000);
}

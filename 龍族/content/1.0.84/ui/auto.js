"use strict";
const $ = (id) => document.getElementById(id);
const FIELDS = { "hp-min": "hpMin", "hp-to": "hpTo", "mp-min": "mpMin", "mp-to": "mpTo", "ammo-min": "ammoMin", "ammo-to": "ammoTo" };
let filled = false; // 表單只在第一次拿到資料時填，之後狀態更新不要蓋掉正在改的數字
let latestStatus;

function fill(st) {
  const a = st.settings;
  $("sup-on").checked = a.supply.enabled;
  for (const kind of ["hp", "mp"]) {
    const select = $(`${kind}-item`);
    select.replaceChildren(new Option("自動選擇（遊戲快速補給）", "0"), ...(st.potions?.[kind] || []).map(([id, name]) => new Option(name, String(id))));
    select.value = String(a.supply[`${kind}Item`] || 0);
  }
  for (const [id, key] of Object.entries(FIELDS)) $(id).value = a.supply[key];
  a.fuse.forEach((f, i) => {
    $(`f${i}-on`).checked = f.enabled;
    $(`f${i}-n`).value = f.count;
  });
  $("fp-on").checked = !!a.fusePriority?.enabled;
  $("fp-target").value = String(a.fusePriority?.target || 3);
  $("fp-slot").dataset.want = String(a.fusePriority?.slot ?? 0);
  $("rev-on").checked = !!a.revive?.enabled;
  $("rev-wait").checked = a.revive?.wait === true;
  $("rev-supply").checked = a.revive?.supply !== false;
  $("rev-spot").checked = a.revive?.spot !== false;
  $("rev-rest").checked = a.revive?.rest !== false;
  $("wb-on").checked = a.worldBoss?.enabled !== false;
  $("crowd-on").checked = a.worldBoss?.crowd === true;
  $("guild-on").checked = a.guild?.checkin !== false;
  $("rep-on").checked = a.repair?.enabled !== false;  $("al-on").checked = !!a.alloc?.enabled;
  filled = true;
}

function fillTowns(st) {
  const sel = $("sup-town");
  const want = sel.value || st.settings.supply.town;
  // 沒選過就預設自己國家的主城
  const own = st.towns.find((t) => t.nation === st.nation);
  const key = JSON.stringify(st.towns);
  if (sel.dataset.key !== key) {
    sel.dataset.key = key;
    sel.replaceChildren(...st.towns.map((t) => new Option(`${t.name}${t.nation === st.nation ? "（本國）" : ""}`, t.mapId)));
    if (!st.towns.length) sel.append(new Option("（遊戲連上後才會列出主城）", ""));
  }
  sel.value = st.towns.some((t) => t.mapId === want) ? want : own?.mapId ?? st.towns[0]?.mapId ?? "";
}

// 背包裡沒進自動合成的裝備（名稱含前綴）和原因，可搜尋
let fuseSkipRows = [];
function renderFuseSkip() {
  const q = $("fuse-skip-q").value.trim();
  const rows = fuseSkipRows.filter((r) => !q || r.name.includes(q) || r.why.includes(q));
  $("fuse-skip-list").replaceChildren(...rows.map((r) => {
    const d = document.createElement("div");
    d.textContent = `${r.name}${r.rarity ? `（${r.rarity}）` : ""}${r.n > 1 ? ` ×${r.n}` : ""}：${r.why}`;
    return d;
  }));
  if (!rows.length) $("fuse-skip-list").textContent = q ? "沒有符合的" : "沒有";
}
function showFuseSkip(st) {
  const box = $("fuse-skip");
  box.hidden = !st.fuseSkipped;
  if (!st.fuseSkipped) return;
  fuseSkipRows = st.fuseSkipped;
  const sum = (f) => fuseSkipRows.filter(f).reduce((a, r) => a + r.n, 0);
  box.querySelector("summary").textContent = `沒進合成的裝備 ${sum((r) => !r.mainOnly)} 件、只能當主件 ${sum((r) => r.mainOnly)} 件（點開看原因）`;
  renderFuseSkip();
}
$("fuse-skip-q").addEventListener("input", renderFuseSkip);
// 優先升級指定裝備：身上裝備清單（裝備格）
const RAR = ["普通", "稀有", "高級", "史詩"];
function fillFusePriority(st) {
  const sel = $("fp-slot");
  const gear = st.equipGear || [];
  const want = sel.dataset.picked ?? sel.dataset.want ?? "0";
  const key = JSON.stringify(gear);
  if (sel.dataset.key !== key) {
    sel.dataset.key = key;
    sel.replaceChildren(...gear.map((g) => new Option(`${g.part ? `${g.part}：` : ""}${g.name}（${RAR[g.rarity] || ""}）`, String(g.slot))));
    if (!gear.some((g) => String(g.slot) === want)) sel.append(new Option(gear.length ? `裝備格 ${Number(want) + 1}（現在沒穿）` : "（連上遊戲後才會列出身上裝備）", want));
  }
  sel.value = want;
  const fp = st.fusePriority;
  $("fp-info").textContent = fp ? `　目前：${fp.name}（${RAR[fp.rarity] || ""}），可用材料 ${fp.have}／${fp.need} 件，成功率 ${fp.rate}%。` : "";
}
$("fp-slot").addEventListener("change", () => ($("fp-slot").dataset.picked = $("fp-slot").value));
function showStatus(st) {
  showFuseSkip(st);
  fillFusePriority(st);
  $("wb-info").textContent = st.worldBoss || "";
  const gi = st.guild;
  $("guild-info").textContent = !gi ? "還沒讀到公會資料（進遊戲後會讀）。" : !gi.name ? "這個角色沒有公會。" :
    `公會「${gi.name}」Lv.${gi.level}：${gi.checkedIn === true ? "今日已簽到" : gi.checkedIn === false ? "今日尚未簽到" : "讀不到簽到狀態"}，今日 ${gi.checkinToday ?? "?"} 人簽到。`;
  const parts = [];
  if (!st.connected) parts.push(`<span class="warn">遊戲還沒連上（或還沒登入），連上後才會開始自動補給、合成。</span>`);
  else parts.push(`<span class="ok">遊戲已連上。</span>`);
  if (st.connected && !st.supplyOk) parts.push(`<span class="warn">這一版遊戲找不到補給要用的函式，自動補給停用。</span>`);
  if (st.connected && !st.fuseOk) parts.push(`<span class="warn">這一版遊戲找不到合成要用的函式，自動合成停用。</span>`);
  if (st.counts) parts.push(`目前（已儲存的選擇）：${st.counts.hpName || "紅水"} ${st.counts.hp} 瓶、${st.counts.mpName || "藍水"} ${st.counts.mp} 瓶${st.counts.ammo == null ? "" : `、${st.counts.ammoName} ${st.counts.ammo} 個`}`);
  if (st.fusable) parts.push(`目前可合：普通 ${st.fusable[0]} 件、稀有 ${st.fusable[1]} 件、高級 ${st.fusable[2]} 件`);
  if (st.missing?.length) parts.push(`<span class="warn">（遊戲改版，找不到：${st.missing.join("、")}）</span>`);
  $("status").innerHTML = parts.join("<br />");
  if (st.supplyState) {
    const supply = document.createElement("div");
    supply.className = "hint";
    supply.textContent = `補給狀態：${st.supplyState}`;
    $("status").append(supply);
  }
  $("log").textContent = st.log.length ? st.log.slice().reverse().join("\n") : "（還沒有）";
}

function mapLevels(map, core = false) {
  const min = map?.[core ? "coreLevelMin" : "levelMin"];
  const max = map?.[core ? "coreLevelMax" : "levelMax"];
  return Number.isFinite(min) && Number.isFinite(max) ? `Lv.${min}${min === max ? "" : `–${max}`}` : "等級資料暫無";
}

function showHuntInfo(st) {
  const id = $("sup-hunt").value;
  const mapId = id || st.lastHuntMap?.id;
  const map = (st.huntMaps || []).find(m => m.id === mapId);
  const name = map?.name || (!id && st.lastHuntMap?.name) || mapId;
  const info = $("hunt-info");
  if (!mapId) info.textContent = "預設返回最後狩獵區；進入狩獵地圖後會自動記錄。各帳號獨立保存。";
  else if (!map) info.textContent = `${id ? "指定地圖" : "最後狩獵區"}：${name}。地圖與怪物等級資料尚未取得，連線後會更新。`;
  else info.textContent = `${st.teamMap ? "組隊練功中，跟隊伍同步" : id ? "指定地圖" : "最後狩獵區"}：${name}｜地區怪物 ${mapLevels(map)}；主要怪物 ${mapLevels(map, true)}。`;
}

function fillHuntMaps(st) {
  const sel = $("sup-hunt");
  const saved = st.settings.supply.huntMap || "";
  // 已儲存的地圖在別處改了（組隊練功、自己練功）：跟著換；不然留著使用者正在選的
  const synced = sel.dataset.saved !== undefined && sel.dataset.saved !== saved;
  const want = st.teamMap || (sel.dataset.initialized && !synced ? sel.value : saved);
  if (synced || (st.teamMap && sel.value !== st.teamMap)) delete $("sup-mob").dataset.initialized;
  sel.dataset.saved = saved;
  sel.disabled = !!st.teamMap;
  sel.title = st.teamMap ? "組隊練功中：跟隊伍的地圖同步，要換請到「組隊練功」" : "";
  const maps = st.huntMaps || [];
  const key = JSON.stringify([maps, st.lastHuntMap]);
  if (sel.dataset.key !== key) {
    const last = st.lastHuntMap;
    const defaultLabel = `最後狩獵區（預設）${last ? `・${maps.find(m => m.id === last.id)?.name || last.name || last.id}` : ""}`;
    sel.replaceChildren(new Option(defaultLabel, ""), ...maps.map(m => new Option(`${m.name}｜怪物 ${mapLevels(m)}`, m.id)));
    sel.dataset.key = key;
  }
  if (want && ![...sel.options].some(o => o.value === want)) sel.append(new Option(`已儲存地圖：${want}（等待地圖資料）`, want));
  sel.value = want;
  sel.dataset.initialized = "true";
  showHuntInfo(st);
  fillMobs(st);
}

// 指定怪物：列出「補給後前往」那張圖（沒指定就最後狩獵區）的怪，跟遊戲「怪物」選單一樣顯示等級、首領
const mobMapId = (st) => $("sup-hunt").value || st.lastHuntMap?.id || "";
function fillMobs(st) {
  const sel = $("sup-mob");
  const mapId = mobMapId(st);
  const map = (st.huntMaps || []).find((m) => m.id === mapId);
  const saved = st.settings.supply;
  const native=st.nativeTargets?.available;
  if(native&&window.NativeMonsterTargets){const ctx=window.petSettingsApi;ctx.context().then(c=>{if(c?.available&&latestStatus===st&&mobMapId(st)===mapId)window.NativeMonsterTargets.mount("sup-mob",c.targetId,map);});$("mob-state").textContent=st.mobState||"";return;}window.NativeMonsterTargets?.hide("sup-mob");
  const want = sel.dataset.initialized ? Number(sel.value) || 0 : native?-1:(saved.huntMob || 0);
  const wantMap = sel.dataset.initialized ? sel.dataset.map : saved.huntMobMap || "";
  const key = JSON.stringify([native,mapId, map?.monsters || []]);
  if (sel.dataset.key !== key) {
    sel.dataset.key = key;
    const lv = (m) => `Lv ${m.levelMax ?? m.levelMin}`;
    sel.replaceChildren(new Option("不指定（照自動戰鬥）", "0"),
      ...(map?.monsters || []).map((m) => new Option(`${m.boss ? "【首領】" : ""}${m.name}｜${lv(m)}`, String(m.no))));
    if (!map) sel.append(new Option(mapId ? "（地圖資料還沒讀到，連上遊戲後會列出）" : "（先選地圖，或到練功圖打一下）", "-1"));
  }
  // 換了地圖：原本指定的怪不在新地圖就改回不指定；地圖資料還沒讀到就先留著已儲存的
  const sameMap = !wantMap || wantMap === mapId;
  let value = "0";
  if (want > 0 && sameMap && map?.monsters?.some((m) => m.no === want)) value = String(want);
  else if (want > 0 && sameMap && !map) {
    if (![...sel.options].some((o) => o.value === String(want))) sel.append(new Option(`已儲存：#${want}`, String(want)));
    value = String(want);
  }
  if(native&&want<0)value="-1";
  sel.value = value;
  sel.dataset.map = mapId;
  sel.dataset.initialized = "true";
  const state = st.mobState;
  $("mob-state").textContent = state ? `狀態：${state}` : "";
}

// ── 自動配點 ──
const codex = window.RajaCodex, statAlloc = window.RajaStatAlloc;
let ratioFilled = false;
function buildAllocTable() {
  const body = $("al-table").querySelector("tbody");
  body.replaceChildren(...codex.statKeys.map((k) => {
    const tr = document.createElement("tr");
    tr.dataset.key = k;
    tr.innerHTML = `<td>${codex.statNames[k]}</td><td><input type="number" min="0" max="100" data-ratio="${k}" /></td><td data-col="ab"></td><td data-col="own"></td><td data-col="now"></td><td data-col="goal"></td>`;
    return tr;
  }));
  body.addEventListener("input", () => latestStatus && showAlloc(latestStatus));
}
const ratioNow = () => Object.fromEntries(codex.statKeys.map((k) => [k, Math.max(0, Math.min(100, Math.floor(Number(document.querySelector(`[data-ratio="${k}"]`).value) || 0)))]).filter(([, v]) => v > 0));
function setRatio(r) { for (const k of codex.statKeys) document.querySelector(`[data-ratio="${k}"]`).value = r?.[k] || 0; }
const pct = (n) => `${(n * 100).toFixed(1)}%`;
function showAlloc(st) {
  const ch = st.char;
  const cls = ch && codex.classes.find((c) => c.id === ch.classId);
  if (!ratioFilled) {
    const saved = st.settings.alloc?.ratio || {};
    // 沒設定過比例：先填遊戲的建議比例（開關還是關著，要自己勾）
    if (Object.keys(saved).length) { setRatio(saved); ratioFilled = true; }
    else if (cls) { setRatio(cls.recommend); ratioFilled = true; }
  }
  const ratio = ratioNow();
  const wSum = Object.values(ratio).reduce((a, b) => a + b, 0);
  const own = ch ? statAlloc.allocated(codex, ch.classId, ch.ab) : null;
  const ownSum = own ? codex.statKeys.reduce((s, k, i) => s + (ratio[k] ? own[i] : 0), 0) : 0;
  for (const tr of $("al-table").querySelectorAll("tbody tr")) {
    const k = tr.dataset.key, i = codex.statKeys.indexOf(k);
    const cell = (c) => tr.querySelector(`[data-col="${c}"]`);
    cell("ab").textContent = ch ? `${ch.ab[i]}／${statAlloc.cap(codex, ch.classId, ch.ds, k)}` : "";
    cell("own").textContent = own ? own[i] : "";
    cell("now").textContent = own && ratio[k] && ownSum ? pct(own[i] / ownSum) : "";
    cell("goal").textContent = ratio[k] ? pct(ratio[k] / wSum) : "";
    tr.className = ratio[k] ? "" : "dim";
  }
  $("al-class").textContent = ch ? `目前角色：${cls?.name || ch.classId}　Lv.${ch.level}　${ch.ds ? `${ch.ds} 轉　` : ""}可分配點數 ${ch.point}　（遊戲建議：${Object.entries(cls?.recommend || {}).map(([k, v]) => `${codex.statNames[k]} ${v}`).join("：")}）` : "遊戲連上、進到角色後才會顯示目前能力。";
  const t = st.allocTarget?.target;
  const tShort = t?.short ? codex.statKeys.map((k, i) => (t.short.short[i] > 0 ? `${codex.statNames[k]} ${t.short.short[i]}` : "")).filter(Boolean).join("、") : "";
  $("al-target").innerHTML = t
    ? `<span class="ok">配點目標：${t.name.replace(/[&<>]/g, "")}</span>${t.short ? (t.short.total ? `（還差 ${tShort}，共 ${t.short.total} 點）` : "（能力已經夠了）") : ""}——有點數時會先配到剛好能用這件，達成後才照下面的比例分。要換或取消請到右鍵「小百科（裝備）」。`
    : "配點目標：沒有（可以在右鍵「小百科（裝備）」的裝備詳細頁按「設為配點目標」）。";  const preview = $("al-preview");
  if (!ch) preview.textContent = "";
  else if (!wSum && !t) preview.textContent = "還沒設定比例。";
  else if (!(ch.point > 0)) preview.textContent = "目前沒有可分配點數，升級拿到點數後會自動分配。";
  else {
    const item = t && codex.items.find((i) => i.no === t.itemNo);
    const add = statAlloc.planWithTarget(codex, ch, item, ratio, $("al-on").checked).add;
    preview.textContent = add.some((n) => n > 0) ? `現在的 ${ch.point} 點會加：${statAlloc.describe(codex, add)}${item ? `（先配目標「${item.name}」）` : ""}` : "有比例的能力都已經到上限，沒辦法再加。";
  }
}
buildAllocTable();
$("al-recommend").addEventListener("click", () => {
  const ch = latestStatus?.char;
  const cls = ch && codex.classes.find((c) => c.id === ch.classId);
  if (cls) setRatio(cls.recommend);
  latestStatus && showAlloc(latestStatus);
});
$("al-clear").addEventListener("click", () => { setRatio({}); latestStatus && showAlloc(latestStatus); });
$("al-on").addEventListener("change", () => latestStatus && showAlloc(latestStatus));

function render(st) {
  if(!st?.settings||st.stale)return;
  document.body.dataset.petSettingsReady="true";window.dispatchEvent(new Event("petsettings:loaded"));
  latestStatus = st;
  if (!filled) fill(st);
  showAlloc(st);
  fillTowns(st);
  fillHuntMaps(st);
  showStatus(st);
}

$("save").addEventListener("click", async () => {
  const mob = Math.max(0, Number($("sup-mob").value) || 0);
  const supply = { enabled: $("sup-on").checked, town: $("sup-town").value, huntMap: $("sup-hunt").value, hpItem: Number($("hp-item").value) || 0, mpItem: Number($("mp-item").value) || 0,
    huntMob: mob, huntMobMap: mob ? $("sup-mob").dataset.map || "" : "",nativeKeepTargets:Number($("sup-mob").value)<0 };
  for (const [id, key] of Object.entries(FIELDS)) supply[key] = Number($(id).value) || 0;
  if (supply.hpTo < supply.hpMin) supply.hpTo = supply.hpMin;
  if (supply.mpTo < supply.mpMin) supply.mpTo = supply.mpMin;
  if (supply.ammoTo < supply.ammoMin) supply.ammoTo = supply.ammoMin;
  const fuse = [0, 1, 2].map((i) => ({ enabled: $(`f${i}-on`).checked, count: Math.max(5, Number($(`f${i}-n`).value) || 5) }));
  const revive = { enabled: $("rev-on").checked, supply: $("rev-supply").checked, spot: $("rev-spot").checked, rest: $("rev-rest").checked, wait: $("rev-wait").checked };
  const alloc = { enabled: $("al-on").checked, ratio: ratioNow() };
  const repair = { enabled: $("rep-on").checked };
  const worldBoss = { enabled: $("wb-on").checked, crowd: $("crowd-on").checked };
  const guild = { checkin: $("guild-on").checked };
  const fusePriority = { enabled: $("fp-on").checked, slot: Number($("fp-slot").value) || 0, target: Number($("fp-target").value) || 3 };
  const result=await window.autoApi.set({ supply, fuse, fusePriority, revive, repair, guild, worldBoss, alloc });
  if(result?.stale||result?.error)return;
  window.dispatchEvent(new Event("training:saved"));
  for (const [id, key] of Object.entries(FIELDS)) $(id).value = supply[key];
  fuse.forEach((f, i) => ($(`f${i}-n`).value = f.count));
  const saved = $("saved");
  saved.style.opacity = 1;
  setTimeout(() => (saved.style.opacity = 0), 1500);
});

window.autoApi.onStatus(render);
$("sup-hunt").addEventListener("change", () => { if (latestStatus) { showHuntInfo(latestStatus); fillMobs(latestStatus); } });
window.addEventListener("petsettings:change",()=>{
  filled=false;ratioFilled=false;latestStatus=null;
  for(const id of ["sup-town","sup-hunt","sup-mob","fp-slot"]){delete $(id).dataset.picked;delete $(id).dataset.want;}
  for(const id of ["sup-town","sup-hunt","sup-mob","fp-slot"]){const el=$(id);el.value="";delete el.dataset.key;delete el.dataset.map;delete el.dataset.saved;delete el.dataset.initialized;}
  $("saved").style.opacity=0;window.autoApi.get().then(render);
});
window.autoApi.get().then(render);

"use strict";
// 試煉之塔分頁（使用者 2026-12-09）：勾一隻單人進塔、勾多隻（同一個遊戲隊伍）一起進。資料與指令經 window.towerApi（training-preload.js）。
const $ = (id) => document.getElementById(id), key = (id) => JSON.stringify(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const LEVELS = [60, 90, 120], DIFF_NAMES = ["Lv 60", "Lv 90", "Lv 120+"], TOP = (d) => (d === 2 ? 30 : 20);
let latest = null, picked = null, busy = false, quota = null, quotaFor = "", quotaAt = 0;

const pets = () => latest?.pets || [];
const pickedPets = () => pets().filter((p) => picked.has(key(p.accountId)));
/** 讀本週進度的那隻：隊長（遊戲隊伍的隊長）或單人那隻。 */
function host() {
  const list = pickedPets();
  if (list.length <= 1) return list[0] || null;
  const leader = list[0]?.party?.leader;
  return list.find((p) => p.name === leader) || list[0];
}
function defaultPick() {
  const all = pets().filter((p) => p.status === "ingame");
  const me = all.find((p) => key(p.accountId) === key(latest?.targetId)) || all[0];
  if (!me) return new Set();
  const party = me.party;
  if (party && party.members.length > 1) {
    const mates = all.filter((p) => party.members.includes(p.name));
    if (mates.length === party.members.length && mates.length <= 4) return new Set(mates.map((p) => key(p.accountId)));
  }
  return new Set([key(me.accountId)]);
}
function renderPets() {
  const box = $("pets"), list = pets();
  if (!list.length) { box.textContent = "沒有開著的桌寵。"; return; }
  const sig = JSON.stringify(list.map((p) => [p.accountId, p.name, p.level, p.status, picked.has(key(p.accountId))]));
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.replaceChildren(...list.map((p) => {
      const l = document.createElement("label"), c = document.createElement("input");
      c.type = "checkbox"; c.checked = picked.has(key(p.accountId)); c.disabled = p.status !== "ingame" || busy;
      c.onchange = () => { if (c.checked) picked.add(key(p.accountId)); else picked.delete(key(p.accountId)); quotaFor = ""; render(); };
      const t = document.createElement("span");
      t.innerHTML = `${esc(p.name || p.label)} <small>${p.level ? `Lv ${p.level}` : ""}${p.status !== "ingame" ? "・還沒進遊戲" : ""}</small>`;
      l.append(c, t);
      return l;
    }));
  }
  const sel = pickedPets();
  let text = "";
  if (sel.length > 1) {
    const party = sel[0].party, names = sel.map((p) => p.name);
    const same = !!party && sel.every((p) => p.party && p.party.leader === party.leader && names.every((n) => p.party.members.includes(n)));
    text = !same ? `<span class="warn">勾選的桌寵不在同一個遊戲隊伍，先用「組隊練功」把他們組成一隊。</span>`
      : party.members.length !== sel.length ? `<span class="warn">遊戲隊伍裡還有：${esc(party.members.filter((n) => !names.includes(n)).join("、"))}，要全隊一起勾。</span>`
      : `遊戲隊伍：隊長 ${esc(party.leader)}，共 ${sel.length} 人一起進塔。`;
    if (sel.length > 4) text = `<span class="warn">試煉之塔最多 4 人。</span>`;
  } else if (sel.length === 1) {
    const p = sel[0];
    text = p.party && p.party.members.length > 1 ? `<span class="warn">${esc(p.name)} 在遊戲隊伍裡（${esc(p.party.members.join("、"))}）：單人進塔要先離隊，或把隊友一起勾。</span>` : "單人進塔。";
  } else text = "請勾選要進塔的桌寵。";
  $("party").innerHTML = text;
}
function renderOptions() {
  const sel = pickedPets(), minLv = sel.length ? Math.min(...sel.map((p) => p.level || 0)) : 0;
  const diffSel = $("diff");
  for (const o of diffSel.options) o.disabled = !sel.length || minLv < LEVELS[+o.value];
  if (diffSel.selectedOptions[0]?.disabled || diffSel.dataset.auto !== "0") {
    const best = [2, 1, 0].find((d) => minLv >= LEVELS[d]);
    if (best !== undefined) diffSel.value = String(best);
  }
  const d = +diffSel.value, info = quota?.diffs?.[d], best = info ? info.floor : 0;
  const open = Math.min(TOP(d) - 4, Math.floor(best / 5) * 5 + 1), starts = (d === 2 ? [1, 6, 11, 16, 21, 26] : [1, 6, 11, 16]).filter((f) => f <= open);
  const want = $("floor").value;
  $("floor").replaceChildren(...starts.map((f) => new Option(`第 ${f} 層${f >= 21 ? "（煉獄）" : ""}`, String(f))));
  if (starts.includes(+want)) $("floor").value = want;
  for (const o of $("until").options) o.disabled = +o.value > 0 && +o.value > TOP(d);
  const h = host();
  $("progress").textContent = !h ? "" : quota?.error ? `讀不到本週進度：${quota.error}` : quota && quota.open === false ? "遊戲目前沒有開放試煉之塔。" :
    info ? `${h.name} 本週 ${DIFF_NAMES[d]}：最高到第 ${best}／${TOP(d)} 層${info.lock && !info.lock.mine ? `（本週獎勵綁在 ${info.lock.name}，這次是助戰）` : ""}` : "讀取本週進度中…";
  const anyBusy = sel.some((p) => p.tower?.in || p.tower?.job);
  $("start").disabled = busy || !sel.length || sel.length > 4 || anyBusy || !!quota?.error || quota?.open === false;
  $("stop").disabled = busy || !pets().some((p) => p.tower?.in || p.tower?.job);
}
function renderStatus() {
  const rows = pets().map((p) => {
    const t = p.tower;
    let s = "";
    if (t?.in) s = `在塔裡：${esc(t.room.split("・").slice(1).join("・"))}${t.job ? `（${t.job.until > 0 ? `打完第 ${t.job.until} 層出來` : "打到結束"}）` : "（自己進的）"}`;
    else if (t?.job) s = `${esc(t.job.phase || "準備中")}${t.match ? `・集合 ${t.match.ready.length}／${t.match.names.length} 已準備` : ""}`;
    else if (t?.last) s = `上次：<span class="${t.last.ok ? "ok" : "warn"}">${esc(t.last.result)}</span>（${new Date(t.last.at).toLocaleTimeString("zh-TW", { hour12: false })}）`;
    else s = p.status === "ingame" ? `沒有在塔裡${p.mapName ? `・目前「${esc(p.mapName)}」` : ""}${p.dead ? "・倒下中" : ""}` : "還沒進遊戲";
    return `<div><b>${esc(p.name || p.label)}</b>　${s}</div>`;
  });
  $("status").innerHTML = rows.join("") || "沒有開著的桌寵。";
}
async function loadQuota(force) {
  const h = host();
  const k = h ? key(h.accountId) : "";
  if (!h || (!force && k === quotaFor && Date.now() - quotaAt < 30000)) return;
  quotaFor = k; quotaAt = Date.now();
  quota = null;
  try { quota = await window.towerApi.quota(h.accountId); } catch { quota = { error: "讀取失敗" }; }
  if (quotaFor === k) renderOptions();
}
let dungeon="", entering=false;
function chooseDungeon(which) {
  dungeon=which;
  for(const k of ["tower","breath"]){
    $(k+"Panel").hidden=k!==which;
    $(k==="tower"?"chooseTower":"chooseBreath").setAttribute("aria-pressed",String(k===which));
  }
  if(latest) render();
}
$("chooseTower").onclick=()=>chooseDungeon("tower");
$("chooseBreath").onclick=()=>chooseDungeon("breath");
const breathPet=()=>pets().find(p=>key(p.accountId)===$("breathPet").value);
function renderBreath(){
  const list=pets(), select=$("breathPet"), old=select.value;
  const signature=JSON.stringify(list.map(p=>[p.accountId,p.name,p.label]));
  if(select.dataset.list!==signature){
    select.dataset.list=signature;
    select.replaceChildren(...list.map(p=>new Option(p.name||p.label,key(p.accountId))));
    if(old) select.value=old;
    else if(list.some(p=>p.accountId===latest.targetId)) select.value=key(latest.targetId);
  }
  const p=breathPet();
  $("breathEnter").disabled=entering || !p?.breath?.canEnter || p.status!=="ingame" || !!p.tower?.job;
  select.disabled=$("breathDifficulty").disabled=entering;
  $("breathStatus").replaceChildren(...list.map(p=>{
    const b=p.breath, row=document.createElement("div");
    const info=p.status!=="ingame"?"尚未進入遊戲":b?.available===false?"遊戲地圖尚未就緒，無法自動閃避":b?.inside?
      [b.name,b.difficulty,b.hearts!=null?"♥ "+b.hearts:"",b.seconds!=null?"剩 "+Math.min(180,b.seconds)+" 秒":""].filter(Boolean).join(" · "):
      b?.party?"組隊中，請從遊戲發起":!p.town?"請先回主城":p.tower?.job?"準備進塔中":b?.canEnter?"可進場":"等候角色就緒";
    row.className=b?.inside?"ok":"hint";row.textContent=(p.name||p.label)+"　"+info;
    return row;
  }));
}
$("breathPet").onchange=$("breathDifficulty").onchange=()=>{$("breathMessage").textContent="";renderBreath();};
$("breathEnter").onclick=async()=>{
  const p=breathPet(),msg=$("breathMessage");
  if(entering||!p?.breath?.canEnter)return;
  entering=true;renderBreath();msg.textContent="正在確認進度…";
  try{
    const r=await window.towerApi.breath(p.accountId,Number($("breathDifficulty").value));
    msg.textContent=r?.error||(r?.ok?"已進場，開始自動閃避。":"遊戲尚未就緒");
  }catch{msg.textContent="無法進場，請確認遊戲連線。";}
  finally{await refresh().catch(()=>{});entering=false;renderBreath();}
};
function render(){
  if(dungeon==="tower"){renderPets();renderOptions();renderStatus();loadQuota();}
  else if(dungeon==="breath")renderBreath();
}
async function refresh() {
  const data = await window.towerApi.get();
  if (!data?.pets) return;
  latest = data;
  if (!picked) picked = defaultPick();
  for (const k of [...picked]) if (!data.pets.some((p) => key(p.accountId) === k)) picked.delete(k);
  render();
}
$("diff").onchange = () => { $("diff").dataset.auto = "0"; renderOptions(); };
$("start").onclick = async () => {
  const sel = pickedPets();
  if (!sel.length || busy) return;
  busy = true; render();
  $("message").textContent = "送出中…";
  try {
    const r = await window.towerApi.start({ petIds: sel.map((p) => p.accountId), diff: +$("diff").value, floor: +$("floor").value || 1, until: +$("until").value || 0 });
    $("message").textContent = r?.error || (sel.length > 1 ? "已開始：隊長發起集合，隊員收到會自動確認，進塔後立即開始。" : "已開始：單人進塔。");
  } catch { $("message").textContent = "送出失敗，請重試。"; }
  finally { busy = false; quotaFor = ""; await refresh().catch(() => {}); }
};
$("stop").onclick = async () => {
  if (busy) return;
  const ids = pets().filter((p) => p.tower?.in || p.tower?.job).map((p) => p.accountId);
  if (!ids.length) return;
  busy = true; render();
  try { const r = await window.towerApi.stop(ids); $("message").textContent = r?.error || "已要求停止：在塔裡的會離開塔，接回原本的練功。"; }
  finally { busy = false; await refresh().catch(() => {}); }
};
refresh().catch(() => { $("pets").textContent = "讀取失敗，請切回此頁重試。"; });
const timer = setInterval(() => { if (!busy) refresh().catch(() => {}); }, 2000);
window.addEventListener("unload", () => clearInterval(timer), { once: true });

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
  for(const k of ["tower","breath","treasure"]){
    $(k+"Panel").hidden=k!==which;
    $("choose"+k[0].toUpperCase()+k.slice(1)).setAttribute("aria-pressed",String(k===which));
  }
  if(latest) render();
}
$("chooseTower").onclick=()=>chooseDungeon("tower");
$("chooseBreath").onclick=()=>chooseDungeon("breath");
$("chooseTreasure").onclick=()=>chooseDungeon("treasure");
// 選角色下拉：共用（龍息躲避戰、藏寶圖）
function fillPetSelect(select){
  const list=pets(), old=select.value;
  const signature=JSON.stringify(list.map(p=>[p.accountId,p.name,p.label]));
  if(select.dataset.list!==signature){
    select.dataset.list=signature;
    select.replaceChildren(...list.map(p=>new Option(p.name||p.label,key(p.accountId))));
    if(old) select.value=old;
    else if(list.some(p=>key(p.accountId)===key(latest.targetId))) select.value=key(latest.targetId);
  }
}
const treasurePet=()=>pets().find(p=>key(p.accountId)===$("treasurePet").value);
let treasureBusy=false;
// 1.1.18（使用者 2026-12-17：切換隊長的時候「依序使用」被重置）：練功設定每個分頁是各自載入的 html，
// 切頁、重開視窗都會回到預設值，所以把藏寶圖頁的選擇記在 localStorage，載入時套回去。
const TREASURE_UI_KEY="rajaPet.treasureUi";
let treasureUi={};try{treasureUi=JSON.parse(localStorage.getItem(TREASURE_UI_KEY)||"{}")||{};}catch{treasureUi={};}
function treasureUiSave(){
  treasureUi={pet:$("treasurePet").value||treasureUi.pet||"",chain:$("treasureChain").checked,identify:$("treasureIdentify").checked,after:afterMode(),pick:pickMode(),
    mates:[...$("treasureMateList").querySelectorAll("input")].length?[...$("treasureMateList").querySelectorAll("input:checked")].map(x=>x.value):(treasureUi.mates||[])};
  try{localStorage.setItem(TREASURE_UI_KEY,JSON.stringify(treasureUi));}catch{}
}
if(typeof treasureUi.chain==="boolean")$("treasureChain").checked=treasureUi.chain;
if(typeof treasureUi.identify==="boolean")$("treasureIdentify").checked=treasureUi.identify;
// 使用順序（1.1.20，使用者 2026-12-18）：low＝最低等稀有度先用、high＝最高等先用、空＝背包順序
const pickBoxes=()=>[...$("treasureOrder").querySelectorAll("input[data-order]")];
const pickMode=()=>pickBoxes().find(c=>c.checked)?.dataset.order||"";
if(typeof treasureUi.pick==="string")for(const c of pickBoxes())c.checked=c.dataset.order===treasureUi.pick;
for(const c of pickBoxes())c.addEventListener("change",()=>{if(c.checked)for(const o of pickBoxes())if(o!==c)o.checked=false;treasureUiSave();});
$("treasureChain").addEventListener("change",treasureUiSave);
$("treasureIdentify").addEventListener("change",treasureUiSave);
$("treasureMateList").addEventListener("change",treasureUiSave);
let treasurePetRestored=false;
const TREASURE_STATE=["清怪中","打守護首領","過關","時間到","已放棄"];
function renderTreasure(){
  fillPetSelect($("treasurePet"));
  if(!treasurePetRestored&&pets().length){
    treasurePetRestored=true;
    const want=latest?.treasureChain?.starter!=null?key(latest.treasureChain.starter):treasureUi.pet;
    if(want&&pets().some(p=>key(p.accountId)===want))$("treasurePet").value=want;
  }
  const p=treasurePet(), t=p?.treasure;
  $("treasureStart").disabled=treasureBusy||!p||p.status!=="ingame"||!!t?.job||!t?.open||(t.level||0)<110||!!p.tower?.job||!!p.tower?.in||!!p.breath?.inside||!!p.breath?.repeat;
  $("treasureStop").disabled=treasureBusy||!t?.job;
  // 為什麼不能開始／為什麼沒出發（使用者 2026-12-17：組隊後按開始卻不出發，要列出原因）
  const why=[];
  if(!p)why.push("沒有選桌寵");
  else if(p.status!=="ingame")why.push("這隻還沒進遊戲");
  else if(!t)why.push("遊戲尚未就緒");
  else{
    if(!t.open)why.push("遊戲目前沒有開放藏寶圖");
    if((t.level||0)<110)why.push("要 Lv110 才能開藏寶圖（現在 Lv"+(t.level||0)+"）");
    if(p.tower?.job||p.tower?.in)why.push("正在試煉之塔");
    if(p.breath?.inside||p.breath?.repeat)why.push("正在龍息躲避戰");
    if(t.job)why.push("這隻已經在跑自動藏寶圖（"+(t.job.phase||"準備中")+"）"+(t.job.why?"，沒出發的原因："+t.job.why:""));
    else if(t.counts&&!t.counts.maps&&!t.counts.unid&&!(t.run&&t.run.open))why.push("背包裡沒有藏寶圖（未鑑定 0、可出發 0）");
    const inChain=!!latest?.treasureChain;
    if(!t.job&&!inChain&&t.party&&t.party.leader!==p.name)why.push("這隻是隊員（隊長 "+t.party.leader+"）：按開始會先請隊長把隊長轉過來"+(pets().some(x=>x.name===t.party.leader)?"":"，但隊長不是這台電腦的桌寵，轉不了"));
    const busyMate=pets().find(x=>x!==p&&x.treasure?.job&&t.party&&t.party.members.includes(x.name));
    if(!t.job&&!inChain&&busyMate)why.push("同隊的「"+busyMate.name+"」正在跑自動藏寶圖（"+(busyMate.treasure.job.phase||"")+"），兩隻同時跑會互搶隊長，先停掉它");
  }
  if(latest?.treasureChain){const c=latest.treasureChain;why.push("依序使用進行中（第 "+(c.idx+1)+"／"+c.names.length+" 隻："+(c.names[c.idx]||"?")+"）");}
  $("treasureWhy").textContent=why.length?"目前狀況："+why.join("；"):"";
  const chain=latest?.treasureChain;
  if(chain){$("treasureStart").disabled=true;$("treasureStop").disabled=treasureBusy;$("treasureChain").checked=true;}
  $("treasurePet").disabled=$("treasureIdentify").disabled=$("treasureChain").disabled=treasureBusy||!!chain;
  const af=latest?.treasureAfter;
  if(af&&!treasureBusy&&Date.now()-treasureAfterEdit>5000)for(const c of afterBoxes())c.checked=c.dataset.after===af.mode;
  if(chain&&!treasureBusy)$("treasureMessage").textContent="依序使用中："+chain.names.map((n,k)=>k===chain.idx?"【"+n+"】":n).join(" → ");
  const ts=latest?.treasureStats;
  if(ts){
    const names=["普通藏寶圖","稀有藏寶圖","高級藏寶圖","史詩藏寶圖"].map((d,k)=>ts.names?.[k]||d), total=ts.counts.reduce((a,b)=>a+b,0);
    $("treasureStats").textContent="自 "+new Date(ts.since).toLocaleString("zh-TW",{hour12:false})+" 起開啟 "+total+" 張："+ts.counts.map((n,k)=>(k+1)+". "+(names[k]||("第 "+(k+1)+" 種"))+" "+n+" 張").join("　");
  }
  $("treasureReset").disabled=treasureBusy;
  // 選的這隻自己的隊伍狀態（使用者 2026-12-17：已經在隊伍裡卻寫「單人」）：照遊戲隊伍顯示隊長／隊員
  const myParty=p?.treasure?.party, inParty=!!myParty&&(myParty.members||[]).length>1;
  $("treasureRole").textContent=!inParty?"單人":myParty.leader===p.name?"隊長":"隊員";
  $("treasurePartyInfo").textContent=inParty?"遊戲隊伍："+myParty.members.map(n=>n===myParty.leader?n+"（隊長）":n).join("、"):"";
  // 拉進隊伍：列出其他上線的桌寵，已經在同一隊的標出來
  const lead=p, list=$("treasureMateList"), keep=new Set(list.querySelector("input")?[...list.querySelectorAll("input:checked")].map(x=>x.value):(treasureUi.mates||[]));
  const others=pets().filter(x=>x!==lead&&x.status==="ingame");
  const sig=JSON.stringify([lead?.accountId,myParty,others.map(x=>[x.accountId,x.name,x.treasure?.party?.leader])]);
  if(list.dataset.sig!==sig){
    list.dataset.sig=sig;
    list.replaceChildren(...others.map(x=>{const l=document.createElement("label");l.className="check";const c=document.createElement("input");c.type="checkbox";c.value=key(x.accountId);c.checked=keep.has(c.value);const sp=document.createElement("span");const same=lead&&(x.treasure?.party&&x.treasure.party.leader===lead.name||inParty&&myParty.members.includes(x.name));sp.textContent=(x.name||x.label)+(same?"（已在隊伍"+(inParty&&myParty.leader===x.name?"・隊長":"")+"）":"");l.append(c,sp);return l;}));
    if(!others.length)list.textContent="沒有其他上線的桌寵";
  }
  $("treasureParty").disabled=treasureBusy||!lead||lead.status!=="ingame"||!others.length;
  $("treasureStatus").replaceChildren(...pets().map(p=>{
    const t=p.treasure, row=document.createElement("div");
    let info;
    if(p.status!=="ingame")info="尚未進入遊戲";
    else if(!t)info="遊戲尚未就緒";
    else if(!t.open)info="遊戲目前沒有開放藏寶圖";
    else if((t.level||0)<110)info="Lv110 才能開藏寶圖";
    else{
      const parts=[];
      if(t.job)parts.push("自動中："+(t.job.phase||"準備中")+"（完成 "+t.job.done+" 張"+(t.job.identified?"、鑑定 "+t.job.identified+" 張":"")+"）"+(t.job.why?"　⚠ 沒出發的原因："+t.job.why:""));
      if(t.run&&t.run.own&&t.run.state<2&&t.run.left>0)parts.push((t.inside?"藏寶圖裡":"有一張還沒打完")+"："+TREASURE_STATE[t.run.state]+(t.run.state===0?" "+(t.run.kills??0)+"／"+(t.run.goal??"?"):"")+" · 剩 "+Math.floor(t.run.left/60)+" 分");
      parts.push("背包：未鑑定 "+t.counts.unid+" 張、可出發 "+t.counts.maps+" 張");
      if(!t.job&&t.last)parts.push("上次："+t.last.result);
      info=parts.join("　");
    }
    row.className=t?.job?.why?"warn":t?.job||t?.inside?"ok":"hint";row.textContent=(p.name||p.label)+"　"+info;
    return row;
  }));
}
$("treasurePet").onchange=()=>{$("treasureMessage").textContent="";treasureUiSave();renderTreasure();};
async function treasureAct(act){
  const p=treasurePet(),msg=$("treasureMessage");
  if(treasureBusy||!p)return;
  treasureBusy=true;renderTreasure();msg.textContent=act==="start"?"送出中…":"停止中…";
  try{
    // 勾了「依序使用」又勾了隊員：還沒在同一隊的先拉進隊伍再開始（使用者 2026-12-16）
    if(act==="start"&&$("treasureChain").checked){
      const want=[...$("treasureMateList").querySelectorAll("input:checked")].map(x=>pets().find(q=>key(q.accountId)===x.value)).filter(Boolean);
      const missing=want.filter(q=>q.treasure?.party?.leader!==p.name);
      if(missing.length){
        msg.textContent="先把勾的桌寵拉進隊伍…";
        const pr=await window.towerApi.treasureParty(p.accountId,want.map(q=>q.accountId));
        if(pr?.error){msg.textContent=pr.error;return;}
        await new Promise(r=>setTimeout(r,3000));
      }
    }
    const r=await window.towerApi.treasure(p.accountId,{act,identify:$("treasureIdentify").checked,chain:$("treasureChain").checked,after:afterMode(),pick:pickMode()});
    msg.textContent=r?.error||(act==="start"?($("treasureChain").checked?"已開始：先用 "+(r?.name||"")+" 的藏寶圖。":"已開始自動藏寶圖。"):"已停止自動藏寶圖。");
  }catch{msg.textContent="送出失敗，請確認遊戲連線。";}
  finally{await refresh().catch(()=>{});treasureBusy=false;renderTreasure();}
}
$("treasureStart").onclick=()=>treasureAct("start");
// 藏寶圖用光後要做什麼（使用者 2026-12-17）：三個勾選只能勾一個；跑的途中改了就送給主程式
let treasureAfterEdit=0;
const afterBoxes=()=>[...$("treasureAfter").querySelectorAll("input[data-after]")];
const afterMode=()=>afterBoxes().find(c=>c.checked)?.dataset.after||"";
// 1.1.20（使用者 2026-12-18）：「用光後」勾選也記住，切到組隊頁再回來不會變成沒勾（沒勾＝打完不接回組隊）
if(typeof treasureUi.after==="string")for(const c of afterBoxes())c.checked=c.dataset.after===treasureUi.after;
for(const c of afterBoxes())c.onchange=async()=>{
  if(c.checked)for(const o of afterBoxes())if(o!==c)o.checked=false;
  treasureAfterEdit=Date.now();treasureUiSave();
  const p=treasurePet();if(!p||!latest?.treasureAfter)return;
  const r=await window.towerApi.treasure(p.accountId,{act:"after",after:afterMode()}).catch(()=>null);
  if(r&&!r.none)$("treasureMessage").textContent=afterMode()?"已改成：用光後"+c.parentElement.textContent.replace("藏寶圖用光後","").trim():"已取消用光後的動作";
};
$("treasureParty").onclick=async()=>{
  const lead=treasurePet(),msg=$("treasureMessage");
  const ids=[...$("treasureMateList").querySelectorAll("input:checked")].map(x=>pets().find(p=>key(p.accountId)===x.value)?.accountId).filter(x=>x!==undefined);
  if(treasureBusy||!lead)return;
  if(!ids.length){msg.textContent="請先勾要拉進隊伍的桌寵。";return;}
  treasureBusy=true;renderTreasure();msg.textContent="建立隊伍、邀請中…（別的分流要切過去，會等一下）";
  try{const r=await window.towerApi.treasureParty(lead.accountId,ids);msg.textContent=r?.error||"已經把勾的桌寵拉進 "+(lead.name||lead.label)+" 的隊伍。";}
  catch{msg.textContent="送出失敗，請確認遊戲連線。";}
  finally{await refresh().catch(()=>{});treasureBusy=false;renderTreasure();}
};
$("treasureReset").onclick=async()=>{
  if(treasureBusy||!confirm("把藏寶圖開啟紀錄歸零？"))return;
  treasureBusy=true;
  try{await window.towerApi.treasureReset();$("treasureMessage").textContent="已重置藏寶圖計算。";}catch{$("treasureMessage").textContent="重置失敗。";}
  finally{await refresh().catch(()=>{});treasureBusy=false;renderTreasure();}
};
$("treasureStop").onclick=()=>treasureAct("stop");
const breathPet=()=>pets().find(p=>key(p.accountId)===$("breathPet").value);
// 本週寶盒（1.1.21）：選的那隻每個難度已拿／可拿；30 秒更新一次，換角色、打完一場馬上更新
let breathQuota=null,breathQuotaKey="",breathQuotaAt=0;
async function loadBreathQuota(p){
  const k=p?.status==="ingame"?[key(p.accountId),p.name,p.breath?.inside?1:0].join("|"):"";
  if(k&&k===breathQuotaKey&&Date.now()-breathQuotaAt<30000)return;
  if(!k){breathQuotaKey="";breathQuota=null;return;}
  if(k.slice(0,-2)!==breathQuotaKey.slice(0,-2))breathQuota=null;
  breathQuotaKey=k;breathQuotaAt=Date.now();
  let q;try{q=await window.towerApi.breathQuota(p.accountId);}catch{q={error:"讀取失敗"};}
  if(breathQuotaKey!==k)return;
  breathQuota=q||{error:"讀取失敗"};renderBreathQuota();
}
function renderBreathQuota(){
  const p=breathPet(),q=breathQuota,ok=Array.isArray(q?.diffs);
  $("breathQuotaRows").closest("table").hidden=!ok;
  $("breathQuotaNote").textContent=!p||p.status!=="ingame"?"進入遊戲後才讀得到":!q?"讀取中…":q.error?"讀不到本週進度："+q.error:
    (p.name||p.label)+"；每個難度最多 "+(q.boxes+q.bonus)+" 個（通關 "+q.boxes+"＋組隊 "+q.bonus+"），單人最多 "+q.boxes+" 個。每週一 0 點重置，寶盒寄到信箱。";
  const opts=$("breathDifficulty").options;
  for(const o of opts){const d=ok&&q.diffs[+o.value];o.dataset.name=o.dataset.name||o.textContent;o.textContent=o.dataset.name+(d?" · 本週已拿 "+(d.got+d.team)+"／"+(q.boxes+q.bonus):"");}
  if(!ok)return;
  $("breathQuotaRows").replaceChildren(...q.diffs.map((d,i)=>{
    const tr=document.createElement("tr"),full=d.got>=q.boxes,all=full&&d.team>=q.bonus;
    if(String(i)===$("breathDifficulty").value)tr.className="sel";
    const state=all?"本週已拿滿":full?"已通關，只剩組隊加成":!d.open?"未解鎖（先通關"+q.diffs[i-1].name+"）":d.got||d.team?"還能補差額":"還沒拿";
    for(const t of [d.name,(d.got+d.team)+"／"+(q.boxes+q.bonus),d.got+"／"+q.boxes,d.team+"／"+q.bonus,state]){const td=document.createElement("td");td.textContent=t;tr.append(td);}
    tr.lastChild.className=all?"ok":!d.open?"hint":"";
    return tr;
  }));
}
function renderBreath(){
  const list=pets(), select=$("breathPet");
  fillPetSelect(select);
  const p=breathPet();
  loadBreathQuota(p);renderBreathQuota();
  $("breathEnter").disabled=entering || !p?.breath?.canEnter || p.status!=="ingame" || !!p.tower?.job || !!p.breath?.repeat || !!p.treasure?.job;
  $("breathStop").hidden=!p?.breath?.repeat;$("breathStop").disabled=entering;
  select.disabled=$("breathDifficulty").disabled=$("breathRepeat").disabled=entering;
  $("breathStatus").replaceChildren(...list.map(p=>{
    const b=p.breath, row=document.createElement("div");
    const info=p.status!=="ingame"?"尚未進入遊戲":b?.available===false?"遊戲地圖尚未就緒，無法自動閃避":b?.inside?
      [b.name,b.difficulty,b.hearts!=null?"♥ "+b.hearts:"",b.seconds!=null?"剩 "+Math.min(180,b.seconds)+" 秒":""].filter(Boolean).join(" · "):
      b?.party?"組隊中，請從遊戲發起":!p.town?"請先回主城":p.tower?.job?"準備進塔中":b?.canEnter?"可進場":"等候角色就緒";
    const rep=b?.repeat?"　打到通關為止："+b.repeat.name+"・已挑戰 "+b.repeat.tries+" 次・"+(b.repeat.phase||""):b?.last?"　上次："+b.last.text:"";
    row.className=b?.inside||b?.repeat?"ok":"hint";row.textContent=(p.name||p.label)+"　"+info+rep;
    return row;
  }));
}
$("breathPet").onchange=$("breathDifficulty").onchange=()=>{$("breathMessage").textContent="";renderBreath();};
$("breathEnter").onclick=async()=>{
  const p=breathPet(),msg=$("breathMessage");
  if(entering||!p?.breath?.canEnter)return;
  entering=true;renderBreath();msg.textContent="正在確認進度…";
  try{
    const repeat=$("breathRepeat").checked;
    const r=await window.towerApi.breath(p.accountId,Number($("breathDifficulty").value),repeat);
    msg.textContent=r?.error||(r?.ok?(repeat?"已進場，開始自動閃避；沒撐滿會自動再挑戰，直到通關。":"已進場，開始自動閃避。"):"遊戲尚未就緒");
  }catch{msg.textContent="無法進場，請確認遊戲連線。";}
  finally{await refresh().catch(()=>{});entering=false;renderBreath();}
};
$("breathStop").onclick=async()=>{
  const p=breathPet();if(!p||entering)return;
  entering=true;renderBreath();
  try{const r=await window.towerApi.breathStop(p.accountId);$("breathMessage").textContent=r?.error||"已停止重複挑戰（這一場照樣打完）。";}
  catch{$("breathMessage").textContent="送出失敗，請重試。";}
  finally{await refresh().catch(()=>{});entering=false;renderBreath();}
};
function render(){
  if(dungeon==="tower"){renderPets();renderOptions();renderStatus();loadQuota();}
  else if(dungeon==="breath")renderBreath();
  else if(dungeon==="treasure")renderTreasure();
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

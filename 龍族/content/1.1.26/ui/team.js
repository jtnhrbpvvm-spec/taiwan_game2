"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const key = (id) => (id === null ? "null" : String(id));
const unkey = (k) => (k === "null" ? null : k);
let latest = null;
let transferring = false; // 正在轉移隊長
const picked = new Set(); // 勾選的隊員（accountId 的 key）

let displayedGroup=null,switchingGroup=false,draftQueue=Promise.resolve(true),draftRevision=0,draftDirty=false;
const groupOf=st=>st?.groupId||1;
function otherGroup(id,st=latest){return st?.teams?.find(g=>g.groupId!==groupOf(st)&&[g.team,g.draft].some(t=>t&&(t.leaderId===id||t.memberIds?.includes(id))))?.groupId;}
function draftSnapshot(){if(!$("leader").value)return null;return {groupId:groupOf(latest),leaderId:unkey($("leader").value),memberIds:[...picked].filter(k=>k!==$("leader").value).map(unkey),mapId:$("map").value,mob:Number($("mob").value)||0,bossFirst:$("bossFirst").checked,spot:$("spot").checked,room:parseRoom($("room").value)};}
function editDraft(){draftDirty=true;return saveDraft();}
function saveDraft(){
  if(!draftDirty)return draftQueue;
  if(!window.teamApi.draft||latest?.team||latest?.pending)return Promise.resolve(true);
  const req=draftSnapshot();if(!req)return Promise.resolve(true);const revision=++draftRevision;
  draftQueue=draftQueue.then(async()=>{const result=await window.teamApi.draft(req);if(result?.error){if(groupOf(latest)===req.groupId){$("msg").className="bad";$("msg").textContent=result.error;render(await window.teamApi.get());}return false;}
    if(revision===draftRevision&&groupOf(latest)===req.groupId){draftDirty=false;render(result);}return true;
  }).catch(()=>{$("msg").textContent="組隊設定儲存失敗，請重試";return false;});return draftQueue;
}
async function switchGroup(group){
  if(switchingGroup||group===groupOf(latest)||!window.teamApi.select)return;switchingGroup=true;
  for(const b of document.querySelectorAll("#teamGroups button"))b.disabled=true;
  try{if(!await saveDraft())return;const state=await window.teamApi.select(group);if(state?.error){$("msg").textContent=state.error;return;}render(state);}finally{switchingGroup=false;for(const b of document.querySelectorAll("#teamGroups button"))b.disabled=false;}
}
for(const b of document.querySelectorAll("#teamGroups button"))b.onclick=()=>switchGroup(Number(b.dataset.group));

function petLine(p) {
  if (p.status !== "ingame") return `<span class="warn">${p.status === "login" || p.status === "expired" ? "還沒登入" : p.status === "queue" ? "登入排隊" : "連線中"}</span>`;
  const where = p.dead ? `<span class="bad">倒下中</span>` : p.town ? "在主城" : "在練功地圖";
  return `Lv.${p.level ?? "?"}・${where}${p.watching ? "・遊戲視窗開著" : ""}` +
    (p.party ? `・隊伍：${esc(p.party.leader)} 帶 ${p.party.members.length} 人${p.party.destination ? (p.party.here ? "（在隊伍房間）" : "（不在隊伍房間）") : ""}` : "") +
    (p.teamState ? `<br />${esc(p.teamState)}` : "");
}

/** 指定怪物：列出選定地圖的怪（等級、首領），跟遊戲小地圖下方「怪物」選單同一份。換地圖就重列、沒有的怪改回不指定。 */
function fillMobs(maps, team) {
  const sel = $("mob");
  const map = maps.find((m) => m.id === $("map").value);
  const mobs = map?.monsters || [];
  const native=latest?.pets.find(p=>key(p.accountId)===$("leader").value)?.nativeTargets?.available;
  if(native&&window.NativeMonsterTargets){window.NativeMonsterTargets.mount("mob",unkey($("leader").value),map);return;}window.NativeMonsterTargets?.hide("mob");
  const sig = JSON.stringify([native,map?.id, mobs.map((m) => m.no)]);
  const want = sel.dataset.user || (native?"-1":team ? String(team.mob || 0) : sel.value || "0");
  if (sel.dataset.sig !== sig) {
    const lv = (m) => `Lv ${m.levelMax ?? m.levelMin}`;
    sel.replaceChildren(new Option("不指定（照自動戰鬥）", "0"), ...mobs.map((m) => new Option(`${m.boss ? "【首領】" : ""}${m.name}｜${lv(m)}`, String(m.no))));
    sel.dataset.sig = sig;
  }
  sel.value = [...sel.options].some((o) => o.value === want) ? want : "0";
}

// ---- 房間：私人房／公開房（使用者 2026-11-23：讀遊戲的公開房，隊長決定去哪間、隊友一起過去） ----
let rooms = null; // { key:"隊長|地圖", total, list:[[房號,人數]], more, here, max, error, loading }
const roomKeyOf = (petKey, mapId) => `${petKey}|${mapId}`;
function curRoomKey() {
  const team = latest?.team;
  return roomKeyOf(team ? key(team.leaderId) : $("leader").value, $("map").value);
}
function roomValue(r) { return r && r.kind === "public" ? `pub:${r.no || 0}` : "private"; }
function parseRoom(v) {
  if ($("roomBest").checked) return { kind: "public", no: 0, best: true }; // 自動進人數最多的公開房（使用者 2026-11-23）
  return v && v.startsWith("pub:") ? { kind: "public", no: Number(v.slice(4)) || 0 } : { kind: "private", tier: Number($("tier").value) || 0 };
}
function fillRooms() {
  const sel = $("room"), team = latest?.team;
  const ok = rooms && rooms.key === curRoomKey() && !rooms.error;
  const max = rooms?.max || 16;
  const size = team ? team.memberIds.length + 1 : picked.size + 1;
  const opts = [new Option("私人房（只有隊伍）", "private"), new Option(`公開房・快速加入${ok ? `（這張圖公開房共 ${rooms.total} 人）` : ""}`, "pub:0")];
  if (ok) for (const [no, n] of rooms.list) {
    const o = new Option(`公開房 ${no}｜${n}/${max} 人${rooms.here === no ? "（隊長在這間）" : ""}${n + size > max ? "（擠不下全隊）" : ""}`, `pub:${no}`);
    o.disabled = n >= max;
    opts.push(o);
  }
  // 組隊中正在用的那間不在清單裡也要列出來
  const using = team ? roomValue(team.room) : null;
  if (using && !opts.some((o) => o.value === using)) opts.push(new Option(`公開房 ${using.slice(4)}`, using));
  const want = sel.dataset.user || (team ? using : sel.value) || "private";
  const sig = JSON.stringify(opts.map((o) => [o.value, o.text, o.disabled]));
  if (sel.dataset.sig !== sig) { sel.replaceChildren(...opts); sel.dataset.sig = sig; }
  sel.value = opts.some((o) => o.value === want && !o.disabled) ? want : "private";
  const best = $("roomBest");
  if (!best.dataset.user) best.checked = team ? !!team.room?.best : best.checked;
  sel.disabled = best.checked;
  $("roomsMore").hidden = !(ok && rooms.more);
  $("roomsLoad").disabled = !!rooms?.loading;
  $("roomsMore").disabled = !!rooms?.loading;
  $("roomGo").hidden = !team;
  if (!$("tier").dataset.user && team) $("tier").value = String(team.room?.tier || 0);
  $("tier").disabled = best.checked || sel.value !== "private";
  const leader = latest?.pets.find(p=>key(p.accountId)===$("leader").value);
  RoomDifficulty.draw({tiers:leader?.roomTiers,map:leader?.huntMaps.find(m=>m.id===$("map").value),privateRoom:!$("tier").disabled,levels:(latest?.pets||[]).filter(p=>key(p.accountId)===$("leader").value||picked.has(key(p.accountId))).map(p=>p.level)});
  const tierSame = $("tier").disabled || Number($("tier").value) === (team?.room?.tier || 0);
  $("roomGo").disabled = !team || (tierSame && (best.checked ? !!team.room?.best : sel.value === using && !team.room?.best) && $("map").value === team.mapId && $("mob").value === String(team.mob || 0));
  const hint = $("roomHint");
  if (rooms?.loading) hint.dataset.state = "正在讀取公開房…";
  else if (rooms?.error && rooms.key === curRoomKey()) hint.dataset.state = `讀不到公開房：${rooms.error}`;
  else if (ok) hint.dataset.state = rooms.list.length ? "" : "這張圖目前沒有公開房（選快速加入會開一間新的）";
  else hint.dataset.state = "";
  let st = $("roomState");
  if (!st) { st = document.createElement("div"); st.id = "roomState"; st.className = "hint warn"; hint.before(st); }
  st.textContent = hint.dataset.state;
  st.hidden = !hint.dataset.state;
}
async function loadRooms(more) {
  const team = latest?.team;
  const petKey = team ? key(team.leaderId) : $("leader").value;
  const mapId = $("map").value;
  if (!mapId) return;
  const k = roomKeyOf(petKey, mapId),requestGroup=groupOf(latest);
  const after = more && rooms?.key === k ? rooms.list.at(-1)?.[0] : 0;
  const prev = more && rooms?.key === k ? rooms.list : [];
  rooms = { list: [], total: 0, ...(rooms?.key === k && !rooms.error ? rooms : {}), key: k, loading: true, error: "" };
  fillRooms();
  const r = await window.teamApi.rooms({ petId: unkey(petKey), mapId, after });
  if(groupOf(latest)!==requestGroup)return;
  if (curRoomKey() !== k) { rooms = null; fillRooms(); return; } // 讀的時候換了地圖／隊長
  rooms = r?.error ? { key: k, error: r.error, list: [] } : { key: k, total: r.total, list: [...prev, ...r.rooms], more: r.more, here: r.here, max: r.max || 16 };
  fillRooms();
}
$("roomsLoad").addEventListener("click", () => loadRooms(false));
$("roomsMore").addEventListener("click", () => loadRooms(true));
$("room").addEventListener("change", () => { $("room").dataset.user = $("room").value; fillRooms();editDraft(); });
$("tier").addEventListener("change", () => { $("tier").dataset.user = "1"; fillRooms(); editDraft(); });
$("roomBest").addEventListener("change", () => { $("roomBest").dataset.user = "1"; fillRooms();editDraft(); });
$("roomGo").addEventListener("click", async () => {
  const r = await window.teamApi.room({ ...parseRoom($("room").value), mapId: $("map").value, mob: Number($("mob").value) || 0 });
  $("msg").className = r?.error ? "bad" : "ok";
  $("msg").textContent = r?.error || "隊長換地圖／房間中，隊員會跟過去";
  if (!r?.error) for (const id of ["room", "map", "mob", "roomBest", "tier"]) delete $(id).dataset.user;
  render(await window.teamApi.get());
});
let roomAutoKey = "";
/** 隊長或地圖換了就自動讀一次公開房。 */
function autoLoadRooms() {
  const k = curRoomKey();
  if (k === roomAutoKey || !k.split("|")[1]) return;
  const L = latest?.pets.find((p) => key(p.accountId) === k.split("|")[0]);
  if (!L || L.status !== "ingame") return;
  roomAutoKey = k;
  delete $("room").dataset.user;
  loadRooms(false);
}

// 重開桌寵後組隊（只放記憶體）結束了，但遊戲裡的隊伍還在（使用者 2026-11-23）：
// 偵測桌寵們已經在同一個遊戲隊伍 → 自動帶入隊長、勾好隊員，按「開始組隊」就接著用（已在隊伍裡不會重新邀請）
let partySeen = "";
function detectParty(st) {
  const lead = st.pets.find((p) => !otherGroup(p.accountId,st)&&p.party && p.name && p.party.leader === p.name && p.party.members.length > 1);
  if (!lead) { partySeen = ""; $("partyFound")?.remove(); return; }
  const mates = st.pets.filter((p) => !otherGroup(p.accountId,st)&&p !== lead && p.name && lead.party.members.includes(p.name));
  if (!mates.length) return;
  const sig = JSON.stringify([key(lead.accountId), ...mates.map((p) => key(p.accountId))]);
  if (sig !== partySeen) {
    partySeen = sig;
    $("leader").value = key(lead.accountId);
    picked.clear();
    mates.forEach((p) => picked.add(key(p.accountId)));
    const d = lead.party.destination;
    if (d && d.mapId && [...$("map").options].some((o) => o.value === d.mapId)) $("map").value = d.mapId;
  }
  let el = $("partyFound");
  if (!el) { el = document.createElement("div"); el.id = "partyFound"; el.className = "hint ok"; $("pets").before(el); }
  el.textContent = `偵測到遊戲裡的隊伍：${lead.name} 帶 ${mates.map((p) => p.name).join("、")}（已帶入隊長、勾好隊員；選好地圖和房間按「開始組隊」接著用，不用重新邀請）`;
}

function render(st) {
  if(!st?.pets||st.error)return;
  const changed=displayedGroup!==groupOf(st);latest=st;
  if(changed){
    displayedGroup=groupOf(st);draftDirty=false;picked.clear();for(const id of st.draft?.memberIds||[])picked.add(key(id));
    for(const id of ["leader","map","mob","room","roomBest","bossFirst","tier"]){const el=$(id);for(const k of ["sig","key","user","initialized"])delete el.dataset[k];if(el.tagName==="SELECT")el.value="";}
    rooms=null;roomAutoKey="";partySeen="";$("msg").textContent="";
    $("tier").value=String((st.team||st.pending||st.draft)?.room?.tier||0);$("spot").checked=st.draft?.spot!==false;$("bossFirst").checked=!!st.draft?.bossFirst;$("roomBest").checked=!!st.draft?.room?.best;
    if(st.draft){$("room").dataset.user=roomValue(st.draft.room);$("bossFirst").dataset.initialized="1";}
  }
  for(const b of document.querySelectorAll("#teamGroups button")){b.setAttribute("aria-selected",String(Number(b.dataset.group)===displayedGroup));b.style.background=Number(b.dataset.group)===displayedGroup?"#c9973f":"#3a2f20";b.style.color=Number(b.dataset.group)===displayedGroup?"#1b120a":"#f2d9a6";}
  $("groupHint").textContent="　目前設定第 "+displayedGroup+" 組";
  for(const k of [...picked])if(otherGroup(unkey(k),st))picked.delete(k);
  const team = st.team||st.pending;
  const leaderSel = $("leader");
  const ready = st.pets.filter((p) => !otherGroup(p.accountId,st)&&p.status === "ingame" && p.name);
  const want = team ? key(team.leaderId) : leaderSel.value || (st.draft?key(st.draft.leaderId):key(ready[0]?.accountId ?? st.pets.find(p=>!otherGroup(p.accountId,st))?.accountId ?? null));
  const opts = st.pets.map(p=>{const other=otherGroup(p.accountId,st),o=new Option(`${p.name||"（未登入）"}・${p.label}${other?"（第 "+other+" 組）":""}`,key(p.accountId));o.disabled=!!other;return o;});
  const sig = JSON.stringify(opts.map((o) => [o.text,o.disabled]));
  if (leaderSel.dataset.sig !== sig) { leaderSel.replaceChildren(...opts); leaderSel.dataset.sig = sig; }
  leaderSel.value=opts.some(o=>o.value===want&&!o.disabled)?want:opts.find(o=>!o.disabled)?.value||"";
  if (team) { picked.clear(); team.memberIds.forEach((id) => picked.add(key(id))); }
  else if(!st.draft) detectParty(st);

  const leader = st.pets.find((p) => key(p.accountId) === leaderSel.value);
  const mapSel = $("map");
  // 隊長還在登入排隊時遊戲還沒給地圖清單：先借其他已進遊戲桌寵的清單，開團時主程式再用隊長的清單核對
  const maps = leader?.huntMaps?.length ? leader.huntMaps : (st.pets.find((p) => picked.has(key(p.accountId)) && p.huntMaps?.length) || st.pets.find((p) => p.huntMaps?.length))?.huntMaps || [];
  const mapSig = JSON.stringify(maps.map((m) => m.id));
  const mapWant = mapSel.dataset.user || (team ? team.mapId : changed?st.draft?.mapId:null) || mapSel.value || leader?.huntMap || leader?.lastHuntMap?.id || "";
  if (mapSel.dataset.sig !== mapSig) {
    mapSel.replaceChildren(...(maps.length ? maps.map((m) => Object.assign(new Option(`${m.name}｜怪物 Lv.${m.levelMin}${m.levelMin === m.levelMax ? "" : `–${m.levelMax}`}${m.vault ? (m.closed ? "（週五 22:30～週六 24:00 才開）" : "（限時開放中）") : ""}`, m.id), { disabled: !!m.closed })) : [new Option("（隊長連上遊戲後才會列出地圖）", "")]));
    mapSel.dataset.sig = mapSig;
  }
  if ([...mapSel.options].some((o) => o.value === mapWant)) mapSel.value = mapWant;
  fillMobs(maps, team);
  fillRooms();
  RoomDifficulty.draw({ tiers: leader?.roomTiers, map: maps.find(m=>m.id===mapSel.value), privateRoom: !$("tier").disabled,
    levels: st.pets.filter(p=>key(p.accountId)===leaderSel.value||picked.has(key(p.accountId))).map(p=>p.level) });
  autoLoadRooms();
  $("spot").checked = team ? team.spot !== false : $("spot").checked;
  if(!$("bossFirst").dataset.user){
    if(team)$("bossFirst").checked=team.bossFirst===true;
    else if(!$("bossFirst").dataset.initialized){$("bossFirst").checked=!!leader?.bossFirst;$("bossFirst").dataset.initialized="1";}
  }

  $("pets").replaceChildren(...st.pets.filter((p) => key(p.accountId) !== leaderSel.value).map((p) => {
    const div = document.createElement("div");
    div.className = "pet";
    const k = key(p.accountId);
    div.innerHTML = `<input type="checkbox" data-k="${esc(k)}" ${picked.has(k) ? "checked" : ""} ${team||otherGroup(p.accountId,st) ? "disabled" : ""} />` +
      `<div class="who"><b>${esc(p.name || "（未登入）")}</b>　<span class="muted">${esc(p.label)}</span><div class="state">${otherGroup(p.accountId,st)?"第 "+otherGroup(p.accountId,st)+" 組已使用；":""}${petLine(p)}</div></div>` +
      (picked.has(k) && !st.pending ? `<button type="button" class="secondary small transfer" data-transfer="${esc(k)}" ${transferring || (st.team && p.status !== "ingame") ? "disabled" : ""}>轉移隊長</button>` : "");
    return div;
  }));
  if (!st.pets.some((p) => key(p.accountId) !== leaderSel.value)) $("pets").innerHTML = `<div class="hint">只有一隻桌寵：請到上方「自己練功」分頁。要組隊先到「桌寵管理」多開幾隻。</div>`;

  for (const id of ["leader", "spot"]) $(id).disabled = !!team; // 地圖、怪物、房間組隊中也能改，按「套用」生效
  $("start").disabled = !!team||!leaderSel.value||!picked.size;
  $("bossFirst").disabled=!!st.pending&&!st.team;
  $("stop").disabled = !team&&!st.draft&&!st.pending; // 遊戲裡還在隊伍也能解散
  $("save").disabled = !leaderSel.value||!picked.size;
  // 藏寶圖用光後接回組隊要用的設定（1.1.20）
  const last=st.teams?.find(g=>g.groupId===displayedGroup)?.last;
  if(last){const n=id=>{const p=st.pets.find(x=>key(x.accountId)===key(id));return p?p.name||p.label:"（已關閉的桌寵）";};
    const mapName=(st.pets.flatMap(p=>p.huntMaps||[]).find(m=>m.id===last.mapId)||{}).name||last.mapId;
    $("savedHint").textContent=`　目前記住：隊長 ${n(last.leaderId)}、隊員 ${last.memberIds.map(n).join("、")}、地圖「${mapName}」`;}
  else $("savedHint").textContent="　目前還沒有記住的設定。";

  if (team) {
    const L = st.pets.find((p) => key(p.accountId) === key(team.leaderId));
    const lines = [`${team.hold ? `<span class="warn">打藏寶圖中，組隊暫停</span>（遊戲隊伍不拆，打完自動接回；按「套用」會停藏寶圖、直接過去）<br />` : ""}<span class="ok">組隊中</span>：隊長 <b>${esc(L?.name || "?")}</b>，目的地「${esc(team.mapName)}」` +
      `${team.room?.kind === "public" ? `公開房${team.room.best ? "（自動挑人最多的）" : ""}${team.dest ? ` ${esc(team.dest.no)}` : team.room.no ? ` ${esc(team.room.no)}（隊長前往中）` : team.room.best ? " 隊長找房間中" : "（快速加入，隊長前往中）"}` : "私人房・" + RoomDifficulty.name(team.room?.tier)}${team.bossFirst ? "，先找 BOSS" : ""}${team.mobName ? `，指定怪物「${esc(team.mobName)}」` : ""}（${new Date(team.startedAt).toLocaleTimeString("zh-TW", { hour12: false })} 開始）`];
    lines.push(`隊長：${L ? petLine(L) : "桌寵已關閉"}`);
    $("now").innerHTML = lines.join("<br />");
  } else $("now").textContent = "沒有在組隊。";
  if(st.pending&&!st.team){
    const wait=[st.pending.leaderId,...st.pending.memberIds].map(id=>st.pets.find(p=>key(p.accountId)===key(id))).filter(p=>p&&(p.status!=="ingame"||!p.name));
    $("now").textContent=st.pending.waitLogin?`等待角色進遊戲：${wait.length?wait.map(p=>`${p.name||p.label}（${p.status==="queue"?"登入排隊":"連線中"}）`).join("、"):"全部到齊，開團中…"}。全部進遊戲後自動開團「${st.pending.mapName||""}」。`:"本組正在等待角色登入，將自動恢復組隊練功。";
    $("roomGo").disabled=true;
  }
  const log = st.pets.flatMap((p) => (p.log || []).map((l) => `${l.slice(0, 8)} [${p.name || p.label}] ${l.slice(9)}`)).sort().reverse();
  $("log").textContent = log.length ? log.join("\n") : "（還沒有）";
}

// 轉移隊長：組隊中＝遊戲裡真的交棒；還沒開始組隊＝只把上面「隊長」換成他，原隊長變隊員
$("pets").addEventListener("click", async (e) => {
  const k = e.target.dataset?.transfer;
  if (k === undefined || transferring || !latest) return;
  const name = latest.pets.find((p) => key(p.accountId) === k)?.name || "他";
  if (!latest.team) {
    const old = $("leader").value, map = $("map").value;
    picked.delete(k); picked.add(old);
    $("leader").value = k;
    rooms = null;
    render(latest);
    if ([...$("map").options].some((o) => o.value === map)) { $("map").value = map; render(latest); }
    $("msg").className = "ok"; $("msg").textContent = `隊長換成 ${name}`;
    editDraft();
    return;
  }
  transferring = true;
  for (const b of $("pets").querySelectorAll("[data-transfer]")) b.disabled = true;
  $("msg").className = "warn"; $("msg").textContent = `正在把隊長交給 ${name}…`;
  let r;
  try { r = await window.teamApi.transfer(unkey(k)); } catch { r = { error: "轉移隊長沒成功，請再試一次" }; }
  transferring = false;
  for (const id of ["room", "map", "mob", "roomBest", "tier"]) delete $(id).dataset.user;
  rooms = null;
  render(await window.teamApi.get());
  $("msg").className = r?.error ? "bad" : "ok";
  $("msg").textContent = r?.error || `隊長已交給 ${r.name || name}`;
});
$("pets").addEventListener("change", (e) => {
  const k = e.target.dataset?.k;
  if (k === undefined) return;
  if(otherGroup(unkey(k)))return;
  if (e.target.checked) picked.add(k); else picked.delete(k);
  $("start").disabled=!picked.size||!$("leader").value;editDraft();
});
$("map").addEventListener("change", () => { if (latest?.team) $("map").dataset.user = $("map").value; latest && render(latest);editDraft(); });
$("mob").addEventListener("change", () => { $("mob").dataset.user = $("mob").value; latest && render(latest);editDraft(); });
$("leader").addEventListener("change", () => { picked.delete($("leader").value); delete $("bossFirst").dataset.initialized; delete $("bossFirst").dataset.user; $("map").dataset.sig = ""; $("map").value = ""; latest && render(latest);editDraft(); });
$("bossFirst").addEventListener("change",async()=>{
  const el=$("bossFirst");el.dataset.user="1";
  if(!latest?.team){editDraft();return;}
  el.disabled=true;
  try{
    const r=await window.teamApi.priority(el.checked);
    $("msg").className=r?.error?"bad":"ok";
    $("msg").textContent=r?.error||(el.checked?"全隊已開啟先找 BOSS":"全隊已取消先找 BOSS");
    delete el.dataset.user;render(await window.teamApi.get());
  }finally{el.disabled=false;}
});
$("start").addEventListener("click", async () => {
  await draftQueue;
  const r = await window.teamApi.start({ leaderId: unkey($("leader").value), memberIds: [...picked].filter((k) => k !== $("leader").value).map(unkey), mapId: $("map").value,
    mob: Number($("mob").value) || 0, bossFirst: $("bossFirst").checked, spot: $("spot").checked, room: parseRoom($("room").value) });
  $("msg").className = r?.error ? "bad" : "ok";
  $("msg").textContent = r?.error || (r?.waiting ? "已排定：還有角色在登入排隊，全部進遊戲後自動開團" : "已開始：隊員回城等邀請中");
  if (!r?.error) { delete $("bossFirst").dataset.user; delete $("room").dataset.user; delete $("roomBest").dataset.user; }
  render(await window.teamApi.get());
});
$("save").addEventListener("click", async () => {
  const req=draftSnapshot();
  if(!req){$("msg").className="bad";$("msg").textContent="請先選隊長";return;}
  if(!latest?.team&&!latest?.pending){draftDirty=true;await saveDraft();}else await draftQueue;
  const r=await window.teamApi.save(req);
  $("msg").className=r?.error?"bad":"ok";
  $("msg").textContent=r?.error||`已儲存第 ${r.saved.group} 組設定（${r.saved.mapName}）：藏寶圖用光後會照這份設定接回組隊`;
  if(!r?.error)render(r);
});
// 從小百科「打怪掉落」點過來：選那隻桌寵、帶入地圖（和怪物）
let pendingPreset = null;
function applyPreset() {
  const p = pendingPreset;
  if (!p || !latest) return;
  pendingPreset = null;
  if (latest.team) { $("msg").className = "warn"; $("msg").textContent = `組隊進行中：要去「${p.mapName}」請先解散`; return; }
  if ([...$("leader").options].some((o) => o.value === key(p.petId))) { $("leader").value = key(p.petId); $("map").dataset.sig = ""; $("map").value = ""; render(latest); }
  const leader = latest.pets.find((x) => key(x.accountId) === $("leader").value);
  const map = (leader?.huntMaps || []).find((m) => m.name === p.mapName);
  if (!map) {
    $("msg").className = "warn";
    $("msg").textContent = leader?.huntMaps?.length ? `「${p.mapName}」不在傳送清單裡，請自己選地圖` : "這隻桌寵還沒連上遊戲，連上後再選地圖";
    return;
  }
  $("map").value = map.id;
  render(latest);editDraft();
  const mob = p.mobName && (map.monsters || []).find((m) => m.name === p.mobName);
  if (mob) $("mob").value = String(mob.no);
  $("msg").className = "ok";
  $("msg").textContent = `已帶入「${map.name}」${mob ? `、指定怪物「${mob.name}」` : ""}：按「開始組隊」`;
}
window.teamApi.onPreset((p) => { pendingPreset = p; applyPreset(); });

$("stop").addEventListener("click", async () => {
  const result=await window.teamApi.stop();if(result?.error){$("msg").textContent=result.error;return;}
  picked.clear();draftDirty=false;displayedGroup=null;
  $("msg").className = "ok";
  $("msg").textContent = "已解散";
  render(await window.teamApi.get());
});
$("spot").addEventListener("change",editDraft);
window.teamApi.onStatus(render);
window.teamApi.get().then((st) => { render(st); applyPreset(); });

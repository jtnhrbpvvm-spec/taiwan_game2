"use strict";
const lvOf=m=>Number.isFinite(m.levelMax??m.levelMin)?"（Lv."+(m.levelMax??m.levelMin)+"）":"";
const $=id=>document.getElementById(id),key=id=>JSON.stringify(id);let latest,busy=false,changing=false,epoch=0;
const selected=()=>latest?.pets.find(p=>key(p.accountId)===$("pet").value);
function monsters(want){const p=selected(),map=p?.huntMaps.find(m=>m.id===$("map").value);if(p?.nativeTargets?.available&&window.NativeMonsterTargets){window.NativeMonsterTargets.mount("mob",p.accountId,map);return;}window.NativeMonsterTargets?.hide("mob");$("mob").replaceChildren(new Option("不指定（一般自動戰鬥）","0"),...(map?.monsters||[]).map(m=>new Option((m.boss?"【首領】":"")+m.name+lvOf(m),String(m.no))));$("mob").value=[...$("mob").options].some(o=>o.value===String(want))?String(want):"0";}
function difficulty(){ const p=selected();$("tier").disabled=$("solo-room").value!=="private"; RoomDifficulty.draw({tiers:p?.roomTiers,map:p?.huntMaps.find(m=>m.id===$("map").value),privateRoom:!$("tier").disabled,levels:[p?.level].filter(Number.isFinite)}); }
$("solo-room").onchange=difficulty;$("tier").onchange=difficulty;
function fill(){const p=selected();$("map").replaceChildren(...(p?.huntMaps||[]).map(m=>Object.assign(new Option(`${m.name}｜怪物 Lv.${m.levelMin===m.levelMax?m.levelMin:m.levelMin+"～"+m.levelMax}${m.vault?(m.closed?"（週五 22:30～週六 24:00 才開）":"（限時開放中）"):""}`,m.id),{disabled:!!m.closed})));const want=p?.huntMap||p?.lastHuntMap?.id; if(want&&[...$("map").options].some(o=>o.value===want))$("map").value=want;$("bossFirst").checked=!!p?.bossFirst;$("spot").checked=p?.spot!==false;$("solo-room").value=p?.huntRoom?.kind==="private"?"private":"public";$("tier").value=String(p?.huntRoom?.tier||0);difficulty();monsters(p?.nativeTargets?.available?-1:p?.huntMob||0);$("start").disabled=busy||p?.status!=="ingame"||!$("map").value;}
function summary(){
  $("locations").textContent=(latest?.pets||[]).map(p=>{
    const maps=p.huntMaps||[],entry=latest.teams?.find(g=>g.active&&g.team&&(g.team.leaderId===p.accountId||g.team.memberIds.includes(p.accountId))),team=entry?.team||latest.team;
    const grouped=!!team&&(team.leaderId===p.accountId||team.memberIds.includes(p.accountId));
    const mapName=id=>maps.find(m=>m.id===id)?.name||id;
    const current=p.status==="ingame"?(p.mapName||mapName(p.mapId)||"位置讀取中"):"尚未進入遊戲";
    const target=grouped?(team.mapName||mapName(team.mapId)):(mapName(p.huntMap)||p.lastHuntMap?.name||mapName(p.lastHuntMap?.id));
    return (p.name||p.label)+"：目前「"+current+"」"+(p.status==="ingame"?(p.dead?"（倒下中）":p.town?"（主城）":""):"")+
      "；"+(grouped?"組隊目標"+(entry?"（第 "+entry.groupId+" 組）":""):"練功設定")+"「"+(target||"尚未指定")+"」"+((grouped?team.bossFirst:p.bossFirst)?"・先找 BOSS":"");
  }).join("\n");
}
async function refresh(reset=false){const token=++epoch;const data=await window.soloApi.get();if(token!==epoch||!data?.pets)return;latest=data;const previous=$("pet").value;$("pet").replaceChildren(...data.pets.map(p=>new Option(p.name||p.label,key(p.accountId))));const wanted=data.pets.some(p=>key(p.accountId)===previous)?previous:key(data.targetId);$("pet").value=data.pets.some(p=>key(p.accountId)===wanted)?wanted:key(data.pets[0]?.accountId);if(reset||$("pet").value!==previous)fill();else $("start").disabled=busy||selected()?.status!=="ingame"||!$("map").value;summary();difficulty();}
async function choose(id){if(changing||busy)return;changing=true;try{const r=await window.soloApi.select(id);if(r?.error){$("message").textContent=r.error;return;}$("pet").value=key(id);await refresh(true);$("message").textContent="";}finally{changing=false;}}
$("pet").onchange=()=>choose(JSON.parse($("pet").value));$("map").onchange=()=>{difficulty();monsters(selected()?.nativeTargets?.available?-1:0);$("start").disabled=busy||selected()?.status!=="ingame"||!$("map").value;};
$("start").onclick=async()=>{const p=selected();if(!p||busy)return;const req={petId:p.accountId,mapId:$("map").value,mob:Number($("mob").value)||0,bossFirst:$("bossFirst").checked,spot:$("spot").checked,room:$("solo-room").value==="private"?{kind:"private",tier:Number($("tier").value)||0}:{kind:"public"}};busy=true;$("pet").disabled=true;$("start").disabled=true;try{const r=await window.soloApi.start(req);$("message").textContent=r?.error||"已套用「"+r.name+"」到「"+r.mapName+"」，其他桌寵的地點不變。";if(!r?.error)await refresh(true);}catch{$("message").textContent="套用失敗，請重試。";}finally{busy=false;$("pet").disabled=false;$("start").disabled=selected()?.status!=="ingame"||!$("map").value;}};
window.soloApi.onStatus?.(data=>{if(!data?.pets)return;latest={...latest,...data};summary();});
window.addEventListener("solo:target",e=>choose(e.detail));refresh(true).catch(()=>{$("message").textContent="讀取失敗，請切回此頁重試。";});const timer=setInterval(()=>{if(!busy&&!changing)refresh().catch(()=>{});},2000);window.addEventListener("unload",()=>clearInterval(timer),{once:true});

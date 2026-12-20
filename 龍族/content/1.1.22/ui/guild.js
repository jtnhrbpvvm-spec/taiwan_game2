"use strict";
const $=id=>document.getElementById(id),key=id=>JSON.stringify(id);
let rows=[],busy=false,loading=false,epoch=0;
const rank=n=>({0:"會員",1:"會長",2:"副會長",3:"幹部",4:"幹部"}[n]||"未知職位");
const name=p=>p.character||p.label;
function selected(id){return rows.find(p=>key(p.accountId)===$(id).value);}
function controls(){
  const from=selected("source"),to=selected("target");
  $("invite").disabled=busy||!from?.ready||!from.info?.canInvite||!to?.ready||!!to.info||from===to;
  $("source").disabled=busy;$("target").disabled=busy;$("refresh").disabled=busy;
  const i=from?.info;
  $("members").textContent=i?"公會「"+i.name+"」 Lv."+i.level+"・"+rank(i.rank)+"\n"+(i.notice?"公告："+i.notice+"\n":"")+(i.members||[]).map(m=>m.name+"・Lv."+m.level+"・"+rank(m.rank)+"・"+(m.online?"在線":"離線")).join("\n"):"這隻桌寵尚未加入公會或尚未讀到資料。";
}
function render(data){
  rows=data.pets||[];
  for(const id of ["source","target"]){
    const previous=$(id).value;
    $(id).replaceChildren(...rows.map(p=>new Option(name(p)+(p.info?"・"+p.info.name:"・無公會")+(p.ready?"":"（未就緒）"),key(p.accountId))));
    if(rows.some(p=>key(p.accountId)===previous))$(id).value=previous;
    else if(id==="source")$(id).value=key(rows.find(p=>p.info?.canInvite)?.accountId??data.targetId??rows[0]?.accountId);
    else $(id).value=key(rows.find(p=>!p.info&&key(p.accountId)!==$("source").value)?.accountId??rows[0]?.accountId);
  }
  const list=$("pets");list.replaceChildren();
  for(const p of rows){
    const item=document.createElement("div");item.className="pet";
    const text=document.createElement("div");text.textContent=name(p)+(p.hidden?"（桌寵已隱藏）":"")+"："+(p.error?"讀取失敗："+p.error:!p.ready?"尚未進入遊戲":p.info?"公會「"+p.info.name+"」・"+rank(p.info.rank):"尚無公會");item.append(text);
    if(p.invite){
      const invite=document.createElement("div");invite.textContent=p.invite.from+" 邀請加入「"+p.invite.guild+"」";item.append(invite);
      for(const [accept,label]of [[true,"接受邀請"],[false,"拒絕邀請"]]){
        const b=document.createElement("button");b.textContent=label;b.disabled=busy;
        b.onclick=()=>run(()=>window.guildApi.answer(p.accountId,p.invite,accept),accept?"已接受邀請，正在確認公會狀態。":"已拒絕邀請。");item.append(b);
      }
    }
    list.append(item);
  }
  if(!rows.length)list.textContent="目前沒有開啟的桌寵。";
  controls();
}
async function refresh(){
  if(loading)return;loading=true;const token=++epoch;
  try{const data=await window.guildApi.get();if(token!==epoch)return;if(data?.error)$("message").textContent=data.error;else render(data||{});}
  catch{$("message").textContent="公會資料讀取失敗，請重試。";}finally{loading=false;}
}
async function run(action,success){
  if(busy)return;busy=true;controls();for(const b of $("pets").querySelectorAll("button"))b.disabled=true;
  $("message").textContent="處理中…";
  try{const r=await action();$("message").textContent=r?.error?r.error:r?.ready===false?"尚未連上遊戲，請稍後重試。":r?.accepted===false?"伺服器尚未確認入會，請重新整理公會狀態。":success;}
  catch{$("message").textContent="操作未完成，請重新整理確認結果後再試。";}
  finally{busy=false;await refresh();controls();for(const b of $("pets").querySelectorAll("button"))b.disabled=false;}
}
$("source").onchange=controls;$("target").onchange=controls;
$("refresh").onclick=refresh;
$("invite").onclick=()=>{const from=selected("source"),to=selected("target");if(from&&to)run(()=>window.guildApi.invite(from.accountId,to.accountId),"已發送邀請給「"+name(to)+"」，受邀桌寵會自動接受同一批使用中桌寵的邀請。");};
refresh();const timer=setInterval(()=>{if(!busy)refresh();},15000);window.addEventListener("unload",()=>clearInterval(timer),{once:true});

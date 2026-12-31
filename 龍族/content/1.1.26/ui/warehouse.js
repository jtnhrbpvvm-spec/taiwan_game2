"use strict";
(()=>{
  const el=id=>document.getElementById("warehouse-"+id),itemKey=i=>JSON.stringify([i.slot,i.sig]);
  let view=null,pet=null,active=false;
  const same=v=>view===v;
  function newView(id,kind,canGuild){return {id,kind,canGuild:!!canGuild,data:null,busy:false,reading:false};}
  function selected(action){const rows=action==="put"?view?.data?.bag:view?.data?.stored;return rows?.find(i=>itemKey(i)===el(action+"-item").value);}
  // 格子（遊戲圖示）只是畫面，選了哪一格記在隱藏的 select
  const grids={};
  const pick=(action,key)=>{const s=el(action+"-item");if(s.disabled||s.value===key||![...s.options].some(o=>o.value===key&&!o.disabled))return s.value===key;s.value=key;s.dispatchEvent(new Event("change"));return true;};
  grids.take=window.createItemGrid(el("take-grid"),{where:"box",
    onClick:r=>{if(!pick("take",r.key))el("message").textContent=r.note||"";},onDouble:r=>{if(pick("take",r.key)&&!el("take").disabled)move("take");}});
  // 要存入的物品由左邊背包點選（存倉）；還沒讀到倉庫資料就先記著
  let want=null;
  function applyWant(){
    if(!want||!view?.data||view.id!==want.id)return;
    const it=view.data.bag?.find(i=>i.slot===want.slot&&i.sig===want.sig)||view.data.bag?.find(i=>i.slot===want.slot);
    want=null;const s=el("put-item");if(!it){s.selectedIndex=-1;return;}
    s.value=itemKey(it);const n=el("put-n");n.max=String(it.limit||1);n.value=String(view.kind==="personal"?it.n:Math.max(1,Math.min(it.n,it.limit||1)));
  }
  function drawGrids(){
    const put=selected("put");
    el("put-pick").textContent=!view?.data?"":put?"要存入："+put.name+(put.n>1?" ×"+put.n:"")+(put.reason?"（"+put.reason+"）":put.limit<1?"（不能存入）":""):"在左邊背包點物品，選「存倉」。";
    for(const action of ["take"]){
      const d=view?.data,list=d?.stored||[],chosen=selected(action);
      const cap=d?Math.max(d.cap||0,...list.map(i=>i.slot+1)):0;
      const bySlot=new Map(list.map(i=>[i.slot,i]));
      grids[action].render(view?.id??null,Array.from({length:Math.max(0,cap)},(_,i)=>{const it=bySlot.get(i);
        return it?{key:itemKey(it),sig:it.sig,name:it.name,n:it.n,tip:it.name+(it.tags?.length?"\n"+it.tags.join("・"):""),note:it.reason||"",sel:!!chosen&&itemKey(chosen)===itemKey(it),dim:!!d.town&&it.limit<1}:{key:"empty"+i};}));
      el(action+"-pick").textContent=!d?"":chosen?"已選："+chosen.name+(chosen.n>1?" ×"+chosen.n:"")+"（按兩下直接取出）":list.length?"點一格選物品":"倉庫是空的";
    }
  }
  function controls(){
    controlsOnly();drawGrids();
  }
  function controlsOnly(){
    const v=view,locked=!v||v.busy||v.reading||pet?.status!=="ingame";
    el("kind").querySelector('[value="guild"]').disabled=!v?.canGuild;
    el("kind").disabled=!!v?.busy;el("refresh").disabled=locked;
    for(const action of ["put","take"]){const item=selected(action),n=el(action+"-n");
      el(action+"-item").disabled=locked;n.disabled=locked||v.kind==="personal"||!item;
      el(action).disabled=locked||!item||!v.data?.town||item.limit<1||!!item.reason;
    }
  }
  function fillSelect(action,rows,keep){
    const select=el(action+"-item"),old=keep?select.value:"";
    select.replaceChildren(...rows.map(i=>{const option=new Option((i.slot+1)+". "+i.name+(i.n>1?" ×"+i.n:"")+(i.tags?.length?"・"+i.tags.join("／"):"")+(i.reason?"（"+i.reason+"）":""),itemKey(i));option.disabled=i.limit<1;return option;}));
    // 存入的物品由左邊背包選，不自動選第一件；不能存的也留著，顯示原因
    if([...select.options].some(o=>o.value===old&&(action==="put"||!o.disabled)))select.value=old;
    else if(action==="put")select.selectedIndex=-1;
    else select.selectedIndex=[...select.options].findIndex(o=>!o.disabled);
    const item=selected(action),input=el(action+"-n");input.max=String(item?.limit||1);
    if(!keep||select.value!==old)input.value=String(view.kind==="personal"?(item?.n||1):1);
  }
  function apply(v,data){
    if(!same(v))return;
    const keep=v.data?.characterId===data.characterId&&v.data?.guildId===data.guildId;
    v.data=data;v.canGuild=!!data.canGuild;
    if(v.kind==="guild"&&!v.canGuild){view=newView(v.id,"personal",false);el("kind").value="personal";el("put-item").replaceChildren();el("take-item").replaceChildren();read(view);return;}
    fillSelect("put",data.bag||[],keep);fillSelect("take",data.stored||[],keep);applyWant();
    el("info").textContent=(v.kind==="guild"?"公會「"+data.guildName+"」":"個人倉庫")+"・"+(data.stored?.length||0)+"／"+data.cap+" 格"+(data.left!==null?"・今日可取出剩餘額度 "+data.left:"")+(data.town?"":"・請先回主城才能存取");
    el("note").textContent=data.error||data.note||"";controls();
  }
  async function read(v){
    if(!v||!same(v)||v.busy||v.reading||pet?.status!=="ingame")return;
    v.reading=true;controls();
    try{const result=await window.invApi.warehouse({method:"get",petId:v.id,kind:v.kind});if(!same(v))return;
      if(result?.ready)apply(v,result);else el("message").textContent=result?.error||"倉庫資料尚未就緒";
    }catch{if(same(v))el("message").textContent="讀取失敗，請重新整理。";}
    finally{v.reading=false;if(same(v))controls();}
  }
  async function move(action){
    const v=view,item=selected(action);if(!v||v.busy||v.reading||!item||!v.data)return;
    const n=v.kind==="personal"?item.n:Number(el(action+"-n").value);
    if(!Number.isSafeInteger(n)||n<1||n>item.limit){el("message").textContent="請填入可存取的數量。";return;}
    const req={method:"move",petId:v.id,kind:v.kind,action,slot:item.slot,n,sig:item.sig,characterId:v.data.characterId,guildId:v.data.guildId};
    let succeeded=false;v.busy=true;el("message").textContent=v.kind==="personal"?"正在前往銀行並存取…":"正在存取公會倉庫…";controls();
    try{const result=await window.invApi.warehouse(req);if(!same(v))return;
      if(result?.moved){succeeded=true;apply(v,result);el("message").textContent=(action==="put"?"已存入":"已取出")+item.name+" ×"+n;}
      else el("message").textContent=result?.error||"操作尚未完成，請重新整理確認結果。";
    }catch{if(same(v))el("message").textContent="操作未完成，請重新整理確認結果。";}
    finally{v.busy=false;if(same(v)){controls();if(!succeeded)read(v);}}
  }
  el("kind").onchange=()=>{if(!view)return;const put=selected("put");want=put?{id:view.id,slot:put.slot,sig:put.sig}:null;view=newView(view.id,el("kind").value,view.canGuild);el("put-item").replaceChildren();el("take-item").replaceChildren();el("message").textContent="";read(view);};
  el("refresh").onclick=()=>{el("message").textContent="";read(view);};
  for(const action of ["put","take"]){el(action).onclick=()=>move(action);el(action+"-item").onchange=()=>{const item=selected(action);el(action+"-n").max=String(item?.limit||1);el(action+"-n").value=String(view?.kind==="personal"?item?.n||1:1);controls();};}
  window.WarehouseUI={choose(slot,sig){if(!view)return;want={id:view.id,slot,sig};el("message").textContent="";applyWant();controls();},update(p,on,force=false){
    pet=p;active=on;
    if(!p||p.status!=="ingame"){view=null;el("info").textContent="角色尚未進入遊戲。";el("put-item").replaceChildren();el("take-item").replaceChildren();controls();return;}
    if(!view||view.id!==p.accountId){view=newView(p.accountId,"personal",!!p.guild?.name);el("kind").value="personal";el("put-item").replaceChildren();el("take-item").replaceChildren();el("message").textContent="";el("note").textContent="";}
    controls();if(active&&(!view.data||force))read(view);
  }};
  const timer=setInterval(()=>{if(active&&view)read(view);},5000);window.addEventListener("unload",()=>clearInterval(timer),{once:true});
})();

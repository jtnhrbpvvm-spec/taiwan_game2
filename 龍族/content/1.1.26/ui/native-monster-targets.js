"use strict";
(()=>{
  const views=new Map();
  // 怪物名稱後面的等級
  const lvOf=m=>Number.isFinite(m.levelMax??m.levelMin)?"（Lv."+(m.levelMax??m.levelMin)+"）":"";
  async function read(v){
    if(v.busy||v.reading||!window.nativeTargetsApi)return;v.reading=true;const token=v.token,id=v.petId,change=v.change||0;
    try{const state=await window.nativeTargetsApi.get(id);if(v.token!==token||v.busy||(v.change||0)!==change)return;
      if(!state?.available){v.note.textContent=state?.error||"遊戲指定怪物設定尚未就緒";return;}
      v.values=[...(state.byMap?.[v.mapId]||[])];draw(v);v.note.textContent="勾選立即同步到遊戲，可複選；全部取消就是不指定。";
    }catch{if(v.token===token)v.note.textContent="讀取遊戲設定失敗，稍後重試。";}finally{v.reading=false;}
  }
  function draw(v){
    const signature=JSON.stringify([v.mapId,v.monsters,v.values]);if(v.signature===signature)return;v.signature=signature;
    v.list.replaceChildren(...v.monsters.map(m=>{
      const label=document.createElement("label"),input=document.createElement("input");label.style.cssText="display:inline-flex;align-items:center;gap:4px;margin:4px 12px 4px 0";input.type="checkbox";input.value=String(m.no);input.checked=v.values.includes(m.no);input.disabled=v.busy;
      input.onchange=()=>write(v,[...v.list.querySelectorAll("input:checked")].map(e=>Number(e.value)));
      label.append(input,document.createTextNode((m.boss?"【首領】":"")+m.name+lvOf(m)));return label;
    }));if(!v.monsters.length)v.list.textContent="這張地圖沒有可選的怪物。";
  }
  async function write(v,values){
    if(v.busy)return;const token=v.token,id=v.petId,mapId=v.mapId;v.busy=true;v.change=(v.change||0)+1;v.note.textContent="同步中…";for(const input of v.list.querySelectorAll("input"))input.disabled=true;
    try{const state=await window.nativeTargetsApi.set(id,mapId,values);if(v.token!==token)return;
      if(state?.available){v.values=[...(state.byMap?.[mapId]||[])];v.note.textContent="已同步至遊戲。";}else v.note.textContent=state?.error||"遊戲尚未就緒，請重試。";
    }catch{if(v.token===token)v.note.textContent="同步失敗，請重試。";}
    finally{v.busy=false;if(v.token===token){v.signature="";draw(v);}}
  }
  window.NativeMonsterTargets={
    mount(selectId,petId,map){
      const select=document.getElementById(selectId);if(!select)return;
      select.hidden=true;select.replaceChildren(new Option("","-1"));select.value="-1";select.dataset.map=map?.id||"";
      let v=views.get(selectId);
      if(!v){const box=document.createElement("div"),list=document.createElement("div"),note=document.createElement("div");box.className="native-monster-targets";box.dataset.select=selectId;box.style.cssText="flex:1;min-width:160px;max-width:100%";note.style.cssText="font-size:12px;color:#98a2b6;margin-top:4px";box.append(list,note);select.after(box);v={box,list,note,values:[],monsters:[],token:0};views.set(selectId,v);}
      v.box.hidden=false;const key=JSON.stringify([petId,map?.id]);
      if(v.key!==key){v.key=key;v.petId=petId;v.mapId=map?.id||"";v.monsters=map?.monsters||[];v.token++;v.signature="";v.values=[];v.note.textContent="正在讀取遊戲設定…";draw(v);read(v);}else if(JSON.stringify(v.monsters)!==JSON.stringify(map?.monsters||[])){v.monsters=map?.monsters||[];v.signature="";draw(v);}
    },
    hide(selectId){const v=views.get(selectId);if(v){v.token++;v.key=null;v.box.hidden=true;}const select=document.getElementById(selectId);if(select)select.hidden=false;},
  };
  const timer=setInterval(()=>{for(const v of views.values())if(!v.box.hidden)read(v);},2000);window.addEventListener("unload",()=>clearInterval(timer),{once:true});
})();

"use strict";
(()=>{
  if(!window.trainingApi)return;
  const nav=document.createElement("nav");nav.id="training-tabs";nav.setAttribute("aria-label","練功設定分頁");
  nav.style.cssText="display:flex;gap:6px;flex-wrap:wrap;position:sticky;top:0;z-index:100;background:#0d0b08;padding:8px 0 12px;border-bottom:1px solid #5a4a30;margin-bottom:12px";
  const active=location.pathname.split("/").pop().replace(".html","");let dirty=false;
  for(const [tab,label]of [["team","組隊練功"],["solo","自己練功"],["tower","試煉之塔"],["auto","補給、合成與配點"],["idle","掛機設置"],["guild","公會"]]){
    const button=document.createElement("button");button.textContent=label;button.type="button";button.setAttribute("aria-current",tab===active?"page":"false");
    button.style.cssText="margin:0;padding:8px 12px;border-radius:8px;border:1px solid #5a4a30;cursor:pointer;font:inherit;background:"+(tab===active?"#c9973f;color:#17130e":"#292117;color:#f2d9a6");
    button.onclick=async()=>{if(tab===active)return;if(dirty&&!window.confirm("尚未儲存的編輯可能會消失，確定切換分頁？"))return;button.disabled=true;try{await window.trainingApi.open(tab);}finally{button.disabled=false;}};
    nav.append(button);
  }
  document.body.prepend(nav);
  // 只有補給頁需要按「儲存」。組隊頁由開始／套用及即時開關生效，不顯示儲存警告。
  if(active==="auto")for(const type of ["input","change"])document.addEventListener(type,e=>{if(!nav.contains(e.target)&&!e.target.closest?.("#pet-settings-switcher,.native-monster-targets"))dirty=true;});
  // 重新載入帳號資料後，新的表單尚未編輯。
  window.addEventListener("training:saved",()=>{dirty=false;});
  window.addEventListener("petsettings:change",()=>{dirty=false;});
  window.trainingApi.onTarget(async id=>{
    if(active==="solo"){window.dispatchEvent(new CustomEvent("solo:target",{detail:id}));return;}
    if(!window.petSettingsApi)return;
    if(dirty&&!window.confirm("切換桌寵會重新讀取設定，確定繼續？"))return;
    const next=await window.petSettingsApi.select(id);
    if(!next?.error)window.dispatchEvent(new CustomEvent("petsettings:change",{detail:next}));
  });
})();

(() => {
  let state = null;
  window.addEventListener('message', e => {
    if (e.source !== window) return;
    if(e.data?.__rajaPet) state=e.data.__rajaPet;
    if(e.data?.__rajaPetChat) RajaPetNative.chat(JSON.stringify(e.data.__rajaPetChat));
    if(e.data?.__rajaPetHarvest){const {token,entry}=e.data.__rajaPetHarvest;let ok=false;try{ok=RajaPetNative.harvest(JSON.stringify(entry));}catch{}window.postMessage({__rajaPetHarvestSaved:{token,ok}},location.origin);}
  });
  const call=(object,method,...args)=>{if(typeof object?.[method]!=='function')throw Error('遊戲介面尚未就緒');return object[method](...args);};
  // 特殊副本（1.1.25）：試煉之塔（單人）、龍息躲避戰；同樣借用裝備強化的通道，不必換 APK
  const dungeon=a=>{
    const t=window.__rajaPetTower,b=window.__rajaPetBreath;
    switch(a.dungeon){
      case 'status':return {dungeon:{tower:call(t,'status'),breath:state?.breath||null,ready:state?.status==='ingame'}};
      case 'quota':return Promise.all([call(t,'quota'),call(b,'quota')]).then(([tower,breath])=>({tower,breath}));
      case 'tower.start':return call(t,'start',{role:'solo',size:1,diff:a.diff,floor:a.floor,until:a.until});
      case 'tower.stop':return call(t,'stop');
      case 'breath.enter':return call(b,'enter',a.diff,!!a.repeat);
      case 'breath.stop':return call(b,'stop');
      default:throw Error('不允許的操作');
    }
  };
  window.__rajaMobile={call:async({method,args:a={}})=>{
    const g=window.__rajaGame;
    switch(method){
      case 'snapshot':return {state,skills:[...(window.RajaCodex?.gatherSkills||[]),...(window.RajaCodex?.craftSkills||[])],recipes:window.RajaCodex?.recipes||[],itemNames:window.RajaCodex?.itemNames||{},statKeys:window.RajaCodex?.statKeys||[],statNames:window.RajaCodex?.statNames||{}};
      case 'items.slots':return call(window.__rajaPetItems,'slots',a.list);
      case 'items.hover':return call(window.__rajaPetItems,'hover',a.sig,a.where);
      case 'items.style':return call(window.__rajaPetItems,'style');
      case 'warehouse.get':case 'warehouse.move':return call(window.__rajaPetWarehouse,'call',method.split('.')[1],a);
      case 'chat.detail':return call(window.__rajaPetChat,'itemDetail',a.stack);
      case 'chat.send':return call(window.__rajaPetChat,'send',a.text,a.ch||0,a.to||'');
      case 'chat.extras':return call(window.__rajaPetChat,'extras');
      case 'chat.emote':return call(window.__rajaPetChat,'emote',a.no);
      case 'chat.say':return call(window.__rajaPetChat,'say',a.index);
      case 'chat.item':return call(window.__rajaPetChat,'item',a.where,a.index,a.ch||0,a.to||'');
      case 'chat.act':return call(window.__rajaPetChat,'cardAct',a.index,a.value);
      case 'chat.close':return call(window.__rajaPetChat,'cardClose');
      case 'chat.redPackets':return typeof a.enabled==='boolean'?call(window.__rajaPetRedPackets,'setEnabled',a.enabled):call(window.__rajaPetRedPackets,'status');
      case 'prefs.share':return call(window.__rajaPetPrefs,'share',a.enabled);
      case 'guild.get':case 'guild.invite':case 'guild.answer':return call(window.__rajaPetGuild,'call',method.split('.')[1],a.value);
      case 'wipe.recall':return window.__rajaPetWipe();
      case 'prefs.get':return call(window.__rajaPetPrefs,'get');
      case 'prefs.set':return call(window.__rajaPetPrefs,'set',a.key,a.value);
      case 'party.transfer':return call(window.__rajaPetParty,'transfer',a.name);
      case 'life.buyTool':return call(window.__rajaPetLife,'buyTool',a.skill);
      case 'life.offline':return call(window.__rajaPetOfflineLife,'start',a.settings?.life||a.settings);
      case 'targets.set':return call(window.__rajaPetTargets,'set',a.mapId,a.nos);
      case 'dismantle.run':return call(window.__rajaPetDismantle,'run',a);
      // 裝備強化（1.0.86 手機版）：跟電腦版同一套 __rajaPetForge
      // 自動藏寶圖（1.1.24）：App 外殼只放行固定的指令名稱，借用裝備強化的通道，不必換 APK
      case 'forge.get':if(a.dungeon)return dungeon(a);if(a.treasure)return {treasure:call(window.__rajaPetTreasure,'status')};return call(window.__rajaPetForge,'get',a.sel||null);
      case 'forge.run':if(a.dungeon)return dungeon(a);if(a.treasure)return call(window.__rajaPetTreasure,a.treasure==='start'?'start':'stop',a.opts||{});return call(window.__rajaPetForge,'run',a.job||{});
      case 'forge.stop':return call(window.__rajaPetForge,'stop');
      case 'guide.pos':return call(window.__rajaPetGuide,'pos');
      case 'guide.set':call(window.__rajaPetGuide,'set',a.list);return {};
      default:throw Error('不允許的操作');
    }
  }};
})();

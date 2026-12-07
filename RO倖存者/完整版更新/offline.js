(() => {
  'use strict';
  const nativeStorage=window.localStorage;
  const rawGet=nativeStorage.getItem.bind(nativeStorage), rawSet=nativeStorage.setItem.bind(nativeStorage);
  const nativeFetch=window.fetch.bind(window);
  // The local build cannot contact game accounts, telemetry, or remote assets.
  const requests=[];let activeRequests=0;
  function pump(){
    while(activeRequests<4&&requests.length){
      const {input,options,resolve,reject}=requests.shift();activeRequests++;
      (async()=>{
        for(let attempt=0;;attempt++){
          try{
            const response=await nativeFetch(input,options);
            await response.clone().arrayBuffer();
            return response;
          }catch(error){if(attempt>=3||options?.signal?.aborted)throw error;await new Promise(r=>setTimeout(r,200*(attempt+1)));}
        }
      })().then(resolve,reject).finally(()=>{activeRequests--;pump();});
    }
  }
  window.fetch=(input,options)=>{
    const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
    if(url.origin!==location.origin)return Promise.reject(new Error('離線版已停用外部連線'));
    return new Promise((resolve,reject)=>{requests.push({input,options,resolve,reject});pump();});
  };
  let sound=false;
  const contexts=[];
  for(const key of ['AudioContext','webkitAudioContext']){
    const C=window[key];if(!C)continue;
    window[key]=class extends C {
      constructor(...args){super(...args);contexts.push(this);this.suspend();}
      resume(){return sound?C.prototype.resume.call(this):Promise.resolve();}
      offlineResume(){return C.prototype.resume.call(this);}
    };
  }
  document.addEventListener('play',event=>{if(event.target instanceof HTMLMediaElement)event.target.muted=!sound;},true);
  if(navigator.serviceWorker)navigator.serviceWorker.getRegistrations().then(list=>list.forEach(r=>r.unregister())).catch(()=>{});

  const panel=document.createElement('section');panel.id='offline-login';
  panel.innerHTML='<div class="offline-card"><span class="offline-kicker">本機單人版 · 無需網路</span><h1>RO 倖存者</h1><p>輸入帳號名稱就能遊玩，不需要密碼。<br>帳號只用來區分這台電腦上的存檔。</p><form id="offline-login-form"><label for="offline-account">帳號名稱</label><input id="offline-account" maxlength="32" autocomplete="off" required placeholder="例如：我的冒險者"><button type="submit">開始遊戲</button></form><div id="offline-profiles"></div><p id="offline-error" role="alert"></p><small>本版保留原作者 Reven4nt 與遊戲素材權利標示。<br>單人存檔與官方帳號完全分開。</small></div>';
  document.body.classList.add('offline-logging-in');document.body.append(panel);
  const input=panel.querySelector('#offline-account'), error=panel.querySelector('#offline-error');
  input.value=rawGet('ro-singleplayer.lastAccount')||'';
  nativeFetch('/__offline/profiles').then(r=>r.json()).then(profiles=>{
    const box=panel.querySelector('#offline-profiles');
    // Browser-side copies of accounts whose save file was deleted are removed too.
    const names=new Set(profiles.map(p=>p.name));
    const last=rawGet('ro-singleplayer.lastAccount');
    if(last!==null&&!names.has(last)){nativeStorage.removeItem('ro-singleplayer.lastAccount');if(input.value===last)input.value='';}
    for(let i=nativeStorage.length-1;i>=0;i--){const key=nativeStorage.key(i);if(key?.startsWith('ro-singleplayer.backup.')&&!names.has(decodeURIComponent(key.slice(23))))nativeStorage.removeItem(key);}
    for(const profile of profiles){const button=document.createElement('button');button.type='button';button.textContent=profile.name;button.onclick=()=>{input.value=profile.name;input.focus();};box.append(button);}
    // After a GM change reloads the page, log the same account back in.
    let again=null;try{again=sessionStorage.getItem(AUTOLOGIN);sessionStorage.removeItem(AUTOLOGIN);}catch{}
    if(again&&names.has(again)){input.value=again;reentering=true;panel.querySelector('form').requestSubmit();}
  }).catch(()=>{});
  const AUTOLOGIN='ro-singleplayer.autologin';let reentering=false;
  async function enterAfterReload(){
    for(let i=0;i<120;i++){
      const play=document.getElementById('sp-play');
      if(play&&play.getClientRects().length&&!play.disabled){play.click();break;}
      await new Promise(r=>setTimeout(r,500));
    }
  }

  panel.querySelector('form').onsubmit=async event=>{
    event.preventDefault();const name=input.value.trim();if(!name)return;
    const button=panel.querySelector('button[type=submit]');button.disabled=true;error.textContent='正在讀取本機存檔…';
    try{
      const response=await nativeFetch('/__offline/profile?name='+encodeURIComponent(name));
      const loaded=await response.json();if(!response.ok)throw Error(loaded.error||'無法讀取存檔');
      rawSet('ro-singleplayer.lastAccount',name);
      let state={...loaded.data}, revision=loaded.revision, changed=0, saved=0, saving=null, timer=0, conflict=false;
      if(!state['ro-survivors:settings']){state['ro-survivors:settings']=JSON.stringify({lang:'zh-TW'});changed=1;}
      const backupKey='ro-singleplayer.backup.'+encodeURIComponent(name);
      try{const backup=JSON.parse(rawGet(backupKey)||'null');if(backup?.updatedAt>loaded.updatedAt){state={...backup.data};changed=1;}}catch{}
      // Save controls live in an in-game window (opened from the game's Options), not a bar over the game.
      const menu=document.createElement('div');menu.id='offline-menu';menu.className='offline-overlay';menu.hidden=true;
      menu.innerHTML='<div class="ro-window offline-window"><div class="ro-title">單人版選單</div><div class="ro-body"><p class="offline-account"></p><p class="offline-status">本機存檔已讀取</p><div class="offline-actions"></div></div><div class="btn-row pad"><span class="spacer"></span><button type="button" class="ro-btn primary" data-close>關閉</button></div></div>';
      menu.querySelector('.offline-account').textContent='單人帳號：'+name;
      const status=menu.querySelector('.offline-status'), bar=menu.querySelector('.offline-actions');
      const toast=(text,error)=>{const t=document.createElement('div');t.className='offline-toast'+(error?' error':'');t.textContent=text;document.body.append(t);setTimeout(()=>t.remove(),error?5000:2200);};
      let lastError='';
      const report=text=>{status.textContent=text;if(text!==lastError){lastError=text;toast(text,true);}};
      const setStatus=text=>{status.textContent=text;lastError='';};
      const openMenu=()=>{menu.hidden=false;menu.querySelector('[data-close]').focus();};
      const closeMenu=()=>{menu.hidden=true;};
      menu.querySelector('[data-close]').onclick=closeMenu;
      menu.addEventListener('click',event=>{if(event.target===menu)closeMenu();});
      for(const type of ['keydown','keyup','keypress'])menu.addEventListener(type,event=>{event.stopPropagation();if(type==='keydown'&&event.key==='Escape')closeMenu();});
      const backup=()=>{try{rawSet(backupKey,JSON.stringify({updatedAt:Date.now(),data:state}));}catch{report('瀏覽器備份空間不足，請匯出存檔');}};
      async function flush(){
        if(conflict)throw Error('另一視窗已有較新存檔，請先匯出備份');
        if(saving){await saving;if(saved<changed)return flush();return;}
        if(saved===changed)return;
        const current=changed,payload=JSON.stringify({account:name,revision,data:{...state}});
        backup();setStatus('儲存中…');
        saving=(async()=>{
          const r=await nativeFetch('/__offline/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:true});
          const result=await r.json();
          if(!r.ok){if(r.status===409)conflict=true;throw Error(result.message||result.error||'存檔失敗');}
          revision=result.revision;saved=current;setStatus('已儲存到電腦');
        })();
        try{await saving;}finally{saving=null;}
        if(saved<changed)return flush();
      }
      function update(){changed++;backup();clearTimeout(timer);timer=setTimeout(()=>flush().catch(e=>report(e.message)),700);}
      const methods={
        getItem:key=>Object.prototype.hasOwnProperty.call(state,String(key))?state[String(key)]:null,
        setItem:(key,value)=>{key=String(key);value=String(value);if(state[key]!==value){state[key]=value;update();}},
        removeItem:key=>{key=String(key);if(Object.prototype.hasOwnProperty.call(state,key)){delete state[key];update();}},
        clear:()=>{state={};update();},
        key:index=>Object.keys(state)[index]??null,
      };
      const storage=new Proxy(Object.create(null),{
        get:(_,key)=>key==='length'?Object.keys(state).length:key in methods?methods[key]:state[key],
        set:(_,key,value)=>{methods.setItem(key,value);return true;},
        deleteProperty:(_,key)=>{methods.removeItem(key);return true;},
        ownKeys:()=>Object.keys(state),
        getOwnPropertyDescriptor:(_,key)=>Object.prototype.hasOwnProperty.call(state,key)?{configurable:true,enumerable:true,writable:true,value:state[key]}:undefined,
      });
      Object.defineProperty(window,'localStorage',{configurable:true,get:()=>storage});
      const addButton=(text,fn)=>{const b=document.createElement('button');b.type='button';b.className='ro-btn';b.textContent=text;b.onclick=()=>Promise.resolve(fn()).catch(e=>report(e.message));bar.append(b);return b;};
      addButton('儲存',async()=>{changed++;await flush();toast('已儲存到電腦');});
      addButton('匯出存檔',()=>{
        backup();const doc={format:'ro-survivors-singleplayer',version:1,account:name,exportedAt:new Date().toISOString(),data:state};
        const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='RO-'+name.replace(/[\\/:*?"<>|]/g,'_')+'-'+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
      });
      const file=document.createElement('input');file.type='file';file.accept='.json';file.hidden=true;
      file.onchange=async()=>{
        try{
          const selected=file.files[0];if(!selected||selected.size>20*1024*1024)throw Error('存檔過大');
          const doc=JSON.parse(await selected.text());
          if(doc.format!=='ro-survivors-singleplayer'||!doc.data||Array.isArray(doc.data)||typeof doc.data!=='object'||!Object.values(doc.data).every(v=>typeof v==='string'))throw Error('不是單機版匯出的存檔');
          if(!confirm('將覆蓋目前帳號「'+name+'」的進度。建議先匯出備份。確定匯入？'))return;
          state={...doc.data};update();await flush();location.reload();
        }catch(e){report(e.message);}
      };bar.append(file);addButton('匯入存檔',()=>file.click());
      addButton('切換帳號',async()=>{await flush();try{sessionStorage.removeItem(AUTOLOGIN);}catch{}location.reload();});
      const soundButton=addButton('聲音：關',async()=>{
        sound=!sound;soundButton.textContent=sound?'聲音：開':'聲音：關';
        for(const ctx of contexts)if(ctx.state!=='closed')await(sound?ctx.offlineResume():ctx.suspend());
        document.querySelectorAll('audio,video').forEach(e=>e.muted=!sound);
      });
      const gmButton=addButton('GM 面板',()=>{closeMenu();window.__roOpenGM?.();});gmButton.hidden=true;
      document.body.append(menu);
      setupGM({account:name,flush,toast,report,gmButton,reload:async()=>{await flush();try{sessionStorage.setItem(AUTOLOGIN,name);}catch{}location.reload();}});
      // The game's Options window (title screen, Prontera and the pause menu) opens this menu.
      const optionsRow=document.querySelector('#options .btn-row');
      if(optionsRow&&!optionsRow.querySelector('.offline-open')){const b=document.createElement('button');b.type='button';b.className='ro-btn offline-open';b.textContent='單人版選單';b.onclick=openMenu;optionsRow.prepend(b);}
      document.addEventListener('visibilitychange',()=>{if(document.hidden){backup();flush().catch(()=>{});}});
      window.addEventListener('pagehide',()=>{backup();if(saved<changed&&!saving)navigator.sendBeacon('/__offline/profile',new Blob([JSON.stringify({account:name,revision,data:state})],{type:'application/json'}));});
      window.__offlineSave={account:name,flush,snapshot:()=>({...state})};
      panel.remove();document.body.classList.remove('offline-logging-in');
      await import(new URL(window.__RS_ENTRY__,document.baseURI).href);
      if(changed)await flush();
      if(!window.__roGameApi)report('遊戲主程式沒有套用單人版修改（聊天室、GM 無法使用）。請關閉所有「開始遊戲」黑色視窗後重新開啟。');
      if(reentering)enterAfterReload();
    }catch(e){
      if(!panel.isConnected){document.body.append(panel);document.body.classList.add('offline-logging-in');}
      error.textContent='無法啟動：'+e.message;button.disabled=false;
    }
  };

  /* GM mode: typed as /GM in the Prontera chat. Uses the game's own item and save rules
     (window.__roGameApi, added by singleplayer.py) and only touches this account's local save. */
  function setupGM(ctx){
    const KEY='ro-singleplayer.gm.'+encodeURIComponent(ctx.account);
    let gm={on:false,atk:1,god:false};
    try{gm={...gm,...JSON.parse(rawGet(KEY)||'{}')};}catch{}
    const store=()=>{try{rawSet(KEY,JSON.stringify(gm));}catch{}window.__roGM=gm.on?{atk:gm.atk,god:gm.god}:null;ctx.gmButton.hidden=!gm.on;};
    store();
    const api=()=>window.__roGameApi;
    const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,Math.floor(Number(v)||0)));
    const inRun=()=>{const r=api()?.run();return !!(r&&r.state!=='over');};
    const SLOT={weapon:'武器',armor:'鎧甲',shield:'盾牌',garment:'披肩',shoes:'鞋子',acc:'飾品',head_top:'上段頭飾',head_mid:'中段頭飾',head_low:'下段頭飾'};
    const STATS=[['str','STR'],['agi','AGI'],['vit','VIT'],['int','INT'],['dex','DEX'],['luk','LUK']];
    let tab='battle',charId=null,pick=null,pickCard=null,query='',cardQuery='',slot='';
    const opt={quality:0,tier:1,refine:0,count:1,cards:1};

    const layer=document.createElement('div');layer.id='gm-panel';layer.className='offline-overlay';layer.hidden=true;
    layer.innerHTML='<div class="ro-window gm-window" role="dialog" aria-modal="true" aria-labelledby="gm-title"><div class="ro-title" id="gm-title">GM 模式</div><div class="ro-body"><div class="gm-tabs"></div><div class="gm-body"></div></div><div class="btn-row pad"><button type="button" class="ro-btn" data-off>關閉 GM 模式</button><span class="spacer"></span><button type="button" class="ro-btn primary" data-close>關閉</button></div></div>';
    document.body.append(layer);
    const body=layer.querySelector('.gm-body'),tabs=layer.querySelector('.gm-tabs');
    for(const type of ['keydown','keyup','keypress'])layer.addEventListener(type,event=>{event.stopPropagation();if(type==='keydown'&&event.key==='Escape')close();});
    for(const type of ['pointerdown','mousedown','wheel'])layer.addEventListener(type,event=>event.stopPropagation());
    layer.addEventListener('click',event=>{if(event.target===layer)close();});
    layer.querySelector('[data-close]').onclick=()=>close();
    layer.querySelector('[data-off]').onclick=()=>{gm={on:false,atk:1,god:false};store();close();ctx.toast('GM 模式已關閉');};
    const TABS=[['battle','戰鬥'],['stats','等級與素質'],['items','創造裝備'],['cards','創造卡片'],['points','卡普拉點數']];
    tabs.innerHTML=TABS.map(([id,label])=>`<button type="button" class="ro-btn small" data-tab="${id}">${label}</button>`).join('');
    tabs.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();});

    const characters=()=>api()?.characters()??[];
    function currentChar(){
      const list=characters();
      if(!list.some(c=>c.id===charId))charId=(list.find(c=>c.id===api()?.current()?.id)??list[0])?.id??null;
      return charId?api().character(charId):null;
    }
    const charPicker=()=>{const list=characters();return `<label class="gm-field">角色 <select data-char>${list.map(c=>`<option value="${esc(c.id)}"${c.id===charId?' selected':''}>${esc(c.name)}（Base Lv ${c.level}）</option>`).join('')}</select></label>`;};
    const runNote='<p class="gm-note warn">遊戲局進行中無法修改存檔，請先結束這一局再修改。</p>';
    const ilvlFor=tier=>{const A=api(),levels=A.stages().filter(s=>!s.season&&s.tier===tier).map(s=>A.stageLevel(s.id));return levels.length?Math.max(...levels):undefined;};
    const tiers=()=>[...new Set(api().stages().filter(s=>!s.season).map(s=>s.tier))].sort((a,b)=>a-b);

    function renderBattle(){
      const run=inRun()?api().run():null;
      return `<p class="gm-note">設定立刻生效，也會記住到下次開遊戲。</p>
<div class="gm-row"><label class="gm-field">攻擊倍率 <input type="number" data-atk min="0.1" max="1000" step="0.1" value="${gm.atk}"> 倍</label></div>
<div class="gm-row"><label class="gm-check"><input type="checkbox" data-god${gm.god?' checked':''}> 無敵（不會受到傷害）</label></div>
${run?`<hr><div class="gm-row"><label class="gm-field">金幣 <input type="number" data-zeny min="0" max="99999999" value="${Math.floor(run.zeny||0)}"></label><button type="button" class="ro-btn small" data-set-zeny>修改金幣</button><button type="button" class="ro-btn small" data-heal>補滿 HP</button></div><p class="gm-note">金幣和 HP 只影響這一局。</p>`:'<p class="gm-note">進入遊戲局後，這裡還可以修改金幣、補滿 HP。</p>'}`;
    }
    function renderStats(){
      if(inRun())return runNote;
      const c=currentChar();if(!c)return '<p class="gm-note">還沒有角色，請先建立角色。</p>';
      const A=api(),jm=A.jobMax(c.job),lm=A.levelMax(),sm=A.statMax();
      return `<div class="gm-row">${charPicker()}</div>
<div class="gm-grid">
<label class="gm-field">Base Lv <input type="number" data-lv min="1" max="${lm}" value="${c.level}"></label>
<label class="gm-field">Job Lv <input type="number" data-jlv min="1" max="${jm}" value="${c.jobLevel}"></label>
${STATS.map(([k,n])=>`<label class="gm-field">${n} <input type="number" data-stat="${k}" min="1" max="${sm}" value="${c.stats?.[k]??1}"></label>`).join('')}
</div>
<div class="gm-row"><button type="button" class="ro-btn small" data-max-stats>素質全部 ${sm}</button><button type="button" class="ro-btn small" data-max-level>等級全滿</button></div>
<p class="gm-note">Base Lv 1～${lm}、Job Lv 1～${jm}、素質 1～${sm}。素質可以超過正常可分配的點數。套用後會重新載入並回到角色選擇。</p>
<div class="gm-row"><button type="button" class="ro-btn primary" data-apply-stats>套用</button></div>`;
    }
    function renderItems(){
      if(inRun())return runNote;
      if(!currentChar())return '<p class="gm-note">還沒有角色，請先建立角色。</p>';
      const A=api(),q=query.trim().toLowerCase();
      const all=Object.values(A.items()).map(i=>({id:i.id,slot:i.slot,name:A.itemName(i.id)})).filter(i=>!i.name.startsWith('#'));
      const slots=[...new Set(all.map(i=>i.slot))];
      const list=all.filter(i=>(!slot||i.slot===slot)&&(!q||i.name.toLowerCase().includes(q)||String(i.id)===q)).sort((a,b)=>a.id-b.id);
      const shown=list.slice(0,300),qualities=A.qualities(),picked=all.find(i=>i.id===pick);
      return `<div class="gm-row">${charPicker()}</div>
<div class="gm-row"><input type="search" data-q placeholder="搜尋名稱或編號" value="${esc(query)}"><select data-slot><option value="">全部部位</option>${slots.map(s=>`<option value="${esc(s)}"${s===slot?' selected':''}>${esc(SLOT[s]??s)}</option>`).join('')}</select></div>
<div class="gm-list">${shown.map(i=>`<button type="button" class="gm-item${i.id===pick?' active':''}" data-item="${i.id}"><img src="${esc(A.itemIcon(i.id))}" alt=""><span>${esc(i.name)}<small>${esc(SLOT[i.slot]??i.slot)} · #${i.id}</small></span></button>`).join('')||'<p class="gm-note">找不到符合的裝備。</p>'}</div>
${list.length>shown.length?`<p class="gm-note">共 ${list.length} 件，只列出前 ${shown.length} 件，請輸入名稱縮小範圍。</p>`:''}
<div class="gm-row"><b>${picked?esc(picked.name):'請先點選上面的裝備'}</b></div>
<div class="gm-row">
<label class="gm-field">品質 <select data-quality>${qualities.map((x,i)=>`<option value="${i}"${i===opt.quality?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
<label class="gm-field">等階 <select data-tier>${tiers().map(t=>`<option value="${t}"${t===opt.tier?' selected':''}>${t}</option>`).join('')}</select></label>
<label class="gm-field">精煉 +<input type="number" data-refine min="0" max="10" value="${opt.refine}"></label>
<label class="gm-field">數量 <input type="number" data-count min="1" max="20" value="${opt.count}"></label>
</div>
<p class="gm-note">附加能力由遊戲依品質與等階自動產生。創造後會重新載入並回到角色選擇。</p>
<div class="gm-row"><button type="button" class="ro-btn primary" data-create-item${picked?'':' disabled'}>創造到物品欄</button></div>`;
    }
    function renderCards(){
      if(inRun())return runNote;
      if(!currentChar())return '<p class="gm-note">還沒有角色，請先建立角色。</p>';
      const A=api(),q=cardQuery.trim().toLowerCase();
      const all=Object.keys(A.manifest()?.cards??{}).map(Number).filter(Boolean).map(id=>({id,name:A.cardName(id)})).filter(c=>!c.name.startsWith('#'));
      const list=all.filter(c=>!q||c.name.toLowerCase().includes(q)||String(c.id)===q).sort((a,b)=>a.id-b.id),shown=list.slice(0,300),picked=all.find(c=>c.id===pickCard);
      return `<div class="gm-row">${charPicker()}</div>
<div class="gm-row"><input type="search" data-cq placeholder="搜尋卡片名稱或編號" value="${esc(cardQuery)}"></div>
<div class="gm-list">${shown.map(c=>`<button type="button" class="gm-item${c.id===pickCard?' active':''}" data-card="${c.id}"><img src="${esc(A.cardIcon(c.id))}" alt=""><span>${esc(c.name)}<small>#${c.id}</small></span></button>`).join('')||'<p class="gm-note">找不到符合的卡片。</p>'}</div>
${list.length>shown.length?`<p class="gm-note">共 ${list.length} 張，只列出前 ${shown.length} 張，請輸入名稱縮小範圍。</p>`:''}
<div class="gm-row"><b>${picked?esc(picked.name):'請先點選上面的卡片'}</b><label class="gm-field">數量 <input type="number" data-card-count min="1" max="99" value="${opt.cards}"></label><button type="button" class="ro-btn primary" data-create-card${picked?'':' disabled'}>創造</button></div>
<p class="gm-note">卡片放進帳號的卡片冊，再用遊戲裡的鑲嵌功能裝上。創造後會重新載入。</p>`;
    }
    function renderPoints(){
      if(inRun())return runNote;
      const kafra=api().account().kafra??0;
      return `<div class="gm-row"><label class="gm-field">卡普拉點數 <input type="number" data-kafra min="0" max="99999999" value="${kafra}"></label><button type="button" class="ro-btn primary" data-apply-kafra>套用</button></div>
<p class="gm-note">帳號共用的點數。套用後會重新載入。</p>`;
    }
    function render(){
      if(!api()){body.innerHTML='<p class="gm-note">遊戲還在載入，請稍候再開。</p>';return;}
      tabs.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
      const list=body.querySelector('.gm-list'),scroll=list?list.scrollTop:0;
      try{body.innerHTML=({battle:renderBattle,stats:renderStats,items:renderItems,cards:renderCards,points:renderPoints})[tab]();}
      catch(e){body.innerHTML='<p class="gm-note warn">GM 面板無法讀取遊戲資料：'+esc(e.message)+'</p>';}
      const list2=body.querySelector('.gm-list');if(list2)list2.scrollTop=scroll;
      bind();
    }
    const $=sel=>body.querySelector(sel);
    const on=(sel,type,fn)=>{const el=$(sel);if(el)el.addEventListener(type,fn);};
    const keepFocus=(sel,fn)=>()=>{const el=$(sel),pos=el.selectionStart;fn(el.value);render();const again=$(sel);again.focus();again.setSelectionRange(pos,pos);};
    async function saveAndReload(change,message){
      if(inRun())return ctx.report('遊戲局進行中無法修改存檔');
      const A=api(),c=A.character(charId);if(!c)return ctx.report('找不到角色');
      change(c,A);A.saveCharacter(c);ctx.toast(message);await ctx.reload();
    }
    function bind(){
      on('[data-char]','change',e=>{charId=e.target.value;render();});
      on('[data-atk]','change',e=>{gm.atk=Math.max(0.1,Math.min(1000,Number(e.target.value)||1));e.target.value=gm.atk;store();ctx.toast('攻擊倍率：'+gm.atk+' 倍');});
      on('[data-god]','change',e=>{gm.god=e.target.checked;store();ctx.toast(gm.god?'無敵已開啟':'無敵已關閉');});
      on('[data-set-zeny]','click',()=>{const r=api().run();if(!r)return;r.zeny=clamp($('[data-zeny]').value,0,99999999);ctx.toast('金幣已改成 '+r.zeny);});
      on('[data-heal]','click',()=>{const r=api().run();if(!r)return;r.hp=r.stats.maxHp;ctx.toast('HP 已補滿');});
      on('[data-max-stats]','click',()=>body.querySelectorAll('[data-stat]').forEach(i=>i.value=i.max));
      on('[data-max-level]','click',()=>{$('[data-lv]').value=$('[data-lv]').max;$('[data-jlv]').value=$('[data-jlv]').max;});
      on('[data-apply-stats]','click',()=>{
        const lv=$('[data-lv]'),jlv=$('[data-jlv]'),stats={};
        body.querySelectorAll('[data-stat]').forEach(i=>stats[i.dataset.stat]=clamp(i.value,1,Number(i.max)));
        const level=clamp(lv.value,1,Number(lv.max)),jobLevel=clamp(jlv.value,1,Number(jlv.max));
        saveAndReload(c=>{c.level=level;c.exp=0;c.jobLevel=jobLevel;c.jobExp=0;c.stats={...c.stats,...stats};c.gmStats=true;},'等級與素質已修改').catch(e=>ctx.report(e.message));
      });
      on('[data-q]','input',keepFocus('[data-q]',v=>query=v));
      on('[data-cq]','input',keepFocus('[data-cq]',v=>cardQuery=v));
      on('[data-slot]','change',e=>{slot=e.target.value;render();});
      body.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>{pick=Number(b.dataset.item);render();});
      body.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>{pickCard=Number(b.dataset.card);render();});
      const readOpt=()=>{const q=$('[data-quality]'),t=$('[data-tier]'),r=$('[data-refine]'),n=$('[data-count]');if(q)opt.quality=Number(q.value);if(t)opt.tier=Number(t.value);if(r)opt.refine=clamp(r.value,0,10);if(n)opt.count=clamp(n.value,1,20);};
      ['[data-quality]','[data-tier]','[data-refine]','[data-count]'].forEach(s=>on(s,'change',readOpt));
      on('[data-create-item]','click',()=>{
        readOpt();const{quality,tier,refine,count}=opt,id=pick;
        saveAndReload((c,A)=>{
          for(let i=0;i<count;i++){
            const item={...A.newItem(id,A.cardSlots(id,quality)),quality,tier,ilvl:ilvlFor(tier),affixes:A.affixes(quality,tier,id,c.job),isNew:true};
            if(refine)item.refine=refine;
            c.inventory.push(item);
          }
        },'裝備已創造').catch(e=>ctx.report(e.message));
      });
      on('[data-card-count]','change',e=>{opt.cards=clamp(e.target.value,1,99);});
      on('[data-create-card]','click',()=>{
        const n=clamp($('[data-card-count]').value,1,99),id=pickCard;
        saveAndReload(c=>{c.cards[id]=(c.cards[id]??0)+n;},'卡片已創造').catch(e=>ctx.report(e.message));
      });
      on('[data-apply-kafra]','click',async()=>{
        if(inRun())return ctx.report('遊戲局進行中無法修改存檔');
        const A=api(),v=clamp($('[data-kafra]').value,0,99999999);A.addKafra(v-(A.account().kafra??0));ctx.toast('卡普拉點數已修改');await ctx.reload();
      });
    }
    function open(){gm.on=true;store();layer.hidden=false;render();layer.querySelector('[data-close]').focus();}
    function close(){layer.hidden=true;}
    window.__roOpenGM=open;
    window.__roChatCommand=(text,chat)=>{
      const m=/^\/gm(?:\s+(\S+))?$/i.exec(text.trim());
      if(m){
        if(m[1]&&/^(off|關|关)$/i.test(m[1])){gm={on:false,atk:1,god:false};store();chat.system('GM 模式已關閉。');return true;}
        chat.system('GM 模式已開啟。之後也可以從「選項 › 單人版選單 › GM 面板」打開；輸入 /GM off 可關閉。');open();return true;
      }
      if(!text.startsWith('/')){chat.system('單人版沒有其他玩家，聊天室只能輸入指令，例如 /GM。');return true;}
      return false;
    };
  }
})();

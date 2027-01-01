// 產生攻略／小百科資料：node tools/build-data.cjs [天堂網頁版資料夾]
// 只收「目前遊戲裡拿得到」的東西：地圖上真的有生的怪、有出現的商人、可製作配方（材料也拿得到）、寶箱內容、任務獎勵、扭蛋獎池。
// 輸出 data/wiki-data.js（window.WIKI）並把用到的圖示複製到 img/。
const fs=require('node:fs'),path=require('node:path');
const {load}=require('./load-game.cjs');
const {skillTables}=require('./skill-tables.cjs');
const {describe}=require('./skill-describe.cjs');
const SITE=path.resolve(__dirname,'..');
const GAME=process.argv[2]||path.resolve(SITE,'../../idle-lineage-class/lineage-author-wiki-source/天堂網頁版');
const gameIndex=path.join(GAME,'index.html');
if(!fs.existsSync(gameIndex))throw new Error('找不到天堂網頁版 index.html：'+gameIndex+'。請依 README 指定作者來源。');
const g=load(GAME);
if(!g.files.includes('data/interface-catalog.js')||!g.files.includes('data/kill-reward-data.js'))throw new Error('這不是百科支援的《天堂網頁版》來源：'+GAME+'。請使用 k559610142-art 的天堂網頁版子資料夾。');
for(const e of g.errors)if(!process.env.WIKI_SNAPSHOT&&!/login-video|character-actions/.test(e[0]))throw new Error('遊戲資料載入失敗，停止更新：'+e.join(' '));
const R=c=>g.run(c);
// WIKI_SNAPSHOT=輸出檔：給 build-changelog.cjs 比對舊版本用。舊版沒有的系統當成空的，不檢查圖片，也不改動 data/wiki-data.js。
const SNAPSHOT=process.env.WIKI_SNAPSHOT||'';
const opt=(code,empty)=>{if(!SNAPSHOT)return R(code);try{return R(code)??empty}catch{return empty}};
const stop=message=>{if(!SNAPSHOT)throw new Error(message);};

const CATALOG=R('INTERFACE_CATALOG.items');
const byId=new Map(CATALOG.map(i=>[i.id,i]));
const spawns=R('islandMonsterSpawns');
const templates=R('islandMonsterTemplates');
const drops=R('killRewardData.drops');
const rates=R('killRewardData.rates');
const thresholds=R('killRewardData.thresholds');
const dialogs=R('NATIVE_NPC_DIALOGS');
const dungeonMaps=opt('NATIVE_DUNGEON_MAPS',[]);
const DB=R('DBGameRules');
const rows=n=>DB.rows(n);
const removed=R('REMOVED_ITEM_IDS'),dropRemoved=R('DROP_ONLY_REMOVED_IDS');
const skillData=R('playerSkillData');
const skillIcons=new Map(R('INTERFACE_CATALOG.skills').map(s=>[s.id,s]));
const QUESTS=opt('LEVEL_QUESTS',[]);
const routes=opt('PORTABLE_TELEPORT_ROUTES',[]);
const classes=R('CreationRules.classes');
const CLASS_NAMES=Object.keys(classes),canEquip=R('CreationRules.canEquip');
const dolls=opt('gameCatalogData.dolls',[]);
const dollTier=R('dollTier');
const DollEvolution=R('DollEvolution');
const DOLL_GACHA=R('DOLL_GACHA'),WUHUN_GACHA=R('WUHUN_GACHA');
const wuhunData=R('wuhunData');
const bossEnchantData=R('bossEnchantData');
const cardBook=R('TransformCards.book');
const gradeWeights=R('TransformCards.gradeWeights');
const TowerScrolls=R('TowerScrolls');
const setGlobal=(k,v)=>{g.ctx[k]=v;};

const nameOf=id=>byId.get(id)?.name||('#'+id);
const usable=R('ITEM_USE_RULES.definitions');
const available=id=>{const it=byId.get(id);return !!it&&!removed.has(id)&&!!usable[it.kind+':'+id];};
const blocked=id=>id===39288||removed.has(id)||dropRemoved.has(id)||/娃娃/.test(byId.get(id)?.name||'');

// ---------- 地圖 ----------
const BASE_MAPS={0:'說話之島',4:'亞丁大陸'};
const mapName=id=>BASE_MAPS[id]||dungeonMaps[id]?.name?.replace(/\s+/g,'')||('地圖 '+id);
const zoneOf=s=>{const m=/^\[([^\]]+)\]/.exec(s.zone||'');return m?m[1]:'';};

// ---------- 怪物與 NPC ----------
const npcOf=s=>s.npc||templates[s.npcId];
const monsters=new Map(),residents=new Map();
// 與遊戲 db-game-rules.js 的判定一致：單獨出現的高血量一般怪不算 BOSS，也沒有 BOSS 專屬掉落。
const isBoss=(s,n)=>!!s.boss||/BOSS/i.test(n.name);
for(const s of spawns){
  if(!(s.count>0))continue;
  const n=npcOf(s);if(!n)continue;
  if(s.resident||n.kind!=='L1Monster'){
    if(!residents.has(s.npcId))residents.set(s.npcId,{id:s.npcId,name:n.name.replace(/\^/g,' '),kind:n.kind,places:[]});
    residents.get(s.npcId).places.push({map:s.mapId,x:s.point?.[0]||s.bounds?.[0],y:s.point?.[1]||s.bounds?.[1]});
    continue;
  }
  if(!(n.level>0)&&!(n.hp>0))continue;
  let m=monsters.get(s.npcId);
  if(!m){m={id:s.npcId,name:n.name.replace(/^\s+|\s+$/g,''),level:n.level,hp:n.hp,mp:n.mp,ac:n.ac,mr:n.mr,exp:n.exp,lawful:n.raw?.lawful||0,
    str:n.str,dex:n.dex,con:n.con,int:n.int,wis:n.wis,ranged:n.ranged,aggressive:!!n.aggressive,undead:n.raw?.undead||0,weak:n.raw?.weakAttr||0,
    boss:false,quest:false,places:[]};monsters.set(s.npcId,m);}
  if(isBoss(s,n))m.boss=true;
  m.places.push({map:s.mapId,zone:zoneOf(s),count:s.count,respawn:s.respawn});
}
// 等級任務才會出現的任務怪
for(const q of QUESTS)for(const sp of q.spawns||[]){
  const n=templates[sp.npcId];if(!n)continue;
  let m=monsters.get(sp.npcId);
  if(!m){m={id:sp.npcId,name:n.name,level:n.level,hp:n.hp,mp:n.mp,ac:n.ac,mr:n.mr,exp:n.exp,lawful:n.raw?.lawful||0,str:n.str,dex:n.dex,con:n.con,int:n.int,wis:n.wis,ranged:n.ranged,aggressive:!!n.aggressive,undead:0,weak:0,boss:false,quest:true,places:[]};monsters.set(sp.npcId,m);}
  m.places.push({map:sp.mapId,zone:'任務',count:sp.count,respawn:null,quest:q.id});
}

// 同地圖同區域的出生點合併
for(const m of monsters.values()){const merged=new Map();for(const p of m.places){const k=p.map+'|'+p.zone+'|'+(p.quest||'');const e=merged.get(k);if(e)e.count+=p.count||0;else merged.set(k,{...p});}m.places=[...merged.values()];}
// ---------- 取得來源（反查用）----------
const sources=new Map(); // itemId -> {drop:[], shop:[], craft:[], box:[], quest:[], starter:[], gacha:[], other:[]}
const src=id=>{if(!sources.has(id))sources.set(id,{drop:[],mapdrop:[],shop:[],craft:[],box:[],quest:[],starter:[],other:[]});return sources.get(id);};
const obtain=new Set();
const give=(id,kind,info)=>{if(!available(id)&&!(id===49138&&kind==='other'&&info.text.startsWith('每日')&&byId.has(id)))return false;src(id)[kind].push(info);const fresh=!obtain.has(id);obtain.add(id);return fresh;};

// 怪物掉落
// 裝備只採用實際出生點在遊戲掉落查詢中可取得的結果。
const progression=R('PlayerProgression');
const mobGear=new Set(),mapGear=new Set();
for(const spawn of [...spawns,...QUESTS.flatMap(q=>q.spawns||[])]){
  if(!monsters.has(spawn.npcId)||spawn.resident||spawn.ally||spawn.bot||spawn.count<=0)continue;
  for(const d of progression.dropInfo({spawn})){
    if(!(d.max>0))continue;
    mobGear.add(spawn.npcId+':'+d.id);
    if(d.source==='region')mapGear.add(spawn.mapId+':'+d.id);
  }
}
const gear=id=>['weapon','armor'].includes(byId.get(id)?.kind);
const pct=c=>c/10000; // 百萬分率 → %
// 攻擊被動的技能書不分怪物統一機率（class-skill-drops.js SkillBookDrops）
const bookChance=opt('window.SkillBookDrops?.chance||null',null),chanceOf=d=>bookChance?bookChance(d):d.chance;
for(const m of monsters.values()){
  m.drops=[];
  // 亞丁城堡雙王（aden-castle-bosses.js）：城堡專屬掉落優先，同一道具不再重複計算原本的掉率
  const castle=spawns.find(s=>s.npcId===m.id&&s.castleDrops)?.castleDrops||[],castleIds=new Set(castle.map(d=>d.id));
  for(const d of [...castle,...(drops[m.id]||[]).filter(d=>!castleIds.has(d.id))]){
    if(gear(d.id)&&!mobGear.has(m.id+':'+d.id))continue;
    if(blocked(d.id)||!available(d.id)||!(d.chance>0)||!(d.max>0)||!(rates.RateDropItems>0)&&d.id!==40308)continue;
    const coin=d.id===40308;
    // player-progression.js：遺忘之島(1700)不掉封印裝備；舊傲慢之塔奇美拉之皮平日固定 5%
    if(m.places.every(p=>p.map===1700)&&(d.id===56466||d.id>=67005&&d.id<=67012))continue;
    const chimera=d.id>=40397&&d.id<=40400&&m.places.some(p=>p.map>=101&&p.map<=110);
    const chance=chimera?50000:Math.min(1000000,chanceOf(d)*(coin?1:rates.RateDropItems));
    const row={id:d.id,min:Math.floor(Math.min(d.min,d.max)*(coin?rates.RateDropAdena:1)),max:Math.floor(Math.max(d.min,d.max)*(coin?rates.RateDropAdena:1)),p:pct(chance)};
    m.drops.push(row);give(d.id,'drop',{mob:m.id,p:row.p});
  }
  // 擊殺獎勵系統
  for(const row of rows('怪物擊殺獎勵系統'))if(row['Npc編號']===m.id)for(const id of [row['一般攻擊者獎勵道具編號'],row['最後攻擊者獎勵道具編號']])
    if(id>0&&!blocked(id)&&byId.has(id)){m.drops.push({id,min:1,max:1,p:100,kill:true});give(id,'drop',{mob:m.id,p:100});}
  // 傲慢之塔卷軸
  const towerMap=m.places.find(p=>(p.map>=101&&p.map<=110)||(p.map>=3301&&p.map<=3310));
  if(towerMap){
    setGlobal('activeMapId',towerMap.map);
    const M=R('Math'),oldRandom=M.random;M.random=()=>0;
    try{for(const l of TowerScrolls.drop({spawn:{npcId:m.id,mapId:towerMap.map,npc:{name:m.name}},mapId:towerMap.map})||[]){const id=+String(l.key).split(':')[1];if(byId.has(id)){const p=/傳送符/.test(nameOf(id))?0.1:1;m.drops.push({id,min:1,max:1,p});give(id,'drop',{mob:m.id,p});}}}catch(e){}
    M.random=oldRandom;
  }
  // 魔法娃娃成長藥劑：BOSS 必掉 1～3、一般怪 0.3%
  if(byId.has(60219)){const p=m.boss?100:0.3;m.drops.push({id:60219,min:1,max:m.boss?3:1,p});give(60219,'drop',{mob:m.id,p});}
  // 賦予祝福卷軸：60 級以上怪物固定掉落，一般 0.3%、BOSS 1%（db-game-rules.js extraDrops 依怪物等級判斷，地圖查詢抓不到）
  if(byId.has(990201)&&m.level>=60&&!m.drops.some(d=>d.id===990201)){const p=m.boss?1:0.3;m.drops.push({id:990201,min:1,max:1,p});give(990201,'drop',{mob:m.id,p});}
  m.drops.sort((a,b)=>b.p-a.p);
}
// 全圖／地圖掉落
const globalDrops=rows('怪物掉落全圖設置').filter(r=>!blocked(r['道具'])&&available(r['道具'])&&r['機率']>0&&r['最大量']>0).map(r=>({id:r['道具'],min:r['最小量'],max:r['最大量'],p:pct(r['道具']===39287?50000:r['機率'])}));
for(const d of globalDrops)give(d.id,'mapdrop',{map:'all',p:d.p});
const spawnMaps=new Set([...monsters.values()].flatMap(m=>m.places.map(p=>p.map)));
const mapDrops={};
// 地圖額外掉落直接問遊戲（DBGameRules.extraDrops），全圖共通的另外列
const globalIds=new Set(rows('怪物掉落全圖設置').map(r=>r['道具']));
const extraOf=spawn=>{try{return DB.extraDrops({spawn})||[]}catch{return []}};
for(const map of spawnMaps){
  for(const d of extraOf({mapId:map,npcId:-1,npc:{name:''}})){
    if(gear(d.id)&&!mapGear.has(map+':'+d.id))continue;
    if(globalIds.has(d.id)||blocked(d.id)||!available(d.id)||!(d.chance>0)||!(d.max>0))continue;
    const p=pct(Math.min(1000000,chanceOf(d)*(d.fixedRate?1:rates.RateDropItems)));
    if((mapDrops[map]??=[]).some(x=>x.id===d.id))continue;
    const k=d.id===40308?rates.RateDropAdena:1;
    mapDrops[map].push({id:d.id,min:Math.floor(d.min*k),max:Math.floor(d.max*k),p,...(map===303&&d.id===40308?{fallback:true}:{})});give(d.id,'mapdrop',{map,p});
  }
}
// BOSS 才有的地圖掉落（例如 BOSS 證明）
for(const m of monsters.values()){
  if(!m.boss)continue;
  const p0=m.places[0];if(!p0)continue;
  const normal=new Set((mapDrops[p0.map]||[]).map(d=>d.id));
  for(const d of extraOf({mapId:p0.map,npcId:m.id,boss:true,npc:{name:m.name}})){
    if(gear(d.id)&&!mobGear.has(m.id+':'+d.id))continue;
    if(globalIds.has(d.id)||normal.has(d.id)||blocked(d.id)||!available(d.id)||!(d.chance>0)||!(d.max>0)||m.drops.some(x=>x.id===d.id))continue;
    const p=pct(Math.min(1000000,chanceOf(d)*(d.fixedRate?1:rates.RateDropItems)));
    m.drops.push({id:d.id,min:d.min,max:d.max,p});give(d.id,'drop',{mob:m.id,p});
  }
  m.drops.sort((a,b)=>b.p-a.p);
}
// 依怪物決定的地區掉落（寵物項圈、油傘、屬性石、BOSS 裝備等）：用遊戲的 dropInfo 逐一出生點查
{
  const rr=R('killRewardData.rates'),wk=rr.weekend;rr.weekend=false;
  for(const m of monsters.values()){
    const seen=new Set(m.drops.map(d=>d.id));
    for(const spawn of spawns.filter(s=>s.npcId===m.id&&s.count>0&&!s.resident)){
      const generic=new Set((mapDrops[spawn.mapId]||[]).map(d=>d.id));
      let list=[];try{list=progression.dropInfo({spawn})}catch{}
      for(const d of list){
        if(d.source!=='region'||seen.has(d.id)||generic.has(d.id)||globalIds.has(d.id))continue;
        if(blocked(d.id)||!available(d.id)||!(d.chance>0)||!(d.max>0))continue;
        seen.add(d.id);const p=pct(Math.min(1000000,d.chance));
        m.drops.push({id:d.id,min:d.min,max:d.max,p});give(d.id,'drop',{mob:m.id,p});
      }
    }
    m.drops.sort((a,b)=>b.p-a.p);
  }
  rr.weekend=wk;
}
// 新手背包
const starterKit={common:[[990103,1],[40308,100000],[40013,50],[40010,1000],[40079,10],[20028,1],[20082,1],[20126,1],[20173,1],[20206,1],[20232,1],[20282,1]],
  '黑妖':[[73,1]],'王族':[[7,1]],'騎士':[[7,1]],'法師':[[7,1]],'妖精':[[175,1],[7,1],[40743,1000]],'戰士':[[147,1]],'龍騎士':[[35,1]],'幻術師':[[120,1]],'油傘女':[[980010,1],[980040,1]]};
// 油傘女不拿皮盾牌（db-game-rules.js starter）
const starterNoShield=['油傘女'];
// 跟遊戲比對（避免日後改了沒跟上）
try{const src=fs.readFileSync(path.join(GAME,'data/db-game-rules.js'),'utf8');if(!src.includes('common:[[990103,1],[40308,100000],[40013,50],[40010,1000],[40079,10]'))console.warn('注意：新手背包設定可能已變更，請更新 build-data.cjs 的 starterKit');}catch{}
for(const [role,list] of Object.entries(starterKit))for(const [id] of list)give(id,'starter',{role});

// 商店（只算地圖上有出現、收金幣的商人）
const shops=[];
for(const [npc,list] of Object.entries(dialogs.shops)){
  const id=+npc;if(id===70089||!residents.has(id)||!list.length)continue;
  const cur=dialogs.actions[npc]?.currency||40308;if(cur!==40308)continue;
  const r=residents.get(id),items=[];
  for(const [item,,price,pack,,enchant] of list){if(!available(item)||(gear(item)&&!(price>0)))continue;
    items.push({id:item,price,pack:pack||1,enchant:enchant||0});give(item,'shop',{npc:id,price,pack:pack||1});}
  if(items.length)shops.push({npc:id,name:r.name,places:r.places,items});
}

// 等級任務
const quests=QUESTS.map(q=>{
  for(const [id] of q.reward||[])give(id,'quest',{quest:q.id});
  for(const t of q.targets||[])if(t.item&&t.drop>0)give(t.item,'quest',{quest:q.id,target:true});
  return {id:q.id,name:q.name,roles:q.roles,level:q.level,choice:!!q.choice,note:q.note||'',
    targets:(q.targets||[]).map(t=>({mobs:t.mobs||[],item:t.item,count:t.count||1,p:t.drop?pct(t.drop):null})),
    reward:(q.reward||[]).map(([id,n])=>({id,n})),spawns:(q.spawns||[]).map(s=>({npc:s.npcId,map:s.mapId,count:s.count}))};
});

// 每日任務獎勵箱
for(const id of [990101,49138,44104,990102,990105])give(id,'other',{text:'每日任務'});

// 鑽石商店（diamond-shop-data.js）與傭兵團點數商店（mercenary-data.js）
for(const p of R('typeof DIAMOND_SHOP_PRODUCTS!=="undefined"?DIAMOND_SHOP_PRODUCTS:[]'))give(p.itemId,'other',{text:'鑽石商店（'+p.cost+' 鑽石'+(p.count>1?'，'+p.count+' 個':'')+'）'});
for(const p of R('typeof MERCENARY_RULES!=="undefined"?MERCENARY_RULES.shop||[]:[]')){const id=+String(p.key).split(':')[1];give(id,'other',{text:'傭兵團點數商店（'+p.cost+' 點'+(p.count>1?'，'+p.count+' 個':'')+'）'});}

// 競技場「無限大戰」掉落（arena-battle.js 的 DROPS／BOSS_DROPS）：每輪前 3 關小怪、第 4 關 BOSS
const arenaFile=path.join(GAME,'data/arena-battle.js'),arenaDrops={mob:[],boss:[]};
if(fs.existsSync(arenaFile)){
  const code=fs.readFileSync(arenaFile,'utf8').replace(/\r/g,''),m=/const DROPS=(\[[\s\S]*?\n \]),BOSS_DROPS=(\[[\s\S]*?\n \]);/.exec(code);
  if(!m)stop('找不到無限大戰掉落表，請更新 build-data.cjs');
  else for(const [key,text,label] of [['mob',m[1],'小怪'],['boss',m[2],'BOSS']])for(const [k,rate,min,max] of new Function('return '+text)()){
    const id=+k.split(':')[1],p=+(rate*100).toFixed(4);
    give(id,'other',{text:'無限大戰'+label+'（'+(p>=100?'必得':p+'%')+(max>1?'，'+min.toLocaleString('zh-TW')+'～'+max.toLocaleString('zh-TW')+' 個':'')+'）'});
    if(obtain.has(id))arenaDrops[key].push({id,p,min,max});else stop('無限大戰掉落的道具無法使用：'+id);
  }
}

// 每日簽到依遊戲中的順序列出，不執行介面程式。
const checkFile=path.join(GAME,'data/daily-check-in.js'),checkSource=SNAPSHOT&&!fs.existsSync(checkFile)?'const rewards=[];':fs.readFileSync(checkFile,'utf8');
const aliases=new Map([...checkSource.matchAll(/(\w+)=(\d+)\b/g)].map(m=>[m[1],Number(m[2])]));
const checkIn=Array.from(checkSource.match(/const rewards\s*=\s*\[([\s\S]*?)\];/)[1].matchAll(/\[(\w+),\s*(\d+)\]/g),([,key,count],i)=>{
  const id=aliases.get(key)??Number(key);
  if(!byId.has(id)||(blocked(id)&&id!==49138))throw Error('無法辨識簽到獎勵 '+key);
  give(id,'other',{text:'每日簽到第 '+(i+1)+' 天 ×'+Number(count).toLocaleString('zh-TW')});
  return {id,count:Number(count)};
});
if(checkIn.length!==30)stop('請確認每日簽到天數');
// 扭蛋
for(const t of DOLL_GACHA.tiers)if(t.rate>0)for(const id of t.ids)give(id,'other',{text:'魔法娃娃扭蛋機（'+t.tier+'）'});
for(const t of WUHUN_GACHA.tiers)if(t.rate>0)for(const id of t.ids)give(id,'other',{text:'武魂扭蛋機（'+t.tier+'）'});

// 寶箱與製作：反覆展開直到沒有新東西
const boxFixed=rows('etcitem_boxs'),boxRandom=rows('etcitem_box');
const recipes=[];{
  const seen=new Set(),split=v=>String(v??'').split(',').filter(Boolean).map(Number);
  for(const r of DB.craftRecipes()){
    const item=byId.get(+r.new_item),mats=split(r.materials);
    if(!item||!available(item.id)||!(r.rnd>0)||!(r.new_item_counts>0)||!mats.length||mats.some(id=>!available(id)))continue;
    const sig=JSON.stringify(Object.keys(r).sort().filter(k=>!['id','action','note','npcname'].includes(k)).map(k=>[k,r[k]]));if(seen.has(sig))continue;seen.add(sig);
    const counts=split(r.materials_count),ench=split(r.materials_enchants);
    recipes.push({id:r.id,out:+r.new_item,n:r.new_item_counts||1,outEnchant:r.new_item_Enchantlvl||0,rate:r.rnd,level:r.checkLevel||0,cls:r.checkClass?'黑妖':'',hp:r.hpConsume||0,mp:r.mpConsume||0,
      elf:DB.isElvenCraft(r),cat:item.type==='arrow'?'arrow':DB.craftCategory(item),
      mats:mats.map((id,i)=>({id,n:counts[i]||1,e:ench[i]||0})),bonus:r.bonus_item&&r.bonus_item_count>0&&available(+r.bonus_item)?{id:+r.bonus_item,n:r.bonus_item_count}:null,residue:r.rnd<100&&r.residue_item&&r.residue_count>0&&available(+r.residue_item)?{id:+r.residue_item,n:r.residue_count}:null});
  }
}
let changed=true;
while(changed){
  changed=false;
  for(const b of boxFixed)if(b.count>0&&(b.use_type&31)!==0&&obtain.has(b.box_item_id)&&!src(b.get_item_id).box.some(x=>x.box===b.box_item_id))changed=give(b.get_item_id,'box',{box:b.box_item_id,n:b.count,fixed:true})||changed;
  const groups={};for(const b of boxRandom)(groups[b.box_item_id]??=[]).push(b);
  for(const [box,list] of Object.entries(groups)){if(!obtain.has(+box))continue;const total=list[0].randomint||1000000;
    let sum=0;
    for(const b of list.filter(b=>!removed.has(b.get_item_id))){const weight=Math.max(0,Math.min(total,sum+b.random)-sum);sum+=b.random;if(weight>0&&b.max_count>0&&!src(b.get_item_id).box.some(x=>x.box===+box))changed=give(b.get_item_id,'box',{box:+box,p:weight/total*100,min:b.min_count,max:b.max_count})||changed;}}
  for(const r of recipes){if(r.ok||!r.mats.every(m=>obtain.has(m.id)))continue;r.ok=true;changed=true;
    give(r.out,'craft',{recipe:r.id});if(r.bonus)give(r.bonus.id,'craft',{recipe:r.id,bonus:true});if(r.residue)give(r.residue.id,'craft',{recipe:r.id,residue:true});}
}
const okRecipes=recipes.filter(r=>r.ok);

// ---------- 技能 ----------
const roleCode={'王族':0,'騎士':1,'法師':2,'妖精':3,'黑妖':4};
const auto={};for(const row of rows('自動學習技能設置'))for(const role of Object.keys(roleCode))if(row['職業代號']===roleCode[role])
  for(const id of String(row['技能編號']).split(',').filter(Boolean).map(Number))if(skillData.skills[id]){(auto[id]??={})[role]=Math.min(auto[id]?.[role]??999,row['等級']);}
const SKILL_T=skillTables(GAME,opt('OilParasolRules.skillIds',[]),!!SNAPSHOT),SKILL_META=R('PLAYER_ABILITY_DATA.skills'),OIL_SKILLS=opt('OilParasolRules.skills',[]);
const skills=[];
for(const s of Object.values(skillData.skills)){
  const books=Object.entries(skillData.books).filter(([,b])=>b.skill===s.id).map(([id,b])=>({id:+id,min:b.min,element:b.element||''}));
  const learn={};
  for(const [role,lv] of Object.entries(auto[s.id]||{}))learn[role]={lv,how:'auto'};
  // auto-magic.js：1～2 階魔法（非屬性）等級到直接學會，不用書
  if(s.circle===1||s.circle===2)for(const b of books)if(!b.element)for(const [role,lv] of Object.entries(b.min))if(!learn[role]||learn[role].lv>lv)learn[role]={lv,how:'auto'};
  for(const b of books)if(obtain.has(b.id))for(const [role,lv] of Object.entries(b.min))if(!learn[role]||learn[role].how!=='auto')learn[role]={lv,how:'book',book:b.id,element:b.element};
  if(!Object.keys(learn).length)continue;
  const ic=skillIcons.get(s.id);
  const free=SKILL_T.attackPassives.has(s.id); // 改成被動後不再消耗，也沒有冷卻與施法距離
  skills.push({id:s.id,name:s.name,circle:s.circle,mp:free?0:s.mp,hp:free?0:s.hp,mat:!free&&s.material&&s.materialCount?{id:s.material,n:s.materialCount}:null,reuse:free?0:s.reuse,dur:s.duration,target:s.target,dmg:s.damage,range:free?0:s.range,icon:ic?.icon||'',learn,...(s.description?{desc:s.description}:{}),info:describe(s,{T:SKILL_T,meta:SKILL_META,oilSkills:OIL_SKILLS})});
}

// ---------- 變身卡、娃娃、武魂、附魔 ----------
const GRADES=['','一般','高級','稀有','英雄','傳說','神話','超越','唯一'];
const portraitUrl=c=>{try{return R('TransformCards.portrait')(c)}catch{return ''}};
const cards=cardBook.filter(c=>!c.unavailable&&(gradeWeights[c.g]||0)>0).map(c=>({n:c.dn||c.n,g:GRADES[c.g],gi:c.g,lv:c.p?.lv??c.lv??0,fx:c.fx||[],pb:c.pb?.fx||[],icon:portraitUrl(c)||'',atk:!c.noAttack,cast:c.p?.m!==0}));
const cardRates={};for(const [gi,w] of Object.entries(gradeWeights)){const n=cards.filter(c=>c.gi===+gi).length;if(n&&w>0)cardRates[GRADES[gi]]={rate:w,count:n};}
const dollGacha=new Map();for(const t of DOLL_GACHA.tiers)if(t.rate>0)for(const id of t.ids)if(available(id))dollGacha.set(id,t.tier);
const fam=id=>{try{return DollEvolution.family(id)}catch{return null}};
const reachableDolls=new Set(dollGacha.keys());
if(obtain.has(60219))for(const d of dolls){const f=fam(d.id);for(const p of f?.paths||[])for(let i=1;i<p.length;i++)if(reachableDolls.has(p[i-1]))reachableDolls.add(p[i]);}
const dollList=dolls.filter(d=>reachableDolls.has(d.id)).map(d=>{const f=fam(d.id),pathOf=f?.paths?.find(p=>p.includes(d.id));const stage=pathOf?pathOf.indexOf(d.id):0;
  return {id:d.id,name:d.name,tier:dollTier(d.id),fx:d.effects||[],mats:(d.materials||[]).map(([id,n])=>({id,n})),time:d.time||1800,
    img:d.img?'assets/interface/catalog-portraits/'+d.img:'',gacha:dollGacha.get(d.id)||'',stage:stage+1,root:pathOf?pathOf[0]:d.id,prev:stage>0?pathOf[stage-1]:null,next:pathOf&&stage<pathOf.length-1?pathOf[stage+1]:null};});
const wuhunGacha=new Map();for(const t of WUHUN_GACHA.tiers)if(t.rate>0)for(const id of t.ids)wuhunGacha.set(id,t.tier);
const craftWuhun=new Set(okRecipes.map(r=>r.out));
const wuhun=wuhunData.filter(w=>wuhunGacha.has(w.id)||craftWuhun.has(w.id)).map(w=>({id:w.id,name:w.name,tier:w.tier,core:w.core,fx:w.fx||[],gacha:wuhunGacha.has(w.id),craft:craftWuhun.has(w.id)}));
const ENCHANT_FX={惡魔:'風刃 2 段，各 20～35 傷害',不死鳥:'40～80 傷害，自己血量低於 30% 時傷害 ×2',古代巨人:'50～90 傷害',巨蟻女皇:'中毒：每秒 10，持續 6 秒',
  冰之女王:'目標周圍 2 格內每隻 25～45 傷害',傑尼斯女王:'30～50 傷害，並讓目標 5 秒內受到的傷害 +10%',幻象眼魔:'35～60 傷害',吸血鬼:'25～65 傷害並回血 15',
  殭屍王:'20～40 傷害並回魔 5',黑豹:'再普攻 2 次',木乃伊王:'疾病：每秒 6，持續 10 秒＋破壞盔甲 10 秒',艾莉絲:'30～50 傷害，怪物血量低於 30% 時 ×3',
  騎士范德:'40～70 傷害＋暈眩 0.5 秒',巫妖:'扣目標目前血量 3%（BOSS 最多 300）',鐮刀死神:'目標身邊 1 格內每隻 35～60 傷害',死亡騎士:'60～100 傷害'};
const enchants=bossEnchantData.filter(e=>obtain.has(e.id)).map(e=>({id:e.id,stone:e.stone,boss:e.boss,fx:ENCHANT_FX[e.boss]||e.skill,levels:e.levels.map(l=>({name:l.name,rate:l.rate,proc:l.proc}))}));

// ---------- 傳送點 ----------
const obtainableNames=new Set([...obtain].map(id=>byId.get(id).name));
const teleports=routes.map(r=>({id:r.id,name:r.name,group:r.group||'',cat:r.category,map:r.mapId,price:r.price,minLv:r.minLevel,levels:r.levels,
  mobs:(r.monsterDetails||[]).map(d=>({id:d.id,name:d.name,level:d.level,count:d.count})),drops:(r.drops||[]).filter(n=>obtainableNames.has(n))}));

// ---------- 道具輸出 ----------
// 打洞器（awakening.js drillRate）與喚醒石：一般怪與 BOSS 都會掉，不逐隻列出，改寫成通用來源
const DRILLS=new Map(CATALOG.filter(i=>i.drillRate).map(i=>[i.id,i.drillRate])),AWAKEN_ID=opt('Awakening.id',0);
const universalDrop=new Map();
for(const id of [...DRILLS.keys(),AWAKEN_ID].filter(id=>byId.has(id))){
  const rate=boss=>{const list=[...monsters.values()].filter(m=>m.boss===boss&&!m.quest).map(m=>m.drops.find(d=>d.id===id)?.p);if(!list.length||list.some(p=>p!==list[0]||!(p>0)))stop('打洞器／喚醒石不再是全部怪物同機率，請更新 build-data.cjs（ID '+id+'）');return list[0];};
  universalDrop.set(id,{mob:rate(false),boss:rate(true)});
}
const usedMobs=new Set();
const items=[];
for(const id of obtain){
  const it=byId.get(id),s=sources.get(id);
  const o={id,name:it.name,kind:it.kind,type:it.type,icon:it.icon||'',w:Math.round((it.weight||0)/1000)};
  if(it.kind==='weapon'){o.dmg=it.damage;o.two=!!it.twoHand;}
  if(it.kind==='armor'||it.ac)o.ac=it.ac;
  if(it.kind==='weapon'||it.kind==='armor'){const eq=CLASS_NAMES.filter(c=>{try{return canEquip(c,it)}catch{return false}});if(eq.length<CLASS_NAMES.length)o.eq=eq;}
  // 賦予祝福卷軸、毀損修復捲：遊戲說明少列油傘女，但實測全職業可用（2026-12-02）；卡片抽卡包使用時不檢查職業
  else if(it.allowed&&![990201,990202,990204,350101,AWAKEN_ID].includes(it.id)&&CLASS_NAMES.some(c=>!it.allowed.includes(c)))o.cls=it.allowed.filter(c=>CLASS_NAMES.includes(c));
  if(DRILLS.has(id)){o.kind='etcitem';o.type='material';delete o.ac;delete o.eq;o.drill=DRILLS.get(id);}
  const b=Object.entries(it.bonuses||{}).filter(([,v])=>v);if(b.length)o.b=Object.fromEntries(b);
  const sr=it.sourceRules||{};const keep={};for(const k of ['safenchant','range','hitmodifier','dmgmodifier','m_def','damage_reduction','sp','hpr','mpr','exp_point','min_lvl','max_lvl','defense_water','defense_wind','defense_fire','defense_earth','regist_stone','regist_sleep','regist_freeze','regist_sustain','regist_stun','regist_blind','bowhitrate','bowdmgrate','double_dmg_chance','magicdmgmodifier','haste_item','weight_reduction'])if(sr[k]!==undefined&&sr[k]!==0&&sr[k]!=='')keep[k]=sr[k];
  for(const k of ['add_sp','add_hpr','add_mpr','dmg_modifier','hit_modifier','bow_dmg_modifier','bow_hit_modifier'])if(+sr[k]&&!(k==='dmg_modifier'&&sr.dmgmodifier||k==='hit_modifier'&&sr.hitmodifier))keep[k]=+sr[k];
  if(Object.keys(keep).length)o.r=keep;
  o.src={};
  const uni=universalDrop.get(id);
  if(uni){o.src.map=[['all',uni.mob]];if(uni.boss!==uni.mob)s.other.push({text:'BOSS '+uni.boss+'%'});}
  else if(s.drop.length){o.src.drop=s.drop.sort((a,b)=>b.p-a.p).slice(0,40).map(d=>[d.mob,d.p]);for(const d of o.src.drop)usedMobs.add(d[0]);if(s.drop.length>40)o.src.dropMore=s.drop.length-40;}
  if(s.mapdrop.length&&!uni)o.src.map=s.mapdrop.map(d=>[d.map,d.p]);
  if(s.shop.length){const best=new Map();for(const d of s.shop){const u=d.price/(d.pack||1);if(!best.has(d.npc)||u<best.get(d.npc))best.set(d.npc,u);}o.src.shop=[...best].sort((a,b)=>a[1]-b[1]).map(([npc,u])=>[npc,Math.round(u*100)/100]);}
  if(s.craft.length)o.src.craft=[...new Set(s.craft.map(d=>d.recipe))];
  if(s.box.length)o.src.box=s.box.map(d=>[d.box,d.p??100]);
  if(s.quest.length)o.src.quest=[...new Set(s.quest.map(d=>d.quest))];
  if(s.starter.length)o.src.starter=[...new Set(s.starter.map(d=>d.role))];
  if(s.other.length)o.src.other=[...new Set(s.other.map(d=>d.text))];
  items.push(o);
}
items.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id);

// 15 週年紀念戒指（item-effects.js）：用強化卷軸逐階換成下一個編號，各階能力列在 +0 的頁面
{
  const code=fs.readFileSync(path.join(GAME,'data/item-effects.js'),'utf8'),bases=/const anniversaryRingBases=(\[[^\]]+\])/.exec(code),ringRates=/const anniversaryRingRates=(\[[^\]]+\])/.exec(code);
  if(!bases||!ringRates)stop('找不到 15 週年戒指的強化機率，請更新 build-data.cjs');
  else{const list=JSON.parse(ringRates[1]);
    for(const base of JSON.parse(bases[1])){const o=items.find(i=>i.id===base);if(!o)continue;
      o.up={scroll:60237,steps:[0,...list].map((rate,n)=>{const it=byId.get(base+n),r=it.sourceRules||{};
        return {rate,ac:-(it.ac||0),b:Object.fromEntries(Object.entries(it.bonuses||{}).filter(([,v])=>v)),dmg:r.dmg_modifier||r.bow_dmg_modifier||0,hit:r.hit_modifier||r.bow_hit_modifier||0,sp:r.add_sp||0};})};}}
}
// 物品是否也被當作材料
const usedIn={};for(const r of okRecipes)for(const m of r.mats)(usedIn[m.id]??=[]).push(r.id);
for(const it of items)if(usedIn[it.id])it.use=[...new Set(usedIn[it.id])].slice(0,60);

// 地圖彙整
const maps={};
for(const m of monsters.values())for(const p of m.places){
  const e=maps[p.map]??={id:p.map,name:mapName(p.map),mobs:{},boss:[]};
  if(!e.mobs[m.id])e.mobs[m.id]=0;e.mobs[m.id]+=p.count||0;if(m.boss&&!e.boss.includes(m.id))e.boss.push(m.id);
}
for(const e of Object.values(maps)){const lv=Object.keys(e.mobs).map(id=>monsters.get(+id)).filter(m=>!m.quest).map(m=>m.level);e.lv=lv.length?[Math.min(...lv),Math.max(...lv)]:null;e.drops=mapDrops[e.id]||[];const x=rows('mapids_exp').filter(r=>r.mapid===e.id&&r.exp&&r.exp!==1);if(x.length)e.exp=x.map(r=>({min:r.min,max:r.max,x:r.exp}));}

// NPC（商人／傳送／旅館）
const npcs={};for(const r of residents.values())npcs[r.id]={id:r.id,name:r.name,kind:r.kind,places:r.places.slice(0,4).map(p=>({map:p.map,mapName:mapName(p.map),x:p.x,y:p.y}))};

// 經驗表（只到 99）
const expTable=thresholds.filter(([lv])=>lv<=99);

// ---------- 圖示 ----------
const icons=new Set();
for(const it of items)if(it.icon&&!it.icon.startsWith('data:'))icons.add(it.icon.split('?')[0]);
for(const s of skills)if(s.icon)icons.add(s.icon.split('?')[0]);
for(const c of cards)if(c.icon)icons.add(c.icon.split('?')[0]);
for(const d of dollList)if(d.img)icons.add(d.img);
// 怪物卡片（monster-cards.js）：200 種怪物各一般卡，另有閃光（F）或鑽石（D）版；掉落機率只寫在程式裡，直接從原始碼讀
const MC=opt('MonsterCards',{defs:[]});
const mcRates=!MC.defs.length?{}:(()=>{const m=/const dropRate=(\{[^;]+\});/.exec(fs.readFileSync(path.join(GAME,'data/monster-cards.js'),'utf8'));if(!m)throw new Error('找不到怪物卡片掉落機率');return new Function('return '+m[1])();})();
const npcIdsByName=new Map();
for(const s of spawns){const n=npcOf(s);if(!n||!monsters.has(s.npcId)||s.resident||s.ally||s.bot||s.decoration)continue;if(!npcIdsByName.has(n.name))npcIdsByName.set(n.name,new Set());npcIdsByName.get(n.name).add(s.npcId);}
const monsterCards=MC.defs.map(c=>{const f=R('CARD_FINISH').of(c),mobIds=[...(npcIdsByName.get(c.mob)||[])];
  if(!mobIds.length)stop('怪物卡片找不到出現的怪物：'+c.mob);
  return {no:c.no,name:c.name,slot:c.slot,tier:MC.tierName[c.tier],race:c.race,fx:c.eff.map(e=>e.t),fin:MC.finishName[f],finFx:MC.bonusText(c.no+f),mobs:mobIds,p:mcRates[c.tier].map(pct),img:'assets/card-'+c.no+'.webp'};});
for(const c of monsterCards)icons.add(c.img);
// 圖示不放進百科（避免 GitHub 容量爆掉）：直接連作者公開的 Supabase Storage（遊戲 asset-storage-sw.js 的 storageRoot），
// 物件名稱編碼照 asset-storage-sw.js objectKey()。產生資料時逐一 HEAD 檢查，連不到的圖示留空（網頁顯示 ◆）。
const STORAGE_ROOT='https://bzozxhkalyuijsrqkmto.supabase.co/storage/v1/object/public/tianmo-assets/';
const objectKey=rel=>rel.split('/').map(name=>/^[A-Za-z0-9._-]+$/.test(name)&&!name.startsWith('_tmu_')?name:'_tmu_'+Buffer.from(name,'utf8').toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')).join('/');
const remoteUrl=rel=>STORAGE_ROOT+objectKey(rel);
const iconRel=p=>p&&!p.startsWith('data:')?decodeURIComponent(p.split('?')[0]):'';
const iconList=[...new Set([...icons].map(iconRel).filter(Boolean))];
const checker=`const all=JSON.parse(require('fs').readFileSync(0,'utf8'));const ok=new Set();
const pass=(urls,workers)=>{let i=0;return Promise.all(Array.from({length:workers},async()=>{while(i<urls.length){const u=urls[i++];try{const r=await fetch(u,{method:'HEAD',signal:AbortSignal.timeout(8000)});if(r.ok)ok.add(u);}catch{}}}));};
// 大量連線時偶爾會瞬間失敗，沒過的降低連線數再查，避免誤判成沒有圖
(async()=>{await pass(all,24);for(let n=0;n<3;n++){const left=all.filter(u=>!ok.has(u));if(!left.length)break;await new Promise(r=>setTimeout(r,1000));await pass(left,6);}process.stdout.write(JSON.stringify([...ok]));})();`;
let okSet=new Set();
if(!SNAPSHOT&&!process.env.NO_REMOTE_CHECK){
  const out=require('node:child_process').execFileSync(process.execPath,['-e',checker],{input:JSON.stringify(iconList.map(remoteUrl)),maxBuffer:64*1024*1024});
  okSet=new Set(JSON.parse(String(out)));
}else okSet=new Set(iconList.map(remoteUrl));
const missing=iconList.filter(r=>!okSet.has(remoteUrl(r))).length;
const fixIcon=p=>{if(/^data:image\//.test(p||''))return p;const rel=iconRel(p);return rel&&okSet.has(remoteUrl(rel))?remoteUrl(rel):'';};
for(const it of items)it.icon=fixIcon(it.icon);
for(const s of skills)s.icon=fixIcon(s.icon);
for(const c of cards)c.icon=fixIcon(c.icon);
for(const d of dollList)d.img=fixIcon(d.img);
for(const c of monsterCards)c.img=fixIcon(c.img);

// 版本
const ver=(fs.readFileSync(path.join(GAME,'index.html'),'utf8').match(/\?v=([\w.-]+)/)||[])[1]||'';

const updatesFile=path.join(GAME,'data','entry-updates.json');
const updateVersion=fs.existsSync(updatesFile)?JSON.parse(fs.readFileSync(updatesFile,'utf8').replace(/^﻿/,'')).version:'';
if(typeof updateVersion!=='string')stop('entry-updates.json 的 version 格式不正確，停止更新。');

// ---------- 寵物 ----------
// 地圖寵物（monster-pet-collars.js）：打怪掉項圈；商城寵物（mythic-pets.js）：鑽石扭蛋，機率在伺服器 SQL（tools/supabase/tianmo-shop-pets.sql）
const PetCollars=opt('MonsterPetCollars',{byNpc:new Map(),calculateStats:()=>({})}),Mythic=opt('MythicPets',{pets:[]});
const petRule=SNAPSHOT?{starCaps:[0]}:R('({starCaps:MonsterPetCollars.starCaps,promotions:MonsterPetCollars.promotions,cooldownMs:MonsterPetCollars.deathCooldownMs})');
petRule.levelXp=SNAPSHOT?[]:R('MonsterPetCollars.levelXp');petRule.maxLevel=petRule.starCaps[0];petRule.maxXp=petRule.levelXp[petRule.maxLevel];
const petType=pet=>SNAPSHOT?'':PetCollars.calculateStats(pet,{aptitude:50,xp:0},1).type;
const petSkillRow=s=>({star:s.star,name:s.name,mp:s.mp,cd:s.cooldown/1000,text:s.text});
if(!SNAPSHOT)petRule.starSkills={戰鬥型:R('PetSkills.skills').map(petSkillRow),補助型:R('PetSkills.supportSkills').map(petSkillRow)};
const mapPets=[...PetCollars.byNpc.values()].filter(pet=>obtain.has(pet.id)).map(pet=>{const n=templates[pet.npcId]||{};return {id:pet.npcId,collar:pet.id,name:pet.name,type:petType(pet),base:pet.base,growth:pet.growth,attackMs:n.attack||1000,ranged:n.ranged||1};});
let gachaRule={price:500,count:Mythic.pets.length,aptMin:50,aptMax:100,checked:false};
try{const sql=fs.readFileSync(path.join(GAME,'tools/supabase/tianmo-shop-pets.sql'),'utf8');
  const pick=/pet_id:=(\d+)\+floor\(public\.tm_shop_pet_random\(\)\*(\d+)\)/.exec(sql),apt=/aptitude:=(\d+)\+floor\(public\.tm_shop_pet_random\(\)\*(\d+)\)/.exec(sql),price=/balance<(\d+)/.exec(sql);
  if(pick&&apt&&price)gachaRule={price:+price[1],count:+pick[2],aptMin:+apt[1],aptMax:+apt[1]+(+apt[2])-1,keepHigher:/greatest\(pets\.aptitude/.test(sql),checked:true};
}catch{}
if(!SNAPSHOT&&!gachaRule.checked)console.warn('注意：找不到寵物扭蛋 SQL，機率沿用預設值');
const shopPets=Mythic.pets.map(pet=>({id:pet.id,name:pet.name,type:petType(pet),base:pet.base,growth:pet.growth,attackMs:pet.npc.attack,walkMs:pet.npc.walk,ranged:pet.npc.ranged||1,
  skill:{name:pet.npc.petSkill.name,range:pet.npc.petSkill.range,damage:pet.npc.petSkill.damage,color:pet.npc.petSkill.color}}));
if(!SNAPSHOT){const s=fs.readFileSync(path.join(GAME,'data/summons.js'),'utf8'),c=fs.readFileSync(path.join(GAME,'data/monster-pet-collars.js'),'utf8');
 if(!s.includes('end:t+1200,skill')||!s.includes('petSkillReady=t+6500')||!c.includes('chance:500,fixedRate:true')||!c.includes('const fixed=steps*(pet.shop?2:1);')||!c.includes('3*Math.floor(at/5)')||!c.includes('[5,2,5].map(percent=>100+percent*star)')||!c.includes('maxMp:50+level+star*20'))console.warn('注意：寵物技能時間或項圈掉率可能已變更，請更新 build-data.cjs 的寵物規則');}
const pets={rule:{...petRule,gacha:gachaRule,skillCastMs:1200,skillCooldownMs:6500,critMap:SNAPSHOT?0:PetCollars.calculateStats(mapPets[0],{aptitude:50,xp:0},1).criticalRate,critShop:SNAPSHOT?0:PetCollars.calculateStats(Mythic.pets[0],{aptitude:50,xp:0},1).criticalRate,critMul:1.5,collarRate:0.05},shop:shopPets,map:mapPets};
// ---------- 套裝（equipment-sets.js：開圖或穿戴配對）----------
const sets=R('EquipmentSets.definitions').filter(s=>s.keys.every(k=>obtain.has(+k.split(':')[1]))).map(s=>({name:s.name,only:!!s.collectionOnly,bonus:s.bonus,keys:s.keys.map(k=>{const id=+k.split(':')[1];return {id,name:nameOf(id)};})}));
// 卡片抽卡包（card-pack-data.js）：各類卡片的機率
const cardPack=opt('typeof CARD_PACK==="undefined"?null:{id:CARD_PACK.id,cost:CARD_PACK.cost,rates:{...CARD_PACK.rates}}',null);
// 聖誕活動（christmas-event.js）：鈴鐺各級消耗與能力
const xmas=opt('typeof ChristmasEvent==="undefined"?null:{levels:ChristmasEvent.levels.map((l,n)=>({cost:l.cost,gain:n?ChristmasEvent.gain(n):"",total:ChristmasEvent.total(n)})),npc:ChristmasEvent.npc}',null);
// 功夫聖誕老人（kungfu-santa.js）：只在競技場的世界 BOSS 出現，沒有野外出生點，獎勵寄到信件
const santa=templates[990901];
if(santa){
  // order：0 禮物雨、1 陰陽旋風、2 降龍掌、3 連環掌、4 元氣彈、5 龜派氣功、6 龍拳（4～6 只有指定變身階段會用）
  const by=n=>santa.skills.find(s=>s.order===n),[gifts,ring,dragon,fist]=[0,1,2,3].map(by),forms=[].concat(santa.battle||[]);
  if(santa.skills.some(s=>s.order>6)||![gifts,ring,dragon,fist].every(Boolean))stop('功夫聖誕老人的招式有變動，請更新 build-data.cjs');
  // 世界 BOSS 的招式範圍由 boss-combat.js 決定（傷害招式至少 8 格）；舊版沒有這條規則，會直接回傳招式本身的範圍
  const radius=opt('BossCombat.radius',null),area=s=>radius?radius(s,{spawn:{arena:{},boss:true}}):s.area[0];
  const ki=[4,5,6].map(by).filter(Boolean).map(s=>{const from=Math.max(...forms.filter(f=>s.forms.includes(f.gfx)).map(f=>f.hp));
    return [s.spell.name.split('-').pop(),'血量 '+from+'% 以下才會使用，鎖定 '+s.spell.range+' 格內一名玩家，該玩家與周圍 '+area(s)+' 格內的人都會受傷，冷卻 '+s.reuse/1000+' 秒。'];});
  monsters.set(990901,{id:990901,name:santa.name,level:santa.level,hp:santa.hp,mp:santa.mp,ac:santa.ac,mr:santa.mr,exp:santa.exp,lawful:santa.raw.lawful,str:santa.str,dex:santa.dex,con:santa.con,int:santa.int,wis:santa.wis,ranged:santa.ranged,aggressive:true,undead:0,weak:0,boss:true,quest:false,places:[],drops:[],
    where:'競技場 · 世界 BOSS',
    ...(forms.length?{forms:forms.map(f=>({hp:f.hp,name:f.title,power:f.power}))}:{}),
    skills:[['連環掌',fist.range+' 格內近身重擊，威力是普攻的 '+fist.leverage/10+' 倍'+(area(fist)?'，目標周圍 '+area(fist)+' 格內的人都會受傷':'')+'。'],
      ['降龍掌','鎖定 '+dragon.spell.range+' 格內一名玩家，'+(area(dragon)?'該玩家與周圍 '+area(dragon)+' 格內的人都會受傷。':'對該玩家造成傷害。')],
      ['陰陽旋風','攻擊自己周圍 '+area(ring)+' 格，冷卻 '+ring.reuse/1000+' 秒。'],
      ['禮物雨','血量 '+gifts.hp+'% 以下才會使用，攻擊自己周圍 '+area(gifts)+' 格，冷卻 '+gifts.reuse/1000+' 秒。'],...ki]});
}
// 蒼瞳白龍、紫晶魔導士（duel-bosses.js）、魔導少女（magician-girl.js）：同樣只在世界 BOSS 出現
const duelNote={storm:'攻擊自己周圍',stars:'攻擊自己周圍',breath:'鎖定',burst:'鎖定',seal:'封印',claw:'近身',slam:'近身','girl-heart':'攻擊自己周圍','girl-circle':'鎖定','girl-tornado':'鎖定','girl-blast':'鎖定','girl-orb':'鎖定'},duelName={claw:'裂空龍爪',slam:'魔杖重擊'};
for(const id of [990940,990941,990942]){
  const n=templates[id];if(!n)continue;
  if(n.skills.some(s=>!duelNote[s.ki]))stop('世界 BOSS 的招式有變動，請更新 build-data.cjs（'+n.name+'）');
  const radius=R('BossCombat.radius'),area=s=>radius(s,{spawn:{arena:{},boss:true}}),cd=s=>s.reuse?'，冷卻 '+s.reuse/1000+' 秒':'';
  const text=s=>{const from=s.hp?'血量 '+s.hp+'% 以下才會使用，':'';
    if(duelNote[s.ki]==='近身')return s.range+' 格內近身重擊，威力是普攻的 '+s.leverage/10+' 倍，目標周圍 '+area(s)+' 格內的人都會受傷。';
    if(duelNote[s.ki]==='封印')return from+'鎖定 '+s.spell.range+' 格內一名玩家，使其暫時不能施法'+cd(s)+'。';
    if(duelNote[s.ki]==='鎖定')return from+'鎖定 '+s.spell.range+' 格內一名玩家，該玩家與周圍 '+area(s)+' 格內的人都會受傷'+cd(s)+'。';
    return from+'攻擊自己周圍 '+area(s)+' 格'+cd(s)+'。';};
  monsters.set(id,{id,name:n.name,level:n.level,hp:n.hp,mp:n.mp,ac:n.ac,mr:n.mr,exp:n.exp,lawful:0,str:n.str,dex:n.dex,con:n.con,int:n.int,wis:n.wis,ranged:n.ranged,aggressive:true,undead:0,weak:0,boss:true,quest:false,places:[],drops:[],
    where:'競技場 · 世界 BOSS',skills:n.skills.map(s=>[duelName[s.ki]||s.spell.name.split('-').pop(),text(s)])});
}
const monsterList=[...monsters.values()].sort((a,b)=>a.level-b.level||a.id-b.id);
// 屬性試算（assets/stat-calc.js）：職業成長與配點上限
const Growth=R('PlayerGrowth'),growthData=R('playerGrowthData'),startVitals=R('CreationRules.vitals');
const elixirRule=usable['etcitem:40033'];
const statCalc={from:50,min:7,max:20,total:75,alloc:Growth.allocationLimit,stat:Growth.statLimit,elixir:Growth.elixirLimit,elixirMin:elixirRule.minLevel,maxLevel:thresholds.at(-1)[0]-1,
  growth:Object.fromEntries(CLASS_NAMES.map(role=>{const c=growthData[role];return [role,{hp:c.hpBase,hpCap:c.hpCap,mpCap:c.mpCap,mp:c.mp,startHp:startVitals(role,{wis:10}).hp,startMp:Array.from({length:21},(_,wis)=>startVitals(role,{wis}).mp)}];}))};
const WIKI={
  built:new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }),gameVer:ver,updateVersion,rates,checkIn,
  classes:Object.fromEntries(Object.entries(classes).map(([k,c])=>[k,{art:remoteUrl('assets/entry/'+(c.selectionArt||c.art?.[0]||c.portraits?.[0]||'')),base:c.base,points:c.points,hp:c.hp,intro:c.intro,gender:c.gender}])),starterNoShield,
  starterKit,expTable,statCalc,
  items,monsters:monsterList,maps:Object.values(maps).sort((a,b)=>a.id-b.id),globalDrops,npcs,shops,
  recipes:okRecipes.map(({ok,...r})=>r),skills,quests,cards,cardRates,dolls:dollList,dollRates:DOLL_GACHA.tiers.map(t=>({tier:t.tier,rate:t.rate,count:t.ids.length})),
  pets,arenaDrops,xmas,cardPack,monsterCards,sets,wuhun,wuhunRates:WUHUN_GACHA.tiers.map(t=>({tier:t.tier,rate:t.rate,count:t.ids.length})),enchants,teleports
};
// 公開資料中的每個道具參照都必須有正常取得來源；檢查失敗時保留上次資料。
// 從玩家能取得的獎勵向外推導，避免未開放的材料或循環配方讓裝備曝光。
const reachable=new Set();
for(const m of monsterList)for(const d of m.drops)if(d.p>0&&d.max>0&&(!gear(d.id)||mobGear.has(m.id+':'+d.id)))reachable.add(d.id);
for(const m of Object.values(maps))for(const d of m.drops)if(d.p>0&&d.max>0&&(!gear(d.id)||mapGear.has(m.id+':'+d.id)))reachable.add(d.id);
for(const d of globalDrops)if(!gear(d.id)||[...spawnMaps].some(map=>mapGear.has(map+':'+d.id)))reachable.add(d.id);
for(const shop of shops)for(const i of shop.items)if(i.price>0)reachable.add(i.id);
for(const list of Object.values(starterKit))for(const [id,n] of list)if(n>0)reachable.add(id);
for(const q of quests){
  for(const r of q.reward)if(r.n>0)reachable.add(r.id);
  for(const t of q.targets)if(t.item&&t.p>0&&t.mobs.some(id=>monsters.has(id)))reachable.add(t.item);
}
for(const i of items)if(!gear(i.id)&&i.src.other?.length)reachable.add(i.id);
let previousSize;
do{
  previousSize=reachable.size;
  for(const i of items)if(i.src.box?.some(([box,p])=>p>0&&reachable.has(box)))reachable.add(i.id);
  for(const r of okRecipes)if(r.rate>0&&r.mats.every(m=>reachable.has(m.id))){
    reachable.add(r.out);
    if(r.bonus)reachable.add(r.bonus.id);
    if(r.residue)reachable.add(r.residue.id);
  }
}while(previousSize!==reachable.size);
if(SNAPSHOT){
  // 舊版本只留確認拿得到的，沒有開放的不列入比對
  const ok=new Set(items.filter(i=>!gear(i.id)||reachable.has(i.id)&&!removed.has(i.id)).map(i=>i.id));
  fs.writeFileSync(SNAPSHOT,JSON.stringify({...WIKI,items:items.filter(i=>ok.has(i.id)),recipes:WIKI.recipes.filter(r=>ok.has(r.out)&&r.mats.every(m=>ok.has(m.id)))}));
  process.exit(0);
}
for(const i of items)if(gear(i.id)&&(!reachable.has(i.id)||removed.has(i.id)))
  throw Error('裝備未確認正常取得來源，停止更新');
for(const reward of checkIn)if(!obtain.has(reward.id)||gear(reward.id))stop('請先確認簽到獎勵');
const visibleIds=new Set(items.map(i=>i.id));
const checkItem=id=>{if(id!=null&&!visibleIds.has(id))throw new Error('道具取得來源尚未確認，停止更新（ID '+id+'）');};
for(const m of monsterList)for(const d of m.drops)checkItem(d.id);
for(const d of globalDrops)checkItem(d.id);
for(const m of Object.values(maps))for(const d of m.drops)checkItem(d.id);
for(const s of shops)for(const i of s.items)checkItem(i.id);
for(const r of okRecipes){checkItem(r.out);for(const m of r.mats)checkItem(m.id);checkItem(r.bonus?.id);checkItem(r.residue?.id);}
for(const q of quests){for(const r of q.reward)checkItem(r.id);for(const t of q.targets)checkItem(t.item);}
for(const s of skills)checkItem(s.mat?.id);
for(const d of dollList)for(const m of d.mats)checkItem(m.id);
for(const e of enchants)checkItem(e.id);
fs.mkdirSync(path.join(SITE,'data'),{recursive:true});
const json=JSON.stringify(WIKI);
fs.writeFileSync(path.join(SITE,'data/wiki-data.js'),'// 由 tools/build-data.cjs 自動產生，請勿手改\nwindow.WIKI='+json+';\n');
console.log(`道具 ${items.length}／${CATALOG.length}、怪物 ${monsterList.length}（BOSS ${monsterList.filter(m=>m.boss).length}）、地圖 ${Object.keys(maps).length}、商店 ${shops.length}、配方 ${okRecipes.length}／${recipes.length}、技能 ${skills.length}、任務 ${quests.length}`);
console.log(`變身卡 ${cards.length}、娃娃 ${dollList.length}、武魂 ${wuhun.length}、附魔石 ${enchants.length}、傳送點 ${teleports.length}`);
console.log(`圖示 ${icons.size}（連作者空間，連不到 ${missing}）；資料 ${(json.length/1024/1024).toFixed(2)} MB；版本 ${ver}`);

// 練功時往怪多的地方前進（2026-12-05）：身邊沒怪就走去怪最密集的地方；有首領時先找首領；世界王時不動。
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,mobTick,autoWatch,mobState,setSettings:v=>AUTO=v,pause:v=>PAUSED=v,setWb:f=>wbIn=f};\n// ---------- 掛 WebSocket ----------');
const mon=(id,x,y,no=20,kind=0)=>[id,1,x,y,0,100,100,0,0,1,kind,0,no];
function fixture({mobs,settings,prefs:pf}={}){
 let now=100000,pos=[10,10];class Clock extends Date{static now(){return now;}}
 const st={character:{id:1,name:'Test',classId:'knight'},room:{status:'in'},roomMeta:{code:'a',mapId:'HUNT'},auto:{mode:'auto'}};
 const posts=[],prefs={follow:'',targetMonstersByMap:{},...pf};
 const list=mobs||[mon(20,40,40),mon(21,41,40),mon(22,40,41),mon(23,42,42),mon(24,80,10)];
 const g={state:()=>st,selfPos:()=>pos,world:{info:{selfId:6,area:{x:0,y:0,width:100,height:100}},entities:new Map(list.map(m=>[m[0],m])),control:[0,0]},monsterKinds:{boss:9},upkeepGet:()=>prefs,upkeepSend(){},
  targetEntity:id=>{posts.push({op:'target',id});g.world.control[1]=id;},net:{post:p=>{posts.push(p);if(p.op==='move')st.auto.mode='manual';if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}}};
 const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},__rajaGame:g,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout(){},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;
 Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 h.setSettings(settings||{supply:{},worldBoss:{enabled:true,crowd:true}});
 return {h,g,st,posts,prefs,set pos(v){pos=v;},get pos(){return pos;},tick(ms=1500){now+=ms;h.mobTick();h.autoWatch();}};
}
const moves=f=>f.posts.filter(p=>p.op==='move');
// 1. 身邊沒怪 → 走去 4 隻擠在一起的那團（不是單獨那隻），途中不開自動戰鬥，到了才開
{
 const f=fixture();f.tick();
 const m=moves(f);assert.equal(m.length,1);assert(Math.abs(m[0].x-40)<=2&&Math.abs(m[0].y-40)<=2,'goes to the densest cluster');
 assert.match(f.h.mobState(),/往怪多的地方移動/);
 f.pos=[25,25];f.tick();assert(!f.posts.some(p=>p.op==='setAuto'),'no auto while walking');
 f.pos=[38,38];f.tick();assert.equal(f.st.auto.mode,'auto','arrived: auto resumed');
 const n=moves(f).length;for(let i=0;i<5;i++)f.tick();assert.equal(moves(f).length,n,'stays to fight');
}
// 2. 設定關著不走
{ const f=fixture({settings:{supply:{},worldBoss:{enabled:true,crowd:false}}});f.tick();assert.equal(moves(f).length,0); }
// 3. 身邊已經有怪 → 不走
{ const f=fixture({mobs:[mon(20,12,10),mon(21,13,11),mon(22,11,12),mon(30,60,60),mon(31,61,60),mon(32,60,61),mon(33,62,62)]});f.tick();assert.equal(moves(f).length,0); }
// 4. 正在打身邊的怪 → 不走
{ const f=fixture({mobs:[mon(20,12,10),mon(30,60,60),mon(31,61,60),mon(32,60,61)]});f.g.world.control[1]=20;f.tick();assert.equal(moves(f).length,0); }
// 5. 有設跟隨隊友 → 不走；自動戰鬥關著 → 不走；停止練功 → 不走
{ const f=fixture({prefs:{follow:'Mate'}});f.tick();assert.equal(moves(f).length,0); }
{ const f=fixture();f.st.auto.mode='locked';f.tick();assert.equal(moves(f).length,0); }
{ const f=fixture();f.h.pause(true);f.tick();assert.equal(moves(f).length,0); }
// 6. 遊戲指定怪物：只算指定的那種
{ const f=fixture({prefs:{targetMonstersByMap:{HUNT:[77]}},mobs:[mon(20,40,40),mon(21,41,40),mon(22,40,41),mon(40,80,80,77),mon(41,81,80,77),mon(42,80,81,77)]});f.tick();const m=moves(f);assert.equal(m.length,1);assert(Math.abs(m[0].x-80)<=2,'only allowed monsters count'); }
// 7. 先找 BOSS 優先：地圖上有首領時走向首領，不走向怪群
{ const f=fixture({settings:{supply:{huntBossFirst:true,huntBossMap:'HUNT'},worldBoss:{enabled:true,crowd:true}},mobs:[mon(20,40,40),mon(21,41,40),mon(22,40,41),mon(9,90,10,50,9)]});f.tick();const m=moves(f);assert.equal(m.length,1);assert(m[0].x>=85,'boss search comes before crowd'); }
// 8. 世界王優先：世界王房間內不送移動
{ const f=fixture();f.h.setWb(()=>true);try{f.tick();}catch{}assert.equal(moves(f).length,0); }
// 9. 走不動 8 秒放棄、接回自動，30 秒內不再走
{ const f=fixture();f.tick();for(let i=0;i<7;i++)f.tick();assert.equal(f.st.auto.mode,'auto');const n=moves(f).length;for(let i=0;i<15;i++)f.tick();assert.equal(moves(f).length,n); }
console.log(`PASS ${base}/${version}: crowd walk to densest cluster, no auto mid-walk, off/near/fighting/follow/locked/paused guards, native filter, boss-first and world-boss priority, stuck give-up`);

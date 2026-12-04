const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const base = process.env.RAJA_TEST_ANDROID ? 'android/content' : 'content';
const version = JSON.parse(fs.readFileSync(`${base}/manifest.json`)).version;
const code = fs.readFileSync(`${base}/${version}/game-hook.js`, 'utf8').replace(
  '// ---------- 掛 WebSocket ----------',
  'globalThis.testHook={S,syncAutoFollow,wbFight,hold:v=>followHold=v,back:v=>wbBack=v};\n// ---------- 掛 WebSocket ----------');
function fixture({native=true, follow='Leader', memory=new Map(), id=1}={}) {
  let now=Date.now();class Clock extends Date{static now(){return now;}}
  const st = {character:{id,name:'Priest',ab:[],classId:'priest'},room:{status:'in'},roomMeta:{mapId:'HUNT',code:'hunt'},auto:{mode:'auto'},party:{id:1,leader:'Leader',members:[['Leader'],['Priest']]}};
  let on=native, prefs={follow,followRange:6,followStay:true,rules:[1,2,3],allySupport:true,hold:false}, wb={phase:2,bossId:1};
  const posts=[], nativeCalls=[], changes=[], listeners=[];
  const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
  const api={state:()=>st,wbStore:{getState:()=>({state:wb})},wbBoss:()=>({arena:{mapId:'BOSS'}}),
    autoFollowStore:{getState:()=>({on}),setState:v=>{on=v.on;}},autoFollowSet:v=>{nativeCalls.push(v);on=v;},
    upkeepGet:()=>prefs,upkeepSet:v=>{prefs=v;changes.push(v);},
    net:{post:p=>{posts.push(p);if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}},joinRoom:async()=>{},
  };
  const window={RajaPotionSupply:{},__rajaGame:api,localStorage:storage,addEventListener:(t,f)=>{if(t==='message')listeners.push(f);},postMessage(){},WebSocket:class{}};
  const ctx={window,localStorage:storage,location:{origin:'https://fixture.invalid'},Date:Clock,TextDecoder,console,setInterval(){},setTimeout(){return 1;},clearTimeout(){}};
  vm.runInNewContext(code,ctx);
  const h=ctx.testHook;
  Object.assign(h.S,{status:'ingame',town:false,mapId:'HUNT',character:st.character});
  const settings=v=>listeners.forEach(fn=>fn({source:window,data:{__rajaPetCmd:{type:'settings',settings:{supply:{enabled:false},fuse:[],revive:{enabled:false},worldBoss:{enabled:false},...v}}}}));
  settings({});
  return {h,st,api,settings,memory,posts,nativeCalls,changes,advance:ms=>now+=ms,get on(){return on;},get prefs(){return prefs;},set prefs(v){prefs=v;},get wb(){return wb;},set wb(v){wb=v;},enter(){st.roomMeta={mapId:'BOSS',code:'boss',worldBoss:1};h.S.mapId='BOSS';},leave(){st.roomMeta={mapId:'HUNT',code:'hunt'};h.S.mapId='HUNT';},sync:()=>h.syncAutoFollow()};
}
const a=fixture();a.enter();a.h.hold(true);a.sync();
assert.equal(a.on,false);assert.equal(a.prefs.follow,'');assert.equal(a.st.auto.mode,'auto');assert.equal(a.posts.length,0);
assert.deepEqual(Array.from(a.prefs.rules),[1,2,3]);assert.equal(a.prefs.allySupport,true);
const changes=a.changes.length;a.sync();assert.equal(a.changes.length,changes,'no repeated settings writes');
// 王倒了但仍在場內、轉場中、提早離場但戰鬥未結束，均不恢復。
a.wb={phase:3};a.sync();assert.equal(a.on,false);a.st.room.status='joining';a.sync();assert.equal(a.on,false);
a.st.room.status='in';a.leave();a.wb={phase:2};a.sync();assert.equal(a.prefs.follow,'');
a.wb={phase:3};a.h.back({hunt:true});a.sync();assert.equal(a.on,false);
a.h.back(null);a.prefs={...a.prefs,followRange:8,rules:[4,5,6]};a.sync();
assert.equal(a.on,true);assert.equal(a.prefs.follow,'Leader');assert.equal(a.prefs.followRange,8);assert.deepEqual(Array.from(a.prefs.rules),[4,5,6]);
assert(!a.nativeCalls.includes(true),'restoring must not immediately teleport to leader');assert.equal(a.memory.size,1); // idle:autoFollowLeader only
// 原本關閉的兩種跟隨不能被強制開啟。
const b=fixture({native:false,follow:''});b.enter();b.sync();b.leave();b.wb={phase:3};b.sync();assert.equal(b.on,false);assert.equal(b.prefs.follow,'');
// 沒有桌寵組隊設定、沒啟用自動世界王，手動入場也暫停；重載後仍恢復。
const c=fixture();c.enter();c.sync();const d=fixture({native:false,follow:'',memory:c.memory});d.enter();d.sync();d.leave();d.wb={phase:3};d.sync();assert.equal(d.on,true);assert.equal(d.prefs.follow,'Leader');
// 不把備份套到另一個角色。
const e=fixture();e.enter();e.sync();e.st.character={id:2,name:'Other'};e.leave();e.wb={phase:3};e.sync();assert.equal(e.on,false);assert.equal(e.prefs.follow,'');
e.st.character={id:1,name:'Priest'};e.sync();assert.equal(e.on,true);assert.equal(e.prefs.follow,'Leader');
// 私人房隊員、followHold=true 也不能在世界王裡被原同步器重開。
const f=fixture();f.settings({team:{role:'member',leader:'Leader',mapId:'HUNT',room:{kind:'private',rev:1}}});f.enter();f.h.hold(true);f.sync();f.sync();assert.equal(f.on,false);
// 原生功能缺少時，仍可獨立暫停並恢復同房間跟隨。
const g=fixture();delete g.api.autoFollowStore;delete g.api.autoFollowSet;g.enter();g.sync();assert.equal(g.prefs.follow,'');g.leave();g.wb={phase:3};g.sync();assert.equal(g.prefs.follow,'Leader');
// 自動前往前先關跟隨；戰鬥維持攻擊及補血所需的 auto 模式。
const z=fixture();z.settings({worldBoss:{enabled:true}});z.sync();assert.equal(z.on,false);assert.equal(z.prefs.follow,'');
z.enter();z.st.auto.mode='locked';z.h.wbFight();z.advance(3000);z.h.wbFight();assert.equal(z.st.auto.mode,'auto');assert.equal(z.prefs.allySupport,true);assert.deepEqual(Array.from(z.prefs.rules),[1,2,3]);
console.log(`PASS ${base}/${version}: world-boss follow suspension/restoration, transitions, reload, character isolation, team override, missing optional API, unchanged auto/rules/healing`);

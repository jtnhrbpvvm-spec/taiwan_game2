const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content';
const version=JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,autoWatch,wbFight,busy:v=>busy=v,walking:v=>walking=v};\n// ---------- 掛 WebSocket ----------');
function fixture(worldBoss=false){
 let now=100000;class Clock extends Date{static now(){return now;}}
 const st={character:{id:1,name:'Test',ab:[],classId:'priest'},room:{status:'in'},roomMeta:{code:'room',mapId:'HUNT',...(worldBoss?{worldBoss:1}:{})},auto:{mode:'auto'},party:null};
 const boss=[7,1,10,10,0,100,100,0,0,1,9,0,50];
 const posts=[],listeners=[],prefs={follow:'',rules:[1,2,3],allySupport:true};let wb={phase:2};
 const api={state:()=>st,world:{control:[0,7],entities:new Map([[7,boss]])},monsterKinds:{boss:9},selfPos:()=>[10,11],wbStore:{getState:()=>({state:wb})},upkeepGet:()=>prefs,
   net:{post:p=>{posts.push(p);if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}}};
 const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},__rajaGame:api,localStorage,addEventListener:(t,f)=>{if(t==='message')listeners.push(f);},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout(){return 1;},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 const settings=v=>listeners.forEach(fn=>fn({source:window,data:{__rajaPetCmd:{type:'settings',settings:{supply:{enabled:false},fuse:[],revive:{enabled:false},worldBoss:{enabled:false},...v}}}}));settings({});
 return {h,st,api,boss,posts,prefs,settings,tick:ms=>{now+=ms;h.autoWatch();},get wb(){return wb;},set wb(v){wb=v;}};
}
// 手動進世界王（沒有啟用桌寵自動前往），locked 與 manual 都能恢復。
for(const mode of ['locked','manual']){
 const f=fixture(true);f.tick(0);f.st.auto.mode=mode;f.tick(0);f.tick(2999);assert.equal(f.posts.length,0);f.tick(1);assert.equal(f.st.auto.mode,'auto');
 assert.deepEqual(JSON.parse(JSON.stringify(f.posts)),[{op:'setAuto',locked:false}]);assert.deepEqual(f.prefs.rules,[1,2,3]);assert.equal(f.prefs.allySupport,true);
 // 伺服器沒有立刻套用：兩條排程不得重複連發，3秒後再試。
 f.st.auto.mode=mode;f.settings({worldBoss:{enabled:true}});f.h.wbFight();assert.equal(f.posts.length,1);f.tick(2999);assert.equal(f.posts.length,1);f.tick(1);assert.equal(f.posts.length,2);
}
// 一般首領：鎖定目標消失仍記得活著的王；不必有桌寵組隊設定。
const a=fixture();a.tick(0);a.st.auto.mode='locked';a.api.world.control[1]=0;a.tick(0);a.tick(2999);assert.equal(a.posts.length,0);a.tick(1);assert.equal(a.st.auto.mode,'auto');
// 王死了不追著舊目標重開；普通小怪也不強制接回。
for(const mutate of [f=>f.boss[5]=0,f=>f.boss[10]=0]){const f=fixture();f.tick(0);mutate(f);f.st.auto.mode='locked';f.tick(0);f.tick(6000);assert.equal(f.posts.length,0);}
// 首領優先設定能在鎖定已經清空時恢復。
const p=fixture();p.api.world.control[1]=0;p.settings({supply:{huntBossFirst:true,huntBossMap:'HUNT'}});p.st.auto.mode='locked';p.tick(0);p.tick(2999);assert.equal(p.posts.length,0);p.tick(1);assert.equal(p.st.auto.mode,'auto');
// 不介入停止練功、死亡、主城、離線、換房、轉角色及自動作業。
for(const mutate of [f=>f.settings({paused:true}),f=>f.h.S.dead=true,f=>f.h.S.town=true,f=>f.h.S.status='closed',f=>f.st.room.status='joining',f=>f.h.busy(true),f=>f.h.walking(true),f=>f.st.roomMeta.duel=true]){
 const f=fixture(true);f.tick(0);f.st.auto.mode='locked';f.tick(0);mutate(f);f.tick(10000);assert.equal(f.posts.length,0);
}
for(const mutate of [f=>f.st.roomMeta={mapId:'OTHER',code:'other'},f=>f.st.character={id:2,name:'Other'}]){const f=fixture();f.tick(0);f.st.auto.mode='locked';f.tick(0);mutate(f);f.api.world.entities.clear();f.tick(10000);assert.equal(f.posts.length,0);}
const ended=fixture(true);ended.st.auto.mode='locked';ended.tick(0);ended.wb={phase:3};ended.tick(10000);assert.equal(ended.posts.length,0);
const healthy=fixture(true);healthy.tick(0);healthy.tick(60000);assert.equal(healthy.posts.length,0);
console.log(`PASS ${base}/${version}: boss auto recovery, manual world-boss entry, target loss, bounded retry, preserved skills/healing, death/pause/room/character guards`);

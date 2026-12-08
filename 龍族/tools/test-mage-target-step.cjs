const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,mageTargetStepTick,setSettings:v=>{AUTO=v;PAUSED=!!v?.paused;},busy:v=>busy=v,walking:v=>walking=v};\n// ---------- 掛 WebSocket ----------');
function fixture(withTarget){
 let now=100000,pos=[10,10];class Clock extends Date{static now(){return now;}}
 const hits=[];
 const st={character:{id:1,name:'Mage',classId:'mage'},room:{status:'in'},roomMeta:{code:'room',mapId:'HUNT',members:[]},auto:{mode:'auto'}};
 const prefs={follow:'',rules:[1,2,3],allySupport:true},posts=[],timers=[];
 const world={control:[0,0],entities:new Map()};
 const api={state:()=>st,selfPos:()=>pos,world,upkeepGet:()=>prefs,net:{post:p=>{posts.push({...p});if(p.op==='move')st.auto.mode='manual';if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}}};
 if(withTarget)api.targetEntity=id=>{hits.push(id);st.auto.mode='manual';};
 const localStorage={getItem:()=>null,setItem(){},removeItem(){}};
 const window={RajaPotionSupply:{},__rajaGame:api,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout:(fn,ms)=>{timers.push({fn,at:now+ms});return 1;},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;h.setSettings({supply:{},revive:{}});Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 return {h,st,prefs,world,posts,hits,get pos(){return pos;},set pos(v){pos=v;},tick(ms=0){now+=ms;return h.mageTargetStepTick();},flush(ms=1000){now+=ms;for(const t of [...timers])if(t.at<=now){timers.splice(timers.indexOf(t),1);t.fn();}}};
}
const f=fixture();f.tick();f.tick(5999);assert.equal(f.posts.length,0);assert(f.tick(1));
assert.equal(f.posts[0].op,'move');assert.equal(Math.max(Math.abs(f.posts[0].x-10),Math.abs(f.posts[0].y-10)),3);
assert(!f.posts.some(p=>p.locked===true));f.flush();assert.equal(f.st.auto.mode,'auto');assert.deepEqual(f.prefs.rules,[1,2,3]);assert.equal(f.prefs.allySupport,true);
f.tick(6999);assert.equal(f.posts.filter(p=>p.op==='move').length,1);f.tick(1);assert.equal(f.posts.filter(p=>p.op==='move').length,2,'blocked step can retry after8s');
// 連續無目標時嘗試不同方向，目的地不離開起始點6格。
for(let i=0;i<12;i++){f.flush();const last=f.posts.filter(p=>p.op==='move').at(-1);f.pos=[last.x,last.y];f.tick();f.tick(8000);}
assert(f.posts.filter(p=>p.op==='move').every(p=>Math.max(Math.abs(p.x-10),Math.abs(p.y-10))<=6));
// 有活目標、移動中、停止、死亡、主城、世界王及非mage不介入。
for(const change of [x=>{x.world.entities.set(7,[7,1,12,10,0,100]);x.world.control[1]=7;},x=>x.h.setSettings({paused:true}),x=>x.h.setSettings(null),x=>x.h.S.dead=true,x=>x.h.S.town=true,x=>x.st.roomMeta.worldBoss=1,x=>x.st.roomMeta.duel=true,x=>x.h.busy(true),x=>x.h.walking(true),x=>x.st.character.classId='priest',x=>x.st.auto.mode='locked']){
 const x=fixture();x.tick();change(x);x.tick(10000);assert.equal(x.posts.length,0);
}
// 角色自行持續走動時不插入移動。
const moving=fixture();moving.tick();moving.pos=[11,10];moving.tick(6000);assert.equal(moving.posts.length,0);
// 跟隨開啟但隊友位置未知時不走散。
const follow=fixture();follow.prefs.follow='Leader';follow.tick();follow.tick(6000);assert.equal(follow.posts.length,0);
const boundedFollow=fixture();boundedFollow.prefs.follow='Leader';boundedFollow.prefs.followRange=4;boundedFollow.st.roomMeta.members=[[2,'Leader']];boundedFollow.world.entities.set(2,[2,0,10,10,0,100]);boundedFollow.tick();boundedFollow.tick(6000);assert(boundedFollow.posts.filter(p=>p.op==='move').every(p=>Math.max(Math.abs(p.x-10),Math.abs(p.y-10))<=4));
// 移動後切角色／換房／死亡／停止／手動關閉，不把自動戰鬥套到新狀態。
for(const change of [x=>x.st.character={id:2,name:'Other',classId:'mage'},x=>x.st.roomMeta.code='other',x=>x.h.S.dead=true,x=>x.h.setSettings({paused:true}),x=>x.st.auto.mode='locked']){
 const x=fixture();x.tick();x.tick(6000);change(x);x.flush();assert.equal(x.posts.filter(p=>p.op==='setAuto').length,0);
}
// 移動途中先找到怪，也要把剛才移動的manual接回auto，不能因清掉閒置紀錄而漏恢復。
const found=fixture();found.tick();found.tick(6000);found.world.entities.set(7,[7,1,12,10,0,100]);found.world.control[1]=7;found.tick();found.flush();assert.equal(found.st.auto.mode,'auto');
// 有原生怪物篩選時，只朝符合設定的怪試走，其他技能設定不改。
const filtered=fixture();filtered.prefs.targetMonstersByMap={HUNT:[50]};filtered.world.entities.set(7,[7,1,11,10,0,100,100,0,0,1,0,0,99]);filtered.world.entities.set(8,[8,1,10,16,0,100,100,0,0,1,0,0,50]);filtered.tick();filtered.tick(6000);assert.equal(filtered.posts[0].x,10);assert.equal(filtered.posts[0].y,13);
// 使用者 2026-12-08：5 秒找不到目標就鎖最近的怪，接回自動戰鬥；3 秒沒打上換下一隻；太遠不鎖。
const hit=fixture(true);hit.world.entities.set(7,[7,1,14,10,0,100,100,0,0,1,0,0,50]);hit.world.entities.set(8,[8,1,12,11,0,100,100,0,0,1,0,0,50]);
hit.tick();hit.tick(4999);assert.equal(hit.posts.length,0,'no action before 5s');
assert(hit.tick(1));assert.deepEqual(hit.hits,[8],'nearest first');assert.equal(hit.st.auto.mode,'auto');assert(hit.posts.some(p=>p.op==='setAuto'&&p.locked===false));assert(!hit.posts.some(p=>p.op==='move'));
hit.tick(1500);assert.deepEqual(hit.hits,[8],'wait 3s before retry');hit.tick(1500);assert.deepEqual(hit.hits,[8,7],'next mob after 3s');
hit.world.control[1]=7;hit.tick(100);hit.world.control[1]=0;hit.tick(4999);assert.equal(hit.hits.length,2,'lost timer resets after target');
const far=fixture(true);far.world.entities.set(9,[9,1,40,10,0,100,100,0,0,1,0,0,50]);far.tick();far.tick(5000);assert.deepEqual(far.hits,[],'far mob not targeted');
const fol=fixture(true);fol.prefs.follow='Leader';fol.world.entities.set(9,[9,1,13,10,0,100,100,0,0,1,0,0,50]);fol.world.entities.set(10,[10,1,20,10,0,100,100,0,0,1,0,0,50]);fol.tick();fol.tick(5000);assert.deepEqual(fol.hits,[9],'follow w/o leader pos: only within 6');
console.log(`PASS ${base}/${version}: mage no target 5s → target nearest + auto, retry 3s, range/follow guards; mage idle6s steps2-3 tiles, auto resumes, 8s rate and6-tile boundary, target/pause/death/follow/room guards`);

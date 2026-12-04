const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,mobTick,autoWatch,mobState,setSettings:v=>AUTO=v,setWatching:v=>watching=v,pause:v=>PAUSED=v};\n// ---------- 掛 WebSocket ----------');
// 遊戲的自動戰鬥會把角色拉回身邊的怪：fixture 在 auto 模式下每次 tick 把角色往小怪拉 2 格（2026-12-05 玩家回報「不管王在哪都不去找」的真因）。
function fixture(opts={}){
 let now=100000,pos=[10,10];class Clock extends Date{static now(){return now;}}
 const boss=[7,1,75,10,0,100,100,0,0,1,9,0,50],mob=[9,1,11,10,0,100,100,0,0,1,0,0,20];
 const st={character:{id:1,name:'Test',classId:'mage'},room:{status:'in'},roomMeta:{code:'a',mapId:'HUNT'},auto:{mode:'auto'}};
 const posts=[],timers=[],prefs={hold:true,follow:'',rules:[1,2],targetMonstersByMap:{HUNT:[20]}};
 let walkTo=null;
 const g={state:()=>st,selfPos:()=>pos,world:{info:{selfId:6,area:{x:0,y:0,width:100,height:100}},entities:new Map([[7,boss],[9,mob]]),control:[0,9]},monsterKinds:{boss:9},upkeepGet:()=>prefs,upkeepSend:p=>posts.push({op:'upkeep',prefs:p}),
 targetEntity:id=>{posts.push({op:'target',id});g.world.control[1]=id;st.auto.mode='manual';},net:{post:p=>{posts.push(p);if(p.op==='move'){st.auto.mode='manual';walkTo=[p.x,p.y];}if(p.op==='setAuto'){st.auto.mode=p.locked?'locked':'auto';walkTo=null;}}}};
 const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},__rajaGame:g,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout:fn=>timers.push(fn),clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;
 Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 h.setSettings({supply:{huntBossFirst:true,huntBossMap:'HUNT',huntMob:20,huntMobMap:'OLD'},worldBoss:{enabled:false}});
 const step=(ms)=>{now+=ms;
  if(st.auto.mode==='manual'&&walkTo&&!opts.stuck){pos=[pos[0]+Math.sign(walkTo[0]-pos[0])*Math.min(6,Math.abs(walkTo[0]-pos[0])),pos[1]+Math.sign(walkTo[1]-pos[1])*Math.min(6,Math.abs(walkTo[1]-pos[1]))];}
  else if(st.auto.mode==='auto'){const t=g.world.entities.get(g.world.control[1])||mob;if(Math.abs(t[2]-pos[0])>1)pos=[pos[0]+Math.sign(t[2]-pos[0])*Math.min(2,Math.abs(t[2]-pos[0])-1),pos[1]];}
 };
 return {h,g,st,boss,mob,posts,prefs,timers,get pos(){return pos;},set pos(v){pos=v;},tick(ms=1500){step(ms);h.mobTick();h.autoWatch();}};
}
// 1. 遠方首領：一路走過去，途中不被自動戰鬥拉回；到附近才鎖定、開自動戰鬥
{
 const f=fixture();f.h.setWatching(true);f.tick();
 assert.equal(f.posts.find(p=>p.op==='move')?.op,'move','open window + native targets + old mob map must still search for a boss');
 assert(!f.posts.some(p=>p.op==='target'),'cannot lock a boss 65 tiles away');
 assert(!f.posts.some(p=>p.op==='setAuto'),'must not resume auto while walking to the boss');
 assert.match(f.h.mobState(),/走向遠方的首領/);
 for(let i=0;i<40&&!f.posts.some(p=>p.op==='target');i++)f.tick();
 assert(f.posts.some(p=>p.op==='target'&&p.id===7),'walks all the way and locks the boss once nearby');
 assert(Math.abs(f.pos[0]-75)<=12,'character actually reached the boss');
 assert.equal(f.st.auto.mode,'auto');assert.deepEqual(f.prefs.targetMonstersByMap,{HUNT:[20]});
 const count=f.posts.filter(p=>p.op==='move').length;
 for(let i=0;i<35;i++)f.tick();
 assert.equal(f.posts.filter(p=>p.op==='move').length,count,'found boss pauses search for a minute');
 assert.equal(f.posts.filter(p=>p.op==='target').length,1,'fighting same boss must not retarget');
}
// 2. 走不動：10 秒後放棄這隻王、接回自動戰鬥，1 分鐘內不再走
{
 const f=fixture({stuck:true});f.tick();
 for(let i=0;i<9;i++)f.tick();
 assert.equal(f.st.auto.mode,'auto','gives up and resumes auto when stuck');
 const moves=f.posts.filter(p=>p.op==='move').length;
 for(let i=0;i<20;i++)f.tick(1500);
 assert.equal(f.posts.filter(p=>p.op==='move').length,moves,'no retry within 1 minute');
}
for(const mutate of [x=>x.h.pause(true),x=>x.h.S.dead=true,x=>x.st.auto.mode='locked',x=>x.h.setSettings({supply:{huntBossFirst:false}})]){
 const x=fixture();mutate(x);x.h.mobTick();assert(!x.posts.some(p=>p.op==='move'));
}
console.log(`PASS ${base}/${version}: far-boss walk without auto pull-back, near-only lock, stuck give-up, 60s hold and lifecycle guards`);

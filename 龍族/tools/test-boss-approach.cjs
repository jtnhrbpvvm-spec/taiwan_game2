const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,mobTick,autoWatch,setSettings:v=>AUTO=v,setWatching:v=>watching=v,pause:v=>PAUSED=v};\n// ---------- 掛 WebSocket ----------');
function fixture(){
 let now=100000,pos=[10,10];class Clock extends Date{static now(){return now;}}
 const boss=[7,1,75,10,0,100,100,0,0,1,9,0,50],mob=[9,1,11,10,0,100,100,0,0,1,0,0,20];
 const st={character:{id:1,name:'Test',classId:'mage'},room:{status:'in'},roomMeta:{code:'a',mapId:'HUNT'},auto:{mode:'auto'}};
 const posts=[],timers=[],prefs={hold:true,follow:'',rules:[1,2],targetMonstersByMap:{HUNT:[20]}};
 const g={state:()=>st,selfPos:()=>pos,world:{info:{selfId:6,area:{x:0,y:0,width:100,height:100}},entities:new Map([[7,boss],[9,mob]]),control:[0,9]},monsterKinds:{boss:9},upkeepGet:()=>prefs,upkeepSend:p=>posts.push({op:'upkeep',prefs:p}),
 targetEntity:id=>{posts.push({op:'target',id});g.world.control[1]=id;st.auto.mode='manual';},net:{post:p=>{posts.push(p);if(p.op==='move')st.auto.mode='manual';if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}}};
 const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},__rajaGame:g,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout:fn=>timers.push(fn),clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;
 Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 h.setSettings({supply:{huntBossFirst:true,huntBossMap:'HUNT',huntMob:20,huntMobMap:'OLD'},worldBoss:{enabled:false}});
 return {h,g,st,boss,posts,prefs,timers,set pos(v){pos=v;},tick(ms=1500){now+=ms;h.mobTick();},arrive(){const p=posts.filter(p=>p.op==='move').at(-1);pos=[p.x,p.y];now+=1100;while(timers.length)timers.shift()();}};
}
const f=fixture();f.h.setWatching(true);f.tick();assert.equal(f.posts[0].op,'move','open window + native targets + old mob map must still search for a boss');
assert(!f.posts.some(p=>p.op==='target'),'cannot lock a boss 65 tiles away');
f.h.autoWatch();assert.equal(f.st.auto.mode,'manual','recovery must not cancel pending approach');
f.arrive();assert.equal(f.st.auto.mode,'auto');assert.deepEqual(f.prefs.targetMonstersByMap,{HUNT:[20]});
for(let i=0;i<30&&!f.posts.some(p=>p.op==='target');i++){f.tick(3000);if(f.st.auto.mode==='manual')f.arrive();}
assert(f.posts.some(p=>p.op==='target'&&p.id===7),'approaches far boss and locks it only after reaching nearby');assert.equal(f.st.auto.mode,'auto');
const count=f.posts.filter(p=>p.op==='move').length;
for(let i=0;i<35;i++)f.tick();assert.equal(f.posts.filter(p=>p.op==='move').length,count,'found boss pauses search for a minute');
assert.equal(f.posts.filter(p=>p.op==='target').length,1,'fighting same boss must not retarget');
for(const mutate of [x=>x.h.pause(true),x=>x.h.S.dead=true,x=>x.st.auto.mode='locked',x=>x.h.setSettings({supply:{huntBossFirst:false}})]){
 const x=fixture();mutate(x);x.tick();assert(!x.posts.some(p=>p.op==='move'));
}
const changed=fixture();changed.tick();changed.st.character={id:2,name:'Other'};while(changed.timers.length)changed.timers.shift()();assert(!changed.posts.some(p=>p.op==='setAuto'));
console.log(`PASS ${base}/${version}: far-boss approach with native filters, open window, old mob-map independence, near-only lock, auto recovery, 60s hold and lifecycle guards`);

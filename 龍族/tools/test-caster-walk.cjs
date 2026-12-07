// 1.0.96：法師／祭司走回倒下的地方時不停下來打怪，一路 move、靠遊戲自動戰鬥邊走邊施法；其他職業照舊先打再走。
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,walkBackToSpot,setSpot:v=>pendingSpot=v,setSettings:v=>{AUTO=v;PAUSED=!!v?.paused;}};\n// ---------- 掛 WebSocket ----------');
async function run(classId,{mobs=true}={}){
 let now=100000,pos=[10,10],dest=null;class Clock extends Date{static now(){return now;}}
 const st={character:{id:1,name:'Me',classId},room:{status:'in'},roomMeta:{code:'room',mapId:'HUNT',members:[]},auto:{mode:'auto'}};
 const prefs={follow:''},posts=[],timers=[];
 const world={control:[0,0],entities:new Map()};
 if(mobs)for(let i=0;i<4;i++)world.entities.set(100+i,[100+i,1,11+i,10,0,100]); // 一路上都有怪
 const caster=classId==='mage'||classId==='priest';
 const api={state:()=>st,selfPos:()=>pos,world,upkeepGet:()=>prefs,net:{post:p=>{posts.push({...p});
  if(p.op==='move'){dest=[p.x,p.y];if(!caster)st.auto.mode='manual';} // 2026-12-08 實測：法師送 move 仍是 auto
  if(p.op==='setAuto'){st.auto.mode=p.locked?'locked':'auto';if(!caster)dest=null;}}}};
 const window={RajaPotionSupply:{},__rajaGame:api,localStorage:{getItem:()=>null,setItem(){},removeItem(){}},addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage:window.localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout:(fn,ms)=>{timers.push({fn,at:now+ms});return 1;},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;h.setSettings({supply:{},revive:{}});Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 h.setSpot({mapId:'HUNT',x:40,y:10,at:now});
 let done=false;h.walkBackToSpot('auto').then(()=>done=true);
 for(let i=0;i<400&&!done;i++){await new Promise(r=>setImmediate(r));now+=500;
  if(dest&&st.auto.mode==='auto'===caster||dest&&st.auto.mode==='manual'){const dx=Math.sign(dest[0]-pos[0]);if(dx)pos=[pos[0]+dx,pos[1]];}
  for(const t of [...timers])if(t.at<=now){timers.splice(timers.indexOf(t),1);t.fn();}}
 return {posts,pos,done,mode:st.auto.mode};
}
(async()=>{
 for(const cls of ['mage','priest']){const r=await run(cls);
  assert(r.done,cls+' finished');assert(Math.abs(r.pos[0]-40)<=4,cls+' reached spot with monsters around: '+r.pos);
  assert(r.posts.some(p=>p.op==='move'),cls+' moved');assert(!r.posts.some(p=>p.op==='setAuto'&&p.locked),cls+' never locks auto');assert.equal(r.mode,'auto');}
 // 非法師／祭司：身邊有怪先開自動戰鬥打、不送 move（原本行為）
 const k=await run('knight');assert.equal(k.posts.filter(p=>p.op==='move').length,0,'knight stops to fight when monsters near');
 // 沒怪時一般職業照常走
 const k2=await run('knight',{mobs:false});assert(k2.posts.some(p=>p.op==='move'),'knight walks when clear');
 console.log(`PASS ${base}/${version}: mage/priest walk back without stopping for monsters, auto stays on; other classes unchanged`);
})().catch(e=>{console.error(e);process.exit(1);});

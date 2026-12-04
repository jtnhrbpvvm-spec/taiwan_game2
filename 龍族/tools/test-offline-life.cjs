const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content',version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const src=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,offlineLifeStart};\n// ---------- 掛 WebSocket ----------');
function fixture({gather=false,missingItem=false,startAck=true,logoutAck=true}={}){
 const character={id:1,name:'Test',hp:100,life:[10000],mk:0,mkn:0,gat:0,gold:0},st={character,room:{status:'in',mapId:'HUNT'},roomMeta:{mapId:'HUNT'},auto:{mode:'auto'}};
 const posts=[],logs=[],bag=[[1,10],...Array(119).fill(null)],prefs={hold:false,rules:[1,2],follow:'Leader'},memory=new Map();
 const g={state:()=>st,store:{getState:()=>({inventory:{b:bag,e:[]}})},item:n=>({name:'Item '+n,itemKind:0}),towns:[{mapId:'TOWN',nation:1,name:'Town',npcs:[]}],upkeepGet:()=>prefs,
 autoFollowStore:{getState:()=>({on:false})},net:{request:async p=>{posts.push(p);if(p.op==='craft'&&startAck){character.mk=p.recipe;character.mkn=p.count;}if(p.op==='gather'&&startAck)character.gat=p.skill;return p.op==='characterLogout'?(logoutAck?{op:'characterList'}:{op:'error',error:'failed'}):{op:'ok'};}},logoutOp:'characterLogout'};
 if(missingItem)delete g.item;
 g.logoutCharacter=async()=>{await g.net.request({op:'characterLogout'}).catch(()=>{});st.character=null;};
 g.joinRoom=async(mapId)=>{posts.push({op:'joinRoom',mapId});st.room={status:'in',mapId};st.roomMeta={mapId};h.S.town=true;h.S.mapId=mapId;return null;};
 const codex={recipes:[[11,2,1,36,0,100,50,50,0,0,[[1,1]]]],craftSkills:[{skill:36,group:0,tool:0}],gatherSkills:[{skill:50,tool:0,name:'Gather'}],toolNames:{}};
 const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},RajaCodex:codex,__rajaGame:g,localStorage,addEventListener(){},postMessage:m=>{if(m.__rajaPetLog)logs.push(m.__rajaPetLog.text);},WebSocket:class{}};
 const timers=new Set();
 const ctx={window,localStorage,sessionStorage:localStorage,Date,TextDecoder,document:{querySelector:()=>null},location:{origin:'https://fixture.invalid'},setTimeout:(fn,ms)=>{const t=setTimeout(fn,ms);timers.add(t);return t;},clearTimeout, setInterval(){},console};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(`${base}/${version}/life-plan.js`,'utf8'),ctx);window.RajaLifePlan=ctx.RajaLifePlan;vm.runInContext(src,ctx);const h=ctx.testHook;
 Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',nation:1,character});
 return {h,g,st,posts,logs,prefs,cfg:{skill:gather?50:36,mode:'best',recipe:0,count:0,chain:true,buy:false,useUp:false},cleanup(){for(const t of timers)clearTimeout(t);}};
}
(async()=>{
 // 三個角色同時回城、製作／採集、收到伺服器開始狀態，最後才正常下線。
 const batch=[fixture(),fixture({gather:true}),fixture()];
 try{
  const results=await Promise.all(batch.map(f=>f.h.offlineLifeStart(f.cfg)));
  assert(results.every(r=>r.ok===true),JSON.stringify({results,logs:batch.map(f=>f.logs)}));
  for(const f of batch){assert.equal(f.posts[0].op,'joinRoom');const ops=f.posts.map(p=>p.op);assert(ops.indexOf('characterLogout')>Math.max(ops.indexOf('craft'),ops.indexOf('gather')));assert.equal(f.st.character,null);assert.deepEqual(f.prefs.rules,[1,2]);assert(f.logs.some(x=>x.includes('下線已確認')));}
 }finally{batch.forEach(f=>f.cleanup());}
 // 新版介面斷裂時，必須在回城與停舊工作之前報錯。
 const missing=fixture({missingItem:true});try{const r=await missing.h.offlineLifeStart(missing.cfg);assert(r.error.includes('item'));assert.equal(missing.posts.length,0);}finally{missing.cleanup();}
 // RPC成功不足以代表生產已開始，沒有mk/gat確認不得下線。
 const unstarted=fixture({startAck:false});try{const r=await unstarted.h.offlineLifeStart(unstarted.cfg);assert(r.error.includes('尚未確認開始製作'));assert(!unstarted.posts.some(p=>p.op==='characterLogout'));}finally{unstarted.cleanup();}
 // 原生下線吞錯且清除角色時，仍不能誤報成功或關桌寵。
 const failed=fixture({logoutAck:false});try{const r=await failed.h.offlineLifeStart(failed.cfg);assert(r.error.includes('尚未確認下線成功'));assert.equal(r.hold,true);assert(!r.ok);}finally{failed.cleanup();}
 console.log(`PASS ${base}/${version}: batch craft/gather start before logout, preflight before travel, missing work confirmation and rejected logout preserve pet`);
})().catch(e=>{console.error(e);process.exitCode=1;});

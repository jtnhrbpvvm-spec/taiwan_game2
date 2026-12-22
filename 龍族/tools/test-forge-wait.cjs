const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.RAJA_TEST_ROOT||path.resolve(__dirname,'../content');
const version=JSON.parse(fs.readFileSync(path.join(base,'manifest.json'),'utf8')).version;
function make(source, options={}) {
 const start=source.indexOf('  function forgeMake(x) {'),end=source.indexOf('  // FORGE-END',start);
 assert(start>=0&&end>start);
 const build=vm.runInNewContext(source.slice(start,end)+';forgeMake');
 const equip=[[6323,100,100,0,0,33,0,0,0,0]],bag=[];
 const state={character:{id:'warrior',gold:1e8}};
 let locked=!!options.busy,alive=true,online=true,polls=0,releases=0,requests=[];
 const g={state:()=>state,item:()=>({name:'test sword'}),forgeEnhancePlan:()=>({ok:true,plan:{rate:100}}),net:{request:async body=>{requests.push(body);equip[0]=[...equip[0]];equip[0][5]+=2;return {success:true,grade:1,rate:100}}}};
 let forge;
 const x={G:()=>g,rawBag:()=>bag,invNow:()=>({equip,bag}),log:()=>{},timed:p=>p,sleep:async()=>{},randMs:()=>0,errText:e=>e.message||String(e),isDead:()=>!alive,isInGame:()=>online,
 setBusy:on=>{if(on){if(locked)return false;locked=true;return true;}releases++;locked=false;return true;},
 waitFor:async (pred,ms)=>{for(let n=0;n<12;n++){if(pred())return true;polls++;await Promise.resolve();options.poll?.({n,polls,unlock:()=>locked=false,die:()=>alive=false,offline:()=>online=false,switchRole:()=>state.character.id='mage',changeItem:()=>equip[0][0]=6000,changeAffix:()=>equip[0][6]=123,wear:()=>equip[0][1]--,stop:()=>forge.stop()});}return false;}};
 forge=build(x);
 return {forge,equip,state,run:()=>forge.run({action:'enhance',bag:false,slot:0,target:1,max:1}),requests,releases:()=>releases,locked:()=>locked,polls:()=>polls};
}
(async()=>{
 for(const file of ['game-hook.js','android-game-hook.js']){
  const source=fs.readFileSync(process.env.RAJA_FORGE_STAGE?path.join(process.env.RAJA_FORGE_STAGE,file):(file==='android-game-hook.js'?path.join(base,'../android/content',version,'game-hook.js'):path.join(base,version,'game-hook.js')),'utf8');
  let f=make(source);let r=await f.run();assert(!r.error);assert.equal(f.requests.length,1);assert.equal(f.releases(),1);assert(!f.locked());
  f=make(source,{busy:true,poll:({n,unlock})=>{if(n===2)unlock();}});const task=f.run();assert(f.forge.status().job.waiting);assert.match((await f.run()).error,/已經/);r=await task;assert(!r.error);assert.equal(f.requests.length,1);assert.equal(f.releases(),1);assert(!f.forge.status().job);assert.equal(f.forge.status().last.tries,1);
  for(const why of ['stop','die','offline','switchRole','changeItem','changeAffix']){
   f=make(source,{busy:true,poll:p=>{if(p.n===0)p[why]();}});r=await f.run();assert.equal(f.requests.length,0,why+' must not spend materials');assert.equal(f.releases(),0,why+' must not release background lock');assert(f.locked());assert(!f.forge.status().job);assert(why==='stop'?r.done:r.error,why);assert.equal(f.forge.status().last.tries,0);
  }
  f=make(source,{busy:true});r=await f.run();assert.match(r.error,/2 分鐘/);assert.equal(f.requests.length,0);assert.equal(f.releases(),0);assert(f.locked());
  f=make(source,{busy:true,poll:({n,wear,unlock})=>{wear();if(n===1)unlock();}});r=await f.run();assert(!r.error,'combat durability changes must not cancel');assert.equal(f.requests.length,1);
  assert(source.includes('if (forge.status().job?.waiting && !S.dead) return;'),'pending manual job blocks next background cycle');
  console.log('PASS '+file+': immediate, queued, duplicate, stop, death, disconnect, role/item/affix change, timeout, durability, lock ownership');
 }
 const ui=fs.readFileSync(process.env.RAJA_FORGE_STAGE?path.join(process.env.RAJA_FORGE_STAGE,'forge.js'):path.join(base,version,'ui/forge.js'),'utf8');
 const nodes=new Map();const $=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id)};
 let pending,runCalls=0;
 const ctx={$,info:{ok:true,name:'warrior',job:{waiting:true,label:'強化',name:'sword',tries:0},log:[]},submitting:false,pick:{bag:false,slot:0},fillFuse(){},renderGear(){},renderPanel(){},renderChaos(){},gearAt:()=>({}),confirm:()=>true,setTimeout:()=>0,refresh(){},api:{run(){runCalls++;return new Promise((resolve,reject)=>pending={resolve,reject})}}};
 vm.createContext(ctx);
 vm.runInContext(ui.slice(ui.indexOf('function render() {'),ui.indexOf('// ── 混沌熔爐（手動）'))+ui.slice(ui.indexOf('async function go(job, ask) {'),ui.indexOf('\n$("en-go")')),ctx);
 ctx.render();assert.match($('msg').textContent,/等待目前/);assert.equal($('stop').disabled,false);assert(!/第 1 次/.test($('msg').textContent));
 ctx.info.job=null;let task=ctx.go({action:'enhance'});await ctx.go({action:'enhance'});assert.equal(runCalls,1);pending.resolve({done:'test complete'});await task;assert(!ctx.submitting);assert.equal($('msg').textContent,'test complete');
 task=ctx.go({action:'enhance'});pending.reject(new Error('IPC disconnected'));await task;assert(!ctx.submitting);assert.match($('msg').textContent,/無法取得操作結果/);
 console.log('PASS forge UI: waiting message, stop enabled, duplicate submission blocked, IPC rejection recovered');
})().catch(e=>{console.error(e);process.exitCode=1;});

const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const base=process.env.RAJA_TEST_CONTENT||path.join(__dirname,'../content',JSON.parse(fs.readFileSync(path.join(__dirname,'../content/manifest.json'))).version),source=fs.readFileSync(path.join(base,'game-hook.js'),'utf8');
const forge=vm.runInNewContext('('+source.slice(source.indexOf('function forgeMake(x)'),source.indexOf('  // FORGE-END')).trim()+')',{});
const weekly=vm.runInNewContext('('+source.slice(source.indexOf('function weeklyBuyMake(x)'),source.indexOf('  let weeklyTrip')).trim()+')',{});
function fixture(){
 let item=[6000,100,100,0,0,1|(1<<5)|(1<<9),1|(50<<8),2|(90<<8),0,0],gold=1e8,stones=999,agates=999,who=1,dead=false,ingame=true,owned=false,calls=[],logs=[],hook=()=>{};
 const defs=[{id:1,name:'力量',parts:{1:1}},{id:2,name:'敏捷',parts:{1:2}},{id:3,name:'爆擊',parts:{1:3}},{id:4,name:'攻速',parts:{1:4}}];
 const g={state:()=>({character:{id:who,gold}}),item:()=>({name:'測試劍'}),forgeAffixDefs:defs,forgeGearPart:()=>1,forgeAffixPool:()=>defs,
 forgeUpgradePlan:()=>({ok:agates>0,error:'NO_MATERIAL',plan:{nextGrade:((item[5]>>5)&15)+1,cost:1,rate:50,have:agates,guardOk:true,guards:1}}),
 net:{request:async b=>{calls.push(b);hook(b);if(b.op==='reroll'){stones--;gold-=100000;item=item.slice();item[6]=(b.nextKind||3)|(50<<8);return{kind:3};}if(b.op==='upgradeRare'){agates--;item=item.slice();item[5]+=1<<5;return{success:true,grade:(item[5]>>5)&15,rate:50};}}}};
 const f=forge({G:()=>g,rawBag:()=>[[10232,stones],[1046,agates]],invNow:()=>({equip:[item]}),log:m=>logs.push(m),timed:p=>p,sleep:async()=>{},randMs:()=>0,errText:e=>e.message||String(e),waitFor:async pred=>pred(),isDead:()=>dead,isInGame:()=>ingame,setBusy:on=>{if(on&&owned)return false;owned=on;return true}});
 return{f,g,calls,logs,set item(v){item=v},get item(){return item},set hook(fn){hook=fn},set who(v){who=v},set stones(v){stones=v},set agates(v){agates=v},set ingame(v){ingame=v}};
}
async function testForge(){
 let x=fixture();let r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:3,max:20});assert.equal(r.tries,1);assert.match(r.done,/已洗到/);assert.equal(x.item[6]>>8,50,'quality preserved');
 x=fixture();r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:1,max:20});assert.equal(r.tries,0);assert.equal(x.calls.length,0,'already target no spend');
 x=fixture();r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:2,max:20});assert.match(r.error,/重複/);assert.equal(x.calls.length,0);
 x=fixture();r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:99,max:20});assert.match(r.error,/洗不到/);assert.equal(x.calls.length,0);
 x=fixture();x.stones=0;r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:3,max:20});assert.match(r.error,/破片不夠/);assert.equal(x.calls.length,0);
 x=fixture();r=await x.f.run({action:'upgrade',slot:0,target:4,max:20,guard:true});assert.equal(r.tries,3);assert.match(r.done,/G4/);assert(x.calls.every(c=>c.protect===true));
 x=fixture();r=await x.f.run({action:'upgrade',slot:0,target:10,max:2});assert.equal(r.tries,2);assert.match(r.done,/最多/);
 x=fixture();x.agates=0;r=await x.f.run({action:'upgrade',slot:0,target:4,max:20});assert.match(r.error,/NO_MATERIAL/);assert.equal(x.calls.length,0);
 x=fixture();x.hook=()=>x.f.stop();r=await x.f.run({action:'upgrade',slot:0,target:10,max:20});assert.equal(r.tries,1);assert.match(r.done,/停止/);
 x=fixture();x.hook=()=>{x.who=2};r=await x.f.run({action:'upgrade',slot:0,target:10,max:20});assert.equal(r.tries,1);assert.match(r.error,/切換/);
 x=fixture();x.hook=()=>{x.ingame=false};r=await x.f.run({action:'upgrade',slot:0,target:10,max:20});assert.equal(r.tries,1);assert.match(r.error,/離線/);
 x=fixture();r=await x.f.run({action:'upgrade',slot:0,target:11,max:20});assert.match(r.error,/G10/);assert.equal(x.calls.length,0);
 x=fixture();x.g.net.request=async b=>{x.calls.push(b);return{success:false,grade:1,rate:50}};r=await x.f.run({action:'upgrade',slot:0,target:4,max:3});assert.equal(r.tries,3);assert.match(r.done,/最多/);
 x=fixture();x.g.net.request=async b=>{x.calls.push(b);return{success:true,grade:2,rate:50}};r=await x.f.run({action:'upgrade',slot:0,target:4,max:3});assert.equal(r.tries,1);assert.match(r.error,/尚未同步/);
 x=fixture();x.g.net.request=async b=>{x.calls.push(b);return{kind:3}};r=await x.f.run({action:'reroll',slot:0,line:0,targetKind:3,max:3});assert.equal(r.tries,1);assert.match(r.error,/尚未同步/);
 console.log('PASS forge: target kinds, duplicates, quality preservation, upgrade target/max/stop/materials/character/offline');
}
function wf(){let now=100000,bought=0,week=1,gold=1e8,who=1,enabled=true,eligible=true,limit=99,enter=0,leave=0,calls=[],onBuy=()=>{};const cfg={enabled:true,items:[1046]};const x={now:()=>now,tiers:()=>({1046:[{upTo:4,price:5e5},{upTo:8,price:1e6},{upTo:Infinity,price:2e6}]}),name:()=>"瑪瑙",character:()=>who,enabled:()=>enabled,selected:()=>true,eligible:()=>eligible,gold:()=>gold,limit:()=>limit,request:async()=>({op:'weeklyShop',week,resetAt:1e9,bought:[[1046,bought]]}),enter:async()=>{enter++},open:async()=>{},buy:async(no,n,expected)=>{assert.equal(expected,bought);calls.push({n,expected});bought+=n;gold-=1;await onBuy();return{}},sleep:async()=>{},log:()=>{},error:e=>e.code||e.message,leave:async()=>{leave++}};const w=weekly(x);return{w,cfg,x,calls,get bought(){return bought},set bought(v){bought=v},set now(v){now=v},set week(v){week=v},set gold(v){gold=v},set who(v){who=v},set eligible(v){eligible=v},set enabled(v){enabled=v},set onBuy(v){onBuy=v},get enter(){return enter},get leave(){return leave}}}
async function testWeekly(){
 let t=wf();await t.w.tick(t.cfg);assert.equal(t.bought,9);assert.equal(t.calls.map(x=>x.n).join(),"4,4,1");await t.w.tick(t.cfg);assert.equal(t.calls.length,3,'no duplicate');
 t=wf();t.bought=7;await t.w.tick(t.cfg);assert.equal(t.bought,9);assert.equal(t.calls.map(x=>x.n).join(),'1,1','use server bought');
 t=wf();t.bought=12;await t.w.tick(t.cfg);assert.equal(t.enter,0);assert.equal(t.calls.length,0);
 t=wf();t.gold=0;await t.w.tick(t.cfg);assert.equal(t.calls.length,0);assert.equal(t.leave,1);assert.match(t.w.status().message,/金幣/);
 t=wf();t.eligible=false;await t.w.tick(t.cfg);assert.equal(t.calls.length,0);assert.equal(t.enter,0);
 t=wf();t.cfg.enabled=false;await t.w.tick(t.cfg);assert.equal(t.enter,0);
 t=wf();t.onBuy=()=>{t.enabled=false};await t.w.tick(t.cfg);assert.equal(t.calls.length,1);assert.equal(t.leave,1);
 t=wf();t.x.buy=async()=>{throw Object.assign(Error('changed'),{code:'WEEKLY_PRICE_CHANGED'})};await t.w.tick(t.cfg);assert.equal(t.bought,0);assert.match(t.w.status().message,/WEEKLY_PRICE_CHANGED/);
 t=wf();t.x.buy=async()=>({});await t.w.tick(t.cfg);assert.equal(t.bought,0);assert.match(t.w.status().message,/結果尚未確認/);
 t=wf();await t.w.tick(t.cfg);t.now=1e9+1001;t.bought=0;t.week=2;t.x.request=async()=>({op:'weeklyShop',week:2,resetAt:2e9,bought:[[1046,t.bought]]});await t.w.tick(t.cfg);assert.equal(t.bought,9);assert.equal(t.calls.length,6,'new week');
 console.log('PASS weekly: first maximum-price item, server quota, partial/already purchased, reset, disabled, insufficient gold, price change, unconfirmed response');
}
(async()=>{await testForge();await testWeekly()})().catch(e=>{console.error(e);process.exitCode=1});

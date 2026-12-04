const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content';
const version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const code=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8').replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,preferBoss,wbFight,setSettings:v=>AUTO=v};\n// ---------- 掛 WebSocket ----------');
function fixture({mode='auto',target=0,lockId=0,reject=false}={}){
 let now=100000;class Clock extends Date{static now(){return now;}}
 const boss=[7,1,10,10,0,100,100,0,0,1,9,0,50],other=[8,1,11,10,0,100,100,0,0,1,9,0,51],mob=[9,1,9,9,0,100,100,0,0,1,0,0,50];
 const st={character:{id:1,name:'Test',ab:[]},room:{status:'in'},roomMeta:{code:'room',mapId:'HUNT'},auto:{mode,lockId}};
 const queue=[],calls=[],prefs={rules:[1,2,3],allySupport:true};
 const world={control:[0,target],entities:new Map([[7,boss],[8,other],[9,mob]])};
 const api={state:()=>st,world,monsterKinds:{boss:9},targetEntity:id=>{calls.push('target:'+id);if(reject)return false;queue.push(()=>{world.control[1]=id;st.auto.mode='manual';st.auto.lockId=id;});return true;},net:{post:p=>{calls.push(p.op+':'+p.locked);queue.push(()=>{if(p.op==='setAuto'){st.auto.mode=p.locked?'locked':'auto';st.auto.lockId=0;}});}},upkeepGet:()=>prefs};
 api.selfPos=()=>[0,0];api.wbStore={getState:()=>({state:{phase:2,bossId:1}})};
 const localStorage={getItem:()=>null,setItem(){},removeItem(){}};
 const window={RajaPotionSupply:{},__rajaGame:api,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout(){return 1;},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});
 return {h,st,api,world,boss,other,mob,calls,prefs,tick(ms=1500){now+=ms;const result=h.preferBoss(api,[10,11],st.auto.mode);while(queue.length)queue.shift()();return result;}};
}
// 伺服器依序處理 target -> manual、setAuto -> auto；自動模式的lockId為0亦不重選同一王。
for(const mode of ['auto','manual']){
 const f=fixture({mode});f.tick();assert.equal(f.st.auto.mode,'auto','selecting a boss must immediately preserve automatic combat');
 assert.deepEqual(f.calls,['target:7','setAuto:false']);
 for(let n=0;n<40;n++)f.tick();assert.equal(f.calls.filter(x=>x.startsWith('target:')).length,1,'60 seconds fighting the same boss must not retarget');
 assert.deepEqual(f.prefs.rules,[1,2,3]);assert.equal(f.prefs.allySupport,true);
 f.boss[5]=0;f.tick();assert.equal(f.world.control[1],8);assert.equal(f.st.auto.mode,'auto');
 assert.deepEqual(f.calls,['target:7','setAuto:false','target:8','setAuto:false']);
}
// 已在打另一個仍活著的王，即使鎖定欄位不同也不切目標。
const a=fixture({target:8,lockId:7});for(let n=0;n<40;n++)a.tick();assert.equal(a.calls.length,0);
// 鎖定失敗不擅自開戰；原本locked也不由選王流程強制開啟，交既有3秒恢復規則。
const failed=fixture({reject:true});assert.equal(failed.tick(),false);assert.deepEqual(failed.calls,['target:7']);
const off=fixture({mode:'locked'});off.tick();assert.equal(off.calls.filter(x=>x.startsWith('setAuto:')).length,0);
// 王全部死了，不把同怪物編號的一般怪當王。
const none=fixture();none.boss[5]=0;none.other[5]=0;assert.equal(none.tick(),false);assert.equal(none.calls.length,0);
// 找到王後完整60秒暫停搜尋；即使王早死或目標暫失，也不追其他王。
const cooldown=fixture();cooldown.tick(0);cooldown.boss[5]=0;cooldown.world.control[1]=0;
cooldown.tick(59999);assert.equal(cooldown.calls.filter(x=>x.startsWith('target:')).length,1);
cooldown.tick(1);assert.equal(cooldown.world.control[1],8);assert.equal(cooldown.calls.filter(x=>x.startsWith('target:')).length,2);assert.equal(cooldown.st.auto.mode,'auto');
// 同一隻王仍是目前目標不滾動延長冷卻；換房、換角色則不得沿用等待。
for(const change of [f=>f.st.roomMeta.code='new-room',f=>f.st.character={id:2,name:'Other'}]){
 const f=fixture();f.tick(0);f.boss[5]=0;f.world.control[1]=0;change(f);f.tick(1);assert.equal(f.world.control[1],8);
}
// 失去畫面／重新取得同一隻王後，新一輪也有完整一分鐘。
const reacquire=fixture();reacquire.tick(0);reacquire.world.control[1]=0;reacquire.tick(60000);reacquire.world.control[1]=0;
const afterReacquire=reacquire.calls.length;reacquire.tick(59999);assert.equal(reacquire.calls.length,afterReacquire);reacquire.tick(1);assert(reacquire.calls.length>afterReacquire);
// 世界王的走近首領分支也要遵守暫停，不能繞過preferBoss自行送move。
const wb=fixture();wb.st.roomMeta.worldBoss=1;wb.h.setSettings({worldBoss:{enabled:true}});wb.prefs.hold=true;wb.tick(0);wb.h.wbFight();assert(!wb.calls.some(x=>x.startsWith('move:')));
wb.tick(60000);wb.h.wbFight();assert(wb.calls.some(x=>x.startsWith('move:')));
// 封包實測：全地圖遠處的王不能直接拿來鎖定或把普通怪全排除。
const far=fixture();far.boss[2]=94;far.boss[3]=80;far.other[5]=0;assert.equal(far.tick(),false);assert.equal(far.calls.length,0);
for(const original of [[],[248]]){
 const f=fixture();const sent=[];f.prefs.bossPriority=false;f.prefs.targetMonstersByMap={HUNT:original,OTHER:[99]};f.api.upkeepSend=v=>sent.push(JSON.parse(JSON.stringify(v)));f.tick();
 assert.deepEqual(sent[0].targetMonstersByMap.HUNT,original.length?[248,50,51]:[]);assert.deepEqual(sent[0].targetMonstersByMap.OTHER,[99]);assert.equal(sent[0].bossPriority,true);assert.equal(f.prefs.bossPriority,false);assert.deepEqual(f.prefs.targetMonstersByMap.HUNT,original);
 f.boss[2]=94;f.other[5]=0;f.world.control[1]=0;f.tick();assert.deepEqual(sent.at(-1).targetMonstersByMap.HUNT,original);assert.equal(sent.at(-1).bossPriority,false);
}
console.log(`PASS ${base}/${version}: async boss selection keeps auto, no repeated retarget over 60s, boss death switches once, skills/healing unchanged`);

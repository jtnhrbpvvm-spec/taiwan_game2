const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const base=process.env.RAJA_TEST_ANDROID?'android/content':'content';
const version=process.env.RAJA_TEST_VERSION||JSON.parse(fs.readFileSync(base+'/manifest.json')).version;
const src=fs.readFileSync(`${base}/${version}/game-hook.js`,'utf8');
const code=src.replace('// ---------- 掛 WebSocket ----------','globalThis.testHook={S,dodgeTick,dodgeBusy,dodgeGeometry,onMessage,noteDodgeTelegraph,mobTick,autoWatch,wbFight,syncAutoFollow,finishDodge,setSettings:v=>AUTO=v,pause:v=>PAUSED=v};\n// ---------- 掛 WebSocket ----------');
function fixture(wb=false){
 let now=100000,pos=[10,10],hazards=[];class Clock extends Date{static now(){return now;}}
 const st={character:{id:1,name:'Test',classId:'priest'},room:{status:'in'},roomMeta:{code:'a',mapId:'HUNT',...(wb?{worldBoss:1}:{})},auto:{mode:'auto',targetId:1}};
 const prefs={hold:false,follow:'Leader',rules:[1,2,3],allySupport:true,targetMonstersByMap:{HUNT:[5]}};
 const posts=[],upkeep=[];let follow={on:false};
 const g={state:()=>st,selfPos:()=>pos,world:{info:{selfId:6,roomId:1,area:{x:0,y:0,width:30,height:30}},entities:new Map(),control:[0,0]},
 monsterKinds:{boss:3},
 wbStore:{getState:()=>({state:{phase:2},hazards})},net:{serverNow:()=>now+12345,post:p=>{posts.push(p);if(p.op==='move')st.auto.mode='manual';if(p.op==='setAuto')st.auto.mode=p.locked?'locked':'auto';}},upkeepGet:()=>prefs,upkeepSend:p=>upkeep.push(JSON.parse(JSON.stringify(p))),autoFollowStore:{getState:()=>follow,setState:v=>follow={...follow,...v}}};
 const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const window={RajaPotionSupply:{},__rajaGame:g,localStorage,addEventListener(){},postMessage(){},WebSocket:class{}};
 const ctx={window,localStorage,Date:Clock,TextDecoder,location:{origin:'https://fixture.invalid'},setTimeout(){},clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(code,ctx);const h=ctx.testHook;
 Object.assign(h.S,{status:'ingame',town:false,dead:false,mapId:'HUNT',character:st.character});h.setSettings({supply:{},worldBoss:{enabled:true}});
 return {h,g,st,prefs,posts,upkeep,set pos(v){pos=v;},get pos(){return pos;},set hazards(v){hazards=v;},get hazards(){return hazards;},get now(){return now;},tick(ms=150){now+=ms;h.dodgeTick();},hazard(shape,x,y,a,b=0,duration=5000){return[1,shape,x,y,a,b,now+12345,now+12345+duration];}};
}
const geom=fixture().h.dodgeGeometry,area={x:0,y:0,width:30,height:30};
const H=(shape,x,y,a,b=0)=>[1,shape,x,y,a,b,1,10000];
assert(geom.covers(H(0,10,10,3),[13,10]));assert(!geom.covers(H(0,10,10,3),[14,10]));
assert(!geom.covers(H(1,10,10,2,5),[10,10]));assert(geom.covers(H(1,10,10,2,5),[13,10]));
assert(geom.covers(H(2,10,10,10,90),[10,15]));assert(!geom.covers(H(2,10,10,10,90),[10,5]));
assert(geom.covers(H(3,5,5,15,5),[10,7]));assert(!geom.covers(H(3,5,5,15,5),[10,8]));
assert(geom.covers(H(4,10,10,3),[11,11]));
assert(!geom.unsafe([H(5,10,10,3)],[10,10]));assert(geom.unsafe([H(5,10,10,3)],[14,10]));
// 相交紅圈、場地邊界、單位堵路、斜角及無資料時不得盲走。
for(const hs of [[H(0,10,10,3)],[H(0,10,10,3),H(0,14,10,2)],[H(1,10,10,2,5)],[H(2,10,10,10,90)],[H(3,5,10,15,10)],[H(5,15,10,3)]]){
 const start=hs[0][1]===1?[13,10]:[10,10],path=geom.plan(hs,start,area);
 assert(path?.length);assert(!geom.unsafe(hs,path.at(-1)));
 for(const p of path)assert(p[0]>=0&&p[0]<30&&p[1]>=0&&p[1]<30);
}
assert.equal(geom.plan([H(0,10,10,3)],[10,10],null),null);
assert.equal(geom.plan([H(0,0,0,100)],[10,10],area),null);
const blocked=new Set(['9,9','9,10','9,11','10,9','10,11','11,9','11,10','11,11']);
assert.equal(geom.plan([H(0,10,10,3)],[10,10],area,blocked),null);
// 真正跑hook：閃避優先、正常走離預警、安全格原地攻擊，不連續切換自動。
const f=fixture();f.hazards=[f.hazard(0,10,10,2)];f.tick();assert.equal(f.posts[0].op,'move');assert(f.h.dodgeBusy());
assert.equal(f.upkeep[0].hold,true);assert.equal(f.upkeep[0].follow,'');assert.deepEqual(f.upkeep[0].rules,f.prefs.rules);
const before=f.posts.length;for(const name of ['mobTick','autoWatch','wbFight','syncAutoFollow'])f.h[name]();assert.equal(f.posts.length,before);
for(let i=0;i<12&&f.st.auto.mode!=='auto';i++){const last=f.posts.filter(p=>p.op==='move').at(-1);f.pos=[last.x,last.y];f.tick(300);}
assert.equal(f.st.auto.mode,'auto');assert(!geom.unsafe([f.hazard(0,10,10,2)],f.pos));
const sent=f.posts.length;for(let i=0;i<8;i++)f.tick();assert.equal(f.posts.length,sent,'safe tile must not move or repeatedly setAuto');
f.tick(6000);assert(!f.h.dodgeBusy());assert.deepEqual(f.upkeep.at(-1),f.prefs);assert(!f.posts.some(p=>p.locked===true));
// 怪物telegraph事件不靠selfId；偏移的serverNow也會正確過期。
const mob=fixture();mob.h.onMessage({op:'delta',ev:[[36,10,10,1,900]]});mob.tick();assert.equal(mob.posts[0].op,'move');mob.tick(1000);assert(!mob.h.dodgeBusy());
// 卡住時有上限，不重送相同落點；三秒恢復自動，未更動原技能／補血設定。
const stuck=fixture();stuck.hazards=[stuck.hazard(0,10,10,2,0,20000)];stuck.tick();stuck.tick(1200);assert.equal(stuck.st.auto.mode,'auto');assert.deepEqual(stuck.prefs.rules,[1,2,3]);
stuck.tick(1000);const moves=stuck.posts.filter(p=>p.op==='move');assert.notDeepEqual(moves[0],moves[1]);
// 死亡、停止、離線、切圖、換角色與原本手動／關閉都不擅自開戰。
for(const change of [x=>x.h.S.dead=true,x=>x.h.pause(true),x=>x.h.S.status='closed',x=>x.st.room.status='joining']){
 const x=fixture();x.hazards=[x.hazard(0,10,10,2)];x.tick();change(x);x.tick();assert(!x.h.dodgeBusy());assert(!x.posts.some(p=>p.op==='setAuto'));
}
const room=fixture();room.hazards=[room.hazard(0,10,10,2)];room.tick();room.st.roomMeta={code:'b',mapId:'OTHER'};room.h.S.mapId='OTHER';room.hazards=[];room.tick();assert.deepEqual(room.upkeep.at(-1),room.prefs);
for(const mode of ['manual','locked']){const x=fixture();x.st.auto.mode=mode;x.hazards=[x.hazard(0,10,10,2)];x.tick();assert.equal(x.posts.length,0);}
const fresh=fixture();fresh.tick();assert.equal(fresh.posts.length,0);
// ---- 世界王（2026-12-06）：固定百分比傷害，只被一個紅圈蓋到照打；同時被兩個以上蓋到才閃，閃的時候留在打得到王的距離 ----
const T=(shape,x,y,a,b,s,e)=>[1,shape,x,y,a,b,s,e];
assert.equal(geom.hits([T(0,10,10,3,0,0,1000)],[10,10]),1);
assert.equal(geom.hits([T(0,10,10,3,0,0,1000),T(0,12,10,3,0,500,1500)],[11,10]),2,'時間重疊的兩個紅圈＝2');
assert.equal(geom.hits([T(0,10,10,3,0,0,1000),T(0,12,10,3,0,1000,2000)],[11,10]),1,'先後落地不重疊＝1');
assert.equal(geom.hits([T(4,10,10,3,0,0,9000)],[10,10]),2,'池會一直扣血，算 2');
assert(!geom.unsafe([T(0,10,10,3,0,0,1000)],[10,10],1));assert(geom.unsafe([T(0,10,10,3,0,0,1000)],[10,10],0));
// 實測的三片扇形（-90／30／150 度、半徑 10.5、同時開始依序落地）：每一格只被一片蓋到，不用跑出 11 格外
const fans=[-90,30,150].map((d,i)=>T(2,20,20,10.5,d,0,1000+800*i));
for(const p of [[24,20],[17,22],[17,17],[25,23]])assert.equal(geom.hits(fans,p),1,'扇形 '+p);
function wbFix(){const x=fixture(true);x.g.world.entities.set(99,[99,1,20,20,0,1e9,1e9,0,0,0,3]);x.st.character.classId='mage';x.h.S.character=x.st.character;return x;}
{const x=wbFix();x.pos=[24,20];x.hazards=[x.hazard(0,24,20,3)];x.tick();assert.equal(x.posts.length,0,'只被一個紅圈蓋到照打');assert(!x.h.dodgeBusy());}
{const x=wbFix();x.pos=[24,20];x.hazards=fans.map(h=>[h[0],h[1],h[2],h[3],h[4],h[5],x.now+12345,x.now+12345+h[7]]);x.tick();assert.equal(x.posts.length,0,'三片扇形不重疊＝不跑');}
{const x=wbFix();x.pos=[24,20];const s=x.now+12345;x.hazards=[[1,0,24,20,3,0,s,s+3000],[2,0,26,20,3,0,s,s+3000]];x.tick();
 const mv=x.posts.find(p=>p.op==='move');assert(mv,'兩個紅圈同時蓋到要閃');
 for(let i=0;i<20&&x.h.dodgeBusy()&&geom.hits(x.hazards,x.pos)>1;i++){const last=x.posts.filter(p=>p.op==='move').at(-1);x.pos=[last.x,last.y];x.tick(300);}
 assert(geom.hits(x.hazards,x.pos)<=1,'落點最多只被一個蓋到');assert(Math.max(Math.abs(x.pos[0]-20),Math.abs(x.pos[1]-20))<=6,'落點要在打得到王的距離內 '+x.pos);
 const p=geom.plan(x.hazards,[24,20],{x:0,y:0,width:40,height:40},new Set(),new Set(),{allow:1,target:[20,20],reach:6});assert(p.length<=3,'不用走遠');}
{// 閃完離王太遠：預警還沒結束也要往王靠，不在攻擊距離外發呆
 const x=wbFix();x.pos=[24,20];const s=x.now+12345;x.hazards=[[1,0,24,20,3,0,s,s+8000],[2,0,26,20,3,0,s,s+8000]];x.tick();assert(x.h.dodgeBusy());
 x.pos=[34,20];x.st.auto.mode='auto';x.tick(1200);const mv=x.posts.filter(p=>p.op==='move').at(-1);assert(mv.x<34,'離王 14 格要往王走 '+JSON.stringify(mv));}
{// 預警結束、自動戰鬥沒有目標又離王 10 格以上：wbFight 自己走近（不只限原地模式）
 const x=wbFix();x.pos=[33,20];x.st.auto.targetId=0;x.h.wbFight();const mv=x.posts.find(p=>p.op==='move');assert(mv&&Math.max(Math.abs(mv.x-20),Math.abs(mv.y-20))<=7,'wbFight 走近王 '+JSON.stringify(mv));}
{// 一般練功房（非世界王）照舊：單一紅圈也閃
 const x=fixture();x.hazards=[x.hazard(0,10,10,2)];x.tick();assert.equal(x.posts[0].op,'move');}
console.log(`PASS ${base}/${version}: world boss overlap-only dodge, stay in boss reach, approach when far, six shapes,`);
console.log(`PASS ${base}/${version}: six shapes, overlapping hazards, bounds/blocked route, server clock, native telegraph, dodge priority, safe-tile auto/heal preservation, timeout and lifecycle`);

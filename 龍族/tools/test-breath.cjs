// node tools/test-breath.cjs <session-*.js>
const assert=require("node:assert/strict"),fs=require("fs"),vm=require("vm");
const read=f=>fs.readFileSync(f,"utf8"),session=read(process.argv[2]);
for(const base of ["content","android/content"]){
  const dir=base+"/"+JSON.parse(read(base+"/manifest.json")).version+"/";
  const hook=read(dir+"game-hook.js"),src=hook.slice(hook.indexOf("// BREATH-PLANNER-BEGIN"),hook.indexOf("// BREATH-CONTROL-END"));
  const found=base==="content"?require("../"+dir+"game-patch").patchBoot(session).found.breathWalkable:
    session.match(new RegExp(JSON.parse(read(dir+"patch-finders.json")).find(f=>f.keys[0]==="breathWalkable").re))?.[1];
  assert(found && session.includes(found+"=(e,t)=>Number.isInteger(e)"));
  let now=20000, sent=[],power=0;
  const rock={x:133,y:55,move:"rock",until:now+1300};
  const board={startAt:1000,endsAt:181000,players:[[7,3,-1]],hazards:[rock],diff:2,zone:2};
  const state={character:{id:5},roomMeta:{id:42,name:"龍息躲避戰・進行中",breath:board},auto:{mode:"locked"}};
  const walk=(x,y)=>!(y<=47 && x>=130 && x<=136) && !(x===128 && y===55);
  const g={state:()=>state,world:{info:{selfId:7}},net:{post:p=>sent.push(p)},selfPos:()=>[133,55],breathWalkable:walk};
  const ctx={G:()=>g,S:{status:"ingame"},PAUSED:true,AUTO:{supply:{dodge:false}},applyPowerSave:()=>power++,dodgeServerNow:()=>now,setInterval:()=>0};
  vm.runInNewContext(src,ctx);
  ctx.breathTick();assert.equal(sent.length,1);assert.equal(sent[0].op,"move");
  assert(Math.hypot(sent[0].x-133,sent[0].y-55)>2.25);
  ctx.breathTick();assert.equal(sent.length,1);
  now+=300;board.players[0][1]=0;ctx.breathTick();assert.equal(sent.length,1);
  state.roomMeta={town:true};ctx.breathTick();assert.equal(power,2);
  const plan=(hazards,me,map=walk,zone=0,ring=null)=>ctx.breathPlan({diff:2,hazards,zone,ring},me,now,{at:0},map);
  assert.equal(plan([{...rock,target:7}],[133,55]),undefined);
  assert.equal(plan([rock],[133,55],()=>false),undefined);
  assert.equal(plan([rock],[133,55],(x,y)=>y===55&&x>=136),undefined);
  for(const [zone,ring,at,r] of [[0,[555],[133,65],23],[1,[666],[133,60],18],[2,null,[133,60],18]]){
    const p=plan([],at,walk,zone,ring);assert(p&&Math.hypot(p[0]-133,p[1]-39)<=r);
  }
  const fire={...rock,x:133,y:39,move:"fire",dx:0,dy:1};
  const goal=plan([fire],[133,49]);assert(goal&&walk(...goal)&&Math.abs(goal[0]-133)>1.5);
  console.log("PASS",dir,"activity priority, fire, obstacles, ring warnings, zero hearts, room cleanup");
}
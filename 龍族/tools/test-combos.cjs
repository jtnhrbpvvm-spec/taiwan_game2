
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=require("node:path").resolve(__dirname,"../content/"+JSON.parse(require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../content/manifest.json"),"utf8")).version);
const hook=fs.readFileSync(path.join(root,'game-hook.js'),'utf8');
const code=hook.slice(hook.indexOf('  const COMBO_KEYS'),hook.indexOf('  const vol ='));
let calls=0,fail='',resolveSave,storage=new Map();
const state={character:{id:'mage',classId:'wizard',ds:0},magic:[54,45,36],combatSkills:{quick:[54,45,36]},freeCombo:[54,36]};
const g={state:()=>state,feature:()=>true,comboDecode:a=>({pairs:Array.from({length:a.length/2},(_,i)=>a.slice(i*2,i*2+2))}),
 comboWho:()=>({}),comboAll:()=>[54,45,36].map(id=>({id})),comboMainReason:()=>'',comboSubReason:id=>id===54?'multiWave':'',comboReasonText:{multiWave:'多波大招只能當主技能'},
 comboDescribe:()=>({lines:[]}),skillName:id=>String(id),comboCompatible:(a,b)=>a!==b,
 comboSet:async p=>{calls++;if(resolveSave)await new Promise(r=>resolveSave=r);if(!fail)state.freeCombo=p.flat();return fail;},
 upkeepGet:()=>({rules:Array(12).fill(0),allyTargets:Array(12).fill('')}),comboApplySet:async set=>{calls++;if(!fail)state.freeCombo=set.combos.flat();return fail;}};
const context={SKILLSET_N:6,G:()=>g,S:{status:'ingame'},invNow:()=>null,timed:p=>p,errText:String,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},HEAL_RULES:[],RULE_OFF:4,healRulesOn:()=>true,setUpkeep:()=>{}};
vm.createContext(context);vm.runInContext(code+';globalThis.test={comboSnapshot,validateCombos,comboSave,skillSetSave,skillSetApply,readSkillSets};',context);const t=context.test;
(async()=>{
 assert.equal(t.comboSnapshot().slots,1);assert.ok(t.validateCombos([[54,54]]));assert.ok(t.validateCombos([[54,36],[54,45]]));
 assert.match(t.validateCombos([[45,54]]),/副招：多波大招只能當主技能/);
 assert.ok(t.comboSnapshot().compatible.find(p=>p[0]===54)[1].includes(36),'five-grid thunder remains a valid main');
 const originalSubReason=g.comboSubReason;
 g.comboSubReason=id=>id===36?'遊戲新增的副招限制':originalSubReason(id);
 assert.match(t.validateCombos([[54,36]]),/遊戲新增的副招限制/,'use native restrictions without hardcoded spell IDs');
 assert.ok(!t.comboSnapshot().compatible.find(p=>p[0]===54)[1].includes(36));
 g.comboSubReason=originalSubReason;
 assert.ok((await t.comboSave({pairs:[[45,36]],expected:[]})).error);assert.equal(calls,0);
 fail='伺服器拒絕';assert.ok((await t.comboSave({pairs:[[45,36]],expected:[[54,36]]})).error);assert.deepEqual(JSON.parse(JSON.stringify(state.freeCombo)),[54,36]);
 fail='';assert.ok(!(await t.comboSave({pairs:[[45,36]],expected:[[54,36]]})).error);assert.deepEqual(JSON.parse(JSON.stringify(state.freeCombo)),[45,36]);
 assert.ok((await t.comboSave({pairs:[[54,36],[36,45]],expected:[[45,36]]})).error,'locked slot');
 state.freeCombo=[45,36,36,45];assert.ok(!(await t.comboSave({pairs:[[54,36],[36,45]],expected:[[45,36],[36,45]]})).error,'preserve dormant');
 context.S.status='offline';assert.ok((await t.comboSave({pairs:[],expected:[]})).error);context.S.status='ingame';
 assert.ok(!t.skillSetSave(0,'Mage').error);assert.equal(t.readSkillSets()[0].combos.length,2);
 state.character={...state.character,id:'other'};assert.equal(t.readSkillSets()[0],null);state.character={...state.character,id:'mage'};
 state.freeCombo=[];assert.ok(!(await t.skillSetApply(0)).error);assert.deepEqual(JSON.parse(JSON.stringify(state.freeCombo)),[54,36,36,45]);
 fail='server fail';state.freeCombo=[];assert.ok((await t.skillSetApply(0)).error);assert.deepEqual(JSON.parse(JSON.stringify(state.freeCombo)),[]);
 console.log('PASS combo validation: native errors, stale edits, locked/dormant slots, offline, skill sets, character isolation');
})().catch(e=>{console.error(e);process.exitCode=1;});

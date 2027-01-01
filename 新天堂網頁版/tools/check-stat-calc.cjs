// 核對 assets/stat-calc.js 與遊戲本體的公式：node tools/check-stat-calc.cjs <遊戲資料夾>
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {load}=require('./load-game.cjs'),calc=require('../assets/stat-calc.js');
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../data/wiki-data.js'),'utf8'),sandbox);
const W=JSON.parse(JSON.stringify(sandbox.window.WIKI)),rule=W.statCalc,g=load(process.argv[2]),{KEYS}=calc;
let seed=7;const rand=n=>(seed=(seed*1103515245+12345)%2147483648)%n,zero=()=>Object.fromEntries(KEYS.map(k=>[k,0]));
g.ctx.__test=(role,initial,alloc,elixir,elixirLevel,level)=>{
  g.ctx.__in=JSON.stringify({role,initial,alloc,elixir,elixirLevel,level});
  return JSON.parse(g.run(`(()=>{const i=JSON.parse(__in);job=i.role;
    window.activeCharacterId='check';window.activeCharacterLevel=i.level;window.initialPlayerAttributes={...i.initial};window.activeTransformCard=null;
    window.activeElixirStats=Object.entries(i.elixir).flatMap(([key,n])=>Array.from({length:n},()=>({key,level:i.elixirLevel})));
    const used=window.activeElixirStats.length;const plan=PlayerGrowth.plan(i.alloc,i.elixir);
    const kept=plan&&PlayerGrowth.allocations(plan.statAllocations,i.level,i.initial).length;
    const points=plan?[...plan.statAllocations,...window.activeElixirStats]:[];
    window.playerAttributes=PlayerGrowth.attributesWithPoints(i.initial,points);
    const parasol=i.role==='油傘女'?{uid:'w',key:OilParasolRules.weaponKey,slot:'weapon',count:1,enchant:0,item:OilParasolRules.weapon}:null;
    const items=parasol?[parasol]:[],stub={items,skills:{element:'',ids:[]},owner:'check'};
    window.OwnedInventory=stub;if(OwnedInventory!==stub)for(const k of ['items','skills'])Object.defineProperty(OwnedInventory,k,{configurable:true,get:()=>stub[k]});
    const p=PlayerClassStats.read(),d=NativeCombatRules.defense(),A=PlayerAbilityRules,a=p.attributes;
    const one=PlayerGrowth.fromCharacter({id:'check'+i.level+i.initial.str,role:i.role,stats:i.initial,statAllocations:plan?.statAllocations,elixirStats:window.activeElixirStats,vitalGrowth:null},CreationRules.vitals(i.role,i.initial),i.level);
    const result={plan:!!plan,kept,used,valid:CreationRules.validStats(i.role,i.initial),hp:one.maxHp,mp:one.maxMp,hpr:p.hpRecoveryText,mpr:p.mpAmount,ac:d.ac,mr:d.mr,melee:p.meleeBonus,meleeHit:p.meleeHitBonus,ranged:p.rangedBonus,rangedHit:p.rangedHitBonus,
      magic:A.intelligencePower(a.int)+p.sp,magicHit:A.magicAccuracy(p),critical:A.magicCritical(a.int,[]),save:A.manaReduction(a.int),heal:5*A.intelligencePower(a.wis),shield:OilParasolRules.shieldCapacity(i.level,a.wis,OilParasolRules.weapon),shieldMastery:OilParasolRules.shieldCapacity(i.level,a.wis,OilParasolRules.weapon,true),attributes:{...a},
      weight:(()=>{let c;ItemProperties.weightPercent([],a,b=>c=b);return c;})()};
    return JSON.stringify(result);})()`));
};
let n=0;
for(const role of Object.keys(W.classes))for(let t=0;t<400;t++){
  g.ctx.__role=role;const initial=JSON.parse(g.run('JSON.stringify(CreationRules.rollStats(__role))'));
  const level=1+rand(rule.maxLevel),alloc=zero(),elixir=zero(),focus=KEYS[rand(6)],pick=()=>rand(3)?focus:KEYS[rand(6)];
  for(let i=0,miss=0;i<calc.earned(rule,level)&&miss<500;){const k=pick();if(initial[k]+alloc[k]<rule.alloc){alloc[k]++;i++;}else miss++;}
  const elixirLevel=Math.max(rule.elixirMin,Math.min(level,rule.elixirMin+rand(60)));
  if(level>=rule.elixirMin)for(let i=rand(rule.elixir+1);i>0;i--){const k=pick();if(initial[k]+alloc[k]+elixir[k]<rule.stat)elixir[k]++;}
  const build={initial,alloc,elixir,elixirLevel,level},before=JSON.stringify(build);
  calc.limit(rule,build,role);assert.equal(JSON.stringify(build),before,'合法配點不應被試算限制改掉');
  const game=g.ctx.__test(role,initial,alloc,elixir,elixirLevel,level),c=calc.compute(rule,role,build),where=role+' '+before;
  assert.ok(game.plan&&game.valid&&game.kept===calc.earned(rule,level),where);
  assert.deepEqual(c.attributes,game.attributes,where);
  assert.ok(game.hp>=c.hp[0]&&game.hp<=c.hp[2],'HP '+game.hp+' '+c.hp+' '+where);assert.ok(game.mp>=c.mp[0]&&game.mp<=c.mp[2],'MP '+game.mp+' '+c.mp+' '+where);
  assert.equal((c.hpr[0]===c.hpr[1]?c.hpr[0]:c.hpr.join('～'))+' HP／次',game.hpr,where);
  for(const k of ['mpr','ac','mr','melee','meleeHit','ranged','rangedHit','magic','magicHit','critical','save','heal','weight'])assert.equal(c[k],game[k],k+' '+where);
  if(role==='油傘女')for(const k of ['shield','shieldMastery'])assert.equal(c[k],game[k],k+' '+where);
  n++;
}
// 超過遊戲上限的配點會被收斂
const over=calc.limit(rule,{level:999,elixirLevel:1,initial:{str:99,dex:0,con:10,int:10,wis:10,cha:10},alloc:{str:99,dex:99,con:99,int:0,wis:0,cha:0},elixir:{str:99,dex:0,con:0,int:0,wis:0,cha:0}},'騎士');
assert.equal(over.level,rule.maxLevel);assert.ok(over.initial.str+over.alloc.str<=rule.alloc);assert.ok(over.initial.str+over.alloc.str+over.elixir.str<=rule.stat);
assert.ok(KEYS.reduce((s,k)=>s+over.alloc[k],0)<=rule.maxLevel-rule.from);
console.log('屬性試算與遊戲一致：'+n+' 組');

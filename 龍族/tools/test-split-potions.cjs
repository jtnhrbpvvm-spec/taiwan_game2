const fs=require('node:fs'), assert=require('node:assert/strict'),vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8');
const v=JSON.parse(read('content/manifest.json')).version;
const files=process.argv.slice(2).map(read);
assert.ok(files.length>=2,'provide boot and session files');
const boot=files.find(x=>x.includes('idle:autoMpPotion'));
for (const base of ['content','android/content']){
  const dir=base+'/'+v+'/';
  const defs=base==='content'?require('../'+dir+'game-patch').FINDERS:JSON.parse(read(dir+'patch-finders.json'));
  const found={};
  for (const code of files) for (const f of defs) for (const re of f.res||[f.re]){
    const m=code.match(new RegExp(re));
    if(m){f.keys.forEach((k,i)=>found[k]=m[i+1]);break}
  }
  for (const k of ['comboWho','mapMonsters','forgeGearPart','gearSlotsOfItem','potionAtGet','potionAtSet','mpPotionAtGet','mpPotionAtSet','potionPriority'])assert.ok(found[k],k);
  const g={},store=new Map();
  for(const key of ['potionAtGet','mpPotionAtGet','potionAtSet','mpPotionAtSet']){
    const fn=boot.split('function '+found[key]+'(')[1].split('}function ')[0].split('}var ')[0];
    const src='(function('+fn+'})';
    const storageKey=src.match(/localStorage\.(?:get|set)Item\(([\w$]+)/)[1];
    const ctx={localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},[storageKey]:key.startsWith('mp')?'mp':'hp'};
    if(key.endsWith('Set'))ctx[src.match(/catch\{\}([\w$]+)\(\)&&/)[1]]=()=>false;
    if(key==='mpPotionAtGet')ctx[found.potionAtGet]=g.potionAtGet;
    g[key]=vm.runInNewContext(src,ctx,{timeout:500});
  }
  const hook=read(dir+'game-hook.js');
  const set=vm.runInNewContext('('+hook.match(/function prefsSet\(key, v\) \{[^]*?\n  \}/)[0]+')',{G:()=>g,prefsSnapshot:()=>[g.potionAtGet(),g.mpPotionAtGet()],potionAtOk:v=>Number.isInteger(v)&&v>=0&&v<=90});
  assert.deepEqual(set('potionAt',30),[30,30]);
  assert.deepEqual(set('mpPotionAt',60),[30,60]);
  assert.deepEqual(set('potionAt',0),[0,60]);
  assert.deepEqual(set('mpPotionAt',99),[0,60]);
  assert.deepEqual(set('mpPotionAt',0),[0,0]);
  console.log('PASS',base,'split potion defaults, independent thresholds, off, invalid input, new bindings');
}

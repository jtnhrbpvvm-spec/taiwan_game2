// Check generated data, registered pages, and all item detail renderers without gameplay.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..');
const context=vm.createContext({console,Intl,Date,URLSearchParams,location:{hash:''},document:{getElementById:()=>({value:''})}});
context.window=context;
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const scripts=[...html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)].map(m=>m[1]);
for(const file of scripts){assert(fs.existsSync(path.join(root,file)),file);vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
const R=context.RSW;
assert(R.meta.version===(R.updates1127 || R.updates0825).to,'Update report version mismatch');
for(const id of [...Object.keys(R.balanceNotes2),...Object.keys(R.bossResist.skills)])assert(R.index().skill[id],'Broken 0.8.2 skill: '+id);
for(const id of Object.keys(R.balanceNotes3 || {}))assert(R.index().skill[id],'Broken latest skill: '+id);
assert(R.skills.length===199 && R.cards.length===98 && R.jobs.list.length===23,'Missing tables');
assert(R.festival.incense.chance===1 && R.festival.incense.rare.chance===.2,'Festival rates');
assert(R.festival.balls.flatMap(b=>b.cards).length===6,'Festival card pools changed');
assert(R.items.every(i=>![1413,1530,2357,2410,2629,2630].includes(i.id)),'Hidden equipment leaked');
assert(R.cards.every(c=>Number.isInteger(c.tier)&&c.bonuses.length&&c.bonuses.every(Boolean)),'Card tier/effect missing');
assert(R.cards.every(c=>c.en&&c.image)&&!R.cards.some(c=>c.id===94147),'Internal prize alias exposed');
assert(R.monsters.some(m=>m.seasonOnly&&m.drops.length),'Festival equipment drops missing');
assert(R.index().card[4210].sources.some(s=>s.type==='festival'),'Festival boss card source');
assert(R.cards.filter(c=>['the_paper','leaf_cat','kapha','chung_e','iron_fist'].includes(c.monster)).every(c=>c.sources.some(s=>s.type==='drop')),'Festival normal card sources');
assert(R.deities.skills.atk_sword?.[0]?.join('').includes('每 3 秒'),'Basic attack deity missing');
assert(R.deities.stats.find(s=>s.id==='g_bulwark').min.includes('0.6'),'Artifact roll not updated');
assert(!R.index().skill.vending.desc1.startsWith('Plantas'),'Vending translation missing');
for(const id of Object.keys(R.balanceNotes))assert(R.index().skill[id],'Broken balance skill: '+id);
let renders=0;
for(const page of R.pages){const result=page.render();assert(typeof result==='string'&&result.length,page.id);renders++;}
for(const [pageId,list] of [['skills',R.skills],['cards',R.cards],['items',R.items],['monsters',R.monsters],['stages',R.stages],['jobs',R.jobs.list]]){
 const page=R.pages.find(p=>p.id===pageId);
 for(const item of list){assert(page.render(String(item.id)).length,pageId+'/'+item.id);renders++;}
}
const updates=R.pages.find(p=>p.id==='updates').render();
assert(updates.includes('39%')&&updates.includes('44%')&&updates.includes('5%'),'Damage notes missing');
const event=R.pages.find(p=>p.id==='events').render();
assert(event.includes('不再從扭蛋取得裝備')&&event.includes('關卡掉落'),'Festival reward sources');
console.log(`Verified ${scripts.length} scripts, ${R.pages.length} pages, ${renders} page/detail renders; ${R.meta.version}.`);

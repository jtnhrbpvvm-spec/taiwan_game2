// 產生「作者更新紀錄」：node tools/build-changelog.cjs [遊戲 repo] [提交，預設 HEAD]
// 1. 作者公告：讀 git 裡每一版 data/entry-updates.json，取每版新出現的文字。
// 2. 資料比對：用 build-data.cjs 的快照模式重建每天最後一版，列出新增、移除與調整（只比對拿得到的內容）。
// 道具、技能、怪物等名稱會加上小百科連結，所以要先跑 build-data.cjs 更新 data/wiki-data.js。輸出 data/changelog.js。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),{execFileSync,spawn}=require('node:child_process');
const SITE=path.resolve(__dirname,'..'),REPO=path.resolve(process.argv[2]||path.resolve(SITE,'../../idle-lineage-class/lineage-author-wiki-source')),HEAD=process.argv[3]||'HEAD';
const RULES=require('./changelog-rules.cjs'),FILE='天堂網頁版/data/entry-updates.json';
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync(path.join(SITE,'data/wiki-data.js'),'utf8'),sandbox);const W=sandbox.window.WIKI;

// ---------- 作者公告 ----------
const commits=execFileSync('git',['log','--reverse','--format=%H %cI',HEAD,'--',FILE],{cwd:REPO}).toString().trim().split('\n').map(l=>l.split(' '));
const blobs=execFileSync('git',['cat-file','--batch'],{cwd:REPO,input:commits.map(c=>c[0]+':'+FILE+'\n').join(''),maxBuffer:1<<30});
const versions=[];let at=0,baseline='';
const taiwanDay=iso=>new Date(iso).toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'});
for(const [hash,date] of commits){
  const eol=blobs.indexOf(10,at),size=+blobs.toString('utf8',at,eol).split(' ')[2];
  const data=JSON.parse(blobs.toString('utf8',eol+1,eol+1+size).replace(/^\uFEFF/,''));at=eol+2+size;
  if(!Array.isArray(data.notes)){baseline=hash;continue;} // 最早一版只有文字清單，當比對起點
  versions.push({hash,day:taiwanDay(date),version:data.version,notes:data.notes});
}
if(!baseline||!versions.length)throw new Error('找不到作者公告紀錄：'+REPO);
const days=[],seen=new Set();
for(const v of versions){
  let d=days.at(-1);if(d?.day!==v.day)days.push(d={day:v.day,groups:[]});
  let g=d.groups.at(-1);if(g?.version!==v.version)d.groups.push(g={version:v.version,notes:[]});
  d.hash=v.hash;const live=new Set(v.notes);
  g.notes=g.notes.filter(n=>live.has(n)); // 同一版又改寫的句子只留最後的寫法
  for(const n of v.notes)if(!seen.has(n)){seen.add(n);g.notes.push(n);}
}
const hidden=[];
const publicNote=text=>{
  for(const [from,to] of RULES.edit)text=text.replace(from,to);
  if(RULES.hide.some(r=>r.test(text))){hidden.push(text);return '';}
  return text.trim();
};

// ---------- 小百科連結 ----------
const names=new Map(),put=(name,hash)=>{name=String(name||'').trim();if(name.length<2||RULES.noLink.has(name))return;const old=names.get(name);if(!old)names.set(name,hash);else if(old.split(':')[0]===hash.split(':')[0]&&old!==hash&&/^(items|monsters):/.test(hash))names.set(name,hash.split(':')[0]+'?q='+name);};
for(const x of W.items)put(x.name,'items:'+x.id);
for(const x of W.monsters)put(x.name.replace(/^\[BOSS\]\s*/,''),'monsters:'+x.id);
for(const x of W.dolls)put(x.name,'dolls:'+x.id);
for(const x of W.skills)put(x.name,'skills:'+x.id);
for(const x of W.cards)put(x.n,'cards:'+x.n);
for(const x of W.wuhun)put(x.name,'wuhun:'+x.id);
for(const x of W.maps)put(x.name,'maps:'+x.id);
for(const x of W.teleports)put(x.name,'hunt:'+x.id);
for(const [name,hash] of Object.entries(RULES.alias))names.set(name,hash);
for(const name of RULES.skip)names.set(name,'');
const pattern=new RegExp([...names.keys()].sort((a,b)=>b.length-a.length).map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g');
const linked=new Map();
const link=text=>{const used=new Set(),out=[];let p=0;
  for(const m of text.matchAll(pattern)){const h=names.get(m[0]);if(!h||used.has(h))continue;used.add(h);linked.set(m[0],[(linked.get(m[0])?.[0]||0)+1,h,text]);if(m.index>p)out.push(text.slice(p,m.index));out.push([m[0],h]);p=m.index+m[0].length;}
  if(p<text.length)out.push(text.slice(p));return out;};

// ---------- 各版本資料 ----------
const work=path.join(os.tmpdir(),'tianmo-wiki-snapshots');fs.mkdirSync(work,{recursive:true});
const TOOL=fs.statSync(path.join(__dirname,'build-data.cjs')).mtimeMs.toString(36)+fs.statSync(path.join(__dirname,'skill-tables.cjs')).mtimeMs.toString(36);
const snapshot=hash=>new Promise((ok,fail)=>{
  const out=path.join(work,hash+'-'+TOOL+'.json');if(fs.existsSync(out))return ok(JSON.parse(fs.readFileSync(out,'utf8')));
  let log='';const run=spawn(process.execPath,['-r',path.join(__dirname,'git-game.cjs'),path.join(__dirname,'build-data.cjs'),path.join(REPO,'天堂網頁版')],{env:{...process.env,WIKI_GIT:REPO,WIKI_COMMIT:hash,WIKI_SNAPSHOT:out}});
  run.stderr.on('data',b=>log+=b);run.on('close',code=>code||!fs.existsSync(out)?fail(new Error('重建 '+hash+' 失敗：'+log.slice(0,800))):ok(JSON.parse(fs.readFileSync(out,'utf8'))));
});

const num=n=>Number(n||0).toLocaleString('zh-TW'),pct=p=>+(+p).toFixed(4)+'%';
const change=(label,a,b)=>JSON.stringify(a??'')===JSON.stringify(b??'')?'':label+' '+(a===undefined||a===''?'無':a)+' → '+(b===undefined||b===''?'無':b);
const STAT={str:'力量',dex:'敏捷',con:'體質',int:'智力',wis:'精神',cha:'魅力',hp:'HP',mp:'MP',safenchant:'安定值',m_def:'魔防',damage_reduction:'傷害減免',range:'射程',hitmodifier:'命中',dmgmodifier:'額外傷害',sp:'魔攻',hpr:'HP 恢復',mpr:'MP 恢復',ac:'AC',mr:'魔防',modifier_dmg:'近戰傷害',bow_modifier_dmg:'遠程傷害',add_sp:'魔攻',add_hpr:'HP 恢復',add_mpr:'MP 恢復',dmg_modifier:'近戰傷害',hit_modifier:'近戰命中',bow_dmg_modifier:'遠攻傷害',bow_hit_modifier:'遠攻命中'};
const fields=(a={},b={})=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>STAT[k]).map(k=>change(STAT[k],a[k],b[k]));
// 沒有 eq 代表當時全職業可用；新職業剛加入、或舊版讀不到職業限制時不算調整
const roles=(a,b,A,B)=>{const ca=Object.keys(A.classes),cb=Object.keys(B.classes),x=a||ca,y=b||cb;if(!x.length||!y.length)return '';const add=y.filter(c=>ca.includes(c)&&!x.includes(c)),del=x.filter(c=>cb.includes(c)&&!y.includes(c));return [add.length?'可用職業增加'+add.join('、'):'',del.length?'可用職業移除'+del.join('、'):''].filter(Boolean).join('，');};
const list=(label,a=[],b=[])=>{const add=b.filter(x=>!a.includes(x)),del=a.filter(x=>!b.includes(x));return !add.length&&!del.length?'':label+(add.length?'改為 '+add.join('、'):'')+(del.length?(add.length?'（原本 ':'移除 ')+del.join('、')+(add.length?'）':''):'');};
const mats=(r,ref)=>r.mats.map(m=>(m.e?'+'+m.e+' ':'')+(ref.get(m.id)||m.id)+'×'+num(m.n)).join('、');
const HEAL=/治癒|回復|恢復|祝福/;
// 種類：[資料欄, 顯示名稱, 編號, 名稱, 小百科分頁, 差異說明]
const KINDS=[
  ['weapon','武器',W=>W.items.filter(x=>x.kind==='weapon'),x=>x.id,x=>x.name,'items'],
  ['armor','防具與飾品',W=>W.items.filter(x=>x.kind==='armor'),x=>x.id,x=>x.name,'items'],
  ['etcitem','道具',W=>W.items.filter(x=>x.kind==='etcitem'&&!W.dolls.some(d=>d.id===x.id)),x=>x.id,x=>x.name,'items'],
  ['skills','技能',W=>W.skills,x=>x.id,x=>x.name,'skills',(a,b)=>b.info?.kind==='被動技能'&&a.info?.kind!=='被動技能'?['改為被動技能，不再消耗 HP、MP 或材料']:[change('MP',a.mp,b.mp),change('HP',a.hp,b.hp),change('冷卻',a.reuse/1000+' 秒',b.reuse/1000+' 秒'),change('持續',a.dur+' 秒',b.dur+' 秒'),change('距離',a.range,b.range),String(a.dmg)!==String(b.dmg)&&b.dmg?(HEAL.test(b.name)?'基礎治療量':'基礎傷害')+'改為 '+num(b.dmg[0]+b.dmg[2])+'～'+num(b.dmg[0]+b.dmg[1]*b.dmg[2]):'',...Object.keys({...a.learn,...b.learn}).map(c=>change(c+'學習等級',a.learn[c]?.lv,b.learn[c]?.lv))]],
  ['dolls','魔法娃娃',W=>W.dolls,x=>x.id,x=>x.name,'dolls',(a,b)=>[a.name!==b.name?'原名「'+a.name+'」':'',change('稀有度',a.tier,b.tier),list('能力',a.fx,b.fx)]],
  ['cards','變身卡',W=>W.cards,x=>x.n,x=>x.n,'cards',(a,b)=>[change('稀有度',a.g,b.g),list('能力',a.fx,b.fx)]],
  ['monsterCards','怪物卡片',W=>W.monsterCards,x=>x.no,x=>x.name+'卡','mcards',(a,b)=>[change('部位',a.slot,b.slot),list('能力',a.fx,b.fx)]],
  ['pets','可收服的寵物',W=>W.pets.map,x=>x.id,x=>x.name,'pets'],
  ['wuhun','武魂',W=>W.wuhun,x=>x.id,x=>x.name,'wuhun',(a,b)=>[change('品階',a.tier,b.tier),list('能力',a.fx,b.fx)]],
  ['enchants','BOSS 附魔石',W=>W.enchants,x=>x.id,x=>x.stone,'enchant',(a,b)=>[change('附魔成功率',a.levels.map(l=>l.rate+'%').join('／'),b.levels.map(l=>l.rate+'%').join('／')),change('發動率',a.levels.map(l=>l.proc+'%').join('／'),b.levels.map(l=>l.proc+'%').join('／'))]],
  ['sets','套裝',W=>W.sets,x=>x.name,x=>x.name,'sets',(a,b)=>fields(a.bonus,b.bonus)],
  ['monsters','怪物',W=>W.monsters,x=>x.id,x=>x.name+' Lv'+x.level,'monsters',(a,b)=>[change('等級',a.level,b.level),change('HP',num(a.hp),num(b.hp)),change('經驗',num(a.exp),num(b.exp)),a.boss!==b.boss?(b.boss?'改列 BOSS':'改列一般怪物'):'']],
  ['maps','地圖',W=>W.maps,x=>x.id,x=>x.name,'maps'],
  ['teleports','隨身傳送點',W=>W.teleports,x=>x.id,x=>x.name,'hunt',(a,b)=>[change('費用',num(a.price),num(b.price))]],
  ['quests','等級任務',W=>W.quests,x=>x.id,x=>x.name,'quests'],
  ['shops','商店',W=>W.shops,x=>x.npc,x=>x.name,'shops'],
  ['recipes','製作配方',W=>W.recipes,x=>x.id,(x,ref)=>(x.outEnchant?'+'+x.outEnchant+' ':'')+(ref.get(x.out)||x.out),'craft',(a,b,ra,rb)=>[change('成功率',a.rate+'%',b.rate+'%'),JSON.stringify(a.mats)!==JSON.stringify(b.mats)?'材料 '+mats(a,ra)+' → '+mats(b,rb):'']]
];
const itemChange=(a,b,ra,rb,A,B)=>[a.name==='祝福'+b.name?'名稱不再帶「祝福」':a.name!==b.name?'原名「'+a.name+'」':'',change('傷害',(a.dmg||[]).join('/'),(b.dmg||[]).join('/')),change('AC',a.ac,b.ac),...fields(a.b,b.b),...fields(a.r,b.r),roles(a.eq||a.cls,b.eq||b.cls,A,B)];
// 現在小百科還查得到的才給連結
const LIVE={};for(const [id,,rows,key,,tab] of KINDS)LIVE[id]=new Map(rows(W).map((x,i)=>[key(x),tab==='sets'?'sets:'+i:tab==='pets'?'pets:map-'+x.id:tab+':'+key(x)]));
const uniq=rows=>{const m=new Map();for(const r of rows)if(!m.has(r[0])||!m.get(r[0])[1])m.set(r[0],r);return [...m.values()];};

function compare(A,B){
  const ra=new Map(A.items.map(i=>[i.id,i.name])),rb=new Map(B.items.map(i=>[i.id,i.name])),out={add:[],del:[],chg:[],drop:[]};
  for(const [id,label,rows,key,name,,diff] of KINDS){
    const a=new Map(rows(A).map(x=>[key(x),x])),b=new Map(rows(B).map(x=>[key(x),x]));
    const add=[...b].filter(([k])=>!a.has(k)),still=new Set([...b.values()].map(x=>name(x,rb))),
      del=[...a].filter(([k,x])=>!b.has(k)&&!still.has(name(x,ra))); // 同名的還在，只是換了編號或少了重複的一筆，不算移除
    if(add.length)out.add.push([label,uniq(add.map(([k,x])=>[name(x,rb),LIVE[id].get(k)||'']))]);
    if(del.length)out.del.push([label,uniq(del.map(([k,x])=>[name(x,ra),LIVE[id].get(k)||'']))]);
    const fn=diff||(['weapon','armor','etcitem'].includes(id)?itemChange:null);if(!fn)continue;
    const groups=new Map();
    for(const [k,x] of b){if(!a.has(k))continue;const text=fn(a.get(k),x,ra,rb,A,B).filter(Boolean).join('；');if(text){if(!groups.has(text))groups.set(text,[]);groups.get(text).push([name(x,rb),LIVE[id].get(k)||'']);}}
    if(groups.size)out.chg.push([label,[...groups].map(([text,l])=>[text,uniq(l)])]);
  }
  // 掉落：只看兩版都有的怪物與道具，新道具已經列在「新增」
  const table=W=>{const m=new Map();for(const x of W.monsters)for(const d of x.drops){if(!m.has(d.id))m.set(d.id,new Map());m.get(d.id).set(x.id,d.p);}return m;};
  const a=table(A),b=table(B),ma=new Map(A.monsters.map(m=>[m.id,m])),mb=new Map(B.monsters.map(m=>[m.id,m]));
  for(const id of new Set([...a.keys(),...b.keys()])){
    if(!ra.has(id)||!rb.has(id))continue;const x=a.get(id)||new Map(),y=b.get(id)||new Map();
    const mob=k=>[mb.get(k).name,LIVE.monsters.get(k)||''],row={i:[rb.get(id),LIVE.weapon.get(id)||LIVE.armor.get(id)||LIVE.etcitem.get(id)||'']};
    const add=[...y.keys()].filter(k=>!x.has(k)&&ma.has(k)),del=[...x.keys()].filter(k=>!y.has(k)&&mb.has(k)),chg=[...y].filter(([k,p])=>x.has(k)&&x.get(k)!==p);
    if(add.length){row.a=add.length;if(add.length<=24)row.al=uniq(add.map(k=>[...mob(k),pct(y.get(k))]));}
    if(del.length){row.d=del.length;if(del.length<=24)row.dl=uniq(del.map(mob));}
    if(chg.length){row.c=chg.length;if(chg.length<=24)row.cl=uniq(chg.map(([k,p])=>[...mob(k),pct(x.get(k))+' → '+pct(p)]));}
    if(row.a||row.d||row.c)out.drop.push(row);
  }
  return out;
}

(async()=>{
  const wanted=[baseline,...days.map(d=>d.hash)],data=new Map();let next=0;
  await Promise.all(Array.from({length:Math.min(6,os.cpus().length)},async()=>{while(next<wanted.length){const h=wanted[next++];data.set(h,await snapshot(h));}}));
  const mine=JSON.stringify(W.items.map(i=>i.id).sort()),last=JSON.stringify(data.get(days.at(-1).hash).items.map(i=>i.id).sort());
  if(mine!==last)throw new Error('data/wiki-data.js 和這個來源不是同一版，請先用同一版跑 build-data.cjs');
  const result=[];
  days.forEach((d,i)=>{
    const diff=compare(data.get(wanted[i]),data.get(d.hash));
    const groups=d.groups.map(g=>({v:g.version,n:g.notes.map(publicNote).filter(Boolean).map(link)})).filter(g=>g.n.length).reverse();
    const row={d:d.day,v:[...new Set(d.groups.map(g=>g.version))],g:groups};
    for(const k of ['add','del','chg','drop'])if(diff[k].length)row[k]=diff[k];
    if(groups.length||row.add||row.del||row.chg||row.drop)result.push(row);
  });
  result.reverse();
  const json=JSON.stringify({built:W.built,version:W.updateVersion,days:result});
  fs.writeFileSync(path.join(SITE,'data/changelog.js'),'// 由 tools/build-changelog.cjs 自動產生，請勿手改\nwindow.CHANGELOG='+json+';\n');
  console.log(`更新紀錄 ${result.length} 天、公告 ${result.reduce((n,r)=>n+r.g.reduce((m,g)=>m+g.n.length,0),0)} 則（未開放或後台內容略過 ${hidden.length} 則）、${(json.length/1024).toFixed(0)} KB`);
  if(process.env.CHANGELOG_REVIEW)fs.writeFileSync(process.env.CHANGELOG_REVIEW,JSON.stringify({hidden,linked:[...linked]},null,1));
})().catch(e=>{console.error(e.message);process.exitCode=1;});

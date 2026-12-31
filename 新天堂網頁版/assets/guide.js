// 攻略頁的動態表格（資料來自 data/wiki-data.js）
(()=>{
const W=window.WIKI;if(!W)return;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('zh-TW');
const items=new Map(W.items.map(i=>[i.id,i])),mobs=new Map(W.monsters.map(m=>[m.id,m])),maps=new Map(W.maps.map(m=>[m.id,m]));
const XP=W.rates.RateXp||1;
const itemLink=(id,n)=>{const i=items.get(id);return i?`<a href="wiki.html#items:${id}">${esc(i.name)}</a>${n>1?' ×'+num(n):''}`:'#'+id;};
const table=(head,rows)=>`<div class="tbl-wrap"><table><thead><tr>${head.map(h=>`<th${/^[#＃]|數|費|等級|經驗|HP|重生/.test(h)?' class="num"':''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const GEN={
 arenaDrops(){const a=W.arenaDrops||{mob:[],boss:[]},row=(who,d)=>`<tr><td>${who}</td><td>${itemLink(d.id)}</td><td class="num">${d.min===d.max?num(d.min):num(d.min)+'～'+num(d.max)}</td><td class="num">${d.p>=100?'必得':d.p+'%'}</td></tr>`;
  return table(['對象','道具','數量','機率數值'],[...a.mob.map(d=>row('小怪',d)),...a.boss.map(d=>row('BOSS',d))]);},
 xmas(){if(!W.xmas)return '';let sum=0;return table(['等級','麋鹿之心數量','累計數量','這一級新增'],W.xmas.levels.slice(1).map((l,i)=>{sum+=l.cost;return `<tr><td class="num">+${i+1}</td><td class="num">${num(l.cost)}</td><td class="num">${num(sum)}</td><td>${esc(l.gain)}</td></tr>`;}))+`<p><b>+9 合計：</b>${esc(W.xmas.levels.at(-1).total)}。</p>`;},
 santaForms(){const m=mobs.get(990901);return m?.forms?table(['剩餘血量','變身','攻擊倍率'],m.forms.map(f=>`<tr><td>${f.hp}%</td><td>${esc(f.name)}</td><td class="num">${f.power} 倍</td></tr>`)):'';},
 cardPack(){const r=W.cardPack?.rates;return r?table(['卡片類別','機率'],[['普通','normal'],['稀有','rare'],['英雄','hero'],['BOSS','boss'],['閃光','flash'],['鑽石','diamond']].map(([n,k])=>`<tr><td>${n}</td><td class="num">${r[k]}%</td></tr>`)):'';},
 // 世界 BOSS 的招式
 duelBosses(){return [990940,990941,990942].map(id=>mobs.get(id)).filter(Boolean).map(m=>{const n=m.name.replace(/^\[BOSS\]\s*/,'');return `<h4><a href="wiki.html#monsters:${m.id}">${esc(n)}</a>（${m.level} 級，${num(m.hp)} HP）</h4><ul>${m.skills.map(([k,t])=>`<li><b>${esc(k)}</b>：${esc(t)}</li>`).join('')}</ul>`;}).join('');},
 ringUp(){const r=W.items.filter(i=>i.up);if(!r.length)return '';return table(['階級','成功率',...r.map(i=>itemLink(i.id))],r[0].up.steps.map((x,n)=>`<tr><td class="num">+${n}</td><td class="num">${n?x.rate+'%':'—'}</td>${r.map(i=>{const s=i.up.steps[n];return `<td>AC −${s.ac}、HP +${s.b.hp}、${s.sp?'魔攻 +'+s.sp:'傷害 +'+s.dmg+'、命中 +'+s.hit}</td>`;}).join('')}</tr>`));},
 materials(){return table(['材料','掉落怪物','用途'],[40965,40966,40967,41019,41020,41021,41022,41023,41024,41025,41026,40917,40918,40919,40920,86011,350057,350058,350059,350060,41352,49014,81001,84073,84074,84075,84076].map(id=>items.get(id)).filter(i=>i?.src.drop&&i.use?.length).map(i=>{const d=i.src.drop,use=[...new Set((i.use||[]).map(r=>W.recipes.find(x=>x.id===r)?.out))].filter(Boolean);
  return `<tr><td>${itemLink(i.id)}</td><td>${d.slice(0,6).map(([m,p])=>`<a href="wiki.html#monsters:${m}">${esc((mobs.get(m)?.name||m).replace(/^[\[【]BOSS[\]】]\s*/,''))}</a> ${+(+p).toFixed(2)}%`).join('、')}${d.length>6?`，另有 ${d.length-6} 種`:''}</td><td>${use.slice(0,3).map(o=>itemLink(o)).join('、')+(use.length>3?' 等':'')}</td></tr>`;}));},
 petXp(){const x=W.pets.rule.levelXp;return table(['升級','需要經驗','累積經驗'],[[50,51],[51,52],[52,53],[53,54],[54,55],[59,60],[64,65],[79,80]].map(([a,b])=>`<tr><td>${a} → ${b} 級</td><td class="num">${num(x[b]-x[a])}</td><td class="num">${num(x[b])}</td></tr>`));},
 checkIn(){
  return table(['天數','簽到獎勵'],W.checkIn.map(({id,count},i)=>`<tr><td class="num">${i+1}</td><td>${itemLink(id,count)}</td></tr>`));
 },
 // 職業
 classes(){
  const lab={str:'力',dex:'敏',con:'體',wis:'精',cha:'魅',int:'智'};
  return '<div class="grid2">'+Object.entries(W.classes).map(([k,c])=>`<div class="box" style="display:flex;gap:12px"><img src="${esc(c.art||'')}" alt="" loading="lazy" decoding="async" width="84" height="110" style="object-fit:cover;object-position:top;border-radius:8px;border:1px solid var(--line2);flex:0 0 84px"><div><h4><a href="wiki.html#classes:${encodeURIComponent(k)}">${k}</a>${c.gender===1?' <span class="tag purple">限女性</span>':''}</h4><p>${esc(c.intro)}</p><p class="small muted" style="margin-top:6px">基礎：${Object.entries(c.base).map(([s,v])=>lab[s]+v).join(' ')} · 擲骰額外 ${c.points} 點 · 初始 HP ${c.hp}</p></div></div>`).join('')+'</div>';
 },
 // 新手背包
 starter(){
  const common=W.starterKit.common.map(([id,n])=>itemLink(id,n)).join('、');
  const per=Object.entries(W.starterKit).filter(([k])=>k!=='common').map(([k,l])=>`<tr><td>${k}</td><td>${l.map(([id,n])=>itemLink(id,n)).join('、')}</td></tr>`);
  return `<p><b>所有職業：</b>${common}</p>`+table(['職業','職業專屬'],per)+((W.starterNoShield||[]).length?`<p class="small muted">${W.starterNoShield.join('、')}的新手背包沒有皮盾牌。</p>`:'');
 },
 // 油傘女技能
 oil(){
  const list=W.skills.filter(s=>s.learn['油傘女']).sort((a,b)=>a.learn['油傘女'].lv-b.learn['油傘女'].lv||a.id-b.id);
  return table(['等級','技能','MP','說明','秘笈掉落'],list.map(s=>{const l=s.learn['油傘女'],b=l.book&&items.get(l.book),mobsTxt=b?.src.drop?b.src.drop.slice(0,3).map(([id,p])=>esc(mobs.get(id)?.name||id)+' '+p+'%').join('、'):'';
   return `<tr><td class="num">${l.lv}</td><td><a href="wiki.html#skills:${s.id}">${esc(s.name)}</a></td><td class="num">${s.mp||0}</td><td>${esc(s.desc||'')}</td><td class="small">${b?.src.starter?'新手背包附贈':mobsTxt}</td></tr>`;}));
 },
 // 練功地圖：依怪物等級分段
 leveling(){
  const bands=[[10,20],[20,30],[30,40],[40,50],[50,60],[60,75],[75,99],[99,999]];
  // 地監／島嶼／高塔用整張地圖的實際生怪；大陸、說話之島（Map 0／4）上的野外點用傳送點附近的怪
  const seen=new Set();
  const hunts=W.teleports.filter(t=>t.cat!=='village').map(t=>{
   const whole=t.map!==0&&t.map!==4&&maps.get(t.map);
   let list=whole?Object.entries(whole.mobs).map(([id,n])=>({m:mobs.get(+id),n})):t.mobs.map(x=>({m:mobs.get(x.id),n:x.count}));
   list=list.filter(x=>x.m&&!x.m.boss&&!x.m.quest&&x.m.exp>0&&x.n>0);
   if(!list.length)return null;
   const key=whole?'map'+t.map:'t'+t.id;if(seen.has(key))return null;seen.add(key);
   const lv=list.flatMap(x=>Array(Math.min(x.n,50)).fill(x.m.level)).sort((a,b)=>a-b);
   const total=list.reduce((s,x)=>s+x.n,0),exp=list.reduce((s,x)=>s+x.m.exp*x.n,0)/total;
   return {...t,mid:lv[Math.floor(lv.length/2)],lo:lv[0],hi:lv.at(-1),exp:exp*XP};
  }).filter(Boolean);
  const rows=[];
  for(const [a,b] of bands){
   const pick=hunts.filter(h=>h.mid>=a&&h.mid<b).sort((x,y)=>y.exp-x.exp).slice(0,6);
   if(!pick.length)continue;
   rows.push(`<tr><td class="num"><b>${b>200?a+' 以上':a+'～'+b}</b></td><td>${pick.map(h=>`<a href="wiki.html#hunt:${h.id}">${esc(h.name)}</a> <span class="small muted">怪物 Lv${h.lo}～${h.hi}・平均經驗 ${num(Math.round(h.exp))}・傳送 ${num(h.price)} 金</span>`).join('<br>')}</td></tr>`);
  }
  return table(['等級','推薦狩獵場（平均經驗高的在前）'],rows);
 },
 // 等級任務
 quests(){
  const order=['王族','騎士','法師','妖精','黑妖','龍騎士','幻術師','戰士','油傘女'];
  const list=[...W.quests].sort((a,b)=>order.indexOf(a.roles[0])-order.indexOf(b.roles[0])||a.level-b.level);
  return table(['職業','等級','任務','怪物與任務道具','獎勵'],list.map(q=>`<tr><td>${q.roles.join('、')}</td><td class="num">${q.level}</td><td><a href="wiki.html#quests:${q.id}">${esc(q.name)}</a></td><td>${[...new Set(q.targets.flatMap(t=>t.mobs))].map(id=>esc(mobs.get(id)?.name||id)).join('、')}${q.targets.filter(t=>t.item).map(t=>`<br>收集 ${itemLink(t.item,t.count)}${Number.isFinite(t.p)?'（任務掉率 '+esc(t.p)+'%）':''}`).join('')}</td><td>${q.reward.map(r=>itemLink(r.id,r.n)).join(q.choice?' 或 ':'、')}</td></tr>`));
 },
 // BOSS
 bosses(){
  const f=s=>s>=3600?(+(s/3600).toFixed(1))+' 小時':Math.round(s/60)+' 分';
  const list=W.monsters.filter(m=>m.boss&&!m.quest).sort((a,b)=>a.level-b.level);
  return table(['BOSS','等級','HP','地點','重生'],list.map(m=>{const p=m.places[0];if(!p)return `<tr><td><a href="wiki.html#monsters:${m.id}">${esc(m.name)}</a></td><td class="num">${m.level}</td><td class="num">${num(m.hp)}</td><td><a href="#worldboss">${esc(m.where)}</a></td><td>開放時間內</td></tr>`;return `<tr><td><a href="wiki.html#monsters:${m.id}">${esc(m.name)}</a></td><td class="num">${m.level}</td><td class="num">${num(m.hp)}</td><td>${[...new Set(m.places.map(p=>maps.get(p.map)?.name||p.map))].map(esc).join('、')}</td><td class="num">${p?.respawn?(p.respawn[0]===p.respawn[1]?f(p.respawn[0]):f(p.respawn[0])+'～'+f(p.respawn[1])):'—'}</td></tr>`;}));
 },
 // 打洞器與掉落
 drills(){return table(['打洞器','成功率','一般怪掉落機率','BOSS 掉落機率'],W.items.filter(i=>i.drill).sort((a,b)=>a.drill-b.drill).map(i=>`<tr><td>${itemLink(i.id)}</td><td class="num">${i.drill}%</td><td class="num">${i.src.map[0][1]}%</td><td class="num">${(i.src.other||[]).join('').replace('BOSS ','')}</td></tr>`));},
 mcardRates(){return table(['卡片等級','種類數量','一般卡機率','閃光或鑽石機率'],['普通','稀有','英雄','BOSS'].map(t=>{const l=W.monsterCards.filter(c=>c.tier===t);return `<tr><td>${t}</td><td class="num">${l.length}</td><td class="num">${l[0].p[0]}%</td><td class="num">${l[0].p[1]}%</td></tr>`;}));},
 petStars(){const r=W.pets.rule;return table(['晉級','材料數量','金幣數量','成長藥劑數量','晉級後等級上限'],r.promotions.map((p,i)=>`<tr><td>${i} → ${i+1} 星</td><td class="num">${p.count} 隻 ${i} 星滿級${p.minAptitude?'，資質 '+p.minAptitude+' 以上':''}</td><td class="num">${num(p.gold)}</td><td class="num">${num(p.potions)}</td><td class="num">${r.starCaps[i+1]}</td></tr>`));},
 petSkills(){return table(['類型','星級','技能','效果'],Object.entries(W.pets.rule.starSkills).flatMap(([k,l])=>l.map(s=>`<tr><td>${k}</td><td>${s.star} 星</td><td>${esc(s.name)}</td><td>${esc(s.text)}（MP ${s.mp}，冷卻 ${s.cd} 秒）</td></tr>`)));},
 sets(){const L={ac:'AC',hp:'HP',mp:'MP',hpr:'HP 自然恢復',mpr:'MP 自然恢復',str:'力量',dex:'敏捷',con:'體質',int:'智力',wis:'精神',cha:'魅力',mr:'魔防',modifier_dmg:'近戰傷害',bow_modifier_dmg:'遠程傷害',hit_modifier:'近戰命中',reduction_dmg:'傷害減免'};
  return table(['套裝','需要','加成'],W.sets.map(s=>`<tr><td>${esc(s.name)}${s.only?'（單件開圖）':''}</td><td>${s.keys.map(k=>itemLink(k.id)).join('、')}</td><td>${Object.entries(s.bonus).map(([k,v])=>(L[k]||k)+' '+(v>0?'+':'−')+Math.abs(v)).join('、')}</td></tr>`));},
 // 機率
 dollRates(){return table(['稀有度','合計機率','數量'],W.dollRates.map(r=>`<tr><td class="g-${r.tier}">${r.tier}</td><td class="num">${r.rate}%</td><td class="num">${r.count}</td></tr>`));},
 wuhunRates(){return table(['品階','合計機率','數量'],W.wuhunRates.map(r=>`<tr><td class="t-${r.tier}">${r.tier}</td><td class="num">${r.rate}%</td><td class="num">${r.count}</td></tr>`));},
 cardRates(){return table(['稀有度','合計機率','張數'],Object.entries(W.cardRates).map(([g,r])=>`<tr><td class="g-${g}">${g}</td><td class="num">${r.rate}%</td><td class="num">${r.count}</td></tr>`));},
 globalDrops(){return W.globalDrops.map(d=>`${itemLink(d.id)}（${d.p}%）`).join('、');},
 counts(){
  const n=[['道具',W.items.length],['怪物',W.monsters.length],['BOSS',W.monsters.filter(m=>m.boss).length],['地圖',W.maps.length],['技能',W.skills.length],['製作配方',W.recipes.length],['變身卡',W.cards.length],['怪物卡片',W.monsterCards.length],['魔法娃娃',W.dolls.length]];
  return n.map(([k,v])=>`<div class="stat"><b>${num(v)}</b><span>${k}</span></div>`).join('');
 }
};
for(const el of document.querySelectorAll('[data-gen]')){const f=GEN[el.dataset.gen];if(f)el.innerHTML=f();}
for(const el of document.querySelectorAll('[data-built]'))el.textContent=W.built;
for(const el of document.querySelectorAll('[data-source-version]'))el.textContent=W.updateVersion?'・遊戲 '+W.updateVersion:'';
if(location.hash.length>1){const t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(t)t.scrollIntoView();}
// 目錄高亮
const links=[...document.querySelectorAll('.toc a')];
if(links.length&&'IntersectionObserver' in window){
 const io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){links.forEach(a=>a.classList.toggle('on',a.getAttribute('href')==='#'+e.target.id));}},{rootMargin:'-80px 0px -70% 0px'});
 document.querySelectorAll('.article h2[id]').forEach(h=>io.observe(h));
}
})();

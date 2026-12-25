// 作者更新紀錄：資料來自 data/changelog.js（tools/build-changelog.cjs 產生）
(()=>{
const C=window.CHANGELOG,box=document.querySelector('#days'),filters=document.querySelector('#filters'),count=document.querySelector('#count');
if(!C){box.innerHTML='<div class="empty">更新紀錄讀取失敗，請重新整理。</div>';return;}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('zh-TW'),LIMIT=24,OPEN=3;
const url=h=>/\.html/.test(h)?h:'wiki.html#'+encodeURI(h);
const link=(name,hash)=>hash?`<a href="${esc(url(hash))}">${esc(name)}</a>`:esc(name);
const chip=([name,hash,extra])=>hash?`<a class="chip" href="${esc(url(hash))}">${esc(name)}${extra?` <em>${esc(extra)}</em>`:''}</a>`:`<span class="chip gone">${esc(name)}${extra?` <em>${esc(extra)}</em>`:''}</span>`;
const chips=(list,limit=LIMIT)=>`<div class="chips">${list.slice(0,limit).map(chip).join('')}</div>`+(list.length>limit?`<details class="rest"><summary>還有 ${num(list.length-limit)} 個</summary><div class="chips">${list.slice(limit).map(chip).join('')}</div></details>`:'');
const total=groups=>(groups||[]).reduce((n,[,l])=>n+l.length,0);
const week=d=>'日一二三四五六'[new Date(d+'T12:00:00+08:00').getDay()];
const note=parts=>parts.map(p=>typeof p==='string'?esc(p):link(p[0],p[1])).join('');
const plain=parts=>parts.map(p=>typeof p==='string'?p:p[0]).join('');
const hit=(q,text)=>!q||text.toLowerCase().includes(q);
const versions=v=>v.length>1?v[0]+'～'+v.at(-1).replace(/^v\d+/,m=>v[0].startsWith(m)?'':m):v[0];

// 依搜尋與種類留下符合的內容
function pick(day,q,kind){
 const has=k=>!kind||kind===k,groups=list=>(list||[]).map(([l,x])=>[l,x.filter(y=>hit(q,l+y[0]))]).filter(([,x])=>x.length);
 return {d:day.d,v:day.v,
  g:has('note')?day.g.map(g=>({v:g.v,n:g.n.filter(n=>hit(q,plain(n)))})).filter(g=>g.n.length):[],
  add:has('add')?groups(day.add):[],del:has('del')?groups(day.del):[],
  chg:has('chg')?(day.chg||[]).map(([l,x])=>[l,x.map(([t,y])=>[t,hit(q,l+t)?y:y.filter(z=>hit(q,z[0]))]).filter(([,y])=>y.length)]).filter(([,x])=>x.length):[],
  drop:has('chg')?(day.drop||[]).filter(r=>hit(q,[r.i,...r.al||[],...r.dl||[],...r.cl||[]].map(x=>x[0]).join())):[]};
}
const empty=r=>!r.g.length&&!r.add.length&&!r.del.length&&!r.chg.length&&!r.drop.length;
const block=(cls,title,html)=>html?`<section class="up ${cls}"><h3>${title}</h3>${html}</section>`:'';
const byKind=groups=>groups.map(([l,x])=>`<h4>${esc(l)}<small>${num(x.length)}</small></h4>${chips(x)}`).join('');
function dropRow(r){
 const part=(label,n,list)=>n?`<div><b>${label} ${num(n)} 種怪物</b>${list?chips(list,8):''}</div>`:'';
 return `<li><b>${link(...r.i)}</b>${part('新增',r.a,r.al)}${part('移除',r.d,r.dl)}${part('機率改變',r.c,r.cl)}</li>`;
}
function body(r){
 const notes=r.g.map(g=>`<h4>${esc(g.v)}</h4><ul>${g.n.map(n=>`<li>${note(n)}</li>`).join('')}</ul>`).join('');
 const chg=r.chg.map(([l,x])=>{const rows=x.map(([t,y])=>`<li><p>${esc(t)}</p>${chips(y,12)}</li>`),n=x.reduce((s,[,y])=>s+y.length,0);
  return `<h4>${esc(l)}<small>${num(n)}</small></h4>`+(rows.length>6?`<details class="rest"><summary>展開 ${num(n)} 項調整</summary><ul class="chg">${rows.join('')}</ul></details>`:`<ul class="chg">${rows.join('')}</ul>`);}).join('');
 const drops=r.drop.map(dropRow),drop=!drops.length?'':drops.length>4?`<details class="rest"><summary>展開 ${num(drops.length)} 種道具的掉落變動</summary><ul class="chg">${drops.join('')}</ul></details>`:`<ul class="chg">${drops.join('')}</ul>`;
 return block('add','新增',byKind(r.add))+block('del','移除（不再取得）',byKind(r.del))+block('chg','調整',chg)+block('chg','掉落變動',drop)+block('note-list','作者公告',notes);
}
function render(){
 const q=(filters.querySelector('[data-f=q]').value||'').trim().toLowerCase(),kind=filters.querySelector('[data-f=kind]').value,active=!!(q||kind);
 const rows=C.days.map(d=>pick(d,q,kind)).filter(r=>!empty(r)),want=location.hash.slice(1);
 count.textContent='共 '+num(rows.length)+' 天';
 box.innerHTML=rows.map((r,i)=>{
  const n={add:total(r.add),del:total(r.del),note:r.g.reduce((s,g)=>s+g.n.length,0),chg:r.chg.reduce((s,[,x])=>s+x.reduce((m,[,y])=>m+y.length,0),0)+r.drop.length};
  const tags=[n.add&&`<span class="tag green">新增 ${num(n.add)}</span>`,n.del&&`<span class="tag red">移除 ${num(n.del)}</span>`,n.chg&&`<span class="tag gold">調整 ${num(n.chg)}</span>`,n.note&&`<span class="tag">公告 ${num(n.note)}</span>`].filter(Boolean).join(' ');
  return `<details class="day" id="${r.d}"${(active?i<10:i<OPEN)||want===r.d?' open':''}><summary><b>${r.d.replace(/-/g,'/')}（${week(r.d)}）</b><span class="small muted">${esc(versions(r.v))}</span><span class="tags">${tags}</span></summary><div class="day-body"></div></details>`;
 }).join('')||'<div class="empty">找不到符合的更新</div>';
 // 打開時才畫內容，頁面比較快
 const fill=el=>{const target=el.querySelector('.day-body');if(!target.dataset.done){target.dataset.done=1;target.innerHTML=body(rows.find(r=>r.d===el.id));}};
 for(const el of box.querySelectorAll('.day')){if(el.open)fill(el);el.addEventListener('toggle',()=>{if(el.open)fill(el);});}
}
let timer=0;filters.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(render,120);});
const jump=()=>{const el=document.getElementById(location.hash.slice(1));if(el && el.classList.contains('day')){el.open=true;el.scrollIntoView();}};
document.querySelector('[data-version]').textContent=C.version;
render();jump();addEventListener('hashchange',jump);
})();

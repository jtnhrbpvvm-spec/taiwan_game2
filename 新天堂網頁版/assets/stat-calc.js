// 屬性試算：公式照遊戲的 player-growth／player-class-stats／player-ability-rules／native-combat-rules，
// 遊戲更新後跑 tools/check-stat-calc.cjs 核對。職業成長與上限資料在 wiki-data.js 的 statCalc。
(()=>{
const KEYS=['str','dex','con','int','wis','cha'],NAMES={str:'力量',dex:'敏捷',con:'體質',int:'智力',wis:'精神',cha:'魅力'};
const earned=(rule,level)=>Math.max(0,level-rule.from);
// 等級點數從 51 級起每級一點，體質、精神先排（和回憶蠟燭重新配點相同）；萬能藥從喝下的下一級開始影響成長
function growth(rule,role,b){
  const g=rule.growth[role],points=[];
  for(const k of ['con','wis','str','dex','int','cha'])for(let i=0;i<(b.alloc[k]||0);i++)points.push([k,rule.from+1+points.length]);
  for(const k of KEYS)for(let i=0;i<(b.elixir[k]||0);i++)points.push([k,b.elixirLevel]);
  points.sort((x,y)=>x[1]-y[1]);
  const a={...b.initial},hp=[g.startHp,g.startHp,g.startHp],mp=Array(3).fill(g.startMp[a.wis]??g.startMp.at(-1));let at=0;
  for(let level=2;level<=b.level;level++){
    while(at<points.length&&points[at][1]<level)a[points[at++][0]]++;
    const h=Math.max(0,a.con-15)+g.hp,[lo,hi]=g.mp[Math.max(0,Math.min(45,a.wis))];
    [h,h+.5,h+1].forEach((n,i)=>hp[i]=Math.min(g.hpCap,hp[i]+n));
    [lo,(lo+hi)/2,hi].forEach((n,i)=>mp[i]=Math.min(g.mpCap,mp[i]+n));
  }
  return {hp,mp};
}
const total=b=>Object.fromEntries(KEYS.map(k=>[k,b.initial[k]+(b.alloc[k]||0)+(b.elixir[k]||0)]));
const intPower=n=>Math.max(0,Math.floor(n/5)-2);
function saveMana(n){if(n<8)return 0;let v=5;for(let i=8;i<=n;i++)if(i%3===0||i%3===2)v++;return Math.min(30,v);}
const high=n=>n>=45?5:n>=25?Math.trunc((n-15)/10):0;
// 不含裝備、變身、娃娃、卡片與輔助技能的數值
function compute(rule,role,b){
  const {level}=b,a=total(b),g=rule.growth[role],{hp,mp}=growth(rule,role,b),oil=role==='油傘女',meleeStat=oil?a.dex:a.str;
  const divisor=a.dex<10?8:a.dex<13?7:a.dex<16?6:a.dex<18?5:4;
  const mrWis=a.wis<15?0:a.wis>=24?50:[3,3,6,10,15,21,28,37,47][a.wis-15];
  const shield=level+a.wis;
  return {attributes:a,hp,mp,
    hpLevel:[g.hp+Math.max(0,a.con-15),g.hp+Math.max(0,a.con-15)+1],mpLevel:g.mp[Math.min(45,a.wis)],
    hpr:[1,Math.max(1,(level<12?0:a.con<=17?5:6+Math.trunc((a.con-12)/2))+high(a.con))],
    mpr:(a.wis<=9?1:1+Math.trunc((a.wis-5)/5))+high(a.wis),
    ac:10-Math.trunc(level/divisor),mr:Math.trunc(level/2)+mrWis+({王族:10,妖精:25,法師:15}[role]||0),
    melee:(oil?Math.max(0,a.dex-15):Math.max(2,Math.floor(a.str/2)-2))+(role==='騎士'?Math.trunc(level/10):0),
    meleeHit:Math.floor((meleeStat-10)/2),
    ranged:Math.max(2,Math.floor(a.dex/3))+(role==='妖精'?Math.trunc(level/10):0),rangedHit:a.dex<8?-3:a.dex-10,
    magic:intPower(a.int),magicHit:intPower(a.int)*2,critical:10+(a.int>=35?Math.floor((a.int-30)/5):0),
    save:saveMana(a.int),heal:intPower(a.wis)*5,
    kiringku:Math.max(0,1+.09375*(a.int-12)),
    shield,shieldMastery:Math.floor(shield*1.25),
    weight:Math.max(0,1500+Math.floor((a.str+a.con-18)/2)*150),charm:a.cha+6};
}
const num=n=>Number(n).toLocaleString('zh-TW',{maximumFractionDigits:0}),signed=n=>(n>=0?'+':'−')+num(Math.abs(n));
const span=v=>v[0]===v[1]?num(v[0]):num(v[0])+'～'+num(v[1]);
const grown=v=>`約 ${num(v[1])}<small>${num(v[0])}～${num(v[2])}</small>`;
// [欄位, 名稱, 受哪項影響, 顯示, 取差值的數字, 差值單位, 限定職業]
const ROWS=[
  ['hp','最大 HP','體質',grown,v=>v[1],''],['mp','最大 MP','精神',grown,v=>v[1],''],
  ['hpLevel','每升 1 級的 HP','體質',span,v=>v[1],''],['mpLevel','每升 1 級的 MP','精神',span,v=>(v[0]+v[1])/2,''],
  ['hpr','HP 自然恢復（每次）','體質',span,v=>v[1],''],['mpr','MP 自然恢復（每次）','精神',num,v=>v,''],
  ['ac','防禦 AC（越低越好）','敏捷',v=>String(v).replace('-','−'),v=>v,''],['mr','魔防','精神',v=>v+'%',v=>v,'%'],
  ['melee','近距離傷害','力量',signed,v=>v,''],['meleeHit','近距離命中','力量',signed,v=>v,''],
  ['ranged','遠距離傷害','敏捷',signed,v=>v,''],['rangedHit','遠距離命中','敏捷',signed,v=>v,''],
  ['magic','魔攻','智力',num,v=>v,''],['magicHit','魔法命中修正','智力',v=>signed(v)+'%',v=>v,'%'],
  ['critical','魔法爆擊率','智力',v=>v+'%',v=>v,'%'],['save','MP 消耗減少','智力',v=>v+'%',v=>v,'%'],
  ['kiringku','奇古獸傷害倍率','智力',v=>'× '+v.toFixed(2),v=>v*100,'%','幻術師'],
  ['heal','治癒量加成','精神',v=>signed(v)+'%',v=>v,'%'],
  ['shield','張傘護身護盾','精神',num,v=>v,'','油傘女'],['shieldMastery','張傘護身（學會傘心不破）','精神',num,v=>v,'','油傘女'],
  ['weight','負重上限','力量、體質',num,v=>v,''],['charm','寵物與召喚可用魅力','魅力',num,v=>v,'']
];
const rowsOf=role=>ROWS.filter(r=>!r[6]||r[6]===role).map(r=>role==='油傘女'&&/^melee/.test(r[0])?[r[0],r[1]+'（持傘）','敏捷',...r.slice(3)]:r);
const delta=(row,x,y)=>row[4](y[row[0]])-row[4](x[row[0]]);
const showDelta=(row,d)=>{const n=Math.round(d*10)/10;return n?(n>0?'+':'−')+Math.abs(n).toLocaleString('zh-TW')+row[5]:'';};
// 再加幾點才會有變化、變多少（總 HP／MP 看「每升 1 級」）
function next(rule,role,b,key){
  const now=compute(rule,role,b),max=rule.stat-now.attributes[key];
  for(let n=1;n<=max;n++){
    const then=compute(rule,role,{...b,initial:{...b.initial,[key]:b.initial[key]+n}});
    const list=rowsOf(role).filter(r=>!['hp','mp'].includes(r[0])).map(r=>[r,showDelta(r,delta(r,now,then))]).filter(x=>x[1]);
    if(list.length)return {n,list};
  }
  return null;
}
const MAIN={王族:['str','con','dex'],騎士:['str','con'],妖精:['dex','con'],法師:['int','wis'],黑妖:['str','dex','con'],龍騎士:['str','con'],幻術師:['int','wis','con'],戰士:['str','con'],油傘女:['dex','con']};
function defaults(rule,role,base){
  const s={...base};let left=rule.total-KEYS.reduce((n,k)=>n+s[k],0);
  for(const k of [...(MAIN[role]||[]),...KEYS]){const n=Math.min(left,rule.max-s[k]);s[k]+=n;left-=n;}
  return s;
}
const zero=()=>Object.fromEntries(KEYS.map(k=>[k,0])),sum=o=>KEYS.reduce((n,k)=>n+o[k],0);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,Math.trunc(Number(n))||0));
// 依遊戲限制收斂：等級點數不超過等級−50、每項配點到 35；萬能藥共 10 瓶、每項到 45
function limit(rule,b,role){
  b.level=clamp(b.level,1,rule.maxLevel);b.elixirLevel=clamp(b.elixirLevel,rule.elixirMin,rule.maxLevel);
  for(const k of KEYS)b.initial[k]=clamp(b.initial[k],role==='油傘女'&&k==='dex'?16:rule.min,rule.max);
  const trim=(o,cap,room)=>{for(const k of KEYS)o[k]=clamp(o[k],0,Math.max(0,room(k)));let over=sum(o)-cap;for(const k of [...KEYS].reverse()){const n=Math.min(Math.max(0,over),o[k]);o[k]-=n;over-=n;}};
  trim(b.alloc,earned(rule,b.level),k=>rule.alloc-b.initial[k]);
  trim(b.elixir,b.level<rule.elixirMin?0:rule.elixir,k=>rule.stat-b.initial[k]-b.alloc[k]);
  return b;
}
let saved=null;
function render(el,W){
  const rule=W.statCalc,roles=Object.keys(W.classes);
  const fresh=(role,level=60)=>({role,level,elixirLevel:50,initial:defaults(rule,role,W.classes[role].base),alloc:zero(),elixir:zero()});
  const b=saved||=fresh(roles[0]);
  const step=(group,k,n,label,name)=>`<button type="button" data-g="${group}" data-k="${k}" data-n="${n}" aria-label="${name}">${label}</button>`;
  const field=(group,k,name)=>`<input type="number" inputmode="numeric" data-g="${group}" data-k="${k}" aria-label="${name}">`;
  el.innerHTML=`<div class="sc">
  <p class="muted">50 級以後每升 1 級得到 1 點屬性點。選職業、輸入等級，再按 ＋ 配點，就能看到每項數值增加多少。</p>
  <div class="sc-top">
    <label>職業<select data-o="role">${roles.map(r=>`<option>${r}</option>`).join('')}</select></label>
    <label>等級<span><input type="range" min="1" max="${rule.maxLevel}" data-o="level" aria-label="等級滑桿"><input type="number" inputmode="numeric" min="1" max="${rule.maxLevel}" data-o="level" aria-label="等級"></span></label>
    <label>萬能藥在幾級喝<input type="number" inputmode="numeric" min="${rule.elixirMin}" max="${rule.maxLevel}" data-o="elixirLevel"></label>
    <button type="button" class="btn" data-o="clear">配點歸零</button>
  </div>
  <div class="sc-left" aria-live="polite"></div>
  <div class="sc-stats">${KEYS.map(k=>`<section data-stat="${k}"><header><b>${NAMES[k]}</b><strong></strong></header>
    <div class="sc-line"><span>創角</span>${field('initial',k,NAMES[k]+'創角值')}</div>
    <div class="sc-line"><span>配點</span>${step('alloc',k,-1,'−',NAMES[k]+'配點減 1')}${field('alloc',k,NAMES[k]+'配點')}${step('alloc',k,1,'＋',NAMES[k]+'配點加 1')}${step('alloc',k,10,'＋10',NAMES[k]+'配點加 10')}</div>
    <div class="sc-line"><span>萬能藥</span>${step('elixir',k,-1,'−',NAMES[k]+'萬能藥減 1')}${field('elixir',k,NAMES[k]+'萬能藥瓶數')}${step('elixir',k,1,'＋',NAMES[k]+'萬能藥加 1')}</div>
    <p></p></section>`).join('')}</div>
  <h2>數值變化</h2>
  <div class="tbl-wrap"><table class="sc-table"><thead><tr><th>數值</th><th>影響屬性</th><th class="num">未配點</th><th class="num">配點後</th><th class="num">增加</th></tr></thead><tbody></tbody></table></div>
  <ul class="small muted">
    <li>不含裝備、變身、娃娃、卡片、武魂與輔助技能。「未配點」是同等級、只有創角值的角色。</li>
    <li>HP 與 MP 升級時會隨機增加，所以列出平均與最低～最高。體質、精神只影響加點之後的升級，這裡以體質、精神先點來算，和<a href="guide.html#reset">回憶蠟燭重新配點</a>相同；如果較晚才點，HP、MP 會比較少。</li>
    <li>每隻出戰寵物占用 6 點魅力，最多出戰 3 隻。</li>
    <li>每點魔攻讓攻擊魔法傷害增加 5%。傷害、命中是固定加成，實際結果還要看武器與怪物防禦。</li>
    <li>上限：自行配點每項最高 ${rule.alloc}，加上萬能藥每項最高 ${rule.stat}，萬能藥每個角色最多 ${rule.elixir} 瓶。角色最高 ${rule.maxLevel} 級。</li>
  </ul></div>`;
  const q=s=>el.querySelector(s),all=s=>el.querySelectorAll(s);
  function update(){
    limit(rule,b,b.role);
    for(const i of all('input[data-o],select[data-o]'))i.value=b[i.dataset.o];
    for(const i of all('input[data-g]'))i.value=b[i.dataset.g][i.dataset.k];
    const have=earned(rule,b.level),left=have-sum(b.alloc),bottles=b.level<rule.elixirMin?0:rule.elixir-sum(b.elixir),start=sum(b.initial);
    q('.sc-left').innerHTML=`<span>剩餘屬性點 <b>${left}</b>／${have}</span><span>剩餘萬能藥 <b>${bottles}</b>／${rule.elixir} 瓶</span><span class="${start===rule.total?'':'sc-bad'}">創角六項合計 <b>${start}</b>／${rule.total}</span>`
      +(start===rule.total?'':`<em>遊戲創角六項合計固定是 ${rule.total}，請再調整創角值。</em>`)+(have?'':`<em>${rule.from+1} 級才有第 1 點屬性點。</em>`);
    const cur=total(b);
    for(const k of KEYS){
      const box=q(`[data-stat="${k}"]`),full=b.initial[k]+b.alloc[k]>=rule.alloc;
      box.querySelector('strong').textContent=cur[k];
      for(const btn of box.querySelectorAll('button')){
        const up=+btn.dataset.n>0;
        btn.disabled=btn.dataset.g==='alloc'?(up?!left||full||cur[k]>=rule.stat:!b.alloc[k]):(up?!bottles||cur[k]>=rule.stat:!b.elixir[k]);
      }
      const hint=next(rule,b.role,b,k),p=box.querySelector('p');
      p.innerHTML=(full&&hint?`<em>配點已達 ${rule.alloc}，只能再喝萬能藥。</em>`:'')+(hint?`再 ${hint.n} 點：${hint.list.map(([r,d])=>r[1].replace('（越低越好）','')+' '+d).join('、')}`:'已達上限，沒有更多加成。');
    }
    const before=compute(rule,b.role,{...b,alloc:zero(),elixir:zero()}),after=compute(rule,b.role,b);
    q('.sc-table tbody').innerHTML=rowsOf(b.role).map(r=>{const d=showDelta(r,delta(r,before,after));return `<tr${d?' class="sc-up"':''}><td>${r[1]}</td><td>${r[2]}</td><td class="num">${r[3](before[r[0]])}</td><td class="num">${r[3](after[r[0]])}</td><td class="num">${d||'—'}</td></tr>`;}).join('');
  }
  // 直接輸入數字：只補到剩餘點數為止，不動其他項目
  function set(group,k,value){
    const o=b[group],old=o[k];
    if(group==='alloc')value=Math.min(value,old+earned(rule,b.level)-sum(o),rule.alloc-b.initial[k],rule.stat-b.initial[k]-b.elixir[k]);
    if(group==='elixir')value=Math.min(value,old+rule.elixir-sum(o),rule.stat-b.initial[k]-b.alloc[k]);
    o[k]=Math.max(0,Math.trunc(value)||0);update();
  }
  const root=q('.sc');
  root.addEventListener('click',e=>{
    const t=e.target.closest('button');if(!t)return;
    if(t.dataset.o==='clear'){b.alloc=zero();b.elixir=zero();update();}
    else if(t.dataset.g)set(t.dataset.g,t.dataset.k,b[t.dataset.g][t.dataset.k]+ +t.dataset.n);
  });
  root.addEventListener('input',e=>{if(e.target.type==='range'){b.level=+e.target.value;update();}});
  root.addEventListener('change',e=>{
    const t=e.target,d=t.dataset;
    if(d.o==='role'){Object.assign(b,fresh(t.value,b.level),{elixirLevel:b.elixirLevel});update();}
    else if(d.o){b[d.o]=+t.value;update();}
    else if(d.g)set(d.g,d.k,+t.value);
  });
  update();
}
const api={KEYS,compute,earned,limit,defaults,next,render};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.StatCalc=api;
})();

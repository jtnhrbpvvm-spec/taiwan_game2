

// ════════════════════════════════════════════════
//  技能定義
// ════════════════════════════════════════════════
// 輔助狀態（buff）資料庫：藥水類 buff ＋ 遊戲 DB.skills 中所有帶持續時間的 buff 技能（00-game-data.js 由遊戲匯出）
// n=名稱 dur=預設持續秒數 mp=MP消耗 d=屬性加成 haste=是否加速類 msg=施放提示文字
const BUFF_SKILL_DB = GAME_BUFFS;

function makeTiers(arr){
  return [...new Set(arr.map(s=>s.lv))].sort((a,b)=>a-b).map(lv=>({
    lv, label:`Lv ${lv} 解鎖`,
    skills: arr.filter(s=>s.lv===lv)
  }));
}

// 各職業可學技能：以遊戲本身的 skillReqLv() 判定規則逐職業產生（含劍士）
const SKILL_CLASSES = GAME_CLASSES.map(([cls, name]) => ({ cls, name, tiers: makeTiers(GAME_CLASS_SKILLS[cls] || []) }));

// 技能 id → 名稱：涵蓋遊戲全部技能（含授予技能、遺物觸發技能）
const SKILL_MAP = {};
Object.keys(GAME_SKILLS).forEach(id => { SKILL_MAP[id] = GAME_SKILLS[id].n; });

let _skillTab = 'all';

function switchSkillTab(cls, el){
  _skillTab = cls;
  document.querySelectorAll('.skill-filter-btn').forEach(t=>t.classList.remove('active'));
  el.classList.add('active');
  renderSkillPanel();
}

// ════════════════════════════════════════════════
//  技能面板渲染
// ════════════════════════════════════════════════
function renderSkillPanel(){
  const learned   = new Set(G.p.skills || []);
  const q         = (document.getElementById('skillSearch')?.value || '').toLowerCase().trim();
  const container = document.getElementById('skillContent');
  if(!container) return;

  const ICON = {
    mage:'🔮',knight:'🛡️',elf:'🌿',dark:'🌑',
    royal:'👑',dragon:'🐉',illusion:'🎭',warrior:'⚔️',fencer:'🗡️'
  };

  const classes = _skillTab === 'all'
    ? SKILL_CLASSES
    : SKILL_CLASSES.filter(c=>c.cls===_skillTab);

  let html = '';
  classes.forEach(cls => {
    let tierHtml = '';
    cls.tiers.forEach(tier => {
      const filtered = tier.skills.filter(s =>
        !q || s.n.includes(q) || s.id.toLowerCase().includes(q)
      );
      if(!filtered.length) return;
      tierHtml += `
        <div class="skill-tier-block">
          <div class="skill-tier-header">${tier.label}</div>
          <div class="skill-grid">
            ${filtered.map(s=>skillCardHTML(s,learned)).join('')}
          </div>
        </div>`;
    });
    if(!tierHtml) return;
    html += `
      <div class="skill-class-block">
        <div class="skill-class-title">${ICON[cls.cls]||''} ${cls.name}</div>
        ${tierHtml}
      </div>`;
  });

  container.innerHTML = html ||
    '<div style="color:var(--text3);padding:20px">找不到符合的技能</div>';
}

function skillCardHTML(s, learned){
  const sel = learned.has(s.id);
  return `
    <div class="skill-card ${sel?'selected':''}"
         onclick="toggleSkill(this,'${s.id}')">
      <input type="checkbox" ${sel?'checked':''}
             onclick="event.stopPropagation();toggleSkill(this.closest('.skill-card'),'${s.id}')">
      <div class="skill-card-info">
        <div class="skill-card-name">${s.n}</div>
        <div class="skill-card-id">${s.id}</div>
      </div>
    </div>`;
}

function toggleSkill(el, id){
  if(!G.p.skills) G.p.skills = [];
  const idx = G.p.skills.indexOf(id);
  if(idx === -1){
    G.p.skills.push(id);
    el.classList.add('selected');
    const cb = el.querySelector('input[type=checkbox]');
    if(cb) cb.checked = true;
  } else {
    G.p.skills.splice(idx, 1);
    el.classList.remove('selected');
    const cb = el.querySelector('input[type=checkbox]');
    if(cb) cb.checked = false;
  }
}

function skillSelectAll(){
  document.querySelectorAll('#skillContent .skill-card').forEach(card => {
    const id = card.querySelector('.skill-card-id')?.textContent;
    if(!id) return;
    if(!G.p.skills) G.p.skills = [];
    if(!G.p.skills.includes(id)) G.p.skills.push(id);
    card.classList.add('selected');
    const cb = card.querySelector('input[type=checkbox]');
    if(cb) cb.checked = true;
  });
  toast('已全選（目前分頁）', 'ok');
}

function skillClearAll(){
  document.querySelectorAll('#skillContent .skill-card').forEach(card => {
    const id = card.querySelector('.skill-card-id')?.textContent;
    if(!id) return;
    if(G.p.skills){
      const idx = G.p.skills.indexOf(id);
      if(idx !== -1) G.p.skills.splice(idx, 1);
    }
    card.classList.remove('selected');
    const cb = card.querySelector('input[type=checkbox]');
    if(cb) cb.checked = false;
  });
  toast('已全清（目前分頁）', 'info');
}

// ════════════════════════════════════════════════
//  輔助狀態（buff）面板
// ════════════════════════════════════════════════
function _buffDescribe(sk){
  const labelMap = {
    str:'力量', dex:'敏捷', con:'體質', int:'智力', wis:'精神', cha:'魅力',
    ac:'防禦', mhp:'最大HP', mmp:'最大MP', mpR:'MP回復',
    extraDmg:'額外傷害', extraHit:'額外命中', meleeDmg:'近戰傷害', er:'閃避'
  };
  const parts = [];
  if(sk.d){
    Object.keys(sk.d).forEach(k=>{
      const v = sk.d[k];
      const label = labelMap[k] || k;
      parts.push(`${label}${v>=0?'+':''}${v}`);
    });
  }
  if(sk.haste) parts.push('加速');
  if(sk.summon) parts.push('召喚/持續維持效果');
  let desc = parts.join('、');
  if(!desc && sk.msg) desc = sk.msg;
  return desc;
}
function renderBuffPanel(){
  const container = document.getElementById('buffContent');
  if(!container) return;
  if(!G.p.buffs) G.p.buffs = {};
  const q = (document.getElementById('buffSearch')?.value || '').toLowerCase().trim();
  const ids = Object.keys(BUFF_SKILL_DB).sort((a,b)=>BUFF_SKILL_DB[a].n.localeCompare(BUFF_SKILL_DB[b].n,'zh-Hant'));
  const filtered = ids.filter(id=>{
    if(!q) return true;
    return BUFF_SKILL_DB[id].n.toLowerCase().includes(q) || id.toLowerCase().includes(q);
  });
  container.innerHTML = `<div class="buff-grid">${filtered.map(buffCardHTML).join('')}</div>` ||
    '<div style="color:var(--text3);padding:20px">找不到符合的輔助狀態</div>';
}
function buffCardHTML(id){
  const sk = BUFF_SKILL_DB[id];
  const cur = (G.p.buffs && G.p.buffs[id]) || 0;
  const desc = _buffDescribe(sk);
  return `
    <div class="buff-card ${cur>0?'active':''}" id="buffcard_${id}">
      <div class="buff-card-name">${sk.n}</div>
      <div class="buff-card-id">${id}　預設 ${sk.dur||0} 秒</div>
      ${desc ? `<div class="buff-card-desc">${desc}</div>` : ''}
      <div class="buff-card-row">
        <input type="number" min="0" id="buffval_${id}" value="${cur||''}" placeholder="0"
               onchange="buffValueChange('${id}',this.value)">
        <button onclick="buffApplyDefault('${id}')">套用預設</button>
        <button onclick="buffClearOne('${id}')">清除</button>
      </div>
    </div>`;
}
function buffValueChange(id, val){
  if(!G.p.buffs) G.p.buffs = {};
  const n = Math.max(0, parseInt(val) || 0);
  if(n > 0) G.p.buffs[id] = n;
  else delete G.p.buffs[id];
  const card = document.getElementById('buffcard_'+id);
  if(card) card.classList.toggle('active', n > 0);
}
function buffApplyDefault(id){
  const sk = BUFF_SKILL_DB[id];
  if(!sk) return;
  if(!G.p.buffs) G.p.buffs = {};
  G.p.buffs[id] = sk.dur || 0;
  const input = document.getElementById('buffval_'+id);
  if(input) input.value = sk.dur || 0;
  const card = document.getElementById('buffcard_'+id);
  if(card) card.classList.toggle('active', (sk.dur||0) > 0);
}
function buffClearOne(id){
  if(G.p.buffs) delete G.p.buffs[id];
  const input = document.getElementById('buffval_'+id);
  if(input) input.value = '';
  const card = document.getElementById('buffcard_'+id);
  if(card) card.classList.remove('active');
}
function buffApplyAllDefault(){
  const rawVal = (document.getElementById('buffApplyAllVal')?.value || '').trim();
  const customVal = rawVal === '' ? null : Math.max(0, parseInt(rawVal) || 0);
  const msg = customVal === null
    ? '確定將目前列出的所有輔助狀態套用「各自預設」持續時間？'
    : `確定將目前列出的所有輔助狀態都套用為 ${customVal} 秒？`;
  if(!confirm(msg)) return;
  if(!G.p.buffs) G.p.buffs = {};
  const q = (document.getElementById('buffSearch')?.value || '').toLowerCase().trim();
  Object.keys(BUFF_SKILL_DB).forEach(id=>{
    const sk = BUFF_SKILL_DB[id];
    if(q && !sk.n.toLowerCase().includes(q) && !id.toLowerCase().includes(q)) return;
    G.p.buffs[id] = customVal === null ? (sk.dur || 0) : customVal;
  });
  renderBuffPanel();
  toast(customVal === null ? '已套用預設持續時間' : `已全部套用為 ${customVal} 秒`, 'ok');
}
function buffClearAll(){
  if(!confirm('確定清除目前角色所有輔助狀態？')) return;
  G.p.buffs = {};
  renderBuffPanel();
  toast('已清除所有輔助狀態', 'info');
}

// ── 授予技能
function renderGrantedSkillList(){
  const container = document.getElementById('grantedSkillList');
  if(!container) return;
  const list = G.p.grantedSkills || [];
  container.innerHTML = list.map((id,i) => `
    <div style="display:flex;align-items:center;gap:4px;
                background:var(--bg4);border:1px solid var(--border);
                border-radius:4px;padding:3px 8px;font-size:12px">
      <span style="color:var(--accent2)">${SKILL_MAP[id]||id}</span>
      <span style="color:var(--text3);font-size:10px">${id}</span>
      <button class="btn btn-danger btn-sm" style="padding:1px 5px;font-size:11px"
              onclick="removeGrantedSkill(${i})">✕</button>
    </div>`).join('');
}

function addGrantedSkill(){
  const id = document.getElementById('grantedSkillInput')?.value.trim();
  if(!id){ toast('請輸入技能 ID', 'err'); return; }
  if(!G.p.grantedSkills) G.p.grantedSkills = [];
  if(G.p.grantedSkills.includes(id)){ toast('已存在', 'warn'); return; }
  G.p.grantedSkills.push(id);
  document.getElementById('grantedSkillInput').value = '';
  renderGrantedSkillList();
  toast('已新增授予技能：' + (SKILL_MAP[id]||id), 'ok');
}

function removeGrantedSkill(idx){
  G.p.grantedSkills.splice(idx, 1);
  renderGrantedSkillList();
}

function clearGrantedSkills(){
  G.p.grantedSkills = [];
  renderGrantedSkillList();
  toast('已清空授予技能', 'info');
}
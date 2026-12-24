

// ════════════════════════════════════════════════
//  寵物面板
// ════════════════════════════════════════════════
// 寵物圖鑑（型態下拉選單用；uid/lv/exp/hp/mp 等對應存檔 pets[] 結構）
// 寵物型態清單：由遊戲 PET_BOOK 依階級分組（00-game-data.js）
const PET_FORM_LIST = GAME_PET_FORMS;

function _genPetUid(){
  return Math.random().toString(36).slice(2, 11);
}

function newPetTemplate(){
  return {
    uid: _genPetUid(), form:'哈士奇', lv:5, exp:0, expReqV:3,
    mhp:50, mmp:5, hp:50, mp:5,
    outOwner:null, outSlot:null, outV:0, eqV:0, potPct:0,
    name:'', locked:false,
  };
}

function addPet(){
  if(!G.pets) G.pets = [];
  G.pets.push(newPetTemplate());
  renderPetList();
  toast('已新增寵物', 'ok');
}

function removePet(idx){
  if(!confirm(`確定刪除寵物 ${idx+1}？`)) return;
  G.pets.splice(idx, 1);
  renderPetList();
  toast('已刪除寵物', 'info');
}

function clearPets(){
  if(!confirm('確定清空全部寵物？')) return;
  G.pets = [];
  renderPetList();
  toast('已清空寵物', 'info');
}

function petFieldChange(idx, field, val){
  if(!G.pets[idx]) return;
  G.pets[idx][field] = val;
}

function petMaxHpMp(idx){
  if(!G.pets[idx]) return;
  const p = G.pets[idx];
  p.hp = p.mhp||0; p.mp = p.mmp||0;
  const eh=document.getElementById(`pt_${idx}_hp`);
  const em=document.getElementById(`pt_${idx}_mp`);
  if(eh) eh.value=p.hp;
  if(em) em.value=p.mp;
  toast(`寵物 ${idx+1} HP/MP 已補滿`, 'ok');
}

function petFormOptionsHtml(cur){
  const known = Object.values(PET_FORM_LIST).some(list => list.includes(cur));
  return (cur && !known ? `<option value="${cur}" selected>（存檔原值）${cur}</option>` : '') + Object.entries(PET_FORM_LIST).map(([grp, forms]) => `
    <optgroup label="${grp}">
      ${forms.map(f=>`<option value="${f}" ${cur===f?'selected':''}>${f}</option>`).join('')}
    </optgroup>`).join('');
}

// 寵物身上的裝備：pets[].eq = { wpn, arm }，只存 { id, uid, en, 祝福／遠古／屬性／鎖定 }；eqV 是裝備最後變更時間（遊戲用它判斷哪份較新）
const PET_GEAR = { wpn: { slot:'petwpn', n:'寵物武器' }, arm: { slot:'petarm', n:'寵物防具' } };
function petGearChange(idx, key, field, val){
  const p = G.pets[idx]; if(!p) return;
  const cur = p.eq && p.eq[key];
  if(field === 'id'){
    if(!val){ if(cur) delete p.eq[key]; else return; }
    else { if(!p.eq) p.eq = {}; p.eq[key] = { id: val, uid: genUID(), en: cur ? cur.en || 0 : 0 }; }
  } else {
    if(!cur) return;
    cur.en = Math.max(0, Math.min(99, parseInt(val) || 0));
  }
  p.eqV = Math.max(Date.now() * 1024, (Number(p.eqV) || 0) + 1);   // 與遊戲 _petNowStamp 同單位
  renderPetList();
}
function petGearHtml(p, i){
  return Object.entries(PET_GEAR).map(([k, g]) => {
    const cur = p.eq && p.eq[k], ids = Object.keys(ITEM_DB).filter(id => ITEM_DB[id].slot === g.slot);
    if(cur && !ids.includes(cur.id)) ids.unshift(cur.id);
    return `
        <div class="form-row">
          <span class="form-label">${g.n}</span>
          <span><select id="pt_${i}_eq_${k}" style="width:150px" onchange="petGearChange(${i},'${k}','id',this.value)">
            <option value="">── 無 ──</option>
            ${ids.map(id => `<option value="${id}" ${cur && cur.id === id ? 'selected' : ''}>${getItemName(id)}</option>`).join('')}
          </select>
          + <input type="number" id="pt_${i}_eq_${k}_en" value="${cur ? cur.en || 0 : 0}" min="0" max="99" style="width:52px" ${cur ? '' : 'disabled'}
                 onchange="petGearChange(${i},'${k}','en',this.value)"></span>
        </div>`;
  }).join('');
}

// ── 寵物列表渲染
function renderPetList(){
  const container = document.getElementById('petList');
  if(!container) return;
  const list = G.pets || [];

  if(!list.length){
    container.innerHTML = `
      <div style="color:var(--text3);padding:24px;text-align:center;
                  border:1px dashed var(--border);border-radius:8px">
        尚無寵物，點擊「新增寵物」開始
      </div>`;
    return;
  }

  container.innerHTML = list.map((p, i) => `
    <div class="partner-card" id="petcard_${i}">
      <div class="partner-card-header">
        <span class="partner-badge">#${i+1}</span>
        <span style="font-weight:bold;color:var(--partner)">${p.form||'未知型態'}</span>
        <span style="color:var(--text3);font-size:12px">
          ${p.name ? `「${p.name}」` : ''} Lv.${p.lv||1}
          ${p.outSlot!=null ? ' · 出戰中' : ''}
          ${p.locked ? ' · 🔒鎖定' : ''}
        </span>
        <button class="btn btn-danger btn-sm" style="margin-left:auto"
                onclick="removePet(${i})">🗑 刪除</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div class="form-row">
          <span class="form-label">型態</span>
          <select id="pt_${i}_form" style="width:150px"
                  onchange="petFieldChange(${i},'form',this.value)">
            ${petFormOptionsHtml(p.form)}
          </select>
        </div>
        <div class="form-row">
          <span class="form-label">暱稱</span>
          <input type="text" id="pt_${i}_name" value="${p.name||''}" style="width:120px"
                 onchange="petFieldChange(${i},'name',this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">等級</span>
          <input type="number" id="pt_${i}_lv" value="${p.lv||1}"
                 min="1" max="9999" style="width:80px"
                 onchange="petFieldChange(${i},'lv',+this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">經驗值</span>
          <input type="number" id="pt_${i}_exp" value="${p.exp||0}"
                 min="0" style="width:100px"
                 onchange="petFieldChange(${i},'exp',+this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">HP</span>
          <input type="number" id="pt_${i}_hp" value="${p.hp||0}" style="width:80px"
                 onchange="petFieldChange(${i},'hp',+this.value)">
          <span style="color:var(--text3);font-size:12px">/</span>
          <input type="number" id="pt_${i}_mhp" value="${p.mhp||0}" style="width:80px"
                 onchange="petFieldChange(${i},'mhp',+this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">MP</span>
          <input type="number" id="pt_${i}_mp" value="${p.mp||0}" style="width:80px"
                 onchange="petFieldChange(${i},'mp',+this.value)">
          <span style="color:var(--text3);font-size:12px">/</span>
          <input type="number" id="pt_${i}_mmp" value="${p.mmp||0}" style="width:80px"
                 onchange="petFieldChange(${i},'mmp',+this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">生命低於%喝水</span>
          <input type="number" id="pt_${i}_potPct" value="${p.potPct||0}"
                 min="0" max="100" style="width:80px"
                 onchange="petFieldChange(${i},'potPct',+this.value)">
        </div>
        <div class="form-row">
          <span class="form-label">出戰欄位</span>
          <input type="text" id="pt_${i}_outSlot" value="${p.outSlot==null?'':p.outSlot}"
                 placeholder="留空=未出戰" style="width:100px"
                 onchange="petFieldChange(${i},'outSlot',this.value===''?null:this.value)">
        </div>
        ${petGearHtml(p, i)}
        <div class="form-row">
          <label class="eq-flag">
            <input type="checkbox" id="pt_${i}_locked" ${p.locked?'checked':''}
                   onchange="petFieldChange(${i},'locked',this.checked)">
            鎖定（防止誤放生）
          </label>
        </div>
      </div>
      <div class="form-row" style="margin-top:8px">
        <button class="btn btn-sm btn-accent" onclick="petMaxHpMp(${i})">💊 補滿HP/MP</button>
      </div>
    </div>`).join('');
}
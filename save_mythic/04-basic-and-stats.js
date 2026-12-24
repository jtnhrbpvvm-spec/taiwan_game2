

// ════════════════════════════════════════════════
//  基本資料面板
// ════════════════════════════════════════════════
function gameModeToStr(classic){ return classic ? 'classic' : 'normal'; }

// 下拉選單：保留存檔中編輯器不認得的值（不可弄丟資料）
function _ensureOption(sel, v, label){
  if(!sel || v == null || v === '') return;
  if(![...sel.options].some(o => o.value === String(v))){
    const o = document.createElement('option');
    o.value = String(v); o.textContent = label || ('（存檔原值）' + v);
    sel.appendChild(o);
  }
}
function _buildLastMapOptions(cur){
  const sel = document.getElementById('f_lastmap');
  if(!sel) return;
  const CAT = { village:'村莊', wild:'野外', dungeon:'地監', special:'特殊', tower:'傲慢之塔', dominance:'支配之塔', underground:'傲慢地下神殿', rift:'時空裂痕', pirate_island:'海賊島' };
  let html = '<option value="">── 無 ──</option>';
  GAME_MAP_CATS.forEach(c => {
    html += `<optgroup label="${CAT[c.k] || c.k}">` + c.maps.map(m => `<option value="${m.v}">${m.t}</option>`).join('') + '</optgroup>';
  });
  sel.innerHTML = html;
  _ensureOption(sel, cur);
}
function _buildMasteryOptions(cur){
  const sel = document.getElementById('f_mastery');
  if(!sel) return;
  let html = '<option value="">── 無 ──</option>';
  GAME_CLASSES.forEach(([cls, name]) => {
    const list = GAME_MASTERY[cls] || [];
    if(!list.length) return;
    html += `<optgroup label="${name}">` + list.map(m => `<option value="${m.id}">${m.n}</option>`).join('') + '</optgroup>';
  });
  sel.innerHTML = html;
  _ensureOption(sel, cur);
}

function loadBasicUI(){
  const p = G.p;
  _buildLastMapOptions(p.lastBattleMap);
  _buildMasteryOptions(p.mastery);
  _ensureOption(document.getElementById('f_cls'), p.cls);
  _ensureOption(document.getElementById('f_avatar'), p.avatar);
  setVal('f_name',    p.name           || '');
  setVal('f_cls',     p.cls            || 'mage');
  setVal('f_avatar',  p.avatar         || '女法師');
  setVal('f_lv',      p.lv             || 1);
  setVal('f_exp',     p.exp            || 0);
  setVal('f_align',   p.alignmentValue ?? 0);
  setVal('f_hp',      p.hp             || 0);
  setVal('f_mhp',     p.mhp            || 0);
  setVal('f_mp',      p.mp             || 0);
  setVal('f_mmp',     p.mmp            || 0);
  setVal('f_gold',    p.gold           || 0);
  setVal('f_bonus',   p.bonus          || 0);
  setVal('f_trial',   p.trialStage     ?? 0);
  setVal('f_flame',   p.flameAffinity  ?? 0);
  setVal('f_diamonds', G.diamonds ?? 0);
  setVal('f_enseed', p.enSeed || '(尚未產生，舊存檔會由名稱+職業推算)');
  setVal('f_lastmap', p.lastBattleMap  || '');
  // 精通
  setVal('f_mastery',          p.mastery          || '');
  setVal('f_masteryChangeCnt', p.masteryChangeCnt || 0);
  _ensureOption(document.getElementById('f_masteryQuest'), p.masteryQuest);
  setVal('f_masteryQuest',     p.masteryQuest     || '');
  // checkbox / 模式
  setVal('f_gameMode', gameModeToStr(p.classicMode || false));
  setBool('f_sherine',          p.sherineWorld    || false);
  setBool('f_prideBeatJenis',   p.prideBeatJenis  || false);
  setBool('f_demonTempleOpen',  p.demonTempleOpen || false);
}

// 只寫入「有值」的數字欄位；原本存檔沒有該欄位而畫面維持 0 時不新增（匯出時另有三方合併保護原始資料）
function _num(id, def){ const v = getNum(id, def); return v; }
function saveBasicToG(){
  const p = G.p;
  p.name             = getStr('f_name') || null;
  p.cls              = getStr('f_cls');
  p.avatar           = getStr('f_avatar');
  p.lv               = Math.max(1, Math.min(100, getNum('f_lv', 1)));
  p.exp              = Math.max(0, getNum('f_exp'));
  p.alignmentValue   = Math.max(-32768, Math.min(32767, getNum('f_align', 0)));
  p.mhp              = Math.max(1, _getDec('f_mhp', 1));
  p.mmp              = Math.max(0, _getDec('f_mmp', 0));
  p.hp               = Math.max(0, Math.min(p.mhp, _getDec('f_hp', 0)));
  p.mp               = Math.max(0, Math.min(p.mmp, _getDec('f_mp', 0)));
  p.gold             = Math.max(0, getNum('f_gold'));
  p.bonus            = Math.max(0, getNum('f_bonus'));
  p.trialStage       = getNum('f_trial');
  p.flameAffinity    = getNum('f_flame');
  G.diamonds         = Math.max(0, getNum('f_diamonds'));
  p.lastBattleMap    = getStr('f_lastmap') || null;
  // 精通
  const mVal         = getStr('f_mastery');
  p.mastery          = mVal || null;
  p.masteryChangeCnt = getNum('f_masteryChangeCnt');
  const mqVal        = getStr('f_masteryQuest');
  p.masteryQuest     = mqVal || null;
  // checkbox / 模式（傳統模式已被遊戲取消，只剩一般／經典）
  p.classicMode      = getStr('f_gameMode') === 'classic';
  p.sherineWorld     = getBool('f_sherine');
  p.prideBeatJenis   = getBool('f_prideBeatJenis');
  p.demonTempleOpen  = getBool('f_demonTempleOpen');
}

function fullRestore(){
  setVal('f_hp', _getDec('f_mhp', 1));
  setVal('f_mp', _getDec('f_mmp', 0));
  toast('已補滿 HP / MP', 'ok');
}

// 正義值即時驗證：範圍固定 -32768 ~ +32767（16位元整數範圍），超過就自動修正到邊界值並提示
function onAlignFieldChange(){
  const raw = getNum('f_align', 0);
  if(raw > 32767){
    setVal('f_align', 32767);
    toast('⚠️ 正義值可輸入範圍為 -32768 ~ +32767，已自動修正為 32767', 'warn', 4000);
  } else if(raw < -32768){
    setVal('f_align', -32768);
    toast('⚠️ 正義值可輸入範圍為 -32768 ~ +32767，已自動修正為 -32768', 'warn', 4000);
  }
}

// ════════════════════════════════════════════════
//  等級 / 經驗值 / HP / MP 換算（逝幻飄邈版）
//  ・遊戲的 exp 是「目前等級內的進度」，不是累積經驗：exp >= getExpReq(lv) 就會升級並扣掉需求。
//  ・最大HP/MP 由遊戲讀檔時依 02-stats-recompute.js 公式重新計算，這裡用相同公式預估（不含裝備加成）。
// ════════════════════════════════════════════════
function _getDec(id, def){ const v = parseFloat(document.getElementById(id)?.value); return isFinite(v) ? Math.round(v * 100) / 100 : def; }
function getExpReq(lv){
  if(lv >= 100) return Infinity;
  return GAME_EXP_REQ[lv] || Infinity;
}
// 職業 Lv1 基礎值與每級固定成長量（與遊戲 02-stats-recompute.js 相同）
const CLASS_HPMP_TABLE = {
  knight:   { hpBase:16, hpInc:8.5,  mpBase:1, mpInc:1    },
  elf:      { hpBase:15, hpInc:7.3,  mpBase:5, mpInc:2.83 },
  dark:     { hpBase:12, hpInc:10.5, mpBase:3, mpInc:3    },
  illusion: { hpBase:14, hpInc:7.5,  mpBase:5, mpInc:3.2  },
  dragon:   { hpBase:16, hpInc:7.5,  mpBase:2, mpInc:0.7  },
  warrior:  { hpBase:16, hpInc:9,    mpBase:1, mpInc:0.5  },
  fencer:   { hpBase:16, hpInc:8,    mpBase:3, mpInc:1.8  },
  royal:    { hpBase:14, hpInc:10,   mpBase:2, mpInc:1.5  },
  mage:     { hpBase:12, hpInc:4.3,  mpBase:6, mpInc:4.5  },
};
function classHpMpTable(cls){
  return CLASS_HPMP_TABLE[cls] || CLASS_HPMP_TABLE.mage;
}
function calibrateGrowth(){ /* 舊版以存檔反推成長比例；本版直接使用遊戲公式，保留空函式供其他模組呼叫 */ }
function statTotalFromP(k){
  return ((G.p?.base||{})[k]||0) + ((G.p?.panacea||{})[k]||0) + ((G.p?.alloc||{})[k]||0);
}
function statTotalFromUI(k){
  let found = false;
  const v = ['base','panacea','alloc'].reduce((sum,tier)=>{
    const el = document.getElementById(`stat_${tier}_${k}`);
    if(el) found = true;
    return sum + (el ? (parseInt(el.value)||0) : 0);
  }, 0);
  return found ? v : statTotalFromP(k);
}
// 依畫面上的職業／等級／屬性＋目前裝備、增益、技能，用遊戲公式詳細計算（見 04b-hpmp-calc.js）
function computeHpMpDetail(lv){
  const p = Object.assign({}, G.p || {});
  p.cls = getStr('f_cls') || p.cls || 'mage';
  p.avatar = getStr('f_avatar') || p.avatar;
  p.lv  = lv;
  ['base','panacea','alloc'].forEach(tier => {
    const o = Object.assign({}, p[tier] || {});
    ['str','dex','con','int','wis','cha'].forEach(k => {
      const el = document.getElementById(`stat_${tier}_${k}`);
      if(el && el.value !== '') o[k] = parseInt(el.value) || 0;
    });
    p[tier] = o;
  });
  const e = hpmpEstimate(p);
  const w = hpmpWithResidual(e);
  return { mhp: w.mhp, mmp: w.mmp, over: w.over, est: e };
}
function computeHpMpForLevel(lv){
  const r = computeHpMpDetail(lv);
  return { mhp: r.mhp, mmp: r.mmp };
}
function renderHpMpBreakdown(){
  const box = document.getElementById('hpmpBreakdown');
  if(!box || !G.p) return;
  const r = computeHpMpDetail(getNum('f_lv', 1)), P = r.est.parts;
  const f = v => (Math.round(v * 100) / 100).toLocaleString();
  const sg = v => (v >= 0 ? '+' : '') + f(v);
  box.innerHTML = `HP 上限 ${f(r.mhp)}＝職業公式 ${f(P.base.hp)}（最終體質 ${r.est.con}）${sg(P.gear.hp)} 裝備 ${sg(P.set.hp)} 套裝 ${sg(P.skill.hp)} 技能 ${P.stone.hp ? sg(P.stone.hp) + ' 遺物石 ' : ''}${sg(P.pct.hp)} 百分比加成 ${sg(_hpmpResidual.hp)} 其他${P.over.hpPct ? ` ${sg(r.over.hp)} 體質超越紅利（+${P.over.hpPct}%）` : ''}<br>`
    + `MP 上限 ${f(r.mmp)}＝職業公式 ${f(P.base.mp)}（最終精神 ${r.est.wis}）${sg(P.gear.mp)} 裝備 ${sg(P.set.mp)} 套裝 ${P.stone.mp ? sg(P.stone.mp) + ' 遺物石 ' : ''}${sg(P.pct.mp)} 百分比加成 ${sg(_hpmpResidual.mp)} 其他${P.over.mpPct ? ` ${sg(r.over.mp)} 精神超越紅利（+${P.over.mpPct}%）` : ''}`
    + (P.dropped.length ? `<br><span style="color:var(--warn,#f59e0b)">⚠️ 目前職業不能裝備：${P.dropped.map(x => x.n).join('、')}。遊戲讀檔時會自動卸到背包，上面的數值已不計入。</span>` : '');
}

function onClassChange(){
  if(!G.p) return;
  G.p.cls = getStr('f_cls');
  const lv = getNum('f_lv', 1);
  const { mhp, mmp } = computeHpMpForLevel(lv);
  setVal('f_mhp', mhp);
  setVal('f_mmp', mmp);
  setVal('f_hp',  mhp);
  setVal('f_mp',  mmp);
  renderHpMpBreakdown();
  toast(`已依新職業重算：最大HP=${mhp}／最大MP=${mmp}`, 'ok', 3500);
}

function openLvExpModal(){
  setVal('lvExpInput', getNum('f_lv', 1));
  document.getElementById('lvExpPreview').textContent = '';
  document.getElementById('lvExpModal').classList.add('show');
}
function closeLvExpModal(){
  document.getElementById('lvExpModal').classList.remove('show');
}

// mode='lv'：設定等級（經驗進度歸 0）；mode='exp'：設定目前等級內的經驗進度（不可達到升級門檻）
function applyLvExpChange(mode){
  const input = getNum('lvExpInput', 0);
  let newLv = getNum('f_lv', 1), newExp, msg = '', warn = false;
  if(mode === 'lv'){
    warn  = input > 100 || input < 1;
    newLv  = Math.max(1, Math.min(100, input));
    newExp = 0;
    msg = `已套用 Lv.${newLv}（經驗進度 0）`;
  } else {
    const req = getExpReq(newLv);
    newExp = Math.max(0, input);
    if(isFinite(req) && newExp >= req){ newExp = req - 1; warn = true; }
    if(!isFinite(req)){ newExp = 0; warn = input !== 0; }
    msg = `已套用經驗進度 ${newExp}` + (isFinite(req) ? `／升級需求 ${req}` : '（Lv100 已滿級）');
  }
  const { mhp, mmp } = computeHpMpForLevel(newLv);
  setVal('f_lv',  newLv);
  setVal('f_exp', newExp);
  setVal('f_mhp', mhp);
  setVal('f_mmp', mmp);
  setVal('f_hp',  mhp);
  setVal('f_mp',  mmp);
  closeLvExpModal();
  renderHpMpBreakdown();
  toast((warn ? '⚠️ 已自動修正到遊戲允許範圍。' : '') + msg + `，最大HP≈${mhp}／最大MP≈${mmp}`, warn ? 'warn' : 'ok', 4500);
}

function maxAll(){
  const { mhp, mmp } = computeHpMpForLevel(100);
  setVal('f_gold', 999999999);
  setVal('f_lv',   100);
  setVal('f_exp',  0);
  setVal('f_mhp',  mhp);
  setVal('f_mmp',  mmp);
  fullRestore();
  toast('已最大化', 'ok');
}

// ════════════════════════════════════════════════
//  屬性面板
// ════════════════════════════════════════════════
const STAT_KEYS   = ['str','dex','con','int','wis','cha'];
const STAT_LABELS = { str:'力量', dex:'敏捷', con:'體力', int:'智力', wis:'精神', cha:'魅力' };

function renderStatsPanel(){
  ['base','panacea','alloc'].forEach(tier => {
    const grid = document.getElementById('stat-' + tier);
    if(!grid) return;
    grid.innerHTML = STAT_KEYS.map(k => {
      const v = (G.p[tier] || {})[k] || 0;
      return `
      <div class="stat-cell">
        <label>${STAT_LABELS[k]}</label>
        <input type="number" id="stat_${tier}_${k}" data-prev="${v}"
               value="${v}" min="0" max="60"
               onchange="onStatInputChange('${tier}','${k}')">
      </div>`;
    }).join('');
  });
  const totalGrid = document.getElementById('stat-total');
  if(totalGrid){
    totalGrid.innerHTML = STAT_KEYS.map(k => `
      <div class="stat-cell">
        <label>${STAT_LABELS[k]}</label>
        <input type="number" id="stat_total_${k}" value="0" readonly>
      </div>`).join('');
  }
  updateStatTotalRow();
}

// 更新第四排「總和」顯示（唯讀，= 基礎+仙丹+分配）
function updateStatTotalRow(){
  STAT_KEYS.forEach(k => {
    const el = document.getElementById('stat_total_' + k);
    if(el) el.value = statTotalFromUI(k);
  });
}

// 基礎/萬能藥/配點三排任一數值變動時：檢查該屬性總和是否超過60，超過就跳回原始數值並跳窗提示；
// 未超過則更新總和列，若改到的是體質(CON)/精神(WIS)則同時重算HP/MP上限。
function onStatInputChange(tier, k){
  const el = document.getElementById(`stat_${tier}_${k}`);
  if(!el) return;
  let v = parseInt(el.value);
  if(isNaN(v) || v < 0) v = 0;
  el.value = v;

  const sum = statTotalFromUI(k);
  if(sum > 60){
    const prev = parseInt(el.dataset.prev || '0');
    el.value = prev;
    updateStatTotalRow();
    alert(`${STAT_LABELS[k]}（${tier === 'base' ? '基礎' : tier === 'panacea' ? '仙丹' : '分配'}）總和不能超過60（遊戲屬性上限），已還原成修改前的數值。`);
    return;
  }

  el.dataset.prev = v;
  updateStatTotalRow();

  if(k === 'con' || k === 'wis'){
    recalcHpMpFromStats();
  }
}

// 依目前等級與畫面上的CON/WIS總和重算HP/MP上限，若目前HP/MP超過新上限則一併夾住
function recalcHpMpFromStats(){
  const lv = getNum('f_lv', 1);
  const oldMhp = _getDec('f_mhp', 0), oldMmp = _getDec('f_mmp', 0);
  const hpFull = _getDec('f_hp', 0) >= oldMhp, mpFull = _getDec('f_mp', 0) >= oldMmp;
  const { mhp, mmp } = computeHpMpForLevel(lv);
  if(mhp !== oldMhp) setVal('f_mhp', mhp);
  if(mmp !== oldMmp) setVal('f_mmp', mmp);
  if((hpFull && mhp !== oldMhp) || _getDec('f_hp', 0) > mhp) setVal('f_hp', mhp);   // 原本滿血就維持滿血
  if((mpFull && mmp !== oldMmp) || _getDec('f_mp', 0) > mmp) setVal('f_mp', mmp);
  renderHpMpBreakdown();
}

function saveStatsToG(){
  ['base','panacea','alloc'].forEach(tier => {
    if(!G.p[tier]) G.p[tier] = {};
    STAT_KEYS.forEach(k => {
      const el = document.getElementById(`stat_${tier}_${k}`);
      if(el) G.p[tier][k] = parseInt(el.value) || 0;
    });
  });
}

function maxStats(tier, max){
  STAT_KEYS.forEach(k => {
    const el = document.getElementById(`stat_${tier}_${k}`);
    if(!el) return;
    const others = statTotalFromUI(k) - (parseInt(el.value) || 0); // 其餘兩排目前總和
    const capped = Math.max(0, Math.min(max, 60 - others));        // 遊戲 naturalStat 上限 60
    el.value = capped;
    el.dataset.prev = capped;
  });
  updateStatTotalRow();
  recalcHpMpFromStats(); // con/wis 可能也在裡面被改到，一併重算
}
// ════════════════════════════════════════════════
//  匯入 / 匯出（逝幻飄邈版：遊戲「匯出存檔」產生的 SIG1 檔）
//
//  🛡️ 資料保全：三方合併
//   O  = 讀入時的原始存檔（深拷貝，永不改動）
//   N0 = 讀入後「沒有任何修改」時編輯器會產生的結果（基準）
//   N  = 匯出當下編輯器產生的結果
//   只有 N 與 N0 不同的欄位（＝使用者真的改過的地方）才寫進 O；其餘一律保留 O 的原值。
//   因此編輯器不認得的欄位、編輯器介面的預設值或格式化，都不會改到原始存檔內容。
// ════════════════════════════════════════════════
let _origSave     = null;   // O
let _baselineSave = null;   // N0
let _loadedName   = '';     // 讀入的檔名（匯出時沿用）

function _deepClone(v){ return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function _isPlainObj(v){ return v !== null && typeof v === 'object' && !Array.isArray(v); }
function _deepEqual(a, b){
  if(a === b) return true;
  if(typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if(Array.isArray(a) !== Array.isArray(b)) return false;
  if(Array.isArray(a)){
    if(a.length !== b.length) return false;
    for(let i = 0; i < a.length; i++) if(!_deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  if(ka.length !== kb.length) return false;
  for(const k of ka) if(!_deepEqual(a[k], b[k])) return false;
  return true;
}
const _MISSING = Symbol('missing');
function _uidOf(x){ return (_isPlainObj(x) && x.uid != null) ? String(x.uid) : null; }

// 三方合併：回傳應寫出的值；_MISSING 表示該欄位不應存在
function _merge3(o, n0, n){
  if(_deepEqual(n, n0)) return o;                         // 使用者沒改 → 原值（含「原本不存在」）
  if(n === _MISSING || n === undefined) return _MISSING;  // 使用者刪除
  if(_isPlainObj(n) && _isPlainObj(n0) && (o === _MISSING || o === undefined || _isPlainObj(o))){
    const oo = _isPlainObj(o) ? o : {};
    const out = {};
    const keys = [...Object.keys(oo)];
    for(const k of Object.keys(n)) if(!keys.includes(k)) keys.push(k);
    for(const k of Object.keys(n0)) if(!keys.includes(k)) keys.push(k);
    for(const k of keys){
      const r = _merge3(k in oo ? oo[k] : _MISSING, k in n0 && n0[k] !== undefined ? n0[k] : _MISSING, k in n && n[k] !== undefined ? n[k] : _MISSING);
      if(r !== _MISSING && r !== undefined) out[k] = r;
    }
    return out;
  }
  if(Array.isArray(n) && Array.isArray(n0) && Array.isArray(o)){
    // 有 uid 的物品列表：依 uid 對應合併（刪除、新增、排序變動都不會污染其他物品的原始欄位）
    const allUid = arr => arr.length > 0 && arr.every(x => _uidOf(x) != null);
    if(allUid(n0) && allUid(o)){
      const mapO = new Map(o.map(x => [_uidOf(x), x])), mapN0 = new Map(n0.map(x => [_uidOf(x), x]));
      return n.map(x => {
        const u = _uidOf(x);
        if(u != null && mapO.has(u) && mapN0.has(u)){ const r = _merge3(mapO.get(u), mapN0.get(u), x); return r === _MISSING ? x : r; }
        return x;
      });
    }
    if(n.length === n0.length && n0.length === o.length){
      return n.map((x, i) => { const r = _merge3(o[i], n0[i], x); return r === _MISSING ? x : r; });
    }
    return n;
  }
  return n;
}

// 把所有面板都畫一次並寫回 G，讓「未修改」狀態成為穩定的基準
function _renderAllPanelsSilently(){
  const safe = fn => { try{ if(typeof fn === 'function') fn(); }catch(e){ console.warn(e); } };
  safe(renderEqPanel); safe(renderStatsPanel); safe(renderSkillPanel); safe(renderBuffPanel);
  safe(loadConfigUI); safe(loadAdvancedUI);
}

function _currentEditorSave(){
  applyAll(true);
  return _deepClone(_buildSaveBase());
}

// 依讀入的存檔資料初始化編輯器
function loadSaveObject(parsed, label){
  if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('不是有效的存檔物件');
  if(parsed.format === 'idle-lineage-desktop-save') throw new Error('這是安裝版存檔，本工具只支援網頁版遊戲匯出的存檔');
  if(parsed.format === 'idle-lineage-full') throw new Error('這是其他版本（加掛版）的完整備份格式，本遊戲不支援');
  if(fbIsBackup(parsed)) throw new Error('這是全帳號完整備份，請從「📁 存檔」選單匯入');
  if(!_isPlainObj(parsed.p)) throw new Error('找不到角色資料（p）');
  if(!_isPlainObj(parsed.ms)) throw new Error('找不到地圖資料（ms），遊戲會拒絕匯入此檔');
  const known = GAME_CLASSES.map(c => c[0]);
  if(!known.includes(parsed.p.cls)) toast('⚠️ 職業代碼「' + parsed.p.cls + '」不在本遊戲職業列表，請確認是否為逝幻飄邈版存檔', 'warn', 6000);
  if(parsed.v != null && parsed.v > GAME_SAVE_VERSION) toast('⚠️ 存檔版本 v' + parsed.v + ' 比本工具支援的 v' + GAME_SAVE_VERSION + ' 新，請小心使用', 'warn', 6000);

  _origSave = _deepClone(parsed);
  _rawSave  = parsed;
  G.p    = parsed.p;
  G.wh   = _isPlainObj(parsed.wh) ? parsed.wh : { gold:0, items:[] };
  if(!Array.isArray(G.wh.items)) G.wh.items = [];
  G.pets = Array.isArray(parsed.pets) ? parsed.pets : [];
  G.diamonds = parsed.pandoraDiamonds ?? 0;
  canonicalizeAttrCodes();
  hpmpCalibrate(G.p);
  loadAllUI();
  _renderAllPanelsSilently();
  applyAll(true);
  _renderAllPanelsSilently();
  _baselineSave = _currentEditorSave();
  renderHpMpBreakdown();
  _loadedName = label || '';
  const lab = document.getElementById('loadedFileLabel');
  if(lab) lab.textContent = label ? ('目前檔案：' + label) : '';
}

// 產生要寫出的存檔物件
function buildExportObject(){
  const n = _currentEditorSave();
  if(!_origSave) return n;            // 沒有讀入檔案（從空白開始）：直接輸出
  const r = _merge3(_origSave, _baselineSave, n);
  return r === _MISSING ? _deepClone(_origSave) : r;
}
function buildExportText(){
  return buildSIG1(JSON.stringify(buildExportObject()));
}

function importJsonFile(evt){
  const file = evt.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try{
      const r = parseSaveText(e.target.result);
      if(fbIsBackup(r.data)){ fbOpenBackup(r.data, file.name); return; }   // 📦 全帳號完整備份：先選角色
      if(r.signed && !r.sigOk) toast('⚠️ 簽章不符，資料可能已被修改，仍嘗試載入（匯出時會重新簽章）', 'warn', 5000);
      loadSaveObject(r.data, file.name);
      fbReset();
      toast('✅ 存檔已匯入：' + (G.p.name || '(未命名)') + '　Lv.' + (G.p.lv || 1), 'ok');
    }catch(err){
      toast('❌ 解析失敗：' + err.message, 'err', 5000);
    }
  };
  reader.readAsText(file);
  evt.target.value = '';
}

function _exportFileName(){
  const m = /^fable5_save_(\d+)_/.exec(_loadedName || '');
  const slot = (typeof _fullBackup !== 'undefined' && _fullBackup) ? String(_fullBackup.slot) : (m ? m[1] : '1');
  const nm = String((G.p && G.p.name) || ('slot' + slot)).replace(/[\\/:*?"<>|]/g, '_');
  return `fable5_save_${slot}_${nm}_修改.json`;
}

function exportJson(){
  let signed;
  try{ signed = buildExportText(); }
  catch(e){ toast('❌ 匯出失敗：' + e.message, 'err', 5000); return; }
  const prev = document.getElementById('sig1Preview');
  if(prev) prev.value = signed.slice(0, 300) + '…';
  const blob = new Blob([signed], { type:'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = _exportFileName();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('💾 存檔已匯出，到遊戲「讀取角色」選一個空的存檔格按「匯入」即可', 'ok', 5000);
}

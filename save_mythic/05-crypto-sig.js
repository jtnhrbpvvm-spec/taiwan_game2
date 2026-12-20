

// ════════════════════════════════════════════════
//  SIG1 簽章系統（與遊戲完全對齊）
// ════════════════════════════════════════════════
function _seedHash(str){
  str = String(str);
  let h = 1779033703 ^ str.length;
  for(let i = 0; i < str.length; i++){
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

const _SAVE_SALT = 'fb5#9c3a7e1d-save-integrity-salt-do-not-edit#a1b2c3';

function _signSave(s){
  let a = _seedHash(_SAVE_SALT + '::' + s);
  let b = _seedHash(s + '::' + _SAVE_SALT + '::' + a);
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36) + '.' + (s.length).toString(36);
}

function buildSIG1(payloadStr){
  return 'SIG1:' + _signSave(payloadStr) + ':' + payloadStr;
}

// 🧬 角色種子（enSeed）：遊戲用它判斷「匯入的存檔是不是跟其他存檔格是同一個角色」
// （13-shop-save.js 的 importSave：enSeed 相同 → 視為重複角色，拒絕匯入），
// 也是強化成敗的決定論種子。格式比照遊戲 startGame() 建立新角色時的寫法：'es' + 隨機碼 + 隨機碼。
function _genEnSeed(){
  const rnd = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  return 'es' + rnd() + rnd();
}
function reissueEnSeed(){
  const msg = '右側「換發身分證」按鈕：按下後會產生一組全新、跟任何現有角色都不會撞號的身分證。\n\n' +
              '改完存檔資料後，先按「換發身分證」換一組新的，再按「匯出存檔」，這樣匯入到別的存檔格時就不會再被判定成重複角色。\n\n' +
              '小提醒：身分證同時也是強化機率的決定論種子，換了新的之後，未來的強化成敗結果也會跟著改變。\n\n' +
              '確定要現在換發新的身分證嗎？';
  if(!confirm(msg)) return;
  if(!G.p) G.p = {};
  G.p.enSeed = _genEnSeed();
  setVal('f_enseed', G.p.enSeed);
  toast('🧬 已換發新的身分證，匯出後可視為新角色匯入不同存檔格', 'ok', 4000);
}
// 🔶 組出目前編輯中的存檔物件（N）。有讀入的存檔時以原始存檔為底（保留所有頂層欄位，如 v/ms/ticks/clanState），
// 只有原始存檔本來就有、或使用者新增的 wh / pets / pandoraDiamonds 才會出現在最後匯出結果（見 06-save-io.js 的三方合併）。
function _buildSaveBase(){
  return _rawSave
    ? Object.assign({}, _rawSave, { p: G.p, wh: G.wh, pets: G.pets, pandoraDiamonds: G.diamonds })
    : { v:2, p: G.p, ms: G.ms, ticks: G.ticks, wh: G.wh, pets: G.pets, pandoraDiamonds: G.diamonds, clanState: G.clanState };
}

// 解析存檔文字：支援遊戲匯出的「SIG1:簽章:JSON」與純 JSON。回傳 { data, signed, sigOk }
function parseSaveText(raw){
  if(raw == null) throw new Error('內容為空');
  const str = String(raw).trim();
  if(str.slice(0, 5) === 'SIG2:') throw new Error('這是「安裝版（SIG2）」存檔，本工具只支援網頁版遊戲匯出的存檔');
  if(str.slice(0, 5) === 'SIG1:'){
    const rest = str.slice(5);
    const i    = rest.indexOf(':');
    if(i < 0) throw new Error('SIG1 格式毀損（缺少分隔符）');
    const sig     = rest.slice(0, i);
    const payload = rest.slice(i + 1);
    return { data: JSON.parse(payload), signed: true, sigOk: _signSave(payload) === sig };
  }
  return { data: JSON.parse(str), signed: false, sigOk: false };
}
// 相容舊呼叫：只回傳資料
function parseSIG1(raw){
  const r = parseSaveText(raw);
  if(r.signed && !r.sigOk) toast('⚠️ 簽章不符，資料可能已被修改，仍嘗試載入', 'warn', 4000);
  return r.data;
}

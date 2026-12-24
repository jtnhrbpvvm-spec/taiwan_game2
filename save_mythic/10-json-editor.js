

// ════════════════════════════════════════════════
//  顯示目前存檔的 SIG1 原始碼（供手動複製使用）
// ════════════════════════════════════════════════
function showSig1SourceModal(){
  let signed;
  try{ signed = buildExportText(); }catch(e){ toast('❌ ' + e.message, 'err', 4000); return; }
  const el = document.getElementById('sig1SourceOutput');
  if(el) el.value = signed;
  document.getElementById('pasteModal').classList.add('show');
}

function copySig1Source(){
  const el = document.getElementById('sig1SourceOutput');
  if(!el || !el.value){ toast('內容為空', 'err'); return; }
  el.focus();
  el.select();
  el.setSelectionRange(0, 99999);
  const done = () => toast('📋 已複製到剪貼簿', 'ok');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(el.value).then(done).catch(() => {
      try{ document.execCommand('copy'); done(); }catch(e){ toast('❌ 複製失敗，請手動選取複製', 'err'); }
    });
  } else {
    try{ document.execCommand('copy'); done(); }catch(e){ toast('❌ 複製失敗，請手動選取複製', 'err'); }
  }
}

function openPasteModal(){
  document.getElementById('pasteModal').classList.add('show');
}
function closePasteModal(){
  document.getElementById('pasteModal').classList.remove('show');
}

function loadFromPaste(){
  const raw = (document.getElementById('pasteInput')?.value || '').trim();
  if(!raw){ toast('內容為空', 'err'); return; }
  try{
    const r = parseSaveText(raw);
    if(fbIsBackup(r.data)){ closePasteModal(); document.getElementById('pasteInput').value = ''; fbOpenBackup(r.data, '貼上的全帳號備份'); return; }
    if(r.signed && !r.sigOk) toast('⚠️ 簽章不符，資料可能已被修改，仍嘗試載入', 'warn', 4000);
    loadSaveObject(r.data, '貼上的存檔');
    fbReset();
    closePasteModal();
    document.getElementById('pasteInput').value = '';
    toast('✅ 存檔已載入', 'ok');
  }catch(e){
    toast('❌ 解析失敗：' + e.message, 'err', 4000);
  }
}

// ════════════════════════════════════════════════
//  JSON 面板
// ════════════════════════════════════════════════
function syncJsonEditor(){
  let out;
  try{ out = buildExportObject(); }catch(e){ toast('❌ ' + e.message, 'err', 4000); return; }
  const el = document.getElementById('jsonEditor');
  if(el) el.value = JSON.stringify(out, null, 2);
}

// 直接以 JSON 內容取代整份存檔（視為重新讀入一份新存檔）
function applyJsonEditor(){
  try{
    const parsed = JSON.parse(document.getElementById('jsonEditor').value.trim());
    loadSaveObject(parsed, _loadedName || 'JSON 編輯器');
    toast('✅ JSON 已套用', 'ok');
  }catch(e){
    toast('❌ JSON 格式錯誤：' + e.message, 'err', 4000);
  }
}

function formatJson(){
  try{
    const el = document.getElementById('jsonEditor');
    el.value = JSON.stringify(JSON.parse(el.value), null, 2);
    toast('已格式化', 'info');
  }catch(e){
    toast('JSON 格式錯誤', 'err');
  }
}
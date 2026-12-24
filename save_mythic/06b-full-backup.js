// ════════════════════════════════════════════════
//  📦 全帳號完整備份（遊戲 v4.42 js/49-backup-storage.js）
//
//  備份檔：{ format:'myth-lineage-full-backup', v:1, exportedAt, gameVersion, stats, entries:{ localStorage 鍵: 原始字串 } }
//  原始字串可能是 'LZ1:'+LZString.compressToUTF16(...)，解開後角色存檔／寵物名冊／龍之鑽石是 SIG1 簽章字串，倉庫是明文 JSON。
//
//  讀取：選一格角色，組成跟遊戲「匯出存檔」相同的物件（角色＋該模式倉庫＋寵物名冊＋龍之鑽石，圖鑑併入共用進度），
//        交給原本的修改器。和單角色匯出不同的是：傭兵（p.allies）原樣保留，寵物保留出戰狀態。
//  寫回：只改有變動的鍵（照遊戲 importSave 的寫法），其餘條目一字不動；
//        沒有修改直接匯出，entries 與原檔完全相同。遊戲用「還原全帳號備份」讀回。
// ════════════════════════════════════════════════
const FB_FORMAT = 'myth-lineage-full-backup';
const FB_SLOT_RE = /^lineage_idle_save_(\d+)$/;
let _fullBackup = null;   // { backup, label, slot, keys:{slot,wh,whRm,pet,market}, loaded:{wh,pets,diamonds}, whFiltered }
let _fbPending = null;    // 選格視窗開著時的 { backup, label }

function fbIsBackup(o){ return !!(o && o.format === FB_FORMAT && o.entries && typeof o.entries === 'object'); }
function fbModeSuffix(p){ return (p && p.classicMode) ? '_classic' : ''; }
function _fbLzDecode(raw){
  if(raw == null) return null;
  raw = String(raw);
  if(raw.slice(0, 4) !== 'LZ1:') return raw;
  const s = LZString.decompressFromUTF16(raw.slice(4));
  if(typeof s !== 'string' || s === '') throw new Error('資料解壓失敗');
  return s;
}
function _fbLzEncode(str){ return 'LZ1:' + LZString.compressToUTF16(str); }
// 解 SIG1（沒簽章就原樣）；回傳 { payload, signed, ok }
function _fbUnwrap(str){
  if(str == null) return { payload: null, signed: false, ok: true };
  if(str.slice(0, 5) === 'SIG2:') throw new Error('這是安裝版（SIG2）資料，本工具只支援網頁版');
  if(str.slice(0, 5) !== 'SIG1:') return { payload: str, signed: false, ok: true };
  const rest = str.slice(5), i = rest.indexOf(':');
  if(i < 0) return { payload: str, signed: true, ok: false };
  const sig = rest.slice(0, i), payload = rest.slice(i + 1);
  return { payload, signed: true, ok: _signSave(payload) === sig };
}
function _fbReadEntry(entries, key, what){
  if(!(key in entries)) return { value: null, signed: false, ok: true };
  const u = _fbUnwrap(_fbLzDecode(entries[key]));
  let value;
  try { value = JSON.parse(u.payload); } catch(e) { throw new Error(what + '資料不是有效的 JSON'); }
  return { value, signed: u.signed, ok: u.ok };
}
function fbSlotList(backup){
  const out = [];
  for(const k of Object.keys(backup.entries)){
    const m = FB_SLOT_RE.exec(k); if(!m) continue;
    let info = { slot: +m[1], ok: false };
    try {
      const r = _fbReadEntry(backup.entries, k, '角色');
      const p = r.value && r.value.p;
      Object.assign(info, { ok: !!(p && p.cls), sigOk: r.ok, name: p && p.name, lv: p && p.lv, cls: p && p.cls, classic: !!(p && p.classicMode), allies: (p && Array.isArray(p.allies)) ? p.allies.length : 0 });
    } catch(e) { info.err = e.message; }
    out.push(info);
  }
  return out.sort((a, b) => a.slot - b.slot);
}

// ── 讀入：先選角色 ─────────────────────────────
function fbOpenBackup(backup, label){
  const slots = fbSlotList(backup).filter(s => s.ok);
  if(!slots.length) throw new Error('這份全帳號備份裡沒有可讀的角色存檔');
  _fbPending = { backup, label };
  if(slots.length === 1){ fbPickSlot(slots[0].slot); return; }
  _fbEnsureModal();
  const clsName = c => (GAME_CLASSES.find(x => x[0] === c) || [c, c])[1];
  document.getElementById('fbSlotList').innerHTML = fbSlotList(backup).map(s => s.ok
    ? `<button class="menu-item" style="width:100%;text-align:left" onclick="fbPickSlot(${s.slot})">存檔 ${s.slot}：<b>${(s.name || '(未命名)').replace(/</g, '&lt;')}</b>　${clsName(s.cls)} Lv.${s.lv || 1}${s.classic ? '　經典' : ''}${s.allies ? '　傭兵 ' + s.allies : ''}${s.sigOk ? '' : '　<span style="color:var(--warn,#f59e0b)">⚠️ 簽章不符</span>'}</button>`
    : `<div style="font-size:12px;color:var(--text3);padding:4px 8px">存檔 ${s.slot}：無法讀取${s.err ? '（' + s.err + '）' : ''}</div>`).join('');
  document.getElementById('fbSlotHead').textContent = `匯出時間 ${String(backup.exportedAt || '?').replace('T', ' ').slice(0, 19)}　遊戲版本 ${backup.gameVersion || '?'}　共 ${Object.keys(backup.entries).length} 個條目`;
  document.getElementById('fbSlotModal').classList.add('show');
}
function fbCloseSlotModal(){ const m = document.getElementById('fbSlotModal'); if(m) m.classList.remove('show'); _fbPending = null; }
function _fbEnsureModal(){
  if(document.getElementById('fbSlotModal')) return;
  const w = document.createElement('div');
  w.id = 'fbSlotModal'; w.className = 'modal-overlay';
  w.onclick = e => { if(e.target === w) fbCloseSlotModal(); };
  w.innerHTML = `<div class="modal-box" style="width:520px">
    <div style="font-weight:bold;margin-bottom:4px;color:var(--text2)">📦 全帳號完整備份：選擇要修改的角色</div>
    <div id="fbSlotHead" style="font-size:12px;color:var(--text3);margin-bottom:10px"></div>
    <div id="fbSlotList" style="display:flex;flex-direction:column;gap:4px;max-height:50vh;overflow-y:auto"></div>
    <div style="font-size:11px;color:var(--text3);margin-top:10px;line-height:1.6">
      改完用「📦 匯出全帳號備份」寫回同一份備份，再到遊戲登入畫面「還原全帳號備份」讀回；其他角色與資料不會變動。
      要改傭兵的裝備，請選傭兵的來源角色（傭兵只是來源角色的快照，隊長進安全區時會重建）。
    </div>
    <div class="form-row" style="margin-top:12px"><button class="btn" onclick="fbCloseSlotModal()">取消</button></div>
  </div>`;
  document.body.appendChild(w);
}

function fbPickSlot(slot){
  const pend = _fbPending; if(!pend) return;
  const { backup, label } = pend, E = backup.entries;
  try {
    const keys = { slot: 'lineage_idle_save_' + slot };
    const r = _fbReadEntry(E, keys.slot, '角色');
    const d = r.value;
    if(!d || !_isPlainObj(d.p)) throw new Error('存檔 ' + slot + ' 沒有角色資料');
    if(r.signed && !r.ok) toast('⚠️ 存檔 ' + slot + ' 簽章不符，資料可能已被修改（寫回時會重新簽章）', 'warn', 5000);
    const sfx = fbModeSuffix(d.p);
    keys.wh = 'lineage_idle_warehouse' + sfx; keys.whRm = keys.wh + '_rm';
    keys.pet = 'fb5_pet_roster' + sfx; keys.market = 'fb5_pandora_relic_market_v1';
    // 倉庫：濾掉領出墓碑（同遊戲匯出）
    const whR = _fbReadEntry(E, keys.wh, '倉庫');
    const wh = _isPlainObj(whR.value) ? whR.value : { items: [], gold: 0 };
    if(!Array.isArray(wh.items)) wh.items = [];
    const tombs = (_fbReadEntry(E, keys.whRm, '倉庫墓碑').value) || {};
    const whAll = wh.items.length;
    wh.items = wh.items.filter(it => !it || it.uid == null || !tombs[it.uid]);
    // 寵物名冊：保留原樣（含出戰狀態）
    const petR = _fbReadEntry(E, keys.pet, '寵物名冊');
    if(petR.signed && !petR.ok) toast('⚠️ 寵物名冊簽章不符', 'warn', 5000);
    const pets = Array.isArray(petR.value) ? petR.value : [];
    const mk = _fbReadEntry(E, keys.market, '龍之鑽石').value;
    const diamonds = mk && Number.isFinite(Number(mk.diamonds)) ? Math.max(0, Math.floor(Number(mk.diamonds))) : 0;
    // 圖鑑：併入同模式共用進度（同遊戲 _mergePortableCollections，讓圖鑑頁顯示正確）
    _fbMergeCollections(d.p, E, sfx);
    const prev = (_fullBackup && _fullBackup.backup === backup) ? _fullBackup : null;   // 同一份備份換角色：保留「已改過的條目」記錄
    const obj = Object.assign({}, d, { wh, pets, pandoraDiamonds: diamonds });
    const slotKeysOrig = Object.keys(d);
    fbCloseSlotModal();
    loadSaveObject(obj, `${label}（存檔 ${slot}）`);
    // 讀入後修改器「不修改直接匯出」會得到的角色部分，當作判斷有沒有改的基準
    const ex0 = buildExportObject(), loadedSlot = {};
    for(const k of Object.keys(ex0)) if(!['wh','pets','pandoraDiamonds','clanState'].includes(k) || slotKeysOrig.includes(k)) loadedSlot[k] = ex0[k];
    _fullBackup = { backup, label, slot, keys, slotKeysOrig, loadedSlot, hadWh: keys.wh in E, hadPet: keys.pet in E, hadMarket: keys.market in E,
      loaded: _deepClone({ wh: ex0.wh, pets: ex0.pets, diamonds: Number(ex0.pandoraDiamonds) }), whFiltered: whAll - wh.items.length,
      dirty: prev ? prev.dirty : new Set(), leader: prev ? prev.leader : null };
    _fbUpdateMenu();
    toast(`✅ 已讀入全帳號備份的存檔 ${slot}：${G.p.name || '(未命名)'}　Lv.${G.p.lv || 1}`, 'ok');
  } catch(e) {
    toast('❌ 讀取全帳號備份失敗：' + e.message, 'err', 6000);
  }
}
function _fbMergeCollections(p, E, sfx){
  const read = base => { const v = _fbReadEntry(E, base + sfx, '圖鑑').value; return _isPlainObj(v) ? v : {}; };
  const shared = read('lineage_idle_carddex');
  if(shared._v === 2 && p.cardDexV === 2){   // 共用卡片桶是積分制（_v:2）才併；舊制留給遊戲讀檔時換算
    const cards = Object.assign({}, p.cardDex || {});
    for(const k of Object.keys(shared)){ if(k === '_v') continue; const v = Number(shared[k]); if(Number.isFinite(v)) cards[k] = Math.max(cards[k] || 0, v); }
    p.cardDex = cards;
  }
  for(const [base, field] of [['lineage_idle_equipdex','equipDex'],['lineage_idle_miscdex','miscDex'],['lineage_idle_relicdex','relicDex']]){
    const sh = read(base), own = _isPlainObj(p[field]) ? p[field] : {};
    const out = Object.assign({}, own);
    for(const k of Object.keys(sh)) if(sh[k]) out[k] = true;
    if(Object.keys(out).length !== Object.keys(own).length) p[field] = out;
  }
}

// ── 寫回 ─────────────────────────────────────
function fbBuildBackupText(){
  if(!_fullBackup) throw new Error('目前不是從全帳號備份讀入的角色');
  const fb = _fullBackup, ex = buildExportObject();
  const entries = Object.assign({}, fb.backup.entries);
  const slotObj = {};
  for(const k of Object.keys(ex)) if(!['wh','pets','pandoraDiamonds','clanState'].includes(k) || fb.slotKeysOrig.includes(k)) slotObj[k] = ex[k];
  // 角色：與讀入時（已併入共用圖鑑）相同就保留原字串；有改才重新簽章寫入（併入的圖鑑遊戲讀檔時本來就會合併，寫進去無妨）
  if(!_deepEqual(fb.loadedSlot, slotObj)) entries[fb.keys.slot] = _fbLzEncode(buildSIG1(JSON.stringify(slotObj)));
  // 倉庫（明文 JSON；寫入後清除領出墓碑，同遊戲 importSave）
  if(!_deepEqual(ex.wh, fb.loaded.wh)){
    entries[fb.keys.wh] = _fbLzEncode(JSON.stringify(ex.wh));
    entries[fb.keys.whRm] = '{}';
  }
  // 寵物名冊（SIG1）
  if(!_deepEqual(ex.pets, fb.loaded.pets)){
    entries[fb.keys.pet] = _fbLzEncode(buildSIG1(JSON.stringify(ex.pets || [])));
  }
  // 龍之鑽石（只改數量，市場其他資料原樣）
  if(Number(ex.pandoraDiamonds) !== fb.loaded.diamonds){
    const mk = _fbReadEntry(fb.backup.entries, fb.keys.market, '龍之鑽石').value || {};
    mk.diamonds = Math.max(0, Math.floor(Number(ex.pandoraDiamonds) || 0));
    entries[fb.keys.market] = _fbLzEncode(buildSIG1(JSON.stringify(mk)));
  }
  const out = Object.assign({}, fb.backup, { entries });
  const changed = Object.keys(entries).filter(k => entries[k] !== fb.backup.entries[k]);
  if(changed.length) out.exportedAt = new Date().toISOString();
  return { text: JSON.stringify(out), changed, out, slotObj, ex };
}
// 把目前角色的修改收進記憶體裡的備份（還沒下載）；之後的修改或切換到其他角色都以它為基礎
function _fbStash(){
  const r = fbBuildBackupText(), fb = _fullBackup;
  r.changed.forEach(k => fb.dirty.add(k));
  fb.backup = r.out; fb.loadedSlot = _deepClone(r.slotObj);
  fb.loaded = _deepClone({ wh: r.ex.wh, pets: r.ex.pets, diamonds: Number(r.ex.pandoraDiamonds) });
  return r;
}
function fbExportBackup(){
  let r;
  try { r = _fbStash(); } catch(e) { toast('❌ 匯出失敗：' + e.message, 'err', 5000); return; }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  const blob = new Blob([r.text], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `神話放置天堂_全帳號完整備份_修改_${stamp}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const n = _fullBackup.dirty.size;
  _fullBackup.dirty = new Set();
  toast(n ? `✅ 已匯出全帳號備份（更新 ${n} 個條目）；請到遊戲登入畫面「還原全帳號備份」讀回` : '✅ 已匯出全帳號備份（沒有修改，與原檔相同）', 'ok', 6000);
}
function fbReset(){ _fullBackup = null; _fbUpdateMenu(); }
function _fbUpdateMenu(){
  const el = document.getElementById('fbExportItem');
  if(el) el.style.display = _fullBackup ? '' : 'none';
  const sw = document.getElementById('fbSwitchItem');
  if(sw) sw.style.display = _fullBackup ? '' : 'none';
  renderAllyBar();
}
function fbSwitchSlot(){
  if(!_fullBackup) return;
  try { _fbStash(); } catch(e) { toast('❌ 無法切換：' + e.message, 'err', 5000); return; }
  _fullBackup.leader = null;
  fbOpenBackup(_fullBackup.backup, _fullBackup.label);
}

// ── 傭兵：身上的裝備來自「來源角色」的存檔（傭兵只是快照，隊長進安全區時遊戲會重建），所以直接跳去改來源角色 ──
function fbGotoSlot(slot, back){
  if(!_fullBackup) return;
  slot = +slot;
  const leader = back ? null : (_fullBackup.leader || _fullBackup.slot);
  if(!fbSlotList(_fullBackup.backup).some(s => s.slot === slot && s.ok)){ toast(`備份裡沒有存檔 ${slot}，無法編輯`, 'err', 4000); return; }
  try { _fbStash(); } catch(e) { toast('❌ 無法切換：' + e.message, 'err', 5000); return; }
  _fbPending = { backup: _fullBackup.backup, label: _fullBackup.label };
  fbPickSlot(slot);
  if(_fullBackup && _fullBackup.slot === slot){ _fullBackup.leader = leader; renderAllyBar(); }
}
function renderAllyBar(){
  const el = document.getElementById('allyBar');
  if(!el) return;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if(!_fullBackup){
    el.innerHTML = '<span style="color:var(--text3)">⚔️ 要改傭兵身上的裝備：從「📁 存檔」匯入遊戲的「全帳號完整備份」，這裡就會列出傭兵。單一角色存檔不含傭兵。</span>';
    return;
  }
  const allies = ((G.p && G.p.allies) || []).filter(a => a && a._slot != null), out = [];
  if(_fullBackup.leader) out.push(`<button class="btn btn-sm btn-accent" onclick="fbGotoSlot(${+_fullBackup.leader},true)">← 返回隊長（存檔 ${+_fullBackup.leader}）</button>`);
  if(allies.length) out.push('<b>⚔️ 傭兵</b>', ...allies.map(a => {
    const cls = (GAME_CLASSES.find(x => x[0] === a.cls) || [0, a.cls])[1], n = Object.values(a.eq || {}).filter(Boolean).length;
    return `<button class="btn btn-sm" onclick="fbGotoSlot(${+a._slot})" title="切到存檔 ${+a._slot} 編輯裝備；目前的修改會保留">${esc(a.name || a._allyName || cls)}（${esc(cls)} Lv.${+a.lv || 1}，${n} 件裝備）→ 編輯</button>`;
  }));
  if(!out.length) out.push('<span style="color:var(--text3)">⚔️ 這個角色目前沒有帶傭兵。</span>');
  else out.push('<span style="color:var(--text3)">切換時修改會自動保留；全部改完再「匯出全帳號備份」。隊長登入或回到安全區時，遊戲會用新裝備更新傭兵。</span>');
  el.innerHTML = out.join(' ');
}

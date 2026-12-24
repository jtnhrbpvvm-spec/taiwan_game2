// ════════════════════════════════════════════════
//  ⚒️ 鍛造編輯：品質升階、奇岩重鑄詞綴
//  （對照遊戲 js/35-quality-upgrade.js、js/33-reforge-system.js）
//
//  存檔欄位（都在裝備物件上，沒有做過的裝備不會有這些欄位）：
//   · qualityTier：0 普通～4 大師；武器依階級有上限
//   · reforgeAffixes = [{ key, name, tier, val, val2, val3, coef, pierce, text }]；槽數依裝備，同一件不重複
//   · relicStar（1~3）＋relicAffixKey：亞丁城遺物突破。遺物裝備大多已改成遺物石（14b-relic-stones.js 處理），
//     只剩箭筒／箭矢與寵物裝備能設（GAME_FORGE.relic.items），而目前遊戲計算能力時不讀它們的星級，畫面上會註明。
//  規則資料 GAME_FORGE 由遊戲自己的函式算出（tools/mythic-update/lib/gen.js）：
//   items[id] = 種類字母（w 武器／a 防具／c 飾品）＋品質上限＋重鑄槽數；不在表裡的不能鍛造
//  對 HP/MP 上限的影響（品質倍率、重鑄的 HP/MP 詞綴）已算進 04b-hpmp-calc.js。
// ════════════════════════════════════════════════
const FG_KINDS = { w:'weapon', a:'armor', c:'accessory' };

function fgRule(id){
  const s = id && GAME_FORGE.items[id];
  if(!s) return null;
  return { kind: FG_KINDS[s[0]], maxQ: +s[1], slots: +s[2] };
}
function fgAffixDef(key){
  for(const c of ['weapon','armor','accessory']){ const f = GAME_FORGE.pools[c].find(a => a.key === key); if(f) return f; }
  return null;
}
// 與遊戲 _buildAffixObj 相同的欄位
function fgBuildAffix(def, tier){
  const t = def[tier];
  return { key: def.key, name: def.name, tier, val: t.val || 0, val2: t.val2 || 0, val3: t.val3 || 0, coef: t.coef || 0, pierce: t.pierce || 0, text: t.text };
}
function fgRelicType(id){ return (id && GAME_FORGE.relic.items[id]) || null; }   // weapon／armor／accessory
function fgRelicText(id, star, key){
  if(!star) return '';
  const t = fgRelicType(id);
  if(t === 'weapon') return `武器傷害 +${Math.round((GAME_FORGE.relic.wpn[star] || 0) * 100)}%`;
  const def = (GAME_FORGE.relic.pools[t] || []).find(a => a.key === key);
  return def ? def.texts[star - 1] : '沒有綁定詞綴';
}
function fgAffixes(it){ return Array.isArray(it && it.reforgeAffixes) ? it.reforgeAffixes.filter(a => a && a.key) : []; }

// 檢查是否符合遊戲規則，回傳問題清單
function fgValidate(it){
  const errs = [], r = fgRule(it && it.id), af = fgAffixes(it), q = (it && it.qualityTier) || 0;
  if(!it || rsIsStoneId(it.id)) return errs;
  if(q && !r) errs.push('此裝備不能升品質');
  else if(r && q > r.maxQ) errs.push(`品質超過此裝備上限【${GAME_FORGE.qNames[r.maxQ]}】`);
  if(af.length && !r) errs.push('此裝備不能重鑄');
  else if(af.length){
    if(af.length > r.slots) errs.push(`重鑄詞綴 ${af.length} 條超過此裝備上限 ${r.slots} 條`);
    const seen = new Set();
    af.forEach(a => {
      if(!GAME_FORGE.pools[r.kind].some(d => d.key === a.key)) errs.push(`詞綴【${a.name || a.key}】不屬於這種裝備`);
      if(seen.has(a.key)) errs.push(`詞綴【${a.name || a.key}】重複`);
      seen.add(a.key);
    });
  }
  return errs;
}
// 換成別的裝備時，把不適用的鍛造欄位調整成合法；回傳是否有變動
function fgSanitize(it){
  if(!it || !fgValidate(it).length) return false;
  const r = fgRule(it.id);
  if(!r){ delete it.qualityTier; delete it.reforgeAffixes; }
  else {
    if((it.qualityTier || 0) > r.maxQ) it.qualityTier = r.maxQ;
    if(Array.isArray(it.reforgeAffixes)){
      const seen = new Set();
      it.reforgeAffixes = fgAffixes(it).filter(a => !seen.has(a.key) && seen.add(a.key) && GAME_FORGE.pools[r.kind].some(d => d.key === a.key)).slice(0, r.slots);
    }
  }
  return true;
}
function _fgEsc(s){ return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function _fgHas(it){ return !!(it && !rsIsStoneId(it.id) && ((it.qualityTier || 0) > 0 || fgAffixes(it).length)); }
function fgEditable(it){ return !!(it && !rsIsStoneId(it.id) && (fgRule(it.id) || fgRelicType(it.id) || _fgHas(it))); }

// 裝備頁的簡短說明
function fgSummaryHTML(it){
  if(!fgEditable(it)) return '';
  if(!fgRule(it.id) && !_fgHas(it)) return '遺物突破 ' + GAME_FORGE.relic.stars[it.relicStar || 0];
  const q = it.qualityTier || 0, af = fgAffixes(it), out = [];
  out.push(`<span style="color:${GAME_FORGE.qColors[q] || ''}">${GAME_FORGE.qNames[q] || q}</span>`);
  const slots = (fgRule(it.id) || {}).slots || 0;
  out.push(`重鑄 ${af.length}/${slots}` + (af.length ? '：' + af.map(a => `<span style="color:${(GAME_FORGE.tiers[a.tier] || {}).color || ''}">${_fgEsc(a.text || a.name || a.key)}</span>`).join('、') : ''));
  const errs = fgValidate(it);
  return out.join('　') + (errs.length ? ` <span style="color:var(--warn,#f59e0b)" title="${_fgEsc(errs.join('\n'))}">⚠️ ${errs.length} 個問題</span>` : '');
}
function fgRefreshEqSummary(slotId){
  const el = document.getElementById(`eq_${slotId}_fg`);
  if(!el) return;
  const html = fgSummaryHTML(G.p.eq && G.p.eq[slotId]);
  el.style.display = html ? '' : 'none';
  const txt = el.querySelector('.fg-sum');
  if(txt) txt.innerHTML = html;
}
// 背包／倉庫列
function fgListCellHTML(type, i, it){
  if(!fgEditable(it)) return '<span style="color:var(--text3)">—</span>';
  const q = it.qualityTier || 0, af = fgAffixes(it);
  if(!fgRule(it.id) && !_fgHas(it)) return `<button class="btn" style="padding:1px 6px;font-size:12px;white-space:nowrap" title="遺物突破" onclick="fgOpenListModal('${type}',${i})">👑 ${GAME_FORGE.relic.stars[it.relicStar || 0]}</button>`;
  const tip = [GAME_FORGE.qNames[q], ...af.map(a => a.text || a.name || a.key)].join('\n');
  return `<button class="btn" style="padding:1px 6px;font-size:12px;white-space:nowrap" title="${_fgEsc(tip)}" onclick="fgOpenListModal('${type}',${i})">⚒️ <span style="color:${GAME_FORGE.qColors[q] || ''}">${GAME_FORGE.qNames[q] || q}</span>${af.length ? '·' + af.length + '詞' : ''}${fgValidate(it).length ? ' ⚠️' : ''}</button>`;
}

// ── 編輯視窗 ──────────────────────────────
let _fgCtx = null;   // { host, draft:{ q, affixes:[物件或 null], star, key }, onDone }

function fgOpenModal(host, onDone){
  if(!host || !host.id){ toast('這一格沒有裝備', 'warn'); return; }
  if(!fgEditable(host)){ toast('此裝備不能鍛造', 'warn'); return; }
  if((host.cnt || 1) > 1){ toast('數量大於 1 的裝備不能鍛造（遊戲規則），請先把數量改成 1', 'warn', 4000); return; }
  const r = fgRule(host.id) || { slots: 0 };
  const affixes = _deepClone(fgAffixes(host));
  while(affixes.length < r.slots) affixes.push(null);
  _fgCtx = { host, onDone, draft: { q: host.qualityTier || 0, affixes, star: host.relicStar || 0, key: host.relicAffixKey || '' } };
  _fgEnsureModal();
  fgRender();
  document.getElementById('fgModal').classList.add('show');
}
function fgOpenEqModal(slotId){ fgOpenModal(G.p.eq && G.p.eq[slotId], () => fgRefreshEqSummary(slotId)); }
function fgOpenListModal(type, idx){ fgOpenModal((type === 'inv' ? G.p.inv : G.wh.items)[idx], () => renderItemTable(type)); }
function fgClose(){ const m = document.getElementById('fgModal'); if(m) m.classList.remove('show'); _fgCtx = null; }
function _fgEnsureModal(){
  if(document.getElementById('fgModal')) return;
  const wrap = document.createElement('div');
  wrap.id = 'fgModal';
  wrap.className = 'modal-overlay';
  wrap.onclick = e => { if(e.target === wrap) fgClose(); };
  wrap.innerHTML = `<div class="modal-box" style="width:640px;max-height:90vh;overflow-y:auto">
    <div style="font-weight:bold;margin-bottom:8px;color:var(--text2)">⚒️ 鍛造（品質／重鑄詞綴／遺物突破）</div>
    <div id="fgBody" style="font-size:13px"></div>
    <div class="form-row" style="margin-top:12px;gap:8px">
      <button class="btn" onclick="fgDraftMax()">全部拉滿</button>
      <button class="btn" onclick="fgDraftClear()">全部清除</button>
      <span style="flex:1"></span>
      <button class="btn" onclick="fgClose()">取消</button>
      <button class="btn btn-accent" onclick="fgApply()">確定</button>
    </div>
  </div>`;
  document.body.appendChild(wrap);
}
// 草稿套回物件的樣子（給驗證與預覽用）
function _fgDraftItem(){
  const { host, draft } = _fgCtx;
  return { id: host.id, qualityTier: draft.q, reforgeAffixes: draft.affixes.filter(Boolean) };
}
function fgRender(){
  if(!_fgCtx) return;
  const { host, draft } = _fgCtx, r = fgRule(host.id) || null;
  const sel = (v, cur) => String(v) === String(cur) ? 'selected' : '';
  const box = (title, body) => `<div style="border:1px solid var(--border);border-radius:6px;padding:8px;margin-top:8px"><b style="color:var(--text2)">${title}</b>${body}</div>`;
  let h = `<div>裝備：<b>${_fgEsc((ITEM_DB[host.id] || {}).n || host.id)}</b></div>`;
  if(r || draft.q){
    h += box('品質', ` <select id="fg_q" onchange="fgDraftQuality(this.value)">${GAME_FORGE.qNames.map((n, i) => i <= Math.max(r ? r.maxQ : 0, draft.q) ? `<option value="${i}" ${sel(i, draft.q)}>${n}（固定數值 ×${1 + GAME_FORGE.qBonus[i]}）</option>` : '').join('')}</select>
      ${r && r.maxQ < 4 ? `<span style="font-size:12px;color:var(--text3)">此武器的階級最高到【${GAME_FORGE.qNames[r.maxQ]}】</span>` : ''}`);
  }
  if(r || draft.affixes.some(Boolean)){
    const pool = r ? GAME_FORGE.pools[r.kind] : [], tiers = Object.entries(GAME_FORGE.tiers);
    const rows = draft.affixes.map((a, i) => {
      const known = !a || pool.some(d => d.key === a.key);
      const used = new Set(draft.affixes.filter((x, j) => x && j !== i).map(x => x.key));
      const cur = a && GAME_FORGE.tiers[a.tier] && fgAffixDef(a.key);
      const old = cur && a.text !== cur[a.tier].text;   // 舊版數值：遊戲裡可免費同步
      return `<div class="form-row" style="gap:6px;flex-wrap:wrap;margin-top:6px">
        <span style="font-size:12px;color:var(--text3)">第 ${i + 1} 條</span>
        <select style="min-width:150px" onchange="fgDraftAffix(${i},'key',this.value)">
          <option value="">── 無 ──</option>${known ? '' : `<option value="${_fgEsc(a.key)}" selected>${_fgEsc(a.name || a.key)}（不適用）</option>`}
          ${pool.map(d => `<option value="${d.key}" ${a ? sel(d.key, a.key) : ''} ${used.has(d.key) ? 'disabled' : ''}>${d.name}</option>`).join('')}
        </select>
        <select ${a ? '' : 'disabled'} onchange="fgDraftAffix(${i},'tier',this.value)">${tiers.map(([k, t]) => `<option value="${k}" ${sel(k, a ? a.tier : 'genesis')}>${t.label}</option>`).join('')}</select>
        <span style="font-size:12px;color:${(a && (GAME_FORGE.tiers[a.tier] || {}).color) || 'var(--text3)'}">${a ? _fgEsc(a.text || '') : ''}${old ? '（舊版數值，重選品階可更新）' : ''}</span>
      </div>`;
    }).join('');
    const res = getReforgeResonance(draft.affixes.filter(Boolean));
    h += box(`重鑄詞綴（最多 ${r ? r.slots : 0} 條，不可重複）`, rows + `<div style="font-size:12px;margin-top:6px;color:${res.color || 'var(--text3)'}">${res.level ? res.label : '3 條神話以上＋10%；3 條創世或 4 條神話以上＋20%'}</div>`);
  }
  const rt = fgRelicType(host.id);
  if(rt){
    const rp = GAME_FORGE.relic.pools[rt] || [];
    h += box('遺物突破', ` <select id="fg_star" onchange="fgDraftRelic('star',this.value)">${GAME_FORGE.relic.stars.map((n, i) => `<option value="${i}" ${sel(i, draft.star)}>${n}</option>`).join('')}</select>
      ${rp.length ? `<select id="fg_key" ${draft.star ? '' : 'disabled'} onchange="fgDraftRelic('key',this.value)">${draft.key ? '' : '<option value="" selected>── 無 ──</option>'}${rp.map(d => `<option value="${d.key}" ${sel(d.key, draft.key)}>${d.name}</option>`).join('')}</select>` : ''}
      <span style="font-size:12px;color:var(--text3)">${_fgEsc(fgRelicText(host.id, draft.star, draft.key))}</span>
      <div style="font-size:12px;color:var(--warn,#f59e0b);margin-top:4px">⚠️ 目前遊戲版本計算能力時不讀這件的突破星級，只會留在存檔裡。</div>`);
  }
  h += `<div style="font-size:11px;color:var(--text3);margin-top:8px;line-height:1.6">能力由遊戲讀檔時重新計算；基本資料頁的 HP/MP 預估已包含品質與重鑄的 HP/MP。</div>`;
  h += fgValidate(_fgDraftItem()).map(e => `<div style="font-size:12px;color:var(--warn,#f59e0b)">⚠️ ${_fgEsc(e)}</div>`).join('');
  document.getElementById('fgBody').innerHTML = h;
}
function fgDraftRelic(f, v){
  if(!_fgCtx) return;
  const d = _fgCtx.draft, rp = GAME_FORGE.relic.pools[fgRelicType(_fgCtx.host.id)] || [];
  if(f === 'key') d.key = v; else d.star = parseInt(v) || 0;
  if(!d.star) d.key = '';
  else if(rp.length && !d.key) d.key = rp[0].key;   // 遊戲首次突破時會綁定 1 條
  fgRender();
}
function fgDraftQuality(v){
  if(!_fgCtx) return;
  _fgCtx.draft.q = parseInt(v) || 0;
  fgRender();
}
function fgDraftAffix(i, f, v){
  if(!_fgCtx) return;
  const af = _fgCtx.draft.affixes, cur = af[i];
  if(f === 'key'){
    const def = v && fgAffixDef(v);
    af[i] = def ? fgBuildAffix(def, cur && GAME_FORGE.tiers[cur.tier] ? cur.tier : 'genesis') : null;
  } else if(cur){
    const def = fgAffixDef(cur.key);
    if(def && GAME_FORGE.tiers[v]) af[i] = fgBuildAffix(def, v);
  }
  fgRender();
}
function fgDraftMax(){
  if(!_fgCtx) return;
  const { host, draft: d } = _fgCtx, r = fgRule(host.id);
  if(fgRelicType(host.id)) fgDraftRelic('star', 3);
  if(!r) return;
  d.q = r.maxQ;
  const pool = GAME_FORGE.pools[r.kind], used = new Set();
  d.affixes = d.affixes.slice(0, r.slots).map(a => { const def = a && pool.find(x => x.key === a.key); if(!def || used.has(def.key)) return null; used.add(def.key); return fgBuildAffix(def, 'genesis'); });
  // 空的槽：武器優先補適合此武器的詞綴（與遊戲的定向相同），再補其他
  const f = r.kind === 'weapon' ? _detectDefaultWeaponFocus(host) : null;
  const fit = p => !f || p.focus === 'all' || p.focus === f || (f !== 'magic' && p.focus === 'phys');
  const rest = [...pool.filter(fit), ...pool.filter(p => !fit(p))].filter(p => !used.has(p.key));
  d.affixes = d.affixes.map(a => a || fgBuildAffix(rest.shift(), 'genesis'));
  fgRender();
}
function fgDraftClear(){
  if(!_fgCtx) return;
  const d = _fgCtx.draft;
  d.q = 0; d.star = 0; d.key = '';
  d.affixes = Array((fgRule(_fgCtx.host.id) || {}).slots || 0).fill(null);
  fgRender();
}
function fgApply(){
  if(!_fgCtx) return;
  const { host, draft: d, onDone } = _fgCtx;
  const errs = fgValidate(_fgDraftItem());
  if(errs.length){ toast('⚠️ ' + errs[0], 'err', 5000); return; }
  // 沒有值又原本就沒有的欄位不要寫進存檔
  const put = (k, v, empty) => { if(!empty || host[k] !== undefined) host[k] = v; };
  put('qualityTier', d.q, !d.q);
  const af = d.affixes.filter(Boolean);
  put('reforgeAffixes', af, !af.length);
  if(fgRelicType(host.id)){
    put('relicStar', d.star, !d.star);
    if(d.key) host.relicAffixKey = d.key; else delete host.relicAffixKey;
  }
  fgClose();
  if(onDone) onDone();
  toast('已更新鍛造', 'ok');
}

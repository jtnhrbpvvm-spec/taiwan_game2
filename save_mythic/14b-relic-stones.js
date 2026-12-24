// ════════════════════════════════════════════════
//  💎 遺物石編輯（對照遊戲 js/44-relic-stones.js）
//
//  存檔裡的兩種形態：
//   · 背包／倉庫裡的遺物石：一般物品 + relicPowerPct（威力%）、relicStar（突破星級）、relicRefines（洗練次數）、
//     relicSubKey（T1/T2 啟靈詞綴，可沒有）
//   · 鑲在裝備上的：裝備.relicStones = [{ id, uid, relicPowerPct, relicRefines, relicStar, lock, relicSubKey? }]
//  規則（與遊戲 rsCanSocketStone 相同）：
//   · 孔數：GAME_RELIC.sockets[裝備ID]（遊戲 rsGetMaxSockets 算出）
//   · 專屬遺物石只能鑲在指定裝備；其他遺物石只能鑲在相同部位
//   · 身上已裝備的裝備，同一種遺物石全身只能鑲 1 顆
//   · 威力 10~50%，各階有保底（T1 10／T2 18／T3 26／T4 35）；星級只在威力 50% 時有效
//   · 啟靈詞綴只有 T1/T2 遺物石有；遊戲鑲嵌時會自動骰一個，修改器鑲嵌時也幫忙補上
//  遺物石對 HP/MP 等能力的加成由遊戲讀檔時重新計算；基本資料頁的 HP/MP 預估不含遺物石的變動。
// ════════════════════════════════════════════════
const RS_SLOT_NAMES = { wpn:'武器', helm:'頭盔', tshirt:'內衣', armor:'盔甲', cloak:'斗篷', gloves:'手套', boots:'長靴',
  shin:'脛甲', shield:'盾牌／臂甲', amulet:'項鍊', ear:'耳環', ring:'戒指', belt:'腰帶' };

function rsIsStoneId(id){ return !!(id && GAME_RELIC.stones[id]); }
function rsMeta(id){ return GAME_RELIC.stones[id] || null; }
function rsMaxSockets(itemId){ return (itemId && GAME_RELIC.sockets[itemId]) || 0; }
function rsHostSlot(itemId){ const d = ITEM_DB[itemId]; if(!d) return null; return d.type === 'wpn' ? 'wpn' : (d.slot || null); }
function rsMinPct(id){ const m = rsMeta(id); return GAME_RELIC.tierMin[(m && m.t) || 1] || 10; }
function rsIsT12(id){ const m = rsMeta(id); return !!(m && (m.t === 1 || m.t === 2)); }
function rsEffPct(st){
  if(!st) return 10;
  const base = Math.max(10, Math.min(50, Math.round(Number(st.relicPowerPct) || 10)));
  const star = Math.max(0, Math.min(3, Math.floor(Number(st.relicStar) || 0)));
  return (base >= 50 && star > 0) ? (GAME_RELIC.starPcts[star] || 50) : base;
}
function rsSubText(st){
  const def = st && rsIsT12(st.id) && GAME_RELIC.sub[st.relicSubKey];
  if(!def) return '';
  const base50 = rsMeta(st.id).t === 2 ? def.t2 : def.t1;
  return `${def.name}：${def.label} +${Math.max(1, Math.round(base50 * rsEffPct(st) / 50))}${def.unit}`;
}
function rsRandomSubKey(){ const ks = Object.keys(GAME_RELIC.sub); return ks[Math.floor(Math.random() * ks.length)]; }
function rsTierTag(id){ const m = rsMeta(id); return m ? 'T' + m.t : ''; }
function rsStoneLabel(id){ return `${rsTierTag(id)} ${(ITEM_DB[id] || {}).n || id}`; }

// 依遊戲規則夾住數值（直接改傳入的物件）；回傳是否有被調整
function rsNormalize(st){
  if(!st || !rsIsStoneId(st.id)) return false;
  const before = JSON.stringify([st.relicPowerPct, st.relicStar, st.relicSubKey]);
  const min = rsMinPct(st.id);
  st.relicPowerPct = Math.max(min, Math.min(50, Math.round(Number(st.relicPowerPct) || min)));
  st.relicStar = st.relicPowerPct >= 50 ? Math.max(0, Math.min(3, Math.floor(Number(st.relicStar) || 0))) : 0;
  if(st.relicRefines == null) st.relicRefines = 0;
  if(!rsIsT12(st.id) || (st.relicSubKey && !GAME_RELIC.sub[st.relicSubKey])) delete st.relicSubKey;
  return JSON.stringify([st.relicPowerPct, st.relicStar, st.relicSubKey]) !== before;
}
// 遺物圖鑑最佳效能紀錄（遊戲 rsRecordDexBest）
function rsRecordDexBest(st){
  if(!G.p || !st || !rsIsStoneId(st.id)) return;
  if(!G.p.relicDexBest || typeof G.p.relicDexBest !== 'object') G.p.relicDexBest = {};
  const pct = Math.max(10, Math.min(50, Math.round(Number(st.relicPowerPct) || 10)));
  if((G.p.relicDexBest[st.id] || 0) < pct) G.p.relicDexBest[st.id] = pct;
}
// 新增到背包／倉庫的遺物石預設欄位（遊戲掉落時的形態）
function rsNewStoneFields(id){
  return { relicPowerPct: 50, relicRefines: 0, relicStar: 0 };
}

// 這顆遺物石能不能鑲在這件裝備上（不含全身唯一）
function rsStoneFits(hostId, stoneId){
  const m = rsMeta(stoneId);
  if(!m) return { ok:false, reason:'不是遺物石' };
  if(!rsMaxSockets(hostId)) return { ok:false, reason:'此裝備無法鑲嵌遺物石' };
  if(m.ex && m.ex.length) return m.ex.includes(hostId) ? { ok:true, excl:true } : { ok:false, reason:'專屬遺物石，只能鑲在：' + m.ex.map(i => (ITEM_DB[i] || {}).n || i).join('／') };
  return rsHostSlot(hostId) === m.s ? { ok:true } : { ok:false, reason:`部位不符（此石限鑲嵌於【${m.sl || RS_SLOT_NAMES[m.s] || m.s}】）` };
}
function rsCompatibleStones(hostId){
  return Object.keys(GAME_RELIC.stones).filter(id => ITEM_DB[id] && rsStoneFits(hostId, id).ok)
    .sort((a, b) => (rsMeta(b).ex ? 1 : 0) - (rsMeta(a).ex ? 1 : 0) || rsMeta(b).t - rsMeta(a).t || ITEM_DB[a].n.localeCompare(ITEM_DB[b].n, 'zh-Hant'));
}
// 檢查一件裝備上的鑲嵌是否合法；ownerEq 給了就再檢查全身唯一（排除 hostKey 這一格）
function rsValidateHost(host, ownerEq, hostKey){
  const errs = [], stones = (host && Array.isArray(host.relicStones)) ? host.relicStones : [];
  if(!stones.length) return errs;
  const max = rsMaxSockets(host.id);
  if(stones.length > max) errs.push(`孔數 ${stones.length} 超過此裝備上限 ${max}`);
  const seen = new Set();
  stones.forEach(st => {
    const f = rsStoneFits(host.id, st && st.id);
    if(!f.ok) errs.push(`${(ITEM_DB[st && st.id] || {}).n || (st && st.id)}：${f.reason}`);
    if(st && seen.has(st.id)) errs.push(`同一件裝備重複鑲了【${(ITEM_DB[st.id] || {}).n}】`);
    if(st) seen.add(st.id);
  });
  if(ownerEq){
    for(const k in ownerEq){
      const e = ownerEq[k];
      if(k === hostKey || !e || !Array.isArray(e.relicStones)) continue;
      e.relicStones.forEach(st => { if(st && seen.has(st.id)) errs.push(`【${(ITEM_DB[st.id] || {}).n}】已鑲在身上其他裝備（${(ITEM_DB[e.id] || {}).n || k}），每種遺物石全身限 1 顆`); });
    }
  }
  return errs;
}
// 裝備頁／背包列用的簡短說明
function rsHostSummaryHTML(host, ownerEq, hostKey){
  if(!host || !host.id) return '';
  const max = rsMaxSockets(host.id), stones = Array.isArray(host.relicStones) ? host.relicStones : [];
  if(!max && !stones.length) return '';
  const errs = rsValidateHost(host, ownerEq, hostKey);
  const names = stones.map(st => `${(ITEM_DB[st.id] || {}).n || st.id}(${rsEffPct(st)}%)`).join('、');
  return `💎 ${stones.length}/${max}${names ? '：' + names : ''}` + (errs.length ? ` <span style="color:var(--warn,#f59e0b)" title="${errs.join('\n').replace(/"/g, '&quot;')}">⚠️ ${errs.length} 個問題</span>` : '');
}

// ── 鑲嵌編輯視窗 ──────────────────────────────
let _rsCtx = null;   // { host, ownerEq, hostKey, draft, onDone }

function rsOpenSocketModal(host, ownerEq, hostKey, onDone){
  if(!host || !host.id){ toast('這一格沒有裝備', 'warn'); return; }
  if(!rsMaxSockets(host.id) && !(host.relicStones || []).length){ toast('此裝備無法鑲嵌遺物石', 'warn'); return; }
  _rsCtx = { host, ownerEq, hostKey, onDone, draft: _deepClone(Array.isArray(host.relicStones) ? host.relicStones : []) };
  _rsEnsureModal();
  rsRenderSocketModal();
  document.getElementById('rsSocketModal').classList.add('show');
}
function rsOpenEqSocketModal(slotId){
  const host = G.p.eq && G.p.eq[slotId];
  rsOpenSocketModal(host, G.p.eq, slotId, () => _rsRefreshEqSummary(slotId));
}
function rsOpenListSocketModal(type, idx){
  const list = type === 'inv' ? G.p.inv : G.wh.items;
  rsOpenSocketModal(list[idx], null, null, () => renderItemTable(type));
}
function rsCloseSocketModal(){
  const m = document.getElementById('rsSocketModal');
  if(m) m.classList.remove('show');
  _rsCtx = null;
}
function _rsEnsureModal(){
  if(document.getElementById('rsSocketModal')) return;
  const wrap = document.createElement('div');
  wrap.id = 'rsSocketModal';
  wrap.className = 'modal-overlay';
  wrap.onclick = e => { if(e.target === wrap) rsCloseSocketModal(); };
  wrap.innerHTML = `<div class="modal-box" style="width:640px;max-height:90vh;overflow-y:auto">
    <div style="font-weight:bold;margin-bottom:4px;color:var(--text2)">💎 遺物石鑲嵌</div>
    <div id="rsSocketHead" style="font-size:12px;color:var(--text3);margin-bottom:10px;line-height:1.6"></div>
    <div id="rsSocketRows"></div>
    <div id="rsSocketErr" style="font-size:12px;color:var(--warn,#f59e0b);margin-top:8px;line-height:1.6"></div>
    <div style="font-size:11px;color:var(--text3);margin-top:8px;line-height:1.6">
      威力 10~50%（各階保底：T1 10%、T2 18%、T3 26%、T4 35%）；威力 50% 才能設定突破星級（★55%／★★62%／★★★70%）。
      啟靈詞綴只有 T1/T2 遺物石有。遺物石的能力（含 HP/MP）由遊戲讀檔時重新計算，基本資料頁的 HP/MP 預估不含遺物石的變動。
    </div>
    <div class="form-row" style="margin-top:12px;gap:8px">
      <button class="btn" id="rsAddBtn" onclick="rsDraftAdd()">＋ 新增一孔</button>
      <span style="flex:1"></span>
      <button class="btn" onclick="rsCloseSocketModal()">取消</button>
      <button class="btn btn-accent" onclick="rsApplySocketModal()">確定</button>
    </div>
  </div>`;
  document.body.appendChild(wrap);
}
function _rsSubOptHTML(cur){
  return `<option value="">── 無 ──</option>` + Object.entries(GAME_RELIC.sub).map(([k, v]) =>
    `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.cat}・${v.name}（${v.label}）</option>`).join('');
}
function rsRenderSocketModal(){
  if(!_rsCtx) return;
  const { host, draft } = _rsCtx, max = rsMaxSockets(host.id);
  const hostSlot = rsHostSlot(host.id);
  document.getElementById('rsSocketHead').innerHTML =
    `裝備：<b>${(ITEM_DB[host.id] || {}).n || host.id}</b>（${RS_SLOT_NAMES[hostSlot] || hostSlot || '?'}）　孔數 ${draft.length}/${max}` +
    (_rsCtx.ownerEq ? '　·　身上裝備會檢查全身唯一' : '');
  const compat = rsCompatibleStones(host.id);
  const rows = draft.map((st, i) => {
    const ids = compat.includes(st.id) ? compat : [st.id, ...compat];
    const opts = ids.map(id => `<option value="${id}" ${id === st.id ? 'selected' : ''}>${rsStoneLabel(id)}${rsMeta(id) && rsMeta(id).ex ? '（專屬）' : ''}</option>`).join('');
    const t12 = rsIsT12(st.id), min = rsMinPct(st.id);
    const fit = rsStoneFits(host.id, st.id);
    return `<div style="border:1px solid var(--border);border-radius:6px;padding:8px;margin-bottom:8px">
      <div class="form-row" style="gap:6px;flex-wrap:wrap">
        <b style="color:var(--text2)">第 ${i + 1} 孔</b>
        <select style="flex:1;min-width:200px" onchange="rsDraftSet(${i},'id',this.value)">${opts}</select>
        <button class="btn btn-danger" style="padding:2px 8px" onclick="rsDraftRemove(${i})">拆除</button>
      </div>
      <div class="form-row" style="gap:6px;flex-wrap:wrap;margin-top:6px;font-size:12px">
        威力 <input type="number" value="${st.relicPowerPct}" min="${min}" max="50" style="width:56px" onchange="rsDraftSet(${i},'relicPowerPct',this.value)">%
        星級 <select ${st.relicPowerPct >= 50 ? '' : 'disabled title="威力 50% 才能突破"'} onchange="rsDraftSet(${i},'relicStar',this.value)">
          ${[0,1,2,3].map(n => `<option value="${n}" ${n === (st.relicStar || 0) ? 'selected' : ''}>${n ? '★'.repeat(n) + '（' + GAME_RELIC.starPcts[n] + '%）' : '無'}</option>`).join('')}
        </select>
        ${t12 ? `啟靈 <select onchange="rsDraftSet(${i},'relicSubKey',this.value)">${_rsSubOptHTML(st.relicSubKey || '')}</select>` : ''}
        <label class="eq-flag"><input type="checkbox" ${st.lock ? 'checked' : ''} onchange="rsDraftSet(${i},'lock',this.checked)"> 鎖定</label>
        <span style="color:var(--text3)">實際效能 ${rsEffPct(st)}%${t12 && st.relicSubKey ? '　' + rsSubText(st) : ''}${fit.excl ? '　<span style="color:var(--relic)">古物昇華</span>' : ''}</span>
      </div>
    </div>`;
  }).join('');
  document.getElementById('rsSocketRows').innerHTML = rows || `<div style="color:var(--text3);font-size:12px">目前沒有鑲嵌遺物石。</div>`;
  document.getElementById('rsAddBtn').disabled = draft.length >= max || !compat.length;
  document.getElementById('rsSocketErr').innerHTML = rsValidateHost({ id: host.id, relicStones: draft }, _rsCtx.ownerEq, _rsCtx.hostKey).map(e => '⚠️ ' + e).join('<br>');
}
function rsDraftAdd(){
  if(!_rsCtx) return;
  const { host, draft } = _rsCtx;
  const used = new Set(draft.map(s => s.id));
  if(_rsCtx.ownerEq) for(const k in _rsCtx.ownerEq){ const e = _rsCtx.ownerEq[k]; if(k !== _rsCtx.hostKey && e && Array.isArray(e.relicStones)) e.relicStones.forEach(s => s && used.add(s.id)); }
  const compat = rsCompatibleStones(host.id);
  const id = compat.find(i => !used.has(i)) || compat[0];
  if(!id){ toast('沒有可以鑲在這件裝備上的遺物石', 'warn'); return; }
  const st = { id, uid: genUID(), relicPowerPct: 50, relicRefines: 0, relicStar: 0, lock: false };
  if(rsIsT12(id)) st.relicSubKey = rsRandomSubKey();
  draft.push(st);
  rsRenderSocketModal();
}
function rsDraftRemove(i){
  if(!_rsCtx) return;
  _rsCtx.draft.splice(i, 1);
  rsRenderSocketModal();
}
function rsDraftSet(i, field, val){
  if(!_rsCtx || !_rsCtx.draft[i]) return;
  const st = _rsCtx.draft[i];
  if(field === 'id'){
    if(st.id !== val){ st.id = val; st.relicRefines = 0; delete st.relicSubKey; if(rsIsT12(val)) st.relicSubKey = rsRandomSubKey(); }
  } else if(field === 'lock'){
    st.lock = !!val;
  } else if(field === 'relicSubKey'){
    if(val) st.relicSubKey = val; else delete st.relicSubKey;
  } else {
    st[field] = parseInt(val) || 0;
  }
  if(rsNormalize(st) && field === 'relicPowerPct') toast(`威力已調整為 ${st.relicPowerPct}%（此階範圍 ${rsMinPct(st.id)}~50%）`, 'warn');
  rsRenderSocketModal();
}
function rsApplySocketModal(){
  if(!_rsCtx) return;
  const { host, draft, ownerEq, hostKey, onDone } = _rsCtx;
  draft.forEach(rsNormalize);
  const errs = rsValidateHost({ id: host.id, relicStones: draft }, ownerEq, hostKey);
  if(errs.length){ toast('⚠️ ' + errs[0], 'err', 5000); return; }
  if(draft.length || Array.isArray(host.relicStones)) host.relicStones = draft;
  draft.forEach(rsRecordDexBest);
  rsCloseSocketModal();
  if(onDone) onDone();
  toast('已更新遺物石鑲嵌', 'ok');
}
function _rsRefreshEqSummary(slotId){
  const el = document.getElementById(`eq_${slotId}_rs`);
  if(!el) return;
  const host = G.p.eq && G.p.eq[slotId];
  const html = rsHostSummaryHTML(host, G.p.eq, slotId);
  el.style.display = html ? '' : 'none';
  const txt = el.querySelector('.rs-sum');
  if(txt) txt.innerHTML = html;
}

// ── 背包／倉庫列：遺物石本身的欄位 ──────────────
function rsListCellHTML(type, i, it){
  if(rsIsStoneId(it.id)){
    const min = rsMinPct(it.id), pct = it.relicPowerPct == null ? '' : it.relicPowerPct;
    return `<span style="white-space:nowrap;font-size:12px" title="${rsTierTag(it.id)}　威力 ${min}~50%${it.relicPowerPct == null ? '\n⚠️ 沒有威力欄位：遊戲會當成舊版遺物轉換' : ''}">
      <input type="number" value="${pct}" min="${min}" max="50" style="width:48px" placeholder="?" onchange="rsListSet('${type}',${i},'relicPowerPct',this.value)">%
      <select style="width:64px" ${it.relicPowerPct >= 50 ? '' : 'disabled'} onchange="rsListSet('${type}',${i},'relicStar',this.value)">
        ${[0,1,2,3].map(n => `<option value="${n}" ${n === (it.relicStar || 0) ? 'selected' : ''}>${n ? '★'.repeat(n) : '—'}</option>`).join('')}
      </select>
      ${rsIsT12(it.id) ? `<select style="width:84px" title="啟靈詞綴" onchange="rsListSet('${type}',${i},'relicSubKey',this.value)">${_rsSubOptHTML(it.relicSubKey || '')}</select>` : ''}
    </span>`;
  }
  const max = rsMaxSockets(it.id), n = Array.isArray(it.relicStones) ? it.relicStones.length : 0;
  if(!max && !n) return '<span style="color:var(--text3)">—</span>';
  const bad = rsValidateHost(it, null, null).length;
  return `<button class="btn" style="padding:1px 6px;font-size:12px" onclick="rsOpenListSocketModal('${type}',${i})"
    title="${(it.relicStones || []).map(s => (ITEM_DB[s.id] || {}).n + ' ' + rsEffPct(s) + '%').join('\n')}">💎 ${n}/${max}${bad ? ' ⚠️' : ''}</button>`;
}
function rsListSet(type, idx, field, val){
  const list = type === 'inv' ? G.p.inv : G.wh.items;
  const it = list[idx];
  if(!it) return;
  if(field === 'relicSubKey'){ if(val) it.relicSubKey = val; else delete it.relicSubKey; }
  else it[field] = parseInt(val) || 0;
  if(rsNormalize(it) && field === 'relicPowerPct') toast(`威力已調整為 ${it.relicPowerPct}%（此階範圍 ${rsMinPct(it.id)}~50%）`, 'warn');
  rsRecordDexBest(it);
  renderItemTable(type);
}

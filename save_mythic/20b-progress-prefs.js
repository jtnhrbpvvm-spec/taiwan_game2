// ════════════════════════════════════════════════
//  🎯 進度與偏好（進階頁）：保底次數、自動變身、首領冷卻／迴避、遺物石自動分解、每日回禮
//  全部是 onchange 直接寫進 G.p；沒動過的欄位不會寫入，讀檔後不修改直接匯出仍與原檔相同。
//   · qualityPityCounter／relicPityCounter：累計失敗次數，達門檻後下一次必成
//   · _reforgePity = { tier3, tier4 }：連續沒中的次數，達「門檻−1」時下一次必出
//   · lastPolyChoice：自動變身預設；bossRespawnAt = { 地圖: 可再出現的時間戳 }
//   · bossAvoidAllow = { 地圖: [首領ID] }：開啟自動迴避首領時「不迴避、照打」的首領；沒列出＝全部迴避
//   · rsAutoDismantleBelow（0=關閉）／rsAutoKeepTier（0=不保護，預設 4）／rsAutoKeepFirst（預設開）
//   · wcDailyReturnGift = { day, cnt }：今天已領的 NPC 回禮次數
// ════════════════════════════════════════════════
let _ppBossMap = '';
function _ppEsc(s){ return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function _ppInt(v, max){ return Math.max(0, Math.min(max, Math.floor(Number(v) || 0))); }
function _ppToday(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

function renderProgressPrefs(){
  const el = document.getElementById('progressPrefs');
  if(!el || !G.p) return;
  const p = G.p, M = GAME_MISC, num = (label, val, max, call, hint) => `<div class="form-row"><span class="form-label" style="width:150px">${label}</span>
    <span><input type="number" value="${val}" min="0" max="${max}" style="width:70px" onchange="${call}"> / ${max}　<span style="font-size:12px;color:var(--text3)">${hint}</span></span></div>`;
  let h = '<div class="section-title">保底次數</div>';
  h += num('品質升階', _ppInt(p.qualityPityCounter, M.qualityPity), M.qualityPity, "ppSetCounter('qualityPityCounter',this.value)", '滿了下一次必定成功');
  h += num('遺物突破', _ppInt(p.relicPityCounter, M.relicPity), M.relicPity, "ppSetCounter('relicPityCounter',this.value)", '滿了下一次必定成功');
  Object.entries(M.reforgePity).forEach(([k, t]) => {
    h += num(_ppEsc(t.name), _ppInt((p._reforgePity || {})[k], t.max - 1), t.max - 1, `ppSetReforge('${k}',this.value)`, `滿了下一次必出【${(GAME_FORGE.tiers[t.tier] || {}).label || t.tier}】`);
  });
  const g = p.wcDailyReturnGift, used = g && g.day === _ppToday() ? _ppInt(g.cnt, M.giftCap) : 0;
  h += num('今天已領 NPC 回禮', used, M.giftCap, 'ppSetGift(this.value)', '改成 0 可以再領');

  h += '<div class="section-title">自動變身預設</div>';
  const cur = p.lastPolyChoice || '';
  h += `<div class="form-row"><select id="pp_poly" style="max-width:260px" onchange="ppSetPoly(this.value)"><option value="">── 未設定 ──</option>${cur && !M.poly.includes(cur) ? `<option selected>${_ppEsc(cur)}</option>` : ''}${M.poly.map(n => `<option ${n === cur ? 'selected' : ''}>${_ppEsc(n)}</option>`).join('')}</select>
    <span style="font-size:12px;color:var(--text3)">等級、職業或武器不符時，遊戲會暫停自動變身</span></div>`;

  h += '<div class="section-title">遺物石自動分解</div>';
  const keep = p.rsAutoKeepTier == null ? 4 : _ppInt(p.rsAutoKeepTier, 4);
  h += `<div class="form-row"><span>分解威力低於</span><input type="number" id="pp_dis" value="${_ppInt(p.rsAutoDismantleBelow, 49)}" min="0" max="49" style="width:60px" onchange="ppSetNum('rsAutoDismantleBelow',this.value,49)"><span>% 的遺物石（0＝關閉）</span></div>
    <div class="form-row"><span>保護階級</span><select id="pp_keep" onchange="ppSetNum('rsAutoKeepTier',this.value,4)">${[0,1,2,3,4].map(n => `<option value="${n}" ${n === keep ? 'selected' : ''}>${n ? 'T' + n + (n < 4 ? ' 以上' : '') : '不保護'}</option>`).join('')}</select>
    <label class="eq-flag"><input type="checkbox" id="pp_first" ${p.rsAutoKeepFirst === undefined || p.rsAutoKeepFirst ? 'checked' : ''} onchange="ppSetFirst(this.checked)"> 圖鑑還沒收錄的第一顆不分解</label></div>`;

  h += '<div class="section-title">首領重生冷卻（30 分鐘）</div>';
  const now = Date.now(), cds = Object.entries(p.bossRespawnAt || {}).filter(([, t]) => Number(t) > now);
  const mapN = id => { const f = M.fixedBoss.find(x => x.v === id); return f ? f.t : id; };
  h += cds.length ? cds.map(([id, t]) => `<div class="form-row"><span style="min-width:150px">${_ppEsc(mapN(id))}</span><span>還有 ${Math.ceil((t - now) / 60000)} 分鐘</span><button class="btn btn-sm" onclick="ppClearBoss('${_ppEsc(id)}')">立即重生</button></div>`).join('')
    + '<div class="form-row"><button class="btn btn-sm btn-accent" onclick="ppClearBoss()">全部立即重生</button></div>'
    : `<div style="font-size:12px;color:var(--text3)">目前沒有冷卻中的首領（適用：${_ppEsc(M.fixedBoss.map(x => x.t).join('、'))}）</div>`;

  const allow = p.bossAvoidAllow || {}, maps = M.bossMaps, set = maps.filter(m => Array.isArray(allow[m.v]) && allow[m.v].length).length;
  if(!maps.some(m => m.v === _ppBossMap)) _ppBossMap = (maps.find(m => Array.isArray(allow[m.v]) && allow[m.v].length) || maps[0] || {}).v || '';
  const m = maps.find(x => x.v === _ppBossMap), al = new Set(Array.isArray(allow[_ppBossMap]) ? allow[_ppBossMap] : []);
  h += `<div class="section-title">自動迴避首領</div><div style="font-size:12px;color:var(--text3);margin-bottom:4px">勾選＝迴避（遊戲預設全部迴避），取消勾選＝照打。已自訂 ${set} 張地圖。</div>
    <div class="form-row"><select id="pp_bossMap" style="max-width:260px" onchange="_ppBossMap=this.value;renderProgressPrefs()">${maps.map(x => `<option value="${x.v}" ${x.v === _ppBossMap ? 'selected' : ''}>${Array.isArray(allow[x.v]) && allow[x.v].length ? '● ' : ''}${_ppEsc(x.t)}</option>`).join('')}</select>
    <button class="btn btn-sm" onclick="ppAvoidAll(true)">此圖全部迴避</button><button class="btn btn-sm" onclick="ppAvoidAll(false)">此圖全部照打</button></div>
    <div class="form-row" style="gap:12px;flex-wrap:wrap">${m ? m.b.map(([id, n, lv]) => `<label class="eq-flag"><input type="checkbox" ${al.has(id) ? '' : 'checked'} onchange="ppAvoid('${_ppEsc(id)}',this.checked)"> ${_ppEsc(n)} Lv.${lv}</label>`).join('') : ''}</div>`;
  el.innerHTML = h;
}
function ppSetNum(f, v, max){ G.p[f] = _ppInt(v, max); renderProgressPrefs(); }
function ppSetCounter(f, v){ ppSetNum(f, v, f === 'qualityPityCounter' ? GAME_MISC.qualityPity : GAME_MISC.relicPity); }
function ppSetReforge(k, v){
  if(!_isPlainObj(G.p._reforgePity)) G.p._reforgePity = {};
  G.p._reforgePity[k] = _ppInt(v, GAME_MISC.reforgePity[k].max - 1);
  renderProgressPrefs();
}
function ppSetGift(v){ G.p.wcDailyReturnGift = { day: _ppToday(), cnt: _ppInt(v, GAME_MISC.giftCap) }; renderProgressPrefs(); }
function ppSetPoly(n){ if(n) G.p.lastPolyChoice = n; else delete G.p.lastPolyChoice; renderProgressPrefs(); }
function ppSetFirst(on){ G.p.rsAutoKeepFirst = !!on; renderProgressPrefs(); }
function ppClearBoss(id){
  if(!_isPlainObj(G.p.bossRespawnAt)) return;
  if(id) delete G.p.bossRespawnAt[id]; else G.p.bossRespawnAt = {};
  renderProgressPrefs();
  toast('已清除首領冷卻', 'ok');
}
function _ppWriteAvoid(arr){
  if(!_isPlainObj(G.p.bossAvoidAllow)) G.p.bossAvoidAllow = {};
  if(arr.length) G.p.bossAvoidAllow[_ppBossMap] = arr; else delete G.p.bossAvoidAllow[_ppBossMap];
  renderProgressPrefs();
}
function ppAvoid(id, avoid){
  const cur = ((G.p.bossAvoidAllow || {})[_ppBossMap] || []).filter(x => x !== id);
  _ppWriteAvoid(avoid ? cur : [...cur, id]);
}
function ppAvoidAll(avoid){ const m = GAME_MISC.bossMaps.find(x => x.v === _ppBossMap); if(m) _ppWriteAvoid(avoid ? [] : m.b.map(b => b[0])); }

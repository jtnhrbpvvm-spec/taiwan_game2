'use strict';
// 手機版「特殊副本」（1.1.25）：試煉之塔（單人）、龍息躲避戰。
// 遊戲端在 game-hook.js 的 TOWER 段落與 __rajaPetBreath；指令借用裝備強化的通道（見 mobile-game.js 的 dungeon）。
const DG_TOWER = ['Lv 60', 'Lv 90', 'Lv 120+'], DG_TOWER_LV = [60, 90, 120], DG_BREATH = ['普通', '困難', '煉獄'];
let dgTimer = 0;

function dungeonPage() {
  const id = account;
  let quota = null, status = null, waiting = false;
  const ask = async args => { const r = await rpc('forge.run', args, id); if (r.error) throw Error(r.error); if (!r.ok) throw Error('請先重新開啟遊戲再試'); };

  const tower = section('試煉之塔（單人）');
  tower.append(el('p', '在塔裡會自動打怪、集火首領、躲地上預警，打完回原本的練功地圖。要先離開遊戲隊伍。', { className: 'hint' }));
  const diff = field(tower, '難度', select(DG_TOWER.map((n, i) => [i, n]), 0));
  const floor = field(tower, '從第幾層開始', select([[1, '第 1 層']], 1));
  const until = field(tower, '打到第幾層', select([[0, '打到結束']], 0));
  const towerQuota = el('p', '讀取本週進度中…', { id: 'dg-tower-quota' }), towerNow = el('p', '', { id: 'dg-tower-now' });
  const towerGo = button('開始挑戰', async () => { await ask({ dungeon: 'tower.start', diff: Number(diff.value), floor: Number(floor.value), until: Number(until.value) }); message('已開始'); await refresh(); });
  const towerStop = button('停止並離開', async () => { if (status?.tower.in && !confirm('離開後，這次要從頭打。確定離開試煉之塔？')) return; await ask({ dungeon: 'tower.stop' }); message('已停止'); await refresh(); });
  towerGo.className = 'primary'; towerGo.id = 'dg-tower-start'; towerStop.id = 'dg-tower-stop';
  const row1 = el('div', null, { className: 'row' }); row1.append(towerGo, towerStop); tower.append(towerQuota, row1, towerNow);

  const breath = section('龍息躲避戰（單人）');
  breath.append(el('p', '自動回主城進場、躲龍息。手機較慢或網路不穩時不保證過關。', { className: 'hint' }));
  const bdiff = field(breath, '難度', select(DG_BREATH.map((n, i) => [i, n]), 0));
  const repeat = check(breath, '沒過就再挑戰，直到通關', false);
  const breathQuota = el('p', '讀取本週寶盒中…', { id: 'dg-breath-quota' }), breathNow = el('p', '', { id: 'dg-breath-now' });
  const breathGo = button('進入挑戰', async () => { await ask({ dungeon: 'breath.enter', diff: Number(bdiff.value), repeat: repeat.checked }); message('已進場'); await refresh(); });
  const breathStop = button('停止重複挑戰', async () => { await ask({ dungeon: 'breath.stop' }); message('已停止，這一場打完就不再進場'); await refresh(); });
  breathGo.className = 'primary'; breathGo.id = 'dg-breath-start'; breathStop.id = 'dg-breath-stop';
  const row2 = el('div', null, { className: 'row' }); row2.append(breathGo, breathStop); breath.append(breathQuota, row2, breathNow);

  function floors() {
    const d = Number(diff.value), top = d === 2 ? 30 : 20, info = quota?.tower?.diffs?.[d], best = info?.floor || 0;
    const open = Math.min(top - 4, Math.floor(best / 5) * 5 + 1), keep = floor.value, keepUntil = until.value;
    floor.replaceChildren(...[1, 6, 11, 16, 21, 26].filter(f => f <= open).map(f => el('option', `第 ${f} 層`, { value: String(f) })));
    floor.value = [...floor.options].some(o => o.value === keep) ? keep : '1';
    const from = Number(floor.value), ends = [];
    for (let f = from + 4; f < top; f += 5) ends.push(f);
    until.replaceChildren(el('option', '打到結束', { value: '0' }), ...ends.map(f => el('option', `打完第 ${f} 層就離開`, { value: String(f) })));
    until.value = [...until.options].some(o => o.value === keepUntil) ? keepUntil : '0';
    const q = quota?.tower;
    towerQuota.textContent = !q ? '讀取本週進度中…' : q.error ? `讀不到本週進度：${q.error}` : q.open === false ? '遊戲目前沒有開放試煉之塔。'
      : q.level < DG_TOWER_LV[d] ? `目前 Lv${q.level}，這個難度要 Lv${DG_TOWER_LV[d]}。`
      : `本週最高到第 ${best}／${top} 層${info?.lock && !info.lock.mine ? `（本週獎勵綁在 ${info.lock.name}，這次是助戰）` : ''}`;
  }
  function breathInfo() {
    const q = quota?.breath, d = q?.diffs?.[Number(bdiff.value)];
    breathQuota.textContent = !q ? '讀取本週寶盒中…' : q.error ? `讀不到本週寶盒：${q.error}` : !d ? '' : `本週已拿 ${d.got + d.team}／${q.boxes + q.bonus} 個寶盒${d.open ? '' : '（要先通關前一個難度）'}`;
  }
  function buttons() {
    const t = status?.tower, b = status?.breath, q = quota?.tower, d = Number(diff.value), bq = quota?.breath?.diffs?.[Number(bdiff.value)];
    const busy = !status?.ready || !!t?.in || !!t?.job || !!b?.inside || !!b?.repeat;
    towerGo.disabled = busy || !q || !!q.error || q.open === false || q.level < DG_TOWER_LV[d];
    towerStop.disabled = !(t?.in || t?.job);
    breathGo.disabled = busy || !b?.available || !bq || !bq.open;
    breathStop.disabled = !b?.repeat;
  }
  diff.onchange = floor.onchange = () => { floors(); buttons(); };
  bdiff.onchange = () => { breathInfo(); buttons(); };

  async function readQuota() {
    quota = await rpc('forge.get', { dungeon: 'quota' }, id).catch(e => ({ tower: { error: e.message }, breath: { error: e.message } }));
    if (!tower.isConnected) return;
    floors(); breathInfo(); buttons();
  }
  async function refresh() {
    if (waiting) return; waiting = true;
    try {
      const r = await rpc('forge.get', { dungeon: 'status' }, id);
      if (!tower.isConnected) return;
      if (!r.dungeon) throw Error('請先重新開啟遊戲，讓新版功能生效');
      const before = status, t = r.dungeon.tower, b = r.dungeon.breath; status = r.dungeon;
      towerNow.textContent = t.in ? `在塔裡：${t.room.split('・').slice(1).join('・')}${t.job?.best ? `（到第 ${t.job.best} 層）` : ''}` : t.job ? `準備中：${t.job.phase}` : t.last ? `上次：${t.last.result}` : '';
      breathNow.textContent = b?.inside ? `挑戰中：${b.difficulty || ''}，愛心 ${b.hearts ?? '?'}，剩 ${b.seconds ?? '?'} 秒` : b?.repeat ? `重複挑戰：第 ${b.repeat.tries + 1} 次，${b.repeat.phase}` : b?.last ? `上次：${b.last.text}` : '';
      buttons();
      if (before && ((before.tower.in && !t.in) || (before.breath?.inside && !b?.inside) || (!before.ready && status.ready))) readQuota();
    } catch (e) { if (tower.isConnected) { status = null; towerNow.textContent = e.message; buttons(); } }
    finally { waiting = false; }
  }
  buttons();
  clearInterval(dgTimer);
  dgTimer = setInterval(() => { if (!tower.isConnected) { clearInterval(dgTimer); return; } refresh(); }, 3000);
  refresh(); readQuota();
}

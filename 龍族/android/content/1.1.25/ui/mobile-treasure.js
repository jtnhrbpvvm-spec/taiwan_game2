'use strict';
// 手機版「藏寶圖」（1.1.24）：單隻自動鑑定（遊戲支援就批量）、一張一張打完，再回原本的練功圖。
// 遊戲端在 game-hook.js 的 TREASURE 段落；指令借用裝備強化的通道（見 mobile-game.js）。
// 用到 mobile.js 的 $、el、button、section、field、select、check、rpc、message、account、tab、page。
const trTime = s => `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒`;
let trTimer = 0;

function treasurePage() {
  const box = section('藏寶圖');
  box.append(el('p', '自動鑑定背包裡的藏寶圖，一張一張打完，再回原本的練功地圖。要 Lv110 以上，只處理目前選的這隻。', { className: 'hint' }));
  const identify = check(box, '自動鑑定未鑑定的藏寶圖（一次鑑定多張）', true);
  const pick = field(box, '使用順序', select([['', '照背包順序'], ['low', '最低等先用'], ['high', '最高等先用']], ''));
  let touched = false; // 還沒改過就帶上次的勾選
  identify.onchange = pick.onchange = () => { touched = true; };
  const go = async (op, opts) => { const r = await rpc('forge.run', { treasure: op, opts }); if (r.error) throw Error(r.error); if (!r.ok) throw Error('請先重新開啟遊戲再試'); };
  const start = button('開始自動藏寶圖', async () => { await go('start', { identify: identify.checked, pick: pick.value }); message('已開始'); await refresh(); });
  const stop = button('停止', async () => { await go('stop'); message('已停止'); await refresh(); });
  start.className = 'primary'; start.id = 'tr-start'; stop.id = 'tr-stop'; start.disabled = stop.disabled = true;
  const row = el('div', null, { className: 'row' }); row.append(start, stop); box.append(row);
  const now = section('目前狀況'), body = el('div', '讀取中…', { id: 'tr-status' }); now.append(body);
  const got = section('這次開過的藏寶圖'), list = el('div', null, { id: 'tr-opened' }); got.append(list);
  const id = account;

  function show(t) {
    const j = t.job, lines = [];
    if (!touched) { identify.checked = t.prefs.identify !== false; pick.value = t.prefs.pick || ''; }
    identify.disabled = pick.disabled = !!j;
    if (!t.ready) lines.push('還沒進入遊戲。');
    else if (!t.open) lines.push('遊戲目前沒有開放藏寶圖。');
    else if (t.level < 110) lines.push(`目前 Lv${t.level}，Lv110 才能開藏寶圖。`);
    lines.push(`背包：未鑑定 ${t.counts.unid} 張、可以打的 ${t.counts.maps} 張`);
    if (j) {
      lines.push(`進行中：${j.phase}`, `已完成 ${j.done} 張、鑑定 ${j.identified} 張`);
      if (j.why) lines.push(`還沒出發：${j.why}`);
    } else if (t.last) lines.push(`上次：${t.last.result}`);
    if (t.run && t.run.open) lines.push(`這張剩下 ${trTime(t.run.left)}`);
    if (!t.revive) lines.push('「自動復活」沒有開：在藏寶圖裡倒下就會停在那裡，建議先到「自動功能」設定打開。');
    body.replaceChildren(...lines.map(s => el('p', s)));
    start.disabled = !!j || !t.ready; stop.disabled = !j;
    list.replaceChildren(...(t.opened.length ? [...t.opened].reverse().map(o => el('p', `${new Date(o.at).toLocaleTimeString()} ${o.name}`)) : [el('p', '還沒有。', { className: 'hint' })]));
  }
  let loading = false;
  async function refresh() {
    if (loading) return; loading = true;
    try {
      const r = await rpc('forge.get', { treasure: 1 }, id);
      if (!body.isConnected) return;
      if (!r.treasure) throw Error('請先重新開啟遊戲，讓新版功能生效');
      show(r.treasure);
    } catch (e) { if (body.isConnected) { body.textContent = e.message; start.disabled = stop.disabled = true; } }
    finally { loading = false; }
  }
  clearInterval(trTimer);
  trTimer = setInterval(() => { if (!body.isConnected) { clearInterval(trTimer); return; } refresh(); }, 3000);
  refresh();
}

'use strict';
// 手機版「裝備強化」（使用者 2026-12-06：電腦版的強化頁太大，手機另做一版）。
// 版面：上面身上 8 格（新版遊戲 9 格，多背部）、下面背包（預設只列裝備）；點一件從下方拉出選單（遊戲能力卡片＋強化／提升稀有度／洗鍊／升階）；
// 最下面「掛機自動合成」勾了、改了就自動記住。資料跟電腦版同一套（game-hook 的 __rajaPetForge，經 mobile-game.js）。
// 用到 mobile.js 的 $、el、button、section、field、select、check、number、rpc、message、settings、auto、styles、renderGameHtml、page。
const FG = { info: null, pick: null, onlyGear: true, timer: 0, rev: 0, slots: new Map(), filled: '' };
const FG_RAR = ['普通', '稀有', '高級', '史詩'];
const FG_PART = ['武器', '盾牌', '頭盔', '鎧甲', '項鍊', '鞋子', '飾品', '飾品', '背部']; // 第 9 格背部＝披風／翅膀（遊戲 2026-12 新增）
const fgMoney = n => (n >= 1e4 ? `${Math.floor(n / 1e4).toLocaleString()} 萬` : Number(n || 0).toLocaleString());
const fgAff = a => `${a.greater ? '★ ' : ''}${a.text ? `${a.text}${a.fixed ? '（固定）' : a.range ? `（${a.range}・品質 ${a.q}%）` : `（品質 ${a.q}%）`}` : `${a.name} ${a.fixed ? '（固定）' : `品質 ${a.q}%`}`}`;
// 遊戲樣式很大（約 2MB），每格各塞一份手機會很慢：共用一份樣式表
let fgSheetCss = null;
function fgRender(node, html, extra = '') {
  if (!fgSheetCss || fgSheetCss.rajaLen !== gameStyles.length) { fgSheetCss = new CSSStyleSheet(); fgSheetCss.rajaLen = gameStyles.length; fgSheetCss.replaceSync(gameStyles.replace(/:root\b/g, ':host') + '\n:host{display:block;color-scheme:dark;font:14px/1.5 sans-serif;min-width:0}'); }
  const root = node.shadowRoot || node.attachShadow({ mode: 'open' });
  const local = new CSSStyleSheet(); local.replaceSync(extra);
  root.adoptedStyleSheets = [fgSheetCss, local];
  const box = el('div'); box.className = gameStyleClass; box.innerHTML = html;
  root.replaceChildren(box);
}
const fgWhere = c => `${c.bag ? '背包' : `身上・${FG_PART[c.slot] || ''}`}`;

function forgePage() {
  const rev = ++FG.rev;
  FG.pick = null; FG.filled = '';
  const top = section('裝備強化');
  top.append(el('p', '點一件裝備，下面會拉出選單：看能力卡片、強化、提升稀有度、洗鍊、升階。', { className: 'hint' }));
  const have = el('p', '', { className: 'hint', id: 'fg-have' });
  const job = el('div', null, { className: 'row', id: 'fg-job' });
  top.append(have, job);
  const eq = section('身上');
  const eqGrid = el('div', null, { className: 'grid fg-grid', id: 'fg-equip' });
  eq.append(eqGrid);
  const bag = section('背包');
  const only = check(bag, '只列裝備（不列藥水、材料）', FG.onlyGear);
  only.onchange = () => { FG.onlyGear = only.checked; fgDraw(); };
  const bagGrid = el('div', null, { className: 'grid fg-grid', id: 'fg-bag' });
  bag.append(el('p', '', { className: 'hint', id: 'fg-bag-count' }), bagGrid);
  fgChaosSection();
  fgFuseSection();
  const logBox = section('紀錄');
  logBox.append(el('pre', '還沒有紀錄', { id: 'fg-log', className: 'hint' }));
  fgRefresh().catch(e => message(e.message));
  clearInterval(FG.timer);
  FG.timer = setInterval(() => { if (FG.rev !== rev || !$('fg-equip')) { clearInterval(FG.timer); return; } fgRefresh().catch(() => {}); }, 2500);
}

async function fgRefresh() {
  const rev = FG.rev;
  const r = await rpc('forge.get', { sel: FG.pick ? { bag: FG.pick.bag, slot: FG.pick.slot } : null });
  if (rev !== FG.rev || !$('fg-equip')) return;
  FG.info = r;
  fgDraw();
  if ($('fg-sheet').open) fgSheet();
}

// 格子：遊戲自己的圖示（items.slots），讀不到就寫名字
async function fgCells(grid, rows) {
  const key = JSON.stringify(rows.map(r => [r.sig || r.label, r.on, r.dim, r.mark]));
  if (grid.dataset.key === key) return;
  grid.dataset.key = key;
  const need = rows.filter(r => r.sig && !FG.slots.has(r.sig)).map(r => r.sig);
  if (need.length) {
    const got = await rpc('items.slots', { list: need }).catch(() => ({}));
    for (const s of need) FG.slots.set(s, got.slots?.[s] || '');
    await styles().catch(() => {});
  }
  if (grid.dataset.key !== key) return;
  grid.replaceChildren(...rows.map(r => {
    const b = el('div', null, { className: `item fg-cell${r.on ? ' on' : ''}${r.dim ? ' dim' : ''}${r.sig ? '' : ' empty'}` });
    if (r.sig) {
      b.setAttribute('role', 'button'); b.tabIndex = 0; b.title = r.name;
      b.onclick = () => r.click?.();
      const html = FG.slots.get(r.sig);
      if (html) {
        const box = el('div', null, { className: 'fg-icon' });
        // 遊戲的格子按鈕沒寫大小（在遊戲裡靠外層撐開），這裡撐滿整格
        fgRender(box, html, ':host{height:100%}:host>div{height:100%}:host>div>*{width:100%;height:100%}');
        b.append(box);
      } else b.append(el('span', r.name, { className: 'fallback' }));
      if (r.mark) b.append(el('b', r.mark, { className: 'fg-mark' }));
    } else b.append(el('span', r.label || '', { className: 'fallback' }));
    return b;
  }));
}

function fgPriorityAt() {
  const fp = settings().fusePriority, p = auto().fusePriority;
  if (p && fp && p.bag === !!fp.bag && p.sig === fp.sig) return { bag: p.bag, slot: p.slot };
  return fp && (fp.sig || !fp.bag) ? { bag: !!fp.bag, slot: fp.slot ?? 0 } : null;
}

function fgDraw() {
  const r = FG.info || {}, pr = fgPriorityAt();
  const row = (c, bag, label) => {
    if (!c?.sig) return { label };
    const on = !!FG.pick && FG.pick.bag === bag && FG.pick.slot === c.slot;
    const pri = !!pr && pr.bag === bag && pr.slot === c.slot;
    return { sig: c.sig, name: `${c.enhance ? `+${c.enhance} ` : ''}${c.name}`, on, dim: !c.gear, mark: c.damaged ? '壞' : pri ? '優' : '',
      click: () => { if (!c.gear) { message('這不是裝備，不能強化。'); return; } FG.pick = { bag, slot: c.slot }; FG.filled = ''; fgOpen(); } };
  };
  const eq = r.equip || [];
  fgCells($('fg-equip'), [0, 1, 2, 3, 4, 5, 6, 7, ...(eq.length > 8 ? [8] : [])].map(i => row(eq[i] || { slot: i }, false, FG_PART[i])));
  const cells = (r.bagCells || []).filter(c => c.sig && (!FG.onlyGear || c.gear));
  fgCells($('fg-bag'), cells.map(c => row(c, true, '')));
  $('fg-bag-count').textContent = r.ok === false ? '登入遊戲後才會列出。' : `背包 ${(r.bagCells || []).filter(c => c.sig).length}／${(r.bagCells || []).length} 格${FG.onlyGear ? `，裝備 ${cells.length} 件` : ''}`;
  const h = r.have;
  $('fg-have').textContent = h ? `金幣 ${fgMoney(r.gold)}・藍色印記 ${h.sealWeapon}・紅色印記 ${h.sealOther}・守護捲軸 ${h.guard}・纏絲瑪瑙 ${h.agate}・封印之石的破片 ${h.stone}` : '';
  const j = r.job;
  $('fg-job').replaceChildren(...(j ? [el('span', j.waiting ? `等待目前的自動工作結束，再${j.label}「${j.name}」（可按停止取消）` : `${j.auto ? '自動合成中：' : ''}正在${j.label}「${j.name}」…（第 ${j.tries + 1} 次）`), button('停止', async () => { await rpc('forge.stop'); message(j.waiting ? '已要求取消等待，不會開始操作' : '做完這一次就停'); })] : []));
  $('fg-log').textContent = (r.log || []).length ? r.log.slice().reverse().join('\n') : '還沒有紀錄';
  fgFuseInfo();
  fgChaosDraw();
}

// 自動買印記的試算：印記每週越買越貴（照本週已買數量換價格）
function fgSealCost(rows, bought, n) {
  let sum = 0, at = bought;
  for (const r of rows) {
    if (n <= 0) break;
    const top = r.upTo == null ? Infinity : r.upTo;
    if (at >= top) continue;
    const m = Math.min(n, top - at);
    sum += m * r.price; at += m; n -= m;
  }
  return sum;
}
function fgSealText(e, times, gold) {
  if (!e || !e.cost) return '選中的裝備現在不能強化，沒辦法試算。';
  const per = e.cost, have = e.have || 0, need = Math.max(0, times * per - have), shop = e.sealShop;
  const head = '注意：印記每週越買越貴（照本週已買的數量換價格，每週重置），買越多單價越高。印記不夠時會回主城找商人買，一次最多買 50 次強化的用量、保留 10 次手續費的金幣，買完回原本練功的地方。';
  const calc = `試算：${times} 次 × 每次 ${per} 顆 − 身上 ${have} 顆 ＝ 要買 ${need} 顆${e.seal === 10059 ? '藍色' : '紅色'}印記`;
  if (!shop) return `${head}\n${calc}（找不到印記價格，無法算金額）`;
  const tiers = shop.rows.map((r, i) => `${i ? shop.rows[i - 1].upTo + 1 : 1}${r.upTo == null ? ' 顆以上' : `～${r.upTo} 顆`} ${fgMoney(r.price)}`).join('、');
  if (shop.bought == null) return `${head}\n${calc}（本週已買數量讀取中…）\n本週價格：${tiers}`;
  const cost = fgSealCost(shop.rows, shop.bought, need);
  return `${head}\n${calc}，約 ${fgMoney(cost)} 金幣（本週已買 ${shop.bought} 顆；身上金幣 ${fgMoney(gold)}${cost > gold ? '，不夠' : ''}）\n本週價格：${tiers}\n※ 照下一次的印記用量估算，強化值越高每次可能用更多；手續費另計（這次 ${fgMoney(e.fee || 0)}）。`;
}

// ── 點一件裝備：下方拉出的選單 ──
function fgOpen() {
  const s = $('fg-sheet');
  $('fg-sheet-body').replaceChildren(el('p', '讀取中…', { className: 'hint' }));
  if (!s.open) s.showModal();
  fgDraw();
  fgRefresh().catch(e => message(e.message));
}
const fgGear = () => { const p = FG.info?.pick; return p && FG.pick && p.bag === FG.pick.bag && p.slot === FG.pick.slot ? p : null; };

function fgSheet() {
  const g = fgGear(), body = $('fg-sheet-body');
  if (!g) return;
  const key = `${g.bag ? 'b' : 'e'}${g.slot}:${g.no}:${JSON.stringify(g.affixes)}:${g.enhance}:${g.rarity}:${g.grade}:${g.damaged}:${!!FG.info?.job}`;
  if (FG.filled === key) return;
  const first = !FG.filled.startsWith(`${g.bag ? 'b' : 'e'}${g.slot}:${g.no}:`);
  // 正在改的欄位保留
  const keep = first ? {} : Object.fromEntries([...body.querySelectorAll('[data-k]')].map(n => [n.dataset.k, n.type === 'checkbox' ? n.checked : n.value]));
  FG.filled = key;
  const busy = !!FG.info?.job;
  const k = (node, name) => { node.dataset.k = name; if (name in keep) node.type === 'checkbox' ? (node.checked = keep[name]) : (node.value = keep[name]); return node; };
  const head = el('div');
  head.append(el('h2', `${fgWhere(g)}：${g.enhance ? `+${g.enhance} ` : ''}${g.name}`, { className: `r${g.rarity}` }),
    el('p', `${FG_RAR[g.rarity]}・G${g.grade}${g.damaged ? '・損壞' : ''}${g.locked ? '・鎖定' : ''}${g.rerolls ? `・洗過 ${g.rerolls} 次` : ''}`, { className: 'hint' }));
  const cardBox = el('details', null, { open: first ? true : !!body.querySelector('details.fg-card')?.open, className: 'fg-card' });
  const card = el('div');
  cardBox.append(el('summary', '能力卡片'), card);
  rpc('items.hover', { sig: FG.info.bagCells && g.bag ? FG.info.bagCells[g.slot]?.sig : FG.info.equip?.[g.slot]?.sig, where: g.bag ? 'bag' : 'equip' })
    .then(async r => { await styles(); fgRender(card, r.html || ''); })
    .catch(() => card.append(el('div', g.affixes.map(fgAff).join('\n'), { className: 'hint' })));
  const parts = [head, cardBox];

  // 強化
  const en = el('section');
  const e = g.enhance_;
  en.append(el('h3', '強化（全自動）'), el('p', g.damaged ? '這件損壞了，要先修理。' : !e ? '這一版遊戲找不到強化的檢查函式，送出後由伺服器判斷。' : e.error && !e.next ? e.error
    : `下一次 +${g.enhance} → +${e.next}：成功率 ${e.rate}%・${e.seal === 10059 ? '藍色' : '紅色'}印記 ${e.cost}（有 ${e.have}）${e.fee ? `・手續費 ${fgMoney(e.fee)}` : ''}${e.risky ? `・失敗 ${e.dropChance}% 掉級` : '・失敗不掉級'}${e.breakChance ? `・失敗 ${e.breakChance}% 損壞` : ''}`, { className: 'hint' }));
  const enT = k(number(en, '強化到 +', Math.min(20, g.enhance + 1)), 'enT'); enT.min = '1'; enT.max = '20';
  const enMax = k(number(en, '最多做幾次', 50), 'enMax');
  const enGuard = k(check(en, '會掉級時用守護捲軸（失敗不掉級）', false), 'enGuard');
  const enRepair = k(field(en, '損壞時', select([['gold', '付金幣修好、穿回去繼續'], ['none', '停下來']], 'gold')), 'enRepair');
  const enSeal = k(check(en, '印記不夠時自動買印記', false), 'enSeal');
  const sealInfo = el('p', '', { className: 'hint' });
  sealInfo.style.whiteSpace = 'pre-line';
  en.append(sealInfo);
  const sealDraw = () => { sealInfo.hidden = !enSeal.checked; if (enSeal.checked) sealInfo.textContent = fgSealText(e, Number(enMax.value) || 50, FG.info?.gold || 0); };
  enSeal.addEventListener('change', sealDraw); enMax.addEventListener('input', sealDraw); sealDraw();
  const enGo = button('開始強化', () => {
    const t = Number(enT.value) || 0;
    if (t <= g.enhance) throw Error('目標要比現在的強化值高');
    return fgRun({ action: 'enhance', target: t, max: Number(enMax.value) || 50, guard: enGuard.checked, autoSeal: enSeal.checked, repair: enRepair.value },
      `把「${g.name}」從 +${g.enhance} 強化到 +${t}？\n+5 以上失敗可能掉級，+8 以上失敗可能損壞（會照設定付金幣修）。會用掉印記和金幣。${enSeal.checked ? '\n印記不夠會自動回主城買（每週越買越貴）。' : ''}`);
  });
  enGo.className = 'primary'; enGo.disabled = busy || g.damaged;
  en.append(enGo);
  parts.push(en);

  // 提升稀有度
  const fu = el('section');
  const f = g.fuse_;
  fu.append(el('h3', '提升稀有度（全自動）'), el('p', !f ? '已經是最高（史詩），不能再提升。' : `下一次 ${FG_RAR[g.rarity]} → ${FG_RAR[g.rarity + 1]}：成功率 ${f.rate}%・每次用 ${f.need} 件${FG_RAR[g.rarity]}材料（照自動合成規則可用 ${f.plain} 件，連 ★、強化過的算進去 ${f.have} 件）・失敗只吃材料，主件保留。`, { className: 'hint' }));
  if (f) {
    const fuT = k(field(fu, '提升到', select([[1, '稀有'], [2, '高級'], [3, '史詩']].filter(([v]) => v > g.rarity), Math.min(3, g.rarity + 1))), 'fuT');
    const fuMax = k(number(fu, '最多做幾次', 30), 'fuMax');
    const fuStar = k(check(fu, '連自動合成不拿的也拿來當材料（★／滿值詞綴、強化或升階過、追蹤詞綴的）', false), 'fuStar');
    const fuGo = button('開始提升稀有度', () => fgRun({ action: 'fuse', target: Number(fuT.value) || 3, max: Number(fuMax.value) || 30, useStar: fuStar.checked },
      `把「${g.name}」提升到${FG_RAR[Number(fuT.value) || 3]}？\n每次用掉 4 件同稀有度的裝備當材料，失敗只吃材料。`));
    fuGo.className = 'primary'; fuGo.disabled = busy;
    const pr = fgPriorityAt(), isPri = !!pr && pr.bag === g.bag && pr.slot === g.slot && !!settings().fusePriority?.enabled;
    const mine = button(isPri ? '已經是掛機優先升級的那件' : '掛機時優先升級這件', async () => {
      const c = (g.bag ? FG.info.bagCells : FG.info.equip)?.[g.slot];
      const fp = settings().fusePriority || {};
      await fgSaveFuse({ fusePriority: { enabled: true, bag: g.bag, slot: g.slot, sig: c?.sig || '', name: g.name, target: (fp.target || 3) > g.rarity ? fp.target || 3 : 3 } });
      FG.filled = ''; fgSheet(); fgDraw();
    });
    mine.disabled = isPri;
    fu.append(el('div', null, { className: 'row' }));
    fu.lastChild.append(fuGo, mine);
  }
  parts.push(fu);

  // 洗鍊／重擲品質
  const rr = el('section');
  rr.append(el('h3', '洗鍊／重擲品質'));
  if (g.affixes.length) {
    const line = k(field(rr, '詞綴', select(g.affixes.map(a => [a.line, `第 ${a.line + 1} 條：${fgAff(a)}`]), 0)), 'rrLine');
    const star = k(check(rr, '★ 詞綴也洗（洗掉就沒了）', false), 'rrStar');
    const target = k(field(rr, '洗到指定詞綴（不限制數值）', select([[0,'不指定（只洗一次）'],...(g.pool||[]).map(a=>[a.kind,a.name])],0)), 'rrTarget');
    const max = k(number(rr,'最多洗幾次',50),'rrMax');
    const info = el('p', '', { className: 'hint' });
    const r = g.reroll_ || {};
    const goR = button('洗鍊這一條', () => { const a = g.affixes[Number(line.value) || 0]; return fgRun({ action: 'reroll', line: a.line, allowStar: star.checked, targetKind:Number(target.value)||0, max:Number(max.value)||50 }, Number(target.value)?'確認連續洗到指定詞綴？會消耗破片與金幣。':a.greater ? `確定洗掉 ★「${a.name}」？洗掉就沒了。` : ''); });
    const goQ = button('重擲品質', () => { const a = g.affixes[Number(line.value) || 0]; return fgRun({ action: 'quality', line: a.line }); });
    const upd = () => {
      const a = g.affixes[Number(line.value) || 0];
      info.textContent = `洗鍊：把「${a.name}」換成這個部位隨機的一條（破片 ${r.stones} 顆、${fgMoney(r.gold)} 金幣）。重擲品質：${a.fixed ? '這條是固定數值，不能擲。' : a.q >= 100 ? '品質已經 100%。' : `在${a.range ? `「${a.range}」` : '可洗區間'}裡重擲數值，品質比 ${a.q}% 高才會變（${fgMoney(500000 + a.q * 10000)} 金幣）。`}`;
      goR.disabled = busy || (a.greater && !star.checked);
      goQ.disabled = busy || a.fixed || a.q >= 100;
    };
    line.onchange = star.onchange = upd;
    rr.append(info, el('div', null, { className: 'row' }));
    rr.lastChild.append(goR, goQ);
    upd();
  } else rr.append(el('p', '這件沒有詞綴。', { className: 'hint' }));
  parts.push(rr);

  // 升階
  const up = el('section');
  const u = g.upgrade_;
  up.append(el('h3', '升階（依目標自動執行）'), el('p', !u ? '這一版遊戲找不到升階的檢查函式，送出後由伺服器判斷。' : u.error && !u.nextGrade ? u.error : `G${g.grade} → G${u.nextGrade}：成功率 ${u.rate}%・纏絲瑪瑙 ${u.cost}（有 ${u.have}）・${u.dropChance > 0 ? `失敗 ${u.dropChance}% 掉一階` : '失敗不掉階'}${u.ok ? '' : `（${u.error || '現在不能升階'}）`}`, { className: 'hint' }));
  const upGuard = k(check(up, '會掉階時用守護捲軸', false), 'upGuard');
  upGuard.disabled = !(u && u.guardOk);
  const upTarget = k(field(up,'目標階級',select(Array.from({length:9},(_,i)=>[i+2,'G'+(i+2)]).filter(([v])=>v>g.grade),Math.min(10,g.grade+1))),'upTarget');
  const upMax = k(number(up,'最多升階幾次',50),'upMax');
  const upGo = button('開始自動升階', () => fgRun({ action: 'upgrade', target:Number(upTarget.value), max:Number(upMax.value)||50, guard: upGuard.checked },'確認自動升階？會消耗瑪瑙及金幣，失敗可能掉階。'));
  upGo.disabled = busy || !u || !u.ok;
  up.append(upGo);
  parts.push(up);
  body.replaceChildren(...parts);
}

// 強化、提升稀有度是全自動，會做很久：送出後不用等完成，下面的進度每 2.5 秒更新
async function fgRun(job, ask) {
  const g = fgGear();
  if (!g) return;
  if (ask && !confirm(ask)) return;
  message('送出中…');
  const p = rpc('forge.run', { job: { bag: g.bag, slot: g.slot, sig: (g.bag ? FG.info.bagCells : FG.info.equip)?.[g.slot]?.sig, ...job } });
  setTimeout(() => fgRefresh().catch(() => {}), 800);
  try { const r = await p; message(r?.error ? `沒有完成：${r.error}` : r?.done || '完成'); }
  catch (e) { message(/逾時/.test(e.message) ? '還在進行中，看「裝備強化」上面的進度。' : e.message); }
  fgRefresh().catch(() => {});
}

// ── 混沌熔爐（手動，1.1.23）：選 3 件、確認、送一次 ──
let fgcPicks = [], fgcMode = 0, fgcBusy = false;
const fgcTag = t => [t.grown ? '強化、升階、★ 或滿值' : '', t.keep].filter(Boolean).join('、');
function fgChaosSection() {
  const box = section('混沌熔爐（手動）');
  box.id = 'fg-chaos'; box.hidden = true; fgcPicks = [];
  box.append(el('p', '投入 3 件裝備換一份隨機結果，投入的裝備會永久消失。不會自動投入，每次都要自己選、自己按。要在主城才能用。', { className: 'hint' }));
  const mode = field(box, '熔爐', select([[0, '史詩重鑄爐'], [1, '獨特獻祭爐']], fgcMode));
  mode.onchange = () => { fgcMode = Number(mode.value); fgcPicks = []; fgChaosDraw(); };
  box.append(el('p', '', { className: 'hint', id: 'fg-chaos-info' }), el('div', null, { className: 'grid fg-grid', id: 'fg-chaos-grid' }), el('p', '', { className: 'hint', id: 'fg-chaos-picked' }));
  const row = el('div', null, { className: 'row' });
  const auto = button('自動選 3 件', () => { const m = FG.info?.chaos?.modes[fgcMode]; if (!m || m.auto.length !== 3) throw Error('沒養成過又不用保留的不到 3 件，請自己選'); fgcPicks = m.auto.map(s => ({ slot: s, sig: m.items.find(t => t.slot === s).sig })); fgChaosDraw(); });
  const go = button('投入這 3 件', fgChaosGo); go.id = 'fg-chaos-go'; go.className = 'primary';
  row.append(auto, button('清除選擇', () => { fgcPicks = []; fgChaosDraw(); }), go);
  const rates = el('details'); rates.append(el('summary', '機率表'), el('p', '', { className: 'hint', id: 'fg-chaos-rates' }));
  rates.lastChild.style.whiteSpace = 'pre-line';
  box.append(row, el('p', '「自動選」會避開強化、升階、★、滿值、追蹤、裝備組與保留不賣的。標「貴」「留」的投入前會再確認一次。', { className: 'hint' }), rates);
}
function fgChaosDraw() {
  const c = FG.info?.chaos, box = $('fg-chaos');
  if (!box) return;
  box.hidden = !c;
  if (!c) return;
  const m = c.modes[fgcMode];
  fgcPicks = fgcPicks.filter(p => m.items.some(t => t.slot === p.slot && t.sig === p.sig));
  const picked = fgcPicks.map(p => m.items.find(t => t.slot === p.slot));
  $('fg-chaos-info').textContent = `${m.mode === 0 ? '放 3 件史詩' : '放 3 件獨特'}（可用 ${m.items.length} 件），每次 ${fgMoney(m.cost)} 金幣${c.town ? '' : '・現在不在主城，要先回主城'}`;
  fgCells($('fg-chaos-grid'), m.items.map(t => ({ sig: t.sig, name: t.name, on: fgcPicks.some(p => p.slot === t.slot), mark: t.keep ? '留' : t.grown ? '貴' : '',
    click: () => { const i = fgcPicks.findIndex(p => p.slot === t.slot); if (i >= 0) fgcPicks.splice(i, 1); else if (fgcPicks.length < 3) fgcPicks.push({ slot: t.slot, sig: t.sig }); else { message('已經選了 3 件，要換請先點掉一件'); return; } fgChaosDraw(); } })));
  $('fg-chaos-picked').textContent = picked.length ? `已選 ${picked.length}／3：${picked.map(t => `${t.name}（${t.part}）${fgcTag(t) ? `【${fgcTag(t)}】` : ''}`).join('、')}` : '還沒選裝備';
  $('fg-chaos-rates').textContent = m.rates.map(r => `${r.name} ${r.rate}%`).join('\n');
  $('fg-chaos-go').disabled = fgcBusy || !!FG.info?.job || picked.length !== 3 || !c.town || (FG.info.gold || 0) < m.cost;
}
async function fgChaosGo() {
  const m = FG.info?.chaos?.modes[fgcMode];
  if (!m || fgcPicks.length !== 3 || fgcBusy) return;
  const picked = fgcPicks.map(p => m.items.find(t => t.slot === p.slot)), risky = picked.filter(t => fgcTag(t));
  if (!confirm(`${m.name}：投入這 3 件，付 ${fgMoney(m.cost)} 金幣？\n${picked.map(t => `・${t.name}`).join('\n')}\n裝備會永久消失，結果是隨機的。`)) return;
  if (risky.length && !confirm(`再確認一次，這幾件是貴重或你標記要留的：\n${risky.map(t => `・${t.name}（${fgcTag(t)}）`).join('\n')}\n真的要投入嗎？`)) return;
  fgcBusy = true; fgChaosDraw(); message('投入中…');
  try { const r = await rpc('forge.run', { job: { action: 'chaos', mode: m.mode, picks: fgcPicks, precious: risky.length > 0 } }); message(r?.error ? `沒有完成：${r.error}` : r?.done || '完成'); fgcPicks = []; }
  finally { fgcBusy = false; await fgRefresh().catch(() => {}); fgChaosDraw(); }
}

// ── 掛機自動合成：勾了、改了就自動記住 ──
async function fgSaveFuse(patch) {
  await rpc('host.settings', patch);
  host.settings = { ...settings(), ...patch, fusePriority: { ...(settings().fusePriority || {}), ...(patch.fusePriority || {}) } };
  message('已自動記住');
  setTimeout(() => { if ($('message').textContent === '已自動記住') message(''); }, 1500);
}
function fgFuseSection() {
  const box = section('掛機自動合成（背包「合成」）');
  box.append(el('p', '某一檔可以合的裝備湊到設定的件數，就照遊戲的合成方式隨機抽 5 件合 1 件。照遊戲預設不碰：鎖定、保留清單、追蹤詞綴、裝備組、強化或升階過、壞掉的裝備。勾了、改了就自動記住。', { className: 'hint' }));
  const cfg = settings().fuse || [];
  const names = ['普通 → 稀有', '稀有 → 高級', '高級 → 史詩'];
  const rows = names.map((n, i) => {
    const r = el('div', null, { className: 'row' });
    const on = el('input', null, { type: 'checkbox', checked: !!cfg[i]?.enabled });
    const cnt = el('input', null, { type: 'number', min: '5', max: '96', value: String(cfg[i]?.count || 5) });
    const l = el('label', ' ' + n); l.prepend(on);
    r.append(l, el('span', '湊到'), cnt, el('span', '件就合'));
    box.append(r);
    return [on, cnt];
  });
  const saveTiers = () => fgSaveFuse({ fuse: rows.map(([on, cnt]) => { const n = Math.min(96, Math.max(5, Number(cnt.value) || 5)); cnt.value = n; return { enabled: on.checked, count: n }; }) }).catch(e => message(e.message));
  for (const [on, cnt] of rows) { on.onchange = saveTiers; cnt.onchange = saveTiers; }
  const fp = settings().fusePriority || {};
  const fpOn = check(box, '優先升級指定裝備', fp.enabled);
  fpOn.id = 'fg-fp-on';
  box.append(el('p', '', { id: 'fg-fp-name' }));
  const fpT = field(box, '提升稀有度到', select([[1, '稀有'], [2, '高級'], [3, '史詩']], fp.target || 3));
  const saveFp = () => fgSaveFuse({ fusePriority: { enabled: fpOn.checked, target: Number(fpT.value) || 3 } }).then(fgDraw).catch(e => message(e.message));
  fpOn.onchange = fpT.onchange = saveFp;
  box.append(el('p', '要換哪一件：點上面那件裝備，在「提升稀有度」按「掛機時優先升級這件」（格子上標「優」的就是）。勾了以後，每次自動合成先拿 4 件同稀有度的材料去提升這件的稀有度，到目標或材料不夠才照上面的檔次合成。', { className: 'hint' }),
    el('p', '', { className: 'hint', id: 'fg-fuse-state' }));
}
function fgFuseInfo() {
  if (!$('fg-fp-name')) return;
  const fp = settings().fusePriority;
  if (fp && document.activeElement !== $('fg-fp-on')) $('fg-fp-on').checked = !!fp.enabled;
  const p = auto().fusePriority, found = p && fp && p.bag === !!fp.bag && p.sig === fp.sig;
  $('fg-fp-name').textContent = fp && (fp.name || !fp.bag) ? `指定的：${fgWhere({ bag: !!fp.bag, slot: fp.slot ?? 0 })}${found ? `：${p.name}（${FG_RAR[p.rarity] || ''}），可用材料 ${p.have}／${p.need} 件，成功率 ${p.rate}%` : fp.name ? `：${fp.name}` : ''}` : '指定的：（還沒指定）';
  const a = auto(), parts = [];
  if (a.fusable) parts.push(`目前可合：普通 ${a.fusable[0]} 件、稀有 ${a.fusable[1]} 件、高級 ${a.fusable[2]} 件`);
  if (a.fuseSkipped) parts.push(`沒進合成的裝備 ${a.fuseSkipped.filter(r => !r.mainOnly).reduce((s, r) => s + r.n, 0)} 件`);
  $('fg-fuse-state').textContent = parts.join('・');
}
$('fg-close').onclick = () => $('fg-sheet').close();
$('fg-sheet').addEventListener('close', () => { FG.pick = null; FG.filled = ''; if ($('fg-equip')) fgDraw(); });

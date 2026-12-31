'use strict';
// 手機版「自動販售」（1.1.25）：整類規則（可分品階）、保留不賣、規則清單。單一物品仍可在物品欄點物品加規則。
// 規則格式跟電腦版 sell-rules.js 一樣；遊戲端照 game-hook 的 sellPlan 判斷（保留優先、+強化與 G2 以上一律不賣）。
const SL_CATS = [['weapon', '武器'], ['armor', '防具'], ['mount', '坐騎鞍'], ['material', '材料'], ['tool', '工具'], ['other', '其他']];
const SL_RARITY = ['普通', '稀有', '高級', '傳說', '史詩', '獨特'];
const slKey = r => JSON.stringify([r.kind, r.no || r.cat, r.sub || '', r.rar || [], !!r.keep]);
const slText = r => `${r.keep ? '保留不賣：' : '會賣：'}${r.kind === 'item' ? r.name : r.label}${r.rar?.length ? `（${r.rar.join('、')}）` : r.kind === 'cat' ? '（整類，不含獨特）' : ''}`;

function sellPage() {
  const cfg = settings().sell || {}, rules = cfg.rules || [], box = section('自動販售');
  const on = check(box, '開啟自動販售（能就地賣就馬上賣，不行就等背包快滿回城賣）', cfg.enabled), free = number(box, '背包空格少於幾格就回去賣', cfg.freeSlots ?? 10);
  const precious = check(box, '允許販售貴重物品（稀有等；+強化、G2 以上一律不賣）', cfg.sellPrecious);
  const store = async next => {
    const sell = { enabled: on.checked, freeSlots: Math.max(0, Math.min(90, Number(free.value) || 0)), sellPrecious: precious.checked, rules: next };
    // 沒開啟、或只有保留規則時送空的，不讓遊戲端回城賣；保留規則仍從 sell.rules 讀
    await save({ sell, sellRules: sell.enabled && next.some(r => !r.keep) ? next : [] });
    draw(); message('已儲存');
  };
  box.append(button('儲存', () => store(rules)));

  const add = section('加入整類規則');
  const cat = field(add, '分類', select(SL_CATS, 'weapon')), rarBox = el('div', null, { className: 'row' }), rar = SL_RARITY.map(n => [n, check(rarBox, n, n === '普通')]);
  add.append(rarBox, el('p', '武器、防具要選品階；選了稀有以上，還要勾「允許販售貴重物品」才會賣。', { className: 'hint' }));
  const gear = () => cat.value === 'weapon' || cat.value === 'armor';
  cat.onchange = () => { rarBox.hidden = !gear(); };
  const put = keep => {
    const picked = rar.filter(([, c]) => c.checked).map(([n]) => n);
    if (gear() && !picked.length) throw Error('請至少選一個品階');
    const rule = { kind: 'cat', cat: cat.value, sub: '', label: SL_CATS.find(([v]) => v === cat.value)[1], ...(gear() ? { rar: picked } : {}), ...(keep ? { keep: true } : {}) };
    if (!keep && !confirm(`${slText(rule)}\n符合的物品會自動賣掉，確定加入？`)) return;
    return store([...rules.filter(r => slKey(r) !== slKey(rule)), rule]);
  };
  const row = el('div', null, { className: 'row' }); row.append(button('加入販售', () => put(false)), button('加入保留不賣', () => put(true))); add.append(row);

  const list = section(`目前的規則（${rules.length}）`);
  if (!rules.length) list.append(el('p', '還沒有規則。單一物品可到「物品與倉庫」點物品加入。', { className: 'hint' }));
  for (const r of rules) { const line = el('div', null, { className: 'row' }); line.append(el('span', slText(r)), button('移除', () => store(rules.filter(x => x !== r)))); list.append(line); }
  const now = auto().sell;
  if (now && cfg.enabled) list.append(el('p', now.error ? `上次沒有賣成：${now.error}` : `現在符合規則可賣 ${now.count} 件、因貴重或保留跳過 ${now.precious} 件，背包空格 ${now.free}`));
}

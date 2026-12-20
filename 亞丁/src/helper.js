// 亞丁小幫手：獨立的練功／喝水／任務／買賣工具，不呼叫遊戲內建的自動練功、輔助與自動補給。
(async () => {
  const VER = '1.6.0';
  if (window.__adenHelper) { window.__adenHelper.toggle(); return; }
  if (location.host !== 'play.adenlegend.top') { console.warn('[亞丁小幫手] 請在遊戲頁面使用'); return; }
  const KEY = 'aden-helper-v1', LOG_KEY = 'aden-helper-mobs-v2', SPOT_KEY = 'aden-helper-spots-v1', AREA_KEY = 'aden-helper-area-v1';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('');

  // ---------- 設定 ----------
  const DEF = {
    healPct: 60, potions: ['治癒藥水（任務綁定）', '紅色藥水', '橙色藥水', '白色藥水'], haste: false,
    escapePct: 25, escape: true, revive: false, stopHome: false,
    radius: 15, pickup: true, polite: true, only: '',
    buy: false, buyName: '紅色藥水', buyLow: 20, buyHigh: 100, reserve: 5000,
    sell: false, sellNames: [], sellGear: false, keep: '新兵,古老,祝福', sellMin: 10,
    quest: true, warp: true, main: true, daily: true, boss: false,
    wbSlots: [], wbBack: true,
  };
  let cfg = { ...DEF };
  try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} };
  let mobs = {};
  try { mobs = JSON.parse(localStorage.getItem(LOG_KEY) || '{}'); } catch {}
  let mobsDirty = false;
  let spots = {}; // 地圖 → 怪物 → 8×8 格區塊 → 看到次數
  try { spots = JSON.parse(localStorage.getItem(SPOT_KEY) || '{}'); } catch {}
  let spotsDirty = false;
  const BASE = /*__BASE__*/{}; // 隨書籤附上的探索結果：{ spots, npc }
  let area = { walked: {}, npc: {} }; // walked：地圖 → 看過的 8×8 區塊；npc：地圖 → 名稱 → [x, y, 種類]
  try { area = { ...area, ...JSON.parse(localStorage.getItem(AREA_KEY) || '{}') }; } catch {}
  const walked = {}; for (const k in area.walked) walked[k] = new Set(area.walked[k].split(' ').filter(Boolean));
  const ROLE = { item: '道具店', weapon: '武器店', armor: '防具店', arms: '武器防具', magic: '魔法店', craft: '製作', quest: '任務', teleport: '傳送', warehouse: '倉庫' };
  let npcRoles = {};
  const seen = new Map();

  // ---------- 接上遊戲 ----------
  const src = await (await fetch('/app.js', { cache: 'force-cache' })).text();
  const find = re => { const m = src.match(re); if (!m) throw Error('遊戲改版，找不到模組'); return new URL(m[1], location.origin + '/').href; };
  const W = await import(find(/from '(\.\/wire\.js[^']*)'/));
  const S = await import(find(/from '(\.\/assets\/resumable-socket\.js[^']*)'/));
  const catalog = await (await fetch('/assets/actor-catalog.json', { cache: 'force-cache' })).json();
  fetch('/assets/npc-roles.json', { cache: 'force-cache' }).then(r => r.json()).then(j => { npcRoles = j.roles ?? {}; }).catch(() => {});
  let world = null, ws = null, lastEvidence = null, lastChat = null;
  const pending = new Map();
  let callId = 900000000 + Math.floor(Math.random() * 9e7);
  const receive = W.World.prototype.receive;
  W.World.prototype.receive = function (bytes) {
    const r = receive.call(this, bytes);
    world = this;
    try { observe(); } catch (e) { console.warn('[亞丁小幫手]', e); }
    return r;
  };
  const onMessage = S.ResumableSocket.prototype._message;
  S.ResumableSocket.prototype._message = function (raw, e) {
    ws = this;
    if (typeof e.data === 'string') { try { message(JSON.parse(e.data)); } catch {} }
    return onMessage.call(this, raw, e);
  };
  const online = () => !!(ws && ws.readyState === 1 && world && world.worldJoined && world.actor && world.vitals);
  const send = o => { if (!online()) return false; ws.send(JSON.stringify(o)); return true; };
  function call(op, args = []) {
    return new Promise(resolve => {
      const id = callId++;
      const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, timeout: true, message: '伺服器沒有回應', rows: [] }); }, 9000);
      pending.set(id, r => { clearTimeout(t); resolve({ ok: r.ok === true, message: String(r.message ?? ''), rows: Array.isArray(r.rows) ? r.rows : [] }); });
      if (!send({ type: 'world-service', id, op, args: args.map(String) })) { clearTimeout(t); pending.delete(id); resolve({ ok: false, offline: true, message: '尚未連線', rows: [] }); }
    });
  }
  const text = n => String(n ?? '').replace(/\$(\d+)/g, (t, d) => world?.descriptionCatalog?.[d] ?? t);
  const actorName = a => text(a.name).replace(/\[\d+\]/g, '').trim();
  const itemName = i => String(i.name ?? '').replace(/\s*\(\$(?:9|10|117)\)/g, '').replace(/\$(\d+)/g, (t, d) => world?.descriptionCatalog?.[d] ?? t).replace(/\s*\([\d,]+\)\s*$/, '').trim();
  const bagCount = name => [...world.inventory.values()].filter(i => itemName(i) === name).reduce((s, i) => s + i.count, 0);
  const gold = () => bagCount('金幣');
  const range = () => st.boss ? 60 : st.names ? Math.max(cfg.radius, 30) : cfg.radius;
  const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const hpPct = () => world.vitals.hp / world.vitals.maxHp * 100;

  // ---------- 判斷怪物 ----------
  const npcSet = new Set(catalog.npcs), npcIds = new Set(catalog.npcIds), monSet = new Set(catalog.monsters);
  const onlyList = () => cfg.only.split(/[,，、]+/).map(s => s.trim()).filter(Boolean);
  function isMonster(a) { // 與遊戲左側「選擇」清單標示「攻擊」的對象相同，NPC、玩家、寵物、佈告欄都不算
    if (!a || a.id === world.playerId || a.dead || a.mode === 8 || a.mode === 28 || a.invisible || (a.status & 4) || a.groundItem || a.ownerName || a.gfx >= 105 && a.gfx <= 109) return false;
    const n = String(a.name ?? '').trim(), w = n.match(/\$\d+/)?.[0], id = n.match(/\[(\d+)\]/)?.[1];
    if (npcSet.has(n) || npcSet.has(w) || npcIds.has(id)) return false;
    if ((catalog.autoExcludedActors ?? []).some(r => r.gfx === a.gfx && r.names.some(x => x === n || x === w))) return false;
    return monSet.has(n) || monSet.has(w) || !!st.boss && !id && a.hpPercent <= 100; // 世界王副本裡，名單沒收錄的王也算
  }

  // ---------- 狀態 ----------
  const st = { on: false, kills: 0, start: 0, exp0: 0, gold0: 0, target: null, life: null, sentAt: 0, tried: 0, dealt: 0, origin: null, scene: null, avoid: new Map(), walkUntil: 0, dest: null, potAt: 0, hasteAt: 0, lootAt: 0, looted: new Set(), hitBy: 0, hitAt: 0, hold: '', busy: false, questNext: 0, shopNext: 0, sellNext: 0, names: null, questText: '', book: null, mainBook: null, goAt: {}, escAt: 0 };
  let ticket = 500000;
  const logs = [];
  const log = t => { logs.unshift(new Date().toLocaleTimeString('zh-TW', { hour12: false }) + ' ' + t); logs.length = Math.min(logs.length, 60); paintLog(); };

  // ---------- 怪物觀察記錄 ----------
  const live = new Map();
  const rec = n => (mobs[n] ??= { kills: 0, hpSum: 0, hpN: 0, hitMin: 0, hitMax: 0, hits: 0, miss: 0, regen: 0, drops: {} });
  const track = a => {
    let t = live.get(a.id);
    if (!t || t.life !== a.lifetime) { t = { life: a.lifetime, name: actorName(a), mine: 0, hp: a.hpPercent, full: a.hpPercent >= 100, x: a.x, y: a.y }; live.set(a.id, t); }
    return t;
  };
  const addDrop = (n, item, c) => { const d = rec(n).drops; d[item] = (d[item] || 0) + c; mobsDirty = true; };
  function observe() {
    if (!world.actor) return;
    const e = world.combatEvidence;
    if (e && e !== lastEvidence) {
      lastEvidence = e;
      const hits = e.kind === 'area' ? e.targets.map(t => ({ from: e.attacker, to: t.id, d: t.damage })) : e.kind === 'single' ? [{ from: e.attacker, to: e.target, d: e.damage }] : [];
      for (const h of hits) {
        const from = world.actors.get(h.from), to = world.actors.get(h.to);
        if (h.to === world.playerId && isMonster(from)) {
          const r = rec(actorName(from)); mobsDirty = true; st.hitBy = h.from; st.hitAt = Date.now();
          if (h.d > 0) { r.hits++; r.hitMax = Math.max(r.hitMax, h.d); r.hitMin = r.hitMin ? Math.min(r.hitMin, h.d) : h.d; } else r.miss++;
        } else if (h.from === world.playerId && to && live.get(h.to)?.life === to.lifetime) live.get(h.to).mine += h.d; // 一擊死亡時也要算
        else if (h.from === world.playerId && isMonster(to)) track(to).mine += h.d;
        else if (to && isMonster(to)) track(to).full = false; // 別人也有打，血量估算不準
      }
    }
    const tail = world.chat[world.chat.length - 1] ?? null;
    if (tail !== lastChat) {
      for (const c of world.chat.slice(lastChat ? world.chat.indexOf(lastChat) + 1 : world.chat.length)) {
        const m = c.serverMessageId === 143 && text(String(c.message).replace(/\\f./g, '')).match(/^(.+?)\s*給你\s*(.+?)\s*。?$/);
        if (m) { const g = m[2].match(/^(.*?)\s*\((\d+)\)$/); addDrop(m[1].replace(/\[\d+\]/g, '').trim(), g ? g[1] : m[2], g ? +g[2] : 1); }
      }
      lastChat = tail;
    }
  }
  function spot() { // 記下伺服器傳來的怪物第一次出現在畫面的位置
    for (const id of seen.keys()) if (!world.actors.has(id)) seen.delete(id);
    for (const a of world.actors.values()) {
      if (seen.get(a.id) === a.lifetime) continue;
      const role = ROLE[npcRoles[String(a.name ?? '').match(/\[(\d+)\]/)?.[1]]];
      if (role && !a.ownerName) { seen.set(a.id, a.lifetime); (area.npc[world.map] ??= {})[actorName(a)] = [a.x, a.y, role]; spotsDirty = true; continue; }
      if (!isMonster(a)) continue;
      seen.set(a.id, a.lifetime);
      const m = (spots[world.map] ??= {})[actorName(a)] ??= {}, k = (a.x >> 3) + ',' + (a.y >> 3);
      m[k] = (m[k] || 0) + 1; spotsDirty = true;
    }
  }
  const SEE = 13; // 伺服器約傳 15 格內的對象
  function walk8() { // 記下附近哪些 8×8 區塊已經看過
    const m = walked[world.map] ??= new Set(), { x, y } = world.actor, n = m.size;
    for (let by = (y - SEE) >> 3; by <= (y + SEE) >> 3; by++) for (let bx = (x - SEE) >> 3; bx <= (x + SEE) >> 3; bx++)
      if (Math.abs(bx * 8 + 4 - x) <= SEE && Math.abs(by * 8 + 4 - y) <= SEE) m.add(bx + ',' + by);
    if (m.size !== n) spotsDirty = true;
  }
  function sweep() { // 每次決策時更新：死亡、血量
    spot(); walk8();
    for (const [id, t] of live) {
      const a = world.actors.get(id);
      if (a && a.lifetime === t.life && !a.dead && a.mode !== 8) {
        if (a.hpPercent <= 100) { if (t.hp <= 100 && a.hpPercent > t.hp) { rec(t.name).regen++; mobsDirty = true; } t.hp = a.hpPercent; }
        t.x = a.x; t.y = a.y; continue;
      }
      live.delete(id);
      if (a && a.lifetime === t.life && (t.mine > 0 || t.life === st.life)) {
        const r = rec(t.name); r.kills++; st.kills++; mobsDirty = true;
        if (t.full && t.mine > 0) { r.hpSum += t.mine; r.hpN++; }
      }
    }
  }

  function message(m) {
    if (m.type === 'world-service-reply' && m.id === 0 && m.op === 'wb-notice') wb.next = 0;
    if (m.type === 'world-service-reply') { const f = pending.get(m.id); if (f) { pending.delete(m.id); f(m); } }
    else if (m.type === 'walker-stop' && st.on) { st.walkUntil = 0; if (m.kind === 'attack' && st.target) giveUp(15000); }
    else if (m.type === 'attack-intent' && m.ticket === ticket && !m.target && Date.now() - st.sentAt > 1500) st.target = null;
  }
  function giveUp(ms) { if (st.life) st.avoid.set(st.life, Date.now() + ms); st.target = null; st.life = null; }
  function start() {
    if (!online()) return log('請先登入並進入遊戲（剛載入請等幾秒）');
    Object.assign(st, { on: true, kills: 0, start: Date.now(), exp0: world.vitals.exp, gold0: gold(), target: null, origin: null, scene: null, hold: '', names: null, questText: '', goAt: {}, questNext: 0, shopNext: 0, sellNext: Date.now() + 5000, explore: null, boss: false });
    log('開始'); paint();
  }
  function stop(why) { if (!st.on) return; st.on = false; st.explore = null; st.boss = false; st.target = null; send({ type: 'stopWalk' }); log('停止' + (why ? '：' + why : '')); paint(); }

  // ---------- 補給 ----------
  function drink(now) {
    if (now - st.potAt < 700) return;
    const bag = [...world.inventory.values()];
    if (hpPct() < cfg.healPct) {
      for (const n of cfg.potions) { const i = bag.find(i => itemName(i) === n && i.count > 0); if (i) { st.potAt = now; send({ type: 'useItem', id: i.id }); return; } }
    }
    if (cfg.haste && world.actor.speed === 0 && now - st.hasteAt > 5000) {
      const i = bag.find(i => /^(加速藥水（任務綁定）|綠色藥水|強化 綠色藥水)$/.test(itemName(i)));
      if (i) { st.hasteAt = st.potAt = now; send({ type: 'useItem', id: i.id }); }
    }
  }
  const potionLeft = () => cfg.potions.reduce((s, n) => s + bagCount(n), 0);
  const inDanger = () => cfg.escape && hpPct() < cfg.escapePct && (potionLeft() === 0 || hpPct() < cfg.escapePct / 2);
  async function escape() {
    st.escAt = Date.now(); st.target = null;
    if (st.boss) { const r = await call('wb-leave'); log(r.ok ? '血量過低，已離開世界王副本' : '血量過低，但離開副本失敗：' + r.message); if (r.ok) { wb.was = false; stop('血量過低'); } return; }
    const r = await freeTeleport('說話之島村莊');
    log(r.ok ? '血量過低，已傳送回說話之島村莊' : '血量過低，但無法傳送：' + r.message);
    if (r.ok) stop('血量過低，已回村');
  }
  async function home() { const r = await freeTeleport('說話之島村莊'); log(r.ok ? '已傳送回說話之島村莊' : '無法傳送回村：' + r.message); }
  async function freeTeleport(name) {
    for (let p = 0, pages = 1; p < pages && p < 10; p++) {
      const r = await call('tele-list', [p]); if (!r.ok) return r;
      pages = Number(r.rows.find(x => x[0] === 'page')?.[2]) || 1;
      const d = r.rows.find(x => x[0] === 'dest' && x[3] === name);
      if (d) return Number(d[5]) > 0 ? { ok: false, message: `需要 ${d[5]} 金幣` } : call('tele-go', [d[1]]);
    }
    return { ok: false, message: '找不到傳送點' };
  }
  async function shopList(cur, cat, q) {
    const rows = []; let r;
    for (let p = 0; p < 20; p++) {
      if (p) await sleep(400);
      r = await call('market-shop-list', [cur, p, cat, q]); if (!r.ok) return { ...r, list: rows };
      rows.push(...r.rows.filter(x => x[0] === (cur === 'recycle' ? 'resale' : 'product')));
      if (r.rows.find(x => x[0] === 'page')?.[2] !== '1') break;
    }
    return { ...r, list: rows };
  }
  async function buy() {
    const have = bagCount(cfg.buyName);
    if (have >= cfg.buyHigh) return log(`${cfg.buyName} 已有 ${have} 個，不用補`);
    const r = await shopList('5', 'all', cfg.buyName);
    if (!r.ok) return log('讀取商店失敗：' + r.message);
    const p = r.list.filter(x => x[3] === cfg.buyName && x[6] === '5').sort((a, b) => a[5] / a[4] - b[5] / b[4])[0];
    if (!p) return log(`金幣商店找不到「${cfg.buyName}」`);
    const price = Number(p[5]), pack = Number(p[4]) || 1;
    const n = Math.min(1000, Math.floor((cfg.buyHigh - have) / pack), Math.floor((gold() - cfg.reserve) / price));
    if (!(price > 0) || !(n >= 1)) return log('金幣不足（已扣除保留金額），沒有購買');
    const args = [p[1], n, p[5], p[6], token()];
    let b = await call('market-shop-buy', args);
    if (b.timeout) { await sleep(1500); b = await call('market-shop-buy', args); } // 同一筆編號重試，不會重複扣款
    log(b.ok ? `購買 ${cfg.buyName} ×${n * pack}，花費 ${n * price} 金幣` : '購買失敗：' + b.message);
  }
  // 出售：只賣勾選的名稱，或開啟「賣裝備」時未強化的一般裝備；穿戴中與保留字一律不賣。
  const GEAR = new Set([1, 2, 10, 18, 19, 20, 21, 22, 23, 24, 25]);
  function sellPicks(list) {
    const keep = cfg.keep.split(/[,，、\s]+/).filter(Boolean), out = [];
    for (const r of list) {
      const i = world.inventory.get(Number(r[1])), n = r[3];
      if (!i || i.equipped || !(Number(r[5]) > 0) || cfg.potions.includes(n) || n === cfg.buyName) continue;
      if (cfg.sellNames.includes(n)) { out.push(r); continue; }
      if (keep.some(k => n.includes(k) || itemName(i).includes(k))) continue;
      if (cfg.sellGear && GEAR.has(i.type) && i.count === 1 && Number(r[6]) === 1 && i.identified && !/[+-][1-9]/.test(itemName(i))) out.push(r);
    }
    return out.slice(0, 180);
  }
  const signature = p => p.map(r => r[1] + 'x' + r[4] + '@' + r[5]).sort().join();
  async function sell(expect) {
    const r = await shopList('recycle', 'all', '');
    if (!r.ok) return log('讀取收購清單失敗：' + r.message);
    const picks = sellPicks(r.list);
    if (expect !== undefined && signature(picks) !== expect) { sellList = r.list; paint(); return log('背包內容有變，沒有賣出，請重新確認'); }
    if (!picks.length) return;
    const t = token(), total = picks.reduce((s, p) => s + Number(p[4]) * Number(p[5]), 0);
    const seq = [[picks.length, total, 0, 'recycle-start', t], ...picks.map(p => [p[1], p[4], p[8], 'recycle-add', t]), [picks.length, total, 0, 'recycle-commit', t]];
    for (const a of seq) {
      let x;
      for (let k = 0; k < 6; k++) { await sleep(k ? 1100 : 350); x = await call('market-shop-buy', a); if (x.ok || !(x.timeout || x.rows.some(q => q[1] === 'rate-limit'))) break; }
      if (!x.ok) return log('出售未完成：' + x.message);
    }
    log(`已出售 ${picks.map(p => p[3] + '×' + p[4]).join('、')}，獲得 ${total} 金幣`);
  }

  // ---------- 任務 ----------
  async function quest() {
    const r = await questPlan();
    st.names = r?.names ?? null; st.questText = r?.text ?? '';
  }
  const progress = (id, cur, now) => { const g = st.goAt[id] ??= { n: 0, at: 0, cur }; if (cur > g.cur) { g.cur = cur; g.n = 0; g.at = now; } return g; };
  async function questPlan() {
    const now = Date.now(), lv = world.vitals.level;
    if (cfg.daily) {
      let r = await call('daily-book');
      const day = r.rows.find(x => x[0] === 'owner')?.[2];
      if (r.ok && r.rows.find(x => x[0] === 'book')?.[1] === '0') { const a = await call('daily-accept', [token()]); log('接取每日任務：' + (a.ok ? '完成' : a.message)); r = await call('daily-book'); }
      if (r.ok && day) {
        const tasks = r.rows.filter(x => x[0] === 'task').map(x => ({ id: x[1], kind: x[2], min: +x[3], title: x[5], note: x[6], cur: +x[8], need: +x[9], status: x[10], dest: x[11] === '1' }));
        st.book = tasks;
        for (const q of tasks.filter(q => q.status === 'ready' || q.status === 'pending')) { const c = await call('daily-claim', [q.id, day, token()]); log(`領取「${q.title}」：${c.ok ? '完成' : c.message}`); }
        if (['可領取', '待補領'].includes(r.rows.find(x => x[0] === 'bonus')?.[1])) { const c = await call('daily-bonus', [day, token()]); log('領取全部完成獎勵：' + (c.ok ? '完成' : c.message)); }
        for (const q of tasks.filter(q => q.status === 'active' && q.min <= lv)) {
          const g = progress(q.id, q.cur, now);
          if (q.kind === '跑腿') { if (cfg.warp && q.dest && g.n < 2 && now - g.at > 60000) { await go('daily-go', [q.id, day, token()], q.title, g); return null; } continue; }
          if (q.kind === '繳交' || q.kind === '懸賞' && !cfg.boss) continue;
          const names = targets(q.title + '／' + q.note); if (!names.length) continue;
          if (!cfg.warp && !nearby(names)) continue; // 不傳送時，附近沒有任務怪就照一般練功
          if (g.n >= 3 && now - g.at > 180000) { if (now - g.at > 1800000) g.n = 0; else continue; } // 去了三次都沒進度，先換別的
          if (q.dest && now - g.at > 180000 && !nearby(names)) await go('daily-go', [q.id, day, token()], q.title, g);
          const all = tasks.filter(x => x.status === 'active' && x.min <= lv && x.kind === '清剿' && x.id !== q.id).flatMap(x => targets(x.title + '／' + x.note));
          return { names: [...new Set([...names, ...all])], text: `${q.title} ${q.cur}/${q.need}` };
        }
      }
    }
    if (cfg.main) {
      const r = await call('main-book'), rev = r.rows.find(x => x[0] === 'main')?.[2];
      if (!r.ok || !rev) return null;
      const qs = r.rows.filter(x => x[0] === 'quest').map(x => ({ id: x[1], title: x[4], target: x[5], need: +x[6], cur: +x[12], status: x[13], npc: x[17] === '1' }));
      st.mainBook = qs;
      const ready = qs.find(q => q.status === 'ready' && !q.npc); if (ready) { const c = await call('main-claim', [ready.id, rev, token()]); log(`領取主線「${ready.title}」：${c.ok ? '完成' : c.message}`); return null; }
      const open = qs.find(q => q.status === 'available'); if (open) { const c = await call('main-accept', [open.id, rev, token()]); log(`接取主線「${open.title}」：${c.ok ? '完成' : c.message}`); return null; }
      const q = qs.find(q => q.status === 'active'); if (!q) return null;
      const g = progress(q.id, q.cur, now);
      if (g.n >= 3 && now - g.at > 180000) return null;
      if (!cfg.warp && !nearby([q.target])) return null;
      if (now - g.at > 180000 && !nearby([q.target])) await go('main-go', [q.id, rev, token()], q.title, g);
      return { names: [q.target], text: `${q.title} ${q.cur}/${q.need}` };
    }
    return null;
  }
  async function go(op, args, title, g) {
    const before = gold(); g.n++; g.at = Date.now(); st.target = null; send({ type: 'stopWalk' });
    const r = await call(op, args); await sleep(1500);
    const paid = online() ? before - gold() : 0;
    log(`前往「${title}」：${r.ok ? '已傳送' : r.message}${paid > 0 ? `（扣了 ${paid} 金幣）` : ''}`);
  }
  let allNames = null;
  function targets(t) { // 從任務說明找出怪物名稱
    allNames ??= [...new Set(catalog.monsters.map(text))].filter(n => n.length > 1 && !n.includes('$')).sort((a, b) => b.length - a.length);
    const out = []; for (const n of allNames) if (t.includes(n)) { out.push(n); t = t.split(n).join('／'); }
    return out;
  }
  const nearby = names => [...world.actors.values()].some(a => isMonster(a) && names.includes(actorName(a)));

  // ---------- 練功決策 ----------
  function pick(now) {
    const me = world.actor, only = onlyList(), names = st.names;
    let best = null, score = 1e9;
    for (const a of world.actors.values()) {
      if (!isMonster(a) || (st.avoid.get(a.lifetime) ?? 0) > now) continue;
      const d = dist(me, a), attacker = a.id === st.hitBy && now - st.hitAt < 6000;
      if (d > 14 || !attacker && dist(st.origin, a) > range() + 5) continue;
      if (!attacker) {
        const n = actorName(a);
        if (st.explore) continue; // 探索時只反擊
        if (!st.boss && (names ? !names.includes(n) : only.length && !only.includes(n))) continue;
        if (!st.boss && cfg.polite && a.hpPercent < 100 && !live.get(a.id)?.mine) continue; // 不搶別人的怪
      }
      const s = d - (attacker ? 20 : 0); if (s < score) { score = s; best = a; }
    }
    return best;
  }
  function hunt(now) {
    const me = world.actor;
    if (st.scene !== world.sceneLifetime) { st.scene = world.sceneLifetime; st.origin = { x: me.x, y: me.y }; st.target = null; st.walkUntil = 0; }
    if (st.avoid.size > 200) st.avoid.clear();
    const cur = st.target && world.actors.get(st.target);
    if (cur && cur.lifetime === st.life && isMonster(cur)) {
      const dealt = live.get(cur.id)?.mine ?? 0;
      if (dealt > st.dealt) { st.dealt = dealt; st.tried = now; }
      if (now - st.tried > 12000) giveUp(30000); else { st.hold = '攻擊 ' + actorName(cur); return; }
    }
    st.target = null;
    if (now - st.lootAt < 900) return;
    if (cfg.pickup && !st.explore && world.inventory.size < 175) {
      const l = [...world.actors.values()].filter(a => a.groundItem && a.count > 0 && !st.looted.has(a.lifetime) && dist(me, a) <= 5).sort((a, b) => dist(me, a) - dist(me, b))[0];
      if (l) { if (st.looted.size > 500) st.looted.clear(); st.looted.add(l.lifetime); st.lootAt = now; st.walkUntil = 0; send({ type: 'pickupStackTo', id: l.id }); st.hold = '撿取 ' + itemName(l); return; }
    }
    const t = pick(now);
    if (t) {
      const known = track(t);
      Object.assign(st, { target: t.id, life: t.lifetime, sentAt: now, tried: now, dealt: known.mine, walkUntil: 0, hold: '攻擊 ' + actorName(t) });
      send({ type: 'attackTo', id: t.id, ticket: ++ticket }); return;
    }
    if (st.explore) return exploreStep(now);
    if (now < st.walkUntil && !(st.dest && dist(me, st.dest) <= 1)) return;
    const R = range(), o = st.origin;
    let p, k = 0;
    do p = { x: o.x + Math.round((Math.random() * 2 - 1) * R), y: o.y + Math.round((Math.random() * 2 - 1) * R) }; while (++k < 12 && (dist(me, p) < 5 || dist(me, p) > 18));
    st.dest = p; st.walkUntil = now + 6000; st.hold = '巡邏找怪'; send({ type: 'walkTo', x: p.x, y: p.y });
  }
  // ---------- 世界王：時間表、場次、次數都以伺服器 wb-status 的回覆為準 ----------
  const wb = { next: 0, info: null, err: '', tries: {}, in: 0, was: false, busy: false };
  const wbObj = rows => { const o = {}; for (const [k, ...v] of rows) if (k === 'inst') (o.inst ??= []).push(v); else o[k] = v.length === 1 ? v[0] : v; return o; };
  const wbHour = sec => new Date(sec * 1000 + 288e5).getUTCHours(); // 台灣時間
  const wbInside = o => Number(o?.me?.[1]) === 1;
  const wbLeft = o => Array.isArray(o?.daily) ? Number(o.daily[1]) - Number(o.daily[0]) : 1;
  async function wbStatus() {
    const r = await call('wb-status'); wb.next = Date.now() + 60000;
    if (!r.ok) { wb.err = r.message; return null; }
    const o = wb.info = wbObj(r.rows); wb.err = '';
    const left = o.state === 'none' ? Number(o.next?.[0]) - (Number(o.now) || Date.now() / 1000) : 0;
    wb.next = Date.now() + (wb.in || o.state === 'open' || o.state === 'live' ? 15000 : left > 1200 ? 600000 : 30000);
    return o;
  }
  async function wbJoin() {
    const o = await wbStatus(); if (!o) return log('讀取世界王失敗：' + wb.err);
    if (o.state !== 'open' && o.state !== 'live') return log('世界王目前沒有開放');
    const id = Number(o.opens), was = st.on && !st.boss;
    if (!wbInside(o)) {
      if (wbLeft(o) <= 0 && !Number(o.me?.[0])) { wb.tries[id] = 9; return log('今天的世界王次數已用完'); }
      wb.tries[id] = (wb.tries[id] || 0) + 1;
      if (st.on) stop('前往世界王');
      const r = await call('wb-join'); log('參加世界王：' + (r.message || (r.ok ? '已進入' : '失敗')));
      if (!r.ok) { if (was) start(); return; }
      await sleep(3000); const n = await wbStatus();
      if (!wbInside(n)) { if (was) start(); return log('尚未進入副本，稍後再試'); }
    }
    wb.in = id; wb.was = was; wb.tries[id] = 9;
    [...document.querySelectorAll('.wb-prompt button')].find(b => b.textContent === '稍後')?.click(); // 收起遊戲的詢問視窗
    if (st.on) stop(); start(); st.boss = true; st.hold = '等待世界王出現';
  }
  async function wbTick() {
    if (!online() || wb.busy || st.busy || Date.now() < wb.next || !(cfg.wbSlots.length || wb.in || tab === '世界王')) return;
    wb.busy = true;
    try {
      const o = await wbStatus(); if (!o) return;
      if (wb.in) {
        if (wbInside(o) && Number(o.opens) === wb.in) return;
        log('世界王結束' + (Array.isArray(o.me) && Number(o.me[2]) ? `，你的傷害 ${o.me[2]}（${o.me[3]}%）` : '')); const was = wb.was; wb.in = 0; wb.was = false; stop();
        if (was && cfg.wbBack) { if (cfg.quest && cfg.warp) start(); else log('沒有開「自動解任務＋自動傳送」，無法回到原本位置，已停止'); }
        return;
      }
      const id = Number(o.opens);
      if ((o.state === 'open' || o.state === 'live') && cfg.wbSlots.includes(wbHour(id)) && (wb.tries[id] || 0) < 3 && !wbInside(o)) await job(wbJoin);
    } finally { wb.busy = false; if (tab === '世界王') paint(); }
  }
  function bossTab() {
    const o = wb.info, t = sec => new Date(sec * 1000).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }), l = [];
    if (!o) l.push(wb.err ? '讀取失敗：' + wb.err : '讀取中…');
    else if (o.state === 'none') l.push(Number(o.next?.[0]) ? `下一場：${o.next[1] || '世界王'}，${t(o.next[0])} 開打` : '目前沒有排定的場次');
    else l.push(`${o.title || '世界王'}：${{ open: '開放進場', live: '進行中' }[o.state] ?? '已結束'}，${t(o.opens)} 開打，到 ${t(o.closes)}`, `${o.joined ?? 0} 人參加，${o.instances ?? 0} 個分流`);
    if (Array.isArray(o?.daily)) l.push(`今日已參加 ${o.daily[0]}／${o.daily[1]} 場`);
    if (Array.isArray(o?.me) && Number(o.me[0])) l.push(`分流 ${o.me[0]}，你的傷害 ${o.me[2]}（${o.me[3]}%）`);
    return [...l.map(note), note('自動參加這些場次（台灣時間，不勾就不會去）：'),
      ...[0, 6, 12, 18].map(hr => { const i = h('input', { type: 'checkbox', checked: cfg.wbSlots.includes(hr), onchange: () => { cfg.wbSlots = [0, 6, 12, 18].filter(x => x === hr ? i.checked : cfg.wbSlots.includes(x)); wb.next = 0; save(); } }); return h('label', {}, i, h('span', { textContent: String(hr).padStart(2, '0') + ':00' })); }),
      chk('wbBack', '打完後繼續練功（原本有在練功時）'), btn('立刻參加', wbJoin), ' ', btn('離開副本', async () => { wb.was = false; stop(); const r = await call('wb-leave'); log('離開副本：' + (r.message || (r.ok ? '完成' : '失敗'))); wb.next = 0; }),
      note('每人每天最多 2 場。網頁要開著、角色在線上、面板有載入才會自動前往，不用按「開始」。進場後自動攻擊王，血量過低會依「練功」頁的設定離開。'),
      note('擊殺後每位有效參戰者有 10～15 紅鑽，要到交易大廳領取；其他掉落依傷害發放。結束後會回到銀騎士村莊。')];
  }

  // ---------- 自動探索：用遊戲提供的地形，走到還沒看過的地方 ----------
  function grid(d) { // 可走格＋牆＋傳點（避開，免得走進別張地圖）
    const w = d.width, hgt = d.height, g = new Uint8Array(w * hgt);
    for (const [y, x, n] of d.runs) g.fill(1, y * w + x, y * w + x + n);
    for (const [y, x, a] of d.walls ?? []) g[y * w + x] |= a ? 4 : 2; // 2＝和上一格之間有牆，4＝和右一格之間有牆
    for (const p of d.portals ?? []) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const i = (p.y - d.origin[1] + y) * w + p.x - d.origin[0] + x; if (i >= 0 && i < g.length) g[i] = 0; }
    return { w, h: hgt, g, ox: d.origin[0], oy: d.origin[1] };
  }
  function flood(G, sx, sy, goal) { // 廣度優先；goal 回傳 true 就停，回傳路徑
    const { w, h, g } = G, from = new Int32Array(w * h).fill(-1), q = new Int32Array(w * h); let a = 0, b = 0;
    const start = sy * w + sx; if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
    from[start] = start; q[b++] = start;
    const step = (i, dx, dy) => { // 直走一步能不能過
      const x = i % w + dx, j = i + dx + dy * w; if (x < 0 || x >= w || j < 0 || j >= g.length || !(g[j] & 1)) return -1;
      if (dy === -1 && g[i] & 2 || dy === 1 && g[j] & 2 || dx === 1 && g[i] & 4 || dx === -1 && g[j] & 4) return -1; return j;
    };
    while (a < b) {
      const i = q[a++];
      if (goal(i % w, i / w | 0)) { const p = []; for (let k = i; k !== start; k = from[k]) p.push([k % w + G.ox, (k / w | 0) + G.oy]); return p.reverse(); }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; let j;
        if (dx && dy) { const m = step(i, dx, 0), n = step(i, 0, dy); if (m < 0 || n < 0) continue; j = step(m, 0, dy); if (j < 0 || step(n, dx, 0) < 0) continue; } else j = step(i, dx, dy);
        if (j >= 0 && from[j] < 0) { from[j] = i; q[b++] = j; }
      }
    }
    return null;
  }
  async function explore() {
    const id = world.map; if (!maps.get(id)) await loadMap(id);
    const d = maps.get(id); if (!d) return log('遊戲沒有提供這張地圖的地形，無法探索');
    if (st.on) stop();
    const G = grid(d), me = world.actor, blocks = new Set();
    flood(G, me.x - G.ox, me.y - G.oy, (x, y) => { blocks.add((x + G.ox >> 3) + ',' + (y + G.oy >> 3)); return false; });
    if (blocks.size < 2) return log('目前位置走不出去，無法探索');
    start(); if (!st.on) return;
    st.explore = { id, G, blocks, skip: new Set(), path: null, x: 0, y: 0, moved: Date.now(), stuck: 0 };
    log('開始探索，已看過 ' + exploreText());
  }
  const exploreLeft = k => !walked[st.explore.id]?.has(k) && !st.explore.skip.has(k);
  const exploreText = () => { let n = 0; for (const k of st.explore.blocks) if (!exploreLeft(k)) n++; return Math.floor(n / st.explore.blocks.size * 100) + '%'; };
  function exploreStep(now) {
    const e = st.explore, me = world.actor, G = e.G;
    if (world.map !== e.id) return stop('換了地圖，探索中止');
    if (me.x !== e.x || me.y !== e.y) { e.x = me.x; e.y = me.y; e.moved = now; }
    if (now - e.moved > 7000) { // 卡住：前面幾格當作不能走，換路；同一處卡三次就跳過
      const i = e.path?.findIndex(p => dist(me, { x: p[0], y: p[1] }) >= 1) ?? -1;
      if (i >= 0) for (const p of e.path.slice(i, i + 2)) G.g[(p[1] - G.oy) * G.w + p[0] - G.ox] = 0;
      if (++e.stuck % 3 === 0 && e.goal) e.skip.add(e.goal);
      e.path = null; e.moved = now; e.next = 0;
    }
    if (e.path && !exploreLeft(e.goal)) e.path = null;
    if (!e.path) {
      e.path = flood(G, me.x - G.ox, me.y - G.oy, (x, y) => { const k = (x + G.ox >> 3) + ',' + (y + G.oy >> 3); return exploreLeft(k) && (e.goal = k, true); });
      e.at = 0; e.next = 0;
      if (!e.path || !e.path.length) {
        if (e.path) { e.skip.add(e.goal); e.path = null; return; }
        const t = exploreText(); stop('探索完成，看過 ' + t); return void job(home);
      }
      st.hold = '探索中 ' + exploreText() + '，前往 ' + e.path.at(-1).join(',');
    }
    let best = e.at, bd = 99; for (let i = e.at; i < Math.min(e.path.length, e.at + 14); i++) { const q = dist(me, { x: e.path[i][0], y: e.path[i][1] }); if (q <= bd) { bd = q; best = i; } }
    e.at = best; if (bd > 5) { e.path = null; return; }
    if (now < e.next && dist(me, e.step) > 3) return;
    const p = e.path[Math.min(e.path.length - 1, e.at + 9)]; e.step = { x: p[0], y: p[1] }; e.next = now + 2500;
    send({ type: 'walkTo', x: p[0], y: p[1] });
  }
  async function job(f) { st.busy = true; try { await f(); } catch (e) { log('錯誤：' + e.message); } finally { st.busy = false; } }
  function tick() {
    if (!online()) { if (st.on) st.hold = '等待連線'; return; }
    const now = Date.now(); sweep();
    if (!st.on) return;
    if (world.actor.dead || world.vitals.hp <= 0) {
      wb.was = false;
      if (cfg.revive) { log('角色死亡，回城'); send({ type: 'restartAfterDeath' }); }
      return stop('角色死亡');
    }
    drink(now);
    if (st.busy) return;
    const heavy = world.vitals.weight >= 24; // 遊戲以 0～30 表示負重，24 以上不能攻擊
    if (inDanger() && now - st.escAt > 15000) return void job(escape);
    if (st.boss) return hunt(now);
    if (st.explore) { st.names = null; return heavy ? stop('負重過高') : hunt(now); }
    if (cfg.buy && !heavy && now > st.shopNext && bagCount(cfg.buyName) < cfg.buyLow) { st.shopNext = now + 60000; return void job(buy); }
    if (cfg.sell && now > st.sellNext) { st.sellNext = now + (heavy ? 60000 : cfg.sellMin * 60000); return void job(() => sell()); }
    if (heavy) { st.hold = '負重過高，無法攻擊，請整理背包'; if (cfg.sell) st.sellNext = Math.min(st.sellNext, now + 60000); return; }
    if (cfg.quest && now > st.questNext) { st.questNext = now + 15000; return void job(quest); }
    if (!cfg.quest) { st.names = null; st.questText = ''; }
    hunt(now);
  }

  // ---------- 介面 ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:12px;top:110px;z-index:2147483647';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
*{box-sizing:border-box;font-family:"Microsoft JhengHei",sans-serif}[hidden]{display:none!important}
.p{width:330px;background:#10161df2;color:#e8e2d2;border:1px solid #8f7a4a;border-radius:8px;font-size:13px;box-shadow:0 6px 24px #000a}
header{display:flex;gap:6px;align-items:center;padding:8px 10px;cursor:move;touch-action:none;border-bottom:1px solid #443c28}
header b{flex:1;color:#f0d38c}button{background:#2a3440;color:#eee;border:1px solid #56606c;border-radius:5px;padding:4px 9px;cursor:pointer;font-size:13px}
button.go{background:#2d6a3e}button.no{background:#8a3030}nav{display:flex}nav button{flex:1;border:0;border-radius:0;background:#19212a;padding:7px 0}nav button.a{background:#3a3320;color:#f0d38c}
main{padding:9px 10px;max-height:40vh;overflow:auto}label{display:flex;align-items:center;gap:6px;margin:5px 0}label span{flex:1}
select{max-width:215px}input,select{background:#0a0e12;color:#eee;border:1px solid #4b5560;border-radius:4px;padding:3px 5px;font-size:13px}input[type=number]{width:84px}input.w{width:170px}
.s{padding:6px 10px;border-top:1px solid #443c28;color:#bfd3e0;white-space:pre-line;line-height:1.5}.l{padding:6px 10px;max-height:92px;overflow:auto;font-size:12px;color:#aab;border-top:1px solid #443c28}
small{color:#98a2ac;display:block;margin:4px 0;line-height:1.5;font-size:12px}.m{border-bottom:1px solid #2a323a;padding:5px 0}.m b{color:#f0d38c}</style>
<div class="p"><header><b>亞丁小幫手 ${VER}</b><button id="run"></button><button id="min">－</button></header>
<div id="body"><nav></nav><main></main><div class="s"></div><div class="l"></div></div></div>`;
  const $ = s => root.querySelector(s);
  for (const t of ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu']) host.addEventListener(t, e => e.stopPropagation());
  const TABS = ['練功', '補給', '賣物', '任務', '怪物', '地圖', '世界王'];
  let tab = '練功', mobQ = '', sellList = null, sellAsk = false, goods = null;
  const HEAL = ['治癒藥水（任務綁定）', '紅色藥水', '橙色藥水', '白色藥水'];
  const h = (t, p = {}, ...c) => { const n = document.createElement(t); Object.assign(n, p); n.append(...c); return n; };
  const note = t => h('small', { textContent: t });
  const chk = (k, t) => { const i = h('input', { type: 'checkbox', checked: cfg[k], onchange: () => { cfg[k] = i.checked; save(); st.questNext = 0; } }); return h('label', {}, i, h('span', { textContent: t })); };
  const num = (k, t, a, b) => { const i = h('input', { type: 'number', min: a, max: b, value: cfg[k], onchange: () => { const v = Math.round(Number(i.value)); cfg[k] = i.value !== '' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : DEF[k]; i.value = cfg[k]; save(); } }); return h('label', {}, h('span', { textContent: t }), i); };
  const txt = (k, t, list) => { const i = h('input', { className: 'w', value: list ? cfg[k].join('、') : cfg[k], onchange: () => { cfg[k] = list ? i.value.split(/[,，、]+/).map(s => s.trim()).filter(Boolean) : i.value.trim(); save(); } }); return h('label', {}, h('span', { textContent: t }), i); };
  const btn = (t, f) => h('button', { textContent: t, onclick: () => { if (!online()) return log('尚未進入遊戲'); if (st.busy) return log('處理中，請稍候再按'); job(f); } });

  // 商品清單由遊戲的金幣商店提供
  async function loadGoods() {
    const r = await shopList('5', 'consumable', '');
    if (!r.ok) return log('讀取商店清單失敗：' + r.message);
    const m = new Map();
    for (const x of r.list) if (x[6] === '5') { const g = { name: x[3], pack: Number(x[4]) || 1, price: Number(x[5]) }, o = m.get(g.name); if (!o || g.price / g.pack < o.price / o.pack) m.set(g.name, g); }
    goods = [...m.values()].sort((a, b) => a.price / a.pack - b.price / b.pack);
    if (tab === '補給') paint();
  }
  function buySelect() {
    const kind = n => HEAL.includes(n) ? '補血藥水' : /藥水|精靈餅乾/.test(n) ? '其他藥水' : /卷軸/.test(n) ? '卷軸' : /箭|飛刀/.test(n) ? '箭與飛刀' : '其他';
    const sel = h('select', { onchange: () => { cfg.buyName = sel.value; if (HEAL.includes(sel.value) && !cfg.potions.includes(sel.value)) cfg.potions = HEAL.filter(n => n === sel.value || cfg.potions.includes(n)); save(); paint(); } });
    const list = goods ?? []; if (!list.some(g => g.name === cfg.buyName)) sel.append(h('option', { value: cfg.buyName, textContent: cfg.buyName + (goods ? '（商店沒有）' : '') }));
    for (const k of ['補血藥水', '其他藥水', '卷軸', '箭與飛刀', '其他']) { const in_ = list.filter(g => kind(g.name) === k); if (in_.length) sel.append(h('optgroup', { label: k }, ...in_.map(g => h('option', { value: g.name, textContent: `${g.name}（${g.price} 金幣${g.pack > 1 ? '／' + g.pack + ' 個' : ''}）` })))); }
    sel.value = cfg.buyName;
    return h('label', {}, h('span', { textContent: '購買品項' }), sel);
  }
  const drinkChecks = () => [...HEAL, ...cfg.potions.filter(n => !HEAL.includes(n))].map(n => { const i = h('input', { type: 'checkbox', checked: cfg.potions.includes(n), onchange: () => { cfg.potions = [...HEAL, ...cfg.potions.filter(x => !HEAL.includes(x))].filter(x => x === n ? i.checked : cfg.potions.includes(x)); save(); } }); return h('label', {}, i, h('span', { textContent: n + '（背包 ' + (online() ? bagCount(n) : 0) + '）' })); });

  // 怪物選單：附近看得到的怪物＋打過的怪物，展開時重新讀取
  function onlySelect() {
    const set = l => { cfg.only = l.join('、'); save(); paint(); };
    const sel = h('select', { onchange: () => { if (sel.value === '*') set([]); else if (sel.value) set([...onlyList(), sel.value]); } });
    const fill = () => {
      const chosen = onlyList(), near = new Map();
      if (online()) for (const a of world.actors.values()) if (isMonster(a)) { const n = actorName(a), d = dist(world.actor, a), e = near.get(n); if (e) { e.c++; e.d = Math.min(e.d, d); } else near.set(n, { c: 1, d }); }
      const free = n => n && !chosen.includes(n);
      const a = [...near].filter(([n]) => free(n)).sort((x, y) => x[1].d - y[1].d).map(([n, e]) => h('option', { value: n, textContent: `${n}（${e.c} 隻，${e.d} 格）` }));
      const b = Object.keys(mobs).filter(n => free(n) && !near.has(n)).sort().map(n => h('option', { value: n, textContent: n }));
      sel.replaceChildren(h('option', { value: '', textContent: chosen.length ? '再加一種怪物…' : '全部怪物' }));
      if (chosen.length) sel.append(h('option', { value: '*', textContent: '改回全部怪物' }));
      if (a.length) sel.append(h('optgroup', { label: '附近的怪物' }, ...a));
      if (b.length) sel.append(h('optgroup', { label: '打過的怪物' }, ...b));
      if (!a.length && !b.length) sel.append(h('option', { disabled: true, textContent: '附近沒有可加入的怪物' }));
      sel.value = '';
    };
    fill(); sel.onpointerdown = sel.onfocus = fill;
    return h('div', {}, h('label', {}, h('span', { textContent: '只打這些怪' }), sel), ...onlyList().map(n => h('button', { textContent: n + ' ✕', title: '移除', onclick: () => set(onlyList().filter(x => x !== n)) })), ...(onlyList().length && cfg.quest ? [note('「自動解任務」開著時會先打任務怪；只想打選的怪，請到「任務」頁關掉它。')] : []));
  }

  function sellTab() {
    const box = h('div');
    if (sellList) {
      const kinds = [...new Map(sellList.map(r => [r[3], r])).values()];
      box.append(...kinds.map(r => { const i = h('input', { type: 'checkbox', checked: cfg.sellNames.includes(r[3]), onchange: () => { cfg.sellNames = cfg.sellNames.filter(n => n !== r[3]); if (i.checked) cfg.sellNames.push(r[3]); sellAsk = false; save(); paint(); } }); return h('label', {}, i, h('span', { textContent: `${r[3]}（單價 ${r[5]}）` })); }));
      const p = sellPicks(sellList), sum = p.reduce((t, r) => t + r[4] * r[5], 0);
      box.append(note('照目前設定會賣：' + (p.map(r => r[3] + '×' + r[4]).join('、') || '沒有') + (p.length ? `（共 ${sum} 金幣）` : '')));
      if (p.length && !sellAsk) box.append(h('button', { textContent: '立刻賣出…', onclick: () => { sellAsk = true; paint(); } }));
      if (p.length && sellAsk) { const b = btn(`確定賣出，得 ${sum} 金幣`, async () => { sellAsk = false; await sell(signature(p)); const r = await shopList('recycle', 'all', ''); if (r.ok) sellList = r.list; paint(); }); b.className = 'no'; box.append(b, ' ', h('button', { textContent: '取消', onclick: () => { sellAsk = false; paint(); } })); }
    }
    return [chk('sell', '自動出售（賣出後無法復原）'), num('sellMin', '每隔幾分鐘賣一次', 1, 240), chk('sellGear', '連同未強化的一般裝備一起賣'), txt('keep', '保留字（名稱含這些不賣）'),
      btn('讀取背包可賣清單', async () => { const r = await shopList('recycle', 'all', ''); if (!r.ok) return log('讀取失敗：' + r.message); sellList = r.list; sellAsk = false; paint(); }),
      note('清單由遊戲的收購商提供，沒列出的東西（例如箭、銀箭）不能賣。勾選的品名會全部賣掉，不受保留字限制。穿戴中的裝備和設定裡的藥水不會賣。任務材料請不要勾。'), box];
  }
  // 只顯示伺服器傳來的內容：附近怪物、戰鬥傷害、掉落訊息、全服廣播、離線掛機地區表。沒有的欄位就不顯示。
  let areas = null, news = null;
  async function loadServerInfo() {
    const a = await call('idle-list'); if (a.ok) areas = a.rows.filter(r => r[0] === 'area').map(r => ({ name: r[2], min: r[3], max: r[4], exp: r[5], drops: r[6], mobs: r[7] }));
    await sleep(400);
    const n = await call('notice-recent'); if (n.ok) news = n.rows.filter(r => r[0] === 'notice' && r[3] === 'treasure').map(r => ({ item: r[5], mob: r[6] }));
    if (!a.ok) log('讀取地區資料失敗：' + a.message);
    if (tab === '怪物') paint();
  }
  function mobTab() {
    const out = h('div');
    const draw = () => {
      const near = new Map();
      if (world?.actor) for (const a of world.actors.values()) if (isMonster(a)) { const n = actorName(a), d = dist(world.actor, a), e = near.get(n); if (!e) near.set(n, { c: 1, d, hp: a.hpPercent }); else { e.c++; if (d < e.d) { e.d = d; e.hp = a.hpPercent; } } }
      const cast = {}; for (const x of news ?? []) ((cast[x.mob] ??= {})[x.item] = (cast[x.mob][x.item] || 0) + 1);
      const hit = (...t) => !mobQ || t.some(x => String(x ?? '').includes(mobQ));
      const names = [...new Set([...near.keys(), ...Object.keys(mobs), ...Object.keys(cast)])].filter(n => hit(n, ...Object.keys(mobs[n]?.drops ?? {}), ...Object.keys(cast[n] ?? {}))).slice(0, 60);
      const cards = names.map(n => {
        const o = mobs[n], e = near.get(n), l = [], d = h('div', { className: 'm' }, h('b', { textContent: n }));
        if (e) l.push(`附近 ${e.c} 隻，最近 ${e.d} 格${e.hp <= 100 ? '，血量 ' + e.hp + '%' : ''}`);
        if (o?.kills) l.push('擊殺 ' + o.kills);
        if (o?.hpN) l.push('打倒平均花 ' + Math.round(o.hpSum / o.hpN) + ' 傷害');
        if (o?.hits) l.push(`打你 ${o.hitMin}～${o.hitMax}`);
        if (o && o.hits + o.miss) l.push(`出手 ${o.hits + o.miss} 次，打中 ${o.hits} 次`);
        if (o?.regen) l.push('血量回升 ' + o.regen + ' 次');
        if (l.length) d.append(note(l.join('｜')));
        const drops = Object.entries(o?.drops ?? {}); if (drops.length) d.append(note('給過你：' + drops.map(([k, v]) => k + '×' + v).join('、')));
        if (cast[n]) d.append(note('全服掉落廣播：' + Object.entries(cast[n]).map(([k, v]) => k + (v > 1 ? '×' + v : '')).join('、')));
        return d;
      });
      const zones = (areas ?? []).filter(a => hit(a.name, a.drops, a.mobs)).map(a => h('div', { className: 'm' }, h('b', { textContent: `${a.name}（${a.min}～${a.max} 級）` }), note('怪物：' + a.mobs), note('掉落：' + a.drops), note('經驗：每小時約 ' + Number(a.exp).toLocaleString('zh-TW'))));
      out.replaceChildren(...cards, ...(zones.length ? [note('── 離線掛機地區（數字是離線掛機用的，不是單隻怪物的掉落率）──')] : []), ...zones);
      if (!cards.length && !zones.length) out.append(note('目前沒有伺服器資料。'));
    };
    const i = h('input', { className: 'w', placeholder: '怪物或物品名稱', value: mobQ, oninput: () => { mobQ = i.value.trim(); draw(); } });
    draw();
    return [h('label', {}, i, btn('更新', loadServerInfo)), note('這裡只顯示伺服器傳來的內容。防禦、回血量和單隻掉落率伺服器沒有提供。'), out];
  }
  // ---------- 地圖分布 ----------
  const COLORS = ['#ff6b6b', '#ffd166', '#4dd599', '#5ab0ff', '#d58cff', '#ff9f43', '#7de8e8', '#ff8fc7', '#b8e05a', '#c9a27a'];
  const maps = new Map(); // 地圖編號 → 地形（false＝讀取中、null＝沒有）
  let guide = null, mapPick = '', mapNear = false, mapBase = null, drawMap = null;
  async function loadMap(id) {
    maps.set(id, false);
    try { const r = await fetch('/minimap-overview/' + id + '.json'), d = r.ok ? await r.json() : null; maps.set(id, d?.map === id && Array.isArray(d.runs) && d.runs.length ? d : null); }
    catch { maps.delete(id); await sleep(5000); }
    if (tab === '地圖') drawMap?.();
  }
  async function loadGuide() { // 遊戲「新手／成長」頁列出的各地圖怪物
    guide = {};
    try { const t = await (await fetch(find(/from '(\.\/assets\/quest-ui-v3\/growth-guide\.js[^']*)'/), { cache: 'force-cache' })).text(); for (const m of t.matchAll(/min:(\d+),max:(\d+),key:'([^']*)',map:(\d+),title:'([^']*)',note:'([^']*)',monsters:'([^']*)'/g)) { guide[m[4]] = m[7]; const o = guide['@' + m[3]]; guide['@' + m[3]] = { min: o?.min ?? m[1], max: m[2], note: o ? o.note + ' ' + m[6] : m[6], monsters: m[7] }; } } catch {}
    if (tab === '地圖') drawMap?.();
  }
  const merged = (a = {}, b = {}) => { const o = {}; for (const src of [a, b]) for (const n in src) { const m = o[n] ??= {}; for (const k in src[n]) m[k] = Math.max(m[k] || 0, src[n][k]); } return o; };
  // 傳送清單：遊戲「說話卷軸」的地點，落點由伺服器決定
  let tele = null, telePick = '';
  async function loadTele() {
    const rows = [];
    for (let p = 0, pages = 1; p < pages && p < 10; p++) { const r = await call('tele-list', [p]); if (!r.ok) return log('讀取傳送清單失敗：' + r.message); pages = Number(r.rows.find(x => x[0] === 'page')?.[2]) || 1; rows.push(...r.rows.filter(x => x[0] === 'dest')); await sleep(250); }
    tele = rows.map(x => ({ id: x[1], group: x[2], name: x[3], need: x[4], cost: Number(x[5]) || 0, ok: x[6] === '1' }));
    if (tab === '地圖') paint();
  }
  function teleBox() {
    if (!tele) return btn('讀取傳送清單', loadTele);
    const sel = h('select', { onchange: () => { telePick = sel.value; paint(); } }, h('option', { value: '', textContent: '選擇傳送地點…' })), groups = new Map();
    for (const d of tele) groups.set(d.group, [...(groups.get(d.group) ?? []), d]);
    for (const [g, l] of groups) sel.append(h('optgroup', { label: g }, ...l.map(d => h('option', { value: d.id, disabled: !d.ok, textContent: d.name + (d.cost ? `（${d.cost} 金幣）` : '') + (d.ok ? '' : `（${d.need || '不能去'}）`) }))));
    sel.value = telePick; const d = tele.find(x => x.id === telePick && x.ok), g = d && guide?.['@' + d.id], out = h('div', {}, sel, ' ');
    if (d) out.append(btn(d.cost ? `花 ${d.cost} 金幣傳送` : '傳送', async () => { if (st.on) stop(); const r = await call('tele-go', [d.id]); log(`傳送到「${d.name}」：${r.ok ? '完成' : r.message}`); }));
    if (g) out.append(note(`遊戲建議 ${g.min}～${g.max} 級：${g.note}出現：${g.monsters}`));
    else if (d) out.append(note('遊戲沒有標示這裡的建議等級，低等級請小心。'));
    return out;
  }
  function mapTab() {
    const cv = h('canvas', { width: 620, height: 380 }); cv.style.cssText = 'width:100%;background:#0a0e12;border:1px solid #2a323a;border-radius:4px;display:block';
    const go = h('button', { onclick: () => { if (st.explore) { stop(); drawMap(); if (cfg.stopHome) job(home); } else if (!online()) log('尚未進入遊戲'); else if (!st.busy) job(async () => { await explore(); drawMap(); }); } });
    const info = h('div'), list = h('div'), near = h('input', { type: 'checkbox', checked: mapNear, onchange: () => { mapNear = near.checked; drawMap(); } });
    let legend = '';
    drawMap = () => {
      if (!online()) { info.replaceChildren(note('尚未進入遊戲。')); return; }
      const id = world.map, me = world.actor, d = maps.get(id), g = cv.getContext('2d');
      if (d === undefined) loadMap(id);
      if (!guide) loadGuide();
      const here = merged(BASE.spots?.[id], spots[id]), npcs = { ...BASE.npc?.[id], ...area.npc[id] }, rows = Object.entries(here).map(([n, c]) => ({ n, sum: Object.values(c).reduce((a, b) => a + b, 0), c })).sort((a, b) => b.sum - a.sum);
      if (mapPick && !here[mapPick]) mapPick = '';
      const color = n => COLORS[rows.findIndex(r => r.n === n)] ?? '#9aa4ae';
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      if (d) {
        // 和遊戲小地圖相同的斜角投影：橫 = x + y，直 = (y − x) / 2
        const ox = d.origin[0], oy = d.origin[1], cx = me.x - ox >> 4 << 4, cy = me.y - oy >> 4 << 4, key = id + (mapNear ? `:${cx},${cy}` : '');
        const seenN = walked[id]?.size ?? 0;
        if (mapBase?.key !== key || mapBase.n !== seenN) {
          let l, t, w, k;
          if (mapNear) { w = 180; k = cv.width / w; l = cx + cy - w / 2; t = (cy - cx) / 2 - cv.height / k / 2; }
          else {
            let r = -1e9, b = -1e9; l = 1e9; t = 1e9;
            for (const [y, x, n] of d.runs) { l = Math.min(l, x + y); r = Math.max(r, x + n + y + 1); t = Math.min(t, (y - x - n) / 2); b = Math.max(b, (y - x + 1) / 2); }
            k = Math.min(cv.width / (r - l), cv.height / (b - t)); l -= (cv.width / k - r + l) / 2; t -= (cv.height / k - b + t) / 2;
          }
          const c = h('canvas', { width: cv.width, height: cv.height }), q = c.getContext('2d');
          q.setTransform(k, -k / 2, k, k / 2, -l * k, -t * k); q.fillStyle = '#3d4a44'; for (const [y, x, n] of d.runs) q.fillRect(x, y, n, 1.1);
          q.globalCompositeOperation = 'source-atop'; q.fillStyle = '#6f8577'; for (const v of walked[id] ?? []) { const [x, y] = v.split(',').map(Number); q.fillRect(x * 8 - ox, y * 8 - oy, 8.1, 8.1); }
          mapBase = { key, n: seenN, c, at: (x, y) => [(x - ox + y - oy - l) * k, ((y - oy - x + ox) / 2 - t) * k] };
        }
        g.drawImage(mapBase.c, 0, 0);
        const dot = (x, y, r, c, a) => { const [p, q] = mapBase.at(x, y); g.globalAlpha = a; g.fillStyle = c; g.beginPath(); g.arc(p, q, r, 0, 7); g.fill(); };
        for (const r of rows) if (!mapPick || r.n === mapPick) for (const [k, n] of Object.entries(r.c)) { const [x, y] = k.split(',').map(Number); dot(x * 8 + 4, y * 8 + 4, Math.min(16, 4 + Math.sqrt(n) * 2), color(r.n), .5); }
        const box = (x, y, c) => { const [p, q] = mapBase.at(x, y); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(p - 6, q - 6, 12, 12); g.fillStyle = c; g.fillRect(p - 4, q - 4, 8, 8); };
        for (const p of d.portals ?? []) box(p.x, p.y, '#c77dff');
        for (const [x, y, r] of Object.values(npcs)) box(x, y, r === '傳送' ? '#3fe0ff' : '#f0d38c');
        for (const a of world.actors.values()) if (isMonster(a) && (!mapPick || actorName(a) === mapPick)) { dot(a.x, a.y, 5, '#000', 1); dot(a.x, a.y, 3.5, color(actorName(a)), 1); }
        dot(me.x, me.y, 8, '#000', 1); dot(me.x, me.y, 6, '#fff', 1); g.globalAlpha = 1;
      }
      const sig = JSON.stringify([id, d === undefined || d === false, d === null, mapPick, rows.map(r => [r.n, r.sum]), guide?.[id], npcs, st.explore && exploreText(), me.x >> 3, me.y >> 3]);
      if (sig === legend) return; legend = sig;
      go.textContent = st.explore ? `停止探索（已看過 ${exploreText()}）` : '自動探索這張地圖'; go.className = st.explore ? 'no' : 'go';
      info.replaceChildren(note(d === null ? '遊戲沒有提供這張地圖的全圖。' : d ? '白點是你，實心小點是現在看得到的怪，半透明圓是看過的位置（越大次數越多）。亮色地面已看過；藍方塊是傳送 NPC，黃方塊是其他 NPC，紫方塊是出入口。' : '讀取地圖中…'));
      list.replaceChildren(...rows.map(r => {
        const [k] = Object.entries(r.c).sort((a, b) => b[1] - a[1])[0], [x, y] = k.split(',').map(v => v * 8 + 4);
        const b = h('button', { textContent: `● ${r.n}　看到 ${r.sum} 次，最常在 ${x},${y}（距離 ${dist(me, { x, y })} 格）`, onclick: () => { mapPick = mapPick === r.n ? '' : r.n; drawMap(); } });
        b.style.cssText = `display:block;width:100%;text-align:left;margin:3px 0;font-size:12px;color:${color(r.n)};${mapPick === r.n ? 'border-color:#f0d38c' : ''}`; return b;
      }));
      if (!rows.length) list.append(note('這張地圖還沒有記錄，走動或練功時會自動累積。'));
      const ns = Object.entries(npcs); if (ns.length) list.append(note('NPC：' + ns.sort((a, b) => dist(me, { x: a[1][0], y: a[1][1] }) - dist(me, { x: b[1][0], y: b[1][1] })).map(([n, [x, y, r]]) => `${n || '（無名）'}【${r}】${x},${y}`).join('、')));
      if (guide?.[id]) list.append(note('遊戲成長指南列出這張地圖會出現：' + guide[id]));
      if (rows.length) list.append(h('button', { textContent: '清除這張地圖的記錄', onclick: () => { delete spots[id]; delete walked[id]; delete area.npc[id]; seen.clear(); spotsDirty = true; drawMap(); } }));
    };
    drawMap();
    return [cv, h('label', {}, near, h('span', { textContent: '放大附近' }), go), teleBox(), info, list, note('伺服器只傳畫面附近的怪物，所以沒走過的地方不會有資料。同一隻怪離開畫面再出現會重複計次。')];
  }
  function paint() {
    const run = $('#run'); run.textContent = st.on ? '停止' : '開始'; run.className = st.on ? 'no' : 'go';
    $('nav').replaceChildren(...TABS.map(t => h('button', { textContent: t, className: t === tab ? 'a' : '', onclick: () => { tab = t; paint(); sellAsk = false; if (t === '補給' && !goods && online() && !st.busy) job(loadGoods); if (t === '世界王') wb.next = 0; if (t === '地圖' && !tele && online() && !st.busy) job(loadTele); if (t === '怪物' && !areas && online() && !st.busy) job(loadServerInfo); } })));
    const pages = {
      練功: () => [num('radius', '活動範圍（格）', 5, 40), onlySelect(), chk('pickup', '撿取附近掉落物'), chk('polite', '不搶別人正在打的怪'), chk('escape', '血量過低時傳送回村並停止'), num('escapePct', '回村血量 %', 5, 80), chk('revive', '死亡後自動回城（回城後停止）'), chk('stopHome', '按「停止」時傳送回村'), btn('立刻回村', home), note('以按「開始」時的位置為中心。解任務時只打任務怪（和攻擊你的怪），範圍至少 30 格。')],
      補給: () => [num('healPct', '喝水血量 %', 10, 95), note('補血時喝這些（由上往下優先）：'), ...drinkChecks(), chk('haste', '自動喝綠色藥水'), chk('buy', '藥水不足時自動購買（花金幣）'), buySelect(), num('buyLow', '少於幾個就買', 0, 900), num('buyHigh', '補到幾個', 1, 1000), num('reserve', '至少保留金幣', 0, 2000000000), btn('現在補貨（花金幣）', buy), note('只喝背包裡的藥水，不使用遊戲的收費「直接使用」補給。')],
      賣物: sellTab,
      任務: () => [chk('quest', '自動解任務'), chk('warp', '自動傳送到任務地點（關閉＝留在原地）'), chk('daily', '每日任務（接取、前往、領獎）'), chk('main', '主線任務（接取、前往、領獎）'), chk('boss', '包含懸賞（可能是強怪）'), note('繳交類任務不會自動處理，也不會花金幣刷新任務。「前往」若有扣金幣，記錄會寫出來。'), ...(st.book || []).map(t => note(`${t.title} ${t.cur}/${t.need}`)), ...(st.mainBook || []).filter(t => t.status === 'active').map(t => note(`主線 ${t.title} ${t.cur}/${t.need}`))],
      怪物: mobTab, 地圖: mapTab, 世界王: bossTab,
    };
    $('main').replaceChildren(...pages[tab]());
    paintStatus();
  }
  function paintStatus() {
    const s = $('.s'); if (!online()) { s.textContent = '尚未進入遊戲（剛載入請等幾秒）'; return; }
    const v = world.vitals; let t = `HP ${v.hp}/${v.maxHp}｜Lv${v.level}｜藥水 ${potionLeft()}｜金幣 ${gold()}`;
    if (st.on) {
      const min = Math.max(1, (Date.now() - st.start) / 60000), g = gold() - st.gold0;
      t += `\n${st.hold || '執行中'}${st.questText ? '｜任務 ' + st.questText : ''}\n擊殺 ${st.kills}｜經驗 +${v.exp - st.exp0}（每小時約 ${Math.round((v.exp - st.exp0) / min * 60)}）｜金幣 ${g >= 0 ? '+' : ''}${g}`;
    }
    s.textContent = t;
  }
  function paintLog() { $('.l').replaceChildren(...logs.slice(0, 30).map(t => h('div', { textContent: t }))); }
  $('#run').onclick = () => { if (!st.on) return start(); stop(); if (cfg.stopHome && online()) job(home); };
  $('#min').onclick = () => { const b = $('#body'); b.hidden = !b.hidden; $('#min').textContent = b.hidden ? '＋' : '－'; };
  const timers = [];
  let drag = null; const head = $('header');
  head.onpointerdown = e => { if (e.target.tagName === 'BUTTON') return; const r = host.getBoundingClientRect(); drag = { x: e.clientX - r.left, y: e.clientY - r.top }; head.setPointerCapture(e.pointerId); };
  head.onpointermove = e => { if (!drag) return; host.style.right = 'auto'; host.style.left = Math.max(0, Math.min(innerWidth - 80, e.clientX - drag.x)) + 'px'; host.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.y)) + 'px'; };
  head.onpointerup = head.onpointercancel = () => { drag = null; };
  document.body.append(host);

  window.__adenHelper = {
    version: VER, cfg, start, stop, destroy: () => { stop(); timers.forEach(clearInterval); host.remove(); W.World.prototype.receive = receive; S.ResumableSocket.prototype._message = onMessage; delete window.__adenHelper; }, toggle: () => { host.hidden = !host.hidden; host.style.display = host.hidden ? 'none' : ''; },
    boss: () => ({ ...wb }), explore: () => job(explore), home: () => job(home), data: () => ({ spots, npc: area.npc }),
    state: () => ({ exploring: st.explore ? exploreText() : null, on: st.on, online: online(), hp: world?.vitals?.hp, weight: world?.vitals?.weight, map: world?.map, pos: world?.actor && [world.actor.x, world.actor.y], hold: st.hold, kills: st.kills, names: st.names, quest: st.questText, logs: logs.slice(0, 15) }),
  };
  paint(); log('已載入，按「開始」執行');
  timers.push(setInterval(() => { try { tick(); } catch (e) { console.warn('[亞丁小幫手]', e); } }, 300));
  timers.push(setInterval(() => { wbTick().catch(e => console.warn('[亞丁小幫手]', e)); }, 1000));
  timers.push(setInterval(() => { paintStatus(); if (tab === '地圖' && !$('#body').hidden) drawMap?.(); }, 1000));
  timers.push(setInterval(() => { if (mobsDirty) { mobsDirty = false; try { localStorage.setItem(LOG_KEY, JSON.stringify(mobs)); } catch {} } if (spotsDirty) { spotsDirty = false; try { localStorage.setItem(SPOT_KEY, JSON.stringify(spots)); area.walked = {}; for (const k in walked) area.walked[k] = [...walked[k]].join(' '); localStorage.setItem(AREA_KEY, JSON.stringify(area)); } catch {} } }, 10000));
})().catch(e => {
  console.error('[亞丁小幫手]', e);
  const d = document.createElement('div'); d.textContent = '亞丁小幫手載入失敗：' + e.message;
  d.style.cssText = 'position:fixed;top:10px;left:40%;z-index:2147483647;background:#802;color:#fff;padding:8px 14px';
  document.body.append(d); setTimeout(() => d.remove(), 8000);
});

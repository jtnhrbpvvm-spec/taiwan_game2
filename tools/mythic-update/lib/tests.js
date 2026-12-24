// 逝幻飄邈版存檔修改器的自動測試（遊戲本體 ↔ 修改器）
//  1. HP/MP 公式：隨機角色＋全部「套裝×職業」組合，修改器 hpmpEstimate 必須與遊戲 recomputeStats 完全相同
//  2. 存檔來回：遊戲建角→匯出 → 修改器讀入不改直接匯出（必須與原檔完全相同）
//     → 修改等級／金幣／強化／倉庫／寵物／頭盔（含遠古銘刻）／體質 → 匯出 → 遊戲匯入讀檔，數值必須正確
const EDITOR_PAGE = encodeURIComponent('存檔修改_逝幻飄邈版.html');

function parseSig1(text) {
  const t = String(text).trim();
  if (!t.startsWith('SIG1:')) return JSON.parse(t);
  return JSON.parse(t.slice(t.indexOf(':', 5) + 1));
}

function diff(a, b, p = '', acc = []) {
  if (acc.length > 20 || JSON.stringify(a) === JSON.stringify(b)) return acc;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => diff(a[k], b[k], p + '.' + k, acc));
  } else acc.push(p + ': ' + String(JSON.stringify(a)).slice(0, 60) + ' → ' + String(JSON.stringify(b)).slice(0, 60));
  return acc;
}

// 測試中由遊戲匯出的角色檔；--save-chars 會存到 fixtures/，之後每次測試都拿來確認「舊存檔仍可用」
const MADE = {};
const FIX_DIR = require('path').join(__dirname, '..', 'fixtures');

async function newGamePage(browser, gameUrl) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('dialog', d => d.accept().catch(() => {}));
  pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(gameUrl + 'index.html', { waitUntil: 'load' });
  await pg.waitForTimeout(2500);
  return { ctx, pg, errs };
}

async function newEditorPage(browser, editorUrl) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('dialog', d => d.accept().catch(() => {}));
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/goatcounter|gc\.zgo|ERR_TUNNEL|ERR_NAME|ERR_CONNECTION|ERR_INTERNET|net::/.test(m.text())) errs.push(m.text()); });
  await pg.goto(editorUrl + EDITOR_PAGE, { waitUntil: 'load' });
  await pg.waitForTimeout(800);
  return { ctx, pg, errs };
}

// 在遊戲裡建立一個角色並用遊戲的「匯出存檔」拿到檔案內容
async function makeCharExport(browser, gameUrl, cls, rawCls, opt = {}) {
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  await pg.evaluate(async ([cls, rawCls, opt]) => {
    currentSlot = 1; curCreate.cls = cls; curCreate.rawCls = rawCls;
    startGame();
    await new Promise(r => setTimeout(r, 2500));
    if (opt.rich) {
      player.gold = 123456;
      ['wpn_longsword', 'potion_heal', 'scroll_teleport'].forEach(id => { try { if (DB.items[id]) gainItem(id, 3, true); } catch (e) {} });
      Object.keys(DB.items).filter(k => DB.items[k].type === 'wpn').slice(0, 3).forEach(id => { try { gainItem(id, 1, true); } catch (e) {} });
      try { whDeposit(player.inv[player.inv.length - 1].uid, 1); } catch (e) {}
      try { const forms = Object.keys(PET_BOOK).slice(0, 2); forms.forEach(f => petStoreAdd(f, 'test')); } catch (e) {}
    }
    if (opt.over) { player.base.con = 130; player.base.wis = 125; }   // v4.59 體質/精神超過 100 的超越紅利
    if (opt.cards) { player.cardDex = player.cardDex || {}; Object.keys(CARD_MOB_INFO).forEach(n => player.cardDex[n] = 100); }
    calcStats(); saveGame();
    delete window.showSaveFilePicker;
  }, [cls, rawCls, opt]);
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => exportSave(1))]);
  const fs = require('fs');
  const text = fs.readFileSync(await dl.path(), 'utf8');
  await ctx.close();
  MADE[cls + '.json'] = text;
  return { text, errs };
}

// 把（舊版本的）存檔匯入目前遊戲、讀檔、存檔後再匯出，得到目前版本的存檔
async function gameUpgrade(browser, gameUrl, text) {
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.evaluate(() => importSave(1))]);
  await fc.setFiles({ name: 'fable5_save_1_test.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
  await pg.waitForTimeout(2000);
  const info = await pg.evaluate(async () => {
    currentSlot = 1; loadGame(); await new Promise(r => setTimeout(r, 2500));
    calcStats(); saveGame(); delete window.showSaveFilePicker;
    return { cls: player.cls, lv: player.lv };
  });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => exportSave(1))]);
  const out = require('fs').readFileSync(await dl.path(), 'utf8');
  await ctx.close();
  return { text: out, info, errs };
}
// 保存的測試角色：修改器讀原檔不改要能原樣匯出 → 目前遊戲能讀 → 再跑一次完整的修改來回
async function savedCharTest(browser, gameUrl, editorUrl, file, log) {
  const text = require('fs').readFileSync(require('path').join(FIX_DIR, file), 'utf8'), label = '保存的角色 ' + file, fail = [];
  const orig = parseSig1(text), E = await newEditorPage(browser, editorUrl);
  const un = await E.pg.evaluate(t => { loadSaveObject(parseSaveText(t).data, 'x.json'); return buildExportText(); }, text);
  await E.ctx.close();
  const d = diff(orig, parseSig1(un));
  if (d.length) fail.push(label + '：原檔不修改直接匯出不同：' + d.join('；'));
  const up = await gameUpgrade(browser, gameUrl, text);
  up.errs.forEach(e => fail.push(label + '：遊戲讀舊檔錯誤：' + e));
  if (up.info.cls !== orig.p.cls || up.info.lv !== orig.p.lv) fail.push(`${label}：遊戲讀出來不是同一個角色：${up.info.cls} Lv${up.info.lv}`);
  return [...fail, ...await roundTrip(browser, gameUrl, editorUrl, label, up.text, log)];
}

// 把檔案匯入遊戲存檔格 2、讀檔，回傳讀檔後的角色狀態
async function gameImport(browser, gameUrl, text) {
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.evaluate(() => importSave(2))]);
  await fc.setFiles({ name: 'fable5_save_2_test.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
  await pg.waitForTimeout(2000);
  const r = await pg.evaluate(async () => {
    currentSlot = 2; loadGame();
    await new Promise(r => setTimeout(r, 2500));
    let pets = null; try { pets = petRoster().map(p => p.form + ':' + p.lv); } catch (e) {}
    let wh = null; try { wh = JSON.parse(_saveUnwrap(_lzGet(whKey(player))).payload || 'null'); } catch (e) {}
    return { cls: player.cls, lv: player.lv, gold: player.gold, mhp: player.mhp, mmp: player.mmp, hp: player.hp,
      inv: player.inv.map(i => i.id + '+' + i.en), helm: player.eq.helm ? player.eq.helm.id : null, helmAnc: player.eq.helm ? player.eq.helm.anc : null,
      whItems: wh && wh.items ? wh.items.map(i => i.id + 'x' + i.cnt) : [], pets };
  });
  await ctx.close();
  return { r, errs };
}

async function roundTrip(browser, gameUrl, editorUrl, label, text, log) {
  const fail = [];
  const orig = parseSig1(text);
  const { ctx, pg, errs } = await newEditorPage(browser, editorUrl);
  const ed = await pg.evaluate(async (text) => {
    const res = {};
    const parsed = parseSaveText(text);
    res.sigIn = parsed.sigOk;
    loadSaveObject(parsed.data, 'fable5_save_1_test.json');
    res.unmod = buildExportText();
    for (const el of document.querySelectorAll('.nav-item')) { if (el.style.display === 'none') continue; el.click(); await new Promise(r => setTimeout(r, 40)); }
    document.querySelector('.nav-item').click();
    res.panels = buildExportText();
    // 修改：等級、金幣、背包強化、倉庫數量、寵物等級、頭盔、體質
    const nav = n => [...document.querySelectorAll('.nav-item')].find(e => (e.getAttribute('onclick') || '').includes("'" + n + "'")).click();
    const w = () => new Promise(r => setTimeout(r, 60));
    openLvExpModal(); document.getElementById('lvExpInput').value = '80'; applyLvExpChange('lv');
    document.getElementById('f_gold').value = '7654321';
    applyAll(true);
    if (G.p.inv[0]) G.p.inv[0].en = 7;
    if (G.wh.items[0]) G.wh.items[0].cnt = 2;
    if (G.pets[0]) G.pets[0].lv = 20;
    const helm = Object.keys(ITEM_DB).find(k => ITEM_DB[k].slot === 'helm' && ITEM_DB[k].mhp && ITEM_DB[k].con && !ITEM_DB[k].relic);
    nav('eq'); await w();
    const h = document.getElementById('eq_helm_id');
    if (h && helm) { h.value = helm; onEqFieldChange('helm'); }
    const ha = document.getElementById('eq_helm_anc');   // 遠古銘刻：防具遠古 HP+120
    if (ha && helm) { ha.value = 'true'; onEqFieldChange('helm'); }
    nav('stats'); await w();
    const c = document.getElementById('stat_alloc_con');
    if (c) { c.value = String((parseInt(c.value) || 0) + 5); c.dispatchEvent(new Event('change', { bubbles: true })); }
    nav('basic'); await w();
    const P = computeHpMpDetail(80).est.parts;
    res.expect = { helm, helmDropped: P.dropped.some(x => x.slot === 'helm'), mhp: parseFloat(document.getElementById('f_mhp').value), mmp: parseFloat(document.getElementById('f_mmp').value) };
    res.mod = buildExportText();
    return res;
  }, text);
  await ctx.close();
  errs.forEach(e => fail.push('修改器錯誤：' + e));
  const d1 = diff(orig, parseSig1(ed.unmod)), d2 = diff(orig, parseSig1(ed.panels));
  if (!ed.sigIn) fail.push('遊戲匯出檔的簽章修改器驗不過');
  if (d1.length) fail.push('不修改直接匯出與原檔不同：' + d1.join('；'));
  if (d2.length) fail.push('點過所有頁籤後匯出與原檔不同：' + d2.join('；'));
  const g = await gameImport(browser, gameUrl, ed.mod);
  g.errs.forEach(e => fail.push('遊戲錯誤：' + e));
  const r = g.r, ex = ed.expect;
  if (r.lv !== 80) fail.push(`等級 ${r.lv}≠80`);
  if (r.gold !== 7654321) fail.push(`金幣 ${r.gold}`);
  if (orig.p.inv[0] && !r.inv.includes(orig.p.inv[0].id + '+7')) fail.push('背包強化值沒有生效');
  if (orig.wh && orig.wh.items && orig.wh.items[0] && !r.whItems.includes(orig.wh.items[0].id + 'x2')) fail.push('倉庫數量沒有生效');
  if (orig.pets && orig.pets[0] && !(r.pets || []).includes(orig.pets[0].form + ':20')) fail.push('寵物等級沒有生效');
  if (ex.helm && (r.helm === ex.helm) === ex.helmDropped) fail.push(`頭盔裝備狀態與修改器預告不同（遊戲：${r.helm}，修改器預告卸下：${ex.helmDropped}）`);
  if (ex.helm && r.helm === ex.helm && r.helmAnc !== true && r.helmAnc !== 'ancient') fail.push(`頭盔遠古詞綴沒有生效（${r.helmAnc}）`);
  if (r.mhp !== ex.mhp || r.mmp !== ex.mmp) fail.push(`HP/MP 上限 遊戲 ${r.mhp}/${r.mmp}，修改器 ${ex.mhp}/${ex.mmp}`);
  log(`  ${fail.length ? '✗' : '✓'} ${label}：遊戲 Lv${r.lv} HP${r.mhp} MP${r.mmp}　修改器預估 HP${ex.mhp} MP${ex.mmp}` + (ex.helmDropped ? '（頭盔此職業不能裝，已預告卸下）' : ''));
  return fail.map(f => label + '：' + f);
}

// 遊戲 recomputeStats 與修改器 hpmpEstimate 比對
async function hpCompare(browser, gameUrl, editorUrl, N, mode) {
  const { ctx, pg } = await newGamePage(browser, gameUrl);
  const cases = await pg.evaluate(async ([N, mode]) => {
    currentSlot = 1; curCreate.cls = 'knight'; curCreate.rawCls = 'm_knight'; startGame();
    await new Promise(r => setTimeout(r, 2500));
    const R = a => a[Math.floor(Math.random() * a.length)];
    const ids = Object.keys(DB.items);
    const bySlot = {}; ids.forEach(k => { const d = DB.items[k]; const s = d.type === 'wpn' ? 'wpn' : ((d.type === 'arm' || d.type === 'acc') ? d.slot : null); if (s) (bySlot[s] = bySlot[s] || []).push(k); });
    const hpStones = RELIC_STONE_IDS.filter(id => { const m = RELIC_STONE_META[id], o = m.origProps || {}; return o.mhp || o.mmp || o.con || o.wis || (m.baseStatBonus && /con|wis/.test(m.baseStatBonus.key)); }).slice(0, 25);
    const setItems = ids.filter(k => DB.items[k].set);
    const clss = ['royal', 'knight', 'elf', 'mage', 'dark', 'dragon', 'warrior', 'illusion', 'fencer'];
    const avatars = ['男騎士', '女騎士', '王子', '公主', '女法師', '男劍士', '女劍士', '男幻術士', '女黑暗妖精'];
    const buffIds = Object.keys(DB.skills).filter(k => DB.skills[k].d && (DB.skills[k].d.con || DB.skills[k].d.wis)).concat(['sk_soul_up', 'sk_warrior_endurance', 'sk_fencer_survival', 'sk_dragon_awaken_antares']);
    const combos = []; [...new Set(setItems.map(k => DB.items[k].set))].forEach(s => clss.forEach(c => combos.push([s, c])));
    if (mode === 'sets') N = combos.length;
    const slots = [['wpn', 'wpn'], ['helm', 'helm'], ['armor', 'armor'], ['shield', 'shield'], ['cloak', 'cloak'], ['gloves', 'gloves'], ['boots', 'boots'], ['amulet', 'amulet'], ['ring1', 'ring'], ['ring2', 'ring'], ['ear1', 'ear'], ['ear2', 'ear'], ['belt', 'belt'], ['tshirt', 'tshirt'], ['shin', 'shin'], ['eye', 'eye'], ['totem', 'totem']];
    const LOAD_SLOTS = ['wpn', 'arrow', 'helm', 'armor', 'shin', 'shield', 'cloak', 'tshirt', 'gloves', 'boots', 'ring1', 'ring2', 'ring3', 'ring4', 'amulet', 'belt'];
    const snap = JSON.parse(JSON.stringify(player));
    const out = [];
    for (let i = 0; i < N; i++) {
      Object.assign(player, JSON.parse(JSON.stringify(snap)));
      player.cls = mode === 'sets' ? combos[i][1] : R(clss);
      player.avatar = R(avatars);
      player.lv = 1 + Math.floor(Math.random() * 100);
      ['base', 'alloc', 'panacea'].forEach(t => { player[t] = {}; ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(k => player[t][k] = t === 'base' ? 8 + Math.floor(Math.random() * 15) : Math.floor(Math.random() * 12)); });
      if (Math.random() < 0.35) ['con', 'wis'].forEach(k => { player.base[k] = 60 + Math.floor(Math.random() * 480); });   // v4.59 最終六維超過 100（含超過 500 封頂）
      const ANC = [false, false, true, 'ancient', 'eternal', 'immortal', 'primordial'];
      player.eq = {}; player.buffs = {}; player.skills = []; player.mastery = null;
      if (mode !== 'sets') slots.forEach(([k, s]) => { if (Math.random() < 0.7 && bySlot[s]) player.eq[k] = { id: R(bySlot[s]), uid: 'x' + i + k, cnt: 1, en: Math.floor(Math.random() * 12), bless: false, anc: R(ANC), attr: false, seteff: false, lock: false, junk: false, qualityTier: Math.random() < 0.3 ? Math.floor(Math.random() * 5) : 0 }; });
      if (mode === 'sets' || Math.random() < 0.5) {
        const s = mode === 'sets' ? combos[i][0] : DB.items[R(setItems)].set;
        setItems.filter(k => DB.items[k].set === s).forEach((id, j) => { const d = DB.items[id]; const sl = d.slot === 'ring' ? 'ring3' : d.slot === 'ear' ? 'ear2' : d.slot; if (d.type !== 'wpn' && sl) player.eq[sl] = { id, uid: 's' + j, cnt: 1, en: 0 }; });
      }
      // 重鑄詞綴（含舊版數值與品階共鳴）、遺物突破
      Object.values(player.eq).forEach(e => {
        const kind = e && getItemReforgeType(e); if (!kind) return;
        if (Math.random() < 0.6) {
          const pool = REFORGE_AFFIX_POOLS[kind].slice().sort(() => Math.random() - 0.5), hi = Math.random() < 0.5;
          e.reforgeAffixes = pool.slice(0, 1 + Math.floor(Math.random() * getReforgeMaxSlots(e))).map(d => _buildAffixObj(d, hi ? R(['mythic', 'genesis']) : R(REFORGE_TIER_ORDER)));
          if (Math.random() < 0.2) e.reforgeAffixes.forEach(x => { x.val = Math.floor(x.val * 0.37); });
        }
        const rt = getRelicPoolType(e);
        if (rt && Math.random() < 0.5) { e.relicStar = 1 + Math.floor(Math.random() * 3); if (rt !== 'weapon') e.relicAffixKey = R(RELIC_AFFIX_POOLS[rt]).key; }
      });
      // 遺物石（約一半優先放專屬石，讓「古物昇華」也測到；故意讓同種石頭重複出現）
      Object.values(player.eq).forEach(e => {
        const n = e ? rsGetMaxSockets(e) : 0; if (!n || Math.random() < 0.4) return;
        e.relicStones = Array.from({ length: 1 + Math.floor(Math.random() * n) }, (_, j) => {
          const ex = RELIC_STONE_IDS.filter(id => (RELIC_STONE_META[id].exclusiveTargets || []).includes(e.id));
          const id = ex.length && Math.random() < 0.6 ? R(ex) : R(Math.random() < 0.3 ? hpStones : RELIC_STONE_IDS), pw = 10 + Math.floor(Math.random() * 41);
          const st = { id, uid: 'rs' + i + j, relicPowerPct: Math.random() < 0.4 ? 50 : pw, relicStar: Math.floor(Math.random() * 4), relicRefines: 0, lock: false };
          if (rsIsT12SubEligible(st)) st.relicSubKey = Math.random() < 0.5 ? 'all_stats' : R(RELIC_T12_SUB_KEYS);
          return st;
        });
      });
      if (Math.random() < 0.2 && DB.items.relic_genie_wishes) player.eq.ring4 = { id: 'relic_genie_wishes', uid: 'gw', cnt: 1, en: 0, gw: ['hp60', 'con1', 'mp30'].slice(0, 1 + Math.floor(Math.random() * 3)) };
      buffIds.forEach(k => { if (Math.random() < 0.15) player.buffs[k] = 100; });
      if (Math.random() < 0.3) player.skills = ['sk_fencer_inf_blood'];
      if (Math.random() < 0.2) player.mastery = 'i_mana';
      const eq0 = JSON.parse(JSON.stringify(player.eq));
      let dropped = 0;   // 比照遊戲讀檔：先卸下目前職業不能裝備的欄位
      LOAD_SLOTS.forEach(sl => { const e = player.eq[sl]; if (!e) return; let ok = true; try { ok = checkCanEquip(e); } catch (er) { ok = true; } if (!ok) { player.eq[sl] = null; dropped++; } });
      let err = null; try { recomputeStats(); } catch (e) { err = e.message; }
      out.push({ dropped, err, mhp: player.mhp, mmp: player.mmp, p: { avatar: player.avatar, cls: player.cls, lv: player.lv, base: player.base, alloc: player.alloc, panacea: player.panacea, eq: eq0, buffs: player.buffs, skills: player.skills, mastery: player.mastery } });
    }
    return out;
  }, [N, mode]);
  await ctx.close();
  const E = await newEditorPage(browser, editorUrl);
  const res = await E.pg.evaluate(cases => cases.map(c => {
    const r = hpmpEstimate(c.p);
    return { ok: r.mhp === c.mhp && r.mmp === c.mmp && r.parts.dropped.length === c.dropped && !c.err, g: [c.mhp, c.mmp], e: [r.mhp, r.mmp], err: c.err, cls: c.p.cls, lv: c.p.lv, eq: Object.values(c.p.eq).filter(Boolean).map(x => x.id).join(',') };
  }), cases);
  await E.ctx.close();
  return { total: res.length, bad: res.filter(r => !r.ok) };
}

// 遺物石：遊戲裡鑲嵌後匯出 → 修改器改威力／星級／啟靈、加一孔、新增遺物石 → 遊戲匯入，用遊戲自己的規則檢查
async function relicRoundTrip(browser, gameUrl, editorUrl, log) {
  const fail = [], label = '遺物石';
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  const setup = await pg.evaluate(async () => {
    currentSlot = 1; curCreate.cls = 'knight'; curCreate.rawCls = 'm_knight'; startGame();
    await new Promise(r => setTimeout(r, 2500));
    // 找一把騎士能用、至少 2 孔的武器，與 3 顆能鑲在武器上的一般遺物石
    const wid = Object.keys(DB.items).find(k => DB.items[k].type === 'wpn' && rsGetMaxSockets({ id: k }) >= 2 && (() => { try { return checkCanEquip({ id: k }); } catch (e) { return false; } })());
    const sids = RELIC_STONE_IDS.filter(id => !RELIC_STONE_META[id].exclusiveTargets && RELIC_STONE_META[id].origSlot === 'wpn');
    const t12 = sids.find(id => RELIC_STONE_META[id].tier <= 2), t4 = sids.find(id => RELIC_STONE_META[id].tier === 4);
    const pick = [t12, t4, sids.find(id => id !== t12 && id !== t4)];
    player.eq.wpn = { id: wid, uid: uid(), cnt: 1, en: 0, bless: false, anc: false, attr: false, seteff: false, lock: false, junk: false };
    window._egStonePowerOverride = 30; pick.forEach(id => gainItem(id, 1, true)); window._egStonePowerOverride = 0;
    const st = player.inv.find(i => i.id === pick[0]);
    const r = rsSocketStone(player.eq.wpn.uid, st.uid);
    calcStats(); saveGame(); delete window.showSaveFilePicker;
    return { wid, pick, sock: r.ok };
  });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => exportSave(1))]);
  const text = require('fs').readFileSync(await dl.path(), 'utf8');
  await ctx.close();
  errs.forEach(e => fail.push('遊戲建角錯誤：' + e));
  MADE['knight-遺物石.json'] = text;
  if (!setup.wid || !setup.pick.every(Boolean) || !setup.sock) { fail.push('遊戲裡準備遺物石失敗：' + JSON.stringify(setup)); return fail.map(f => label + '：' + f); }
  const orig = parseSig1(text);
  const E = await newEditorPage(browser, editorUrl);
  const ed2 = await E.pg.evaluate(async ([text, pick]) => {
    const res = {};
    loadSaveObject(parseSaveText(text).data, 'fable5_save_1_test.json');
    res.unmod = buildExportText();
    const nav = n => [...document.querySelectorAll('.nav-item')].find(e => (e.getAttribute('onclick') || '').includes("'" + n + "'")).click();
    const w = () => new Promise(r => setTimeout(r, 60));
    nav('eq'); await w();
    res.eqSummary = (document.querySelector('#eq_wpn_rs .rs-sum') || {}).textContent || '';
    rsOpenEqSocketModal('wpn');
    rsDraftSet(0, 'relicPowerPct', '45');
    rsDraftSet(0, 'relicSubKey', 'gold');
    rsDraftAdd();
    const last = _rsCtx.draft.length - 1;
    rsDraftSet(last, 'id', pick[1]); rsDraftSet(last, 'relicPowerPct', '50'); rsDraftSet(last, 'relicStar', '3');
    rsDraftSet(last, 'relicPowerPct', '20');   // T4 保底 35%，且低於 50% 星級要歸零
    res.clamped = { pct: _rsCtx.draft[last].relicPowerPct, star: _rsCtx.draft[last].relicStar };
    rsDraftSet(last, 'relicPowerPct', '50'); rsDraftSet(last, 'relicStar', '2');
    rsApplySocketModal();
    nav('inv'); await w();
    const si = G.p.inv.findIndex(i => i.id === pick[2]);
    rsListSet('inv', si, 'relicPowerPct', '50'); rsListSet('inv', si, 'relicStar', '1');
    document.getElementById('invSelId').value = pick[0]; document.getElementById('invCnt').value = '2'; addItem('inv');
    res.mod = buildExportText();
    return res;
  }, [text, setup.pick]);
  await E.ctx.close();
  E.errs.forEach(e => fail.push('修改器錯誤：' + e));
  const d1 = diff(orig, parseSig1(ed2.unmod));
  if (d1.length) fail.push('不修改直接匯出與原檔不同：' + d1.join('；'));
  if (!/💎 1\/\d/.test(ed2.eqSummary)) fail.push('裝備頁沒有顯示鑲嵌：' + ed2.eqSummary);
  if (ed2.clamped.pct !== 35 || ed2.clamped.star !== 0) fail.push('T4 威力保底／星級歸零沒有生效：' + JSON.stringify(ed2.clamped));
  // 匯入遊戲，用遊戲自己的規則檢查
  const G2 = await newGamePage(browser, gameUrl);
  const [fc] = await Promise.all([G2.pg.waitForEvent('filechooser'), G2.pg.evaluate(() => importSave(2))]);
  await fc.setFiles({ name: 'fable5_save_2_test.json', mimeType: 'application/json', buffer: Buffer.from(ed2.mod, 'utf8') });
  await G2.pg.waitForTimeout(2000);
  const g = await G2.pg.evaluate(async (pick) => {
    const scan = scanAndRepairLegacySave(2, true);
    currentSlot = 2; loadGame();
    await new Promise(r => setTimeout(r, 2500));
    const w = player.eq.wpn, socks = (w && w.relicStones) || [];
    const okAll = socks.map((s, i) => rsCanSocketStone(w, s, i));
    const inv2 = player.inv.find(i => i.id === pick[2]);
    const added = player.inv.filter(i => i.id === pick[0]);
    let sub = null; try { sub = rsComputeSubAffixBonus(socks[0]); } catch (e) {}
    // 遊戲自己撿到同種遺物石也會疊成一疊（rsPushOrStackStone），但「修復舊存檔」會把數量>1 的遺物石算成舊版堆疊，這部分不算錯
    const stacked = player.inv.filter(i => isRelicStoneItem(i) && i.relicPowerPct != null && (i.cnt || 1) > 1).reduce((a, i) => a + i.cnt, 0);
    const st = scan.stats || {};
    return { scanBad: scan.ok ? (st.uidFixed + st.ghostSlots + st.badSockets) + '/' + (st.legacyRelics - stacked) : scan.error, wpn: w && w.id, socks: socks.map(s => [s.id, s.relicPowerPct, s.relicStar, rsEffectivePowerPct(s), s.relicSubKey || null]),
      okAll: okAll.map(r => r.ok ? 'ok' : r.reason), inv2: inv2 && [inv2.relicPowerPct, inv2.relicStar, rsEffectivePowerPct(inv2)],
      added: added.map(i => [i.cnt, i.relicPowerPct, i.relicStar]), sub: sub && sub.text, dexBest: player.relicDexBest && player.relicDexBest[pick[1]] };
  }, setup.pick);
  await G2.ctx.close();
  G2.errs.forEach(e => fail.push('遊戲錯誤：' + e));
  if (g.scanBad !== '0/0') fail.push('遊戲的「修復舊存檔」檢查到問題（UID＋幽靈槽＋鑲嵌孔／舊版遺物）：' + g.scanBad);
  if (g.wpn !== setup.wid) fail.push('武器被卸下：' + g.wpn);
  const s = g.socks;
  if (s.length !== 2 || s[0][0] !== setup.pick[0] || s[0][1] !== 45 || s[0][4] !== 'gold' || s[1][0] !== setup.pick[1] || s[1][1] !== 50 || s[1][2] !== 2 || s[1][3] !== 62) fail.push('武器鑲嵌與修改器不同：' + JSON.stringify(s));
  if (g.okAll.some(x => x !== 'ok')) fail.push('遊戲判定鑲嵌不合法：' + g.okAll.join('；'));
  if (!g.sub) fail.push('遊戲沒有算出啟靈詞綴');
  if (!g.inv2 || g.inv2[0] !== 50 || g.inv2[1] !== 1 || g.inv2[2] !== 55) fail.push('背包遺物石威力／星級沒有生效：' + JSON.stringify(g.inv2));
  if (!g.added.some(a => a[0] === 2 && a[1] === 50)) fail.push('修改器新增的遺物石在遊戲裡不對：' + JSON.stringify(g.added));
  if (g.dexBest !== 50) fail.push('遺物圖鑑最佳效能沒有更新：' + g.dexBest);
  log(`  ${fail.length ? '✗' : '✓'} 遺物石：武器 ${s.map(x => x[3] + '%' + (x[2] ? '★' + x[2] : '')).join('＋')}${g.sub ? '（' + g.sub + '）' : ''}，背包石 ${g.inv2 ? g.inv2[2] + '%' : '?'}`);
  return fail.map(f => label + '：' + f);
}

// 全帳號完整備份：遊戲建兩個角色（第 1 格帶傭兵＝第 2 格）→ 全帳號備份 → 修改器改第 1 格（金幣、倉庫、寵物、龍之鑽石）
// 與第 2 格（金幣）→ 寫回備份 → 新瀏覽器用遊戲「還原全帳號備份」讀回檢查
async function fullBackupRoundTrip(browser, gameUrl, editorUrl, log) {
  const fail = [], label = '全帳號備份';
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  const setup = await pg.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    currentSlot = 2; curCreate.cls = 'mage'; curCreate.rawCls = 'f_mage'; startGame(); await wait(2500);
    player.gold = 222; calcStats(); saveGame();
    currentSlot = 1; curCreate.cls = 'knight'; curCreate.rawCls = 'm_knight'; startGame(); await wait(2500);
    player.gold = 111;
    ['potion_heal', 'scroll_teleport'].forEach(id => { try { if (DB.items[id]) gainItem(id, 3, true); } catch (e) {} });
    try { whDeposit(player.inv[player.inv.length - 1].uid, 1); } catch (e) {}
    try { Object.keys(PET_BOOK).slice(0, 2).forEach(f => petStoreAdd(f, 'test')); } catch (e) {}
    let ally = false; try { const a = buildAlly('2'); if (a) { player.allies.push(a); ally = true; } } catch (e) {}
    calcStats(); saveGame();
    let diamonds = 0; try { diamonds = window.pandoraGetSharedDiamonds(); } catch (e) {}
    return { backup: JSON.stringify(window.FullBackup.collectFullBackupObject()), ally, diamonds };
  });
  await ctx.close();
  errs.forEach(e => fail.push('遊戲建角錯誤：' + e));
  MADE['全帳號備份-騎士帶法師傭兵.json'] = setup.backup;
  const E = await newEditorPage(browser, editorUrl);
  const ed = await E.pg.evaluate(async (text) => {
    const res = {}, w = () => new Promise(r => setTimeout(r, 60));
    const bk = JSON.parse(text);
    fbOpenBackup(bk, 'backup.json');
    res.modal = document.getElementById('fbSlotModal').classList.contains('show');
    fbPickSlot(1); await w();
    res.name1 = G.p.cls; res.allies = (G.p.allies || []).length;
    res.whN = G.wh.items.length; res.petN = G.pets.length;
    const r0 = fbBuildBackupText();
    res.unchanged = r0.changed.length === 0 && r0.text === JSON.stringify(bk);
    for (const el of document.querySelectorAll('.nav-item')) { if (el.style.display === 'none') continue; el.click(); await new Promise(r => setTimeout(r, 40)); }
    document.querySelector('.nav-item').click();
    res.unchangedPanels = fbBuildBackupText().changed;
    // 改第 1 格
    document.getElementById('f_gold').value = '1234567';
    document.getElementById('f_diamonds').value = '777';
    applyAll(true);
    if (G.wh.items[0]) G.wh.items[0].cnt = 9;
    if (G.pets[0]) G.pets[0].lv = 30;
    res.single = buildExportText().slice(0, 5);
    fbExportBackup();
    // 切到第 2 格
    fbOpenBackup(_fullBackup.backup, 'backup.json'); fbPickSlot(2); await w();
    res.name2 = G.p.cls;
    document.getElementById('f_gold').value = '7654321'; applyAll(true);
    const r2 = fbBuildBackupText();
    res.step2 = r2.changed; res.text = r2.text;
    res.changed = Object.keys(r2.out.entries).filter(k => r2.out.entries[k] !== bk.entries[k]);   // 與最原始備份相比
    res.wh0 = G.wh.items[0] ? G.wh.items[0].id : null;
    return res;
  }, setup.backup);
  await E.ctx.close();
  E.errs.forEach(e => fail.push('修改器錯誤：' + e));
  if (!ed.modal) fail.push('沒有跳出選角色視窗');
  if (ed.name1 !== 'knight' || ed.name2 !== 'mage') fail.push(`讀到的角色不對：${ed.name1}／${ed.name2}`);
  if (setup.ally && ed.allies !== 1) fail.push('傭兵沒有保留：' + ed.allies);
  if (!ed.unchanged) fail.push('不修改直接寫回，備份與原檔不同');
  if (ed.unchangedPanels.length) fail.push('點過所有頁籤後寫回，有條目被改：' + ed.unchangedPanels.join('、'));
  if (!ed.whN || !ed.petN) fail.push(`倉庫／寵物沒有讀到：${ed.whN}／${ed.petN}`);
  const expect = ['lineage_idle_save_1', 'lineage_idle_save_2', 'lineage_idle_warehouse', 'lineage_idle_warehouse_rm', 'fb5_pet_roster', 'fb5_pandora_relic_market_v1'];
  if (ed.changed.slice().sort().join() !== expect.slice().sort().join()) fail.push('寫回的條目不對：' + ed.changed.join('、'));
  if (ed.step2.join() !== 'lineage_idle_save_2') fail.push('切換角色後第二次寫回的條目不對：' + ed.step2.join('、'));
  // 遊戲還原
  const G2 = await newGamePage(browser, gameUrl);
  const ok = await G2.pg.evaluate(t => window.FullBackup.restoreFullBackupFromJson(t), ed.text);
  if (!ok || !ok.ok) fail.push('遊戲還原失敗：' + JSON.stringify(ok));
  await G2.pg.reload({ waitUntil: 'load' }); await G2.pg.waitForTimeout(2500);
  const g = await G2.pg.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const out = {};
    for (const n of [2, 1]) {
      currentSlot = n; loadGame(); await wait(2500);
      out['s' + n] = { cls: player.cls, gold: player.gold, allies: (player.allies || []).length };
    }
    let wh = null; try { wh = JSON.parse(_saveUnwrap(_lzGet(whKey(player))).payload || 'null'); } catch (e) {}
    out.wh = wh && wh.items ? wh.items.map(i => i.id + 'x' + i.cnt) : [];
    try { out.pets = petRoster().map(p => p.lv); } catch (e) {}
    try { out.diamonds = window.pandoraGetSharedDiamonds(); } catch (e) {}
    return out;
  });
  await G2.ctx.close();
  G2.errs.forEach(e => fail.push('遊戲錯誤：' + e));
  if (g.s1.cls !== 'knight' || g.s1.gold !== 1234567) fail.push('第 1 格金幣：' + JSON.stringify(g.s1));
  if (g.s2.cls !== 'mage' || g.s2.gold !== 7654321) fail.push('第 2 格金幣：' + JSON.stringify(g.s2));
  if (setup.ally && g.s1.allies !== 1) fail.push('傭兵不見了：' + g.s1.allies);
  if (ed.wh0 && !g.wh.includes(ed.wh0 + 'x9')) fail.push('倉庫數量沒有生效：' + g.wh.join(','));
  if (!(g.pets || []).includes(30)) fail.push('寵物等級沒有生效：' + JSON.stringify(g.pets));
  if (g.diamonds !== 777) fail.push('龍之鑽石沒有生效：' + g.diamonds);
  log(`  ${fail.length ? '✗' : '✓'} 全帳號備份：第1格金幣 ${g.s1.gold}、第2格金幣 ${g.s2.gold}、倉庫 ${g.wh.join(',')}、寵物等級 ${(g.pets || []).join(',')}、龍之鑽石 ${g.diamonds}${setup.ally ? '、傭兵保留' : ''}`);
  return fail.map(f => label + '：' + f);
}

// 鍛造：遊戲裡先有品質＋重鑄的裝備匯出 → 修改器用視窗改 → 遊戲匯入，用遊戲自己的上限／詞綴表檢查
async function forgeRoundTrip(browser, gameUrl, editorUrl, log) {
  const fail = [], label = '鍛造';
  const { ctx, pg, errs } = await newGamePage(browser, gameUrl);
  const setup = await pg.evaluate(async () => {
    currentSlot = 1; curCreate.cls = 'knight'; curCreate.rawCls = 'm_knight'; startGame();
    await new Promise(r => setTimeout(r, 2500));
    player.lv = 80;
    const ok = k => { try { return checkCanEquip({ id: k }); } catch (e) { return false; } };
    const find = f => Object.keys(DB.items).find(k => f(DB.items[k], k) && ok(k));
    const ids = {
      wpn: find((d, k) => d.type === 'wpn' && !d.isArrow && getQualityMaxTier({ id: k }) === 4 && getReforgeMaxSlots({ id: k }) === 3 && !d.relic),
      low: find((d, k) => d.type === 'wpn' && !d.isArrow && getQualityMaxTier({ id: k }) === 1),
      helm: find((d, k) => d.type === 'arm' && d.slot === 'helm' && d.mhp && !d.relic),
      amulet: find((d, k) => d.type === 'acc' && d.slot === 'amulet' && !d.relic),
      arrow: find(d => d.isArrow && !d.relic),   // 不能鍛造
      quiver: find((d, k) => getRelicPoolType({ id: k }) === 'weapon'),   // 只能遺物突破
    };
    Object.keys(ids).forEach(k => { if (!ids[k]) ids[k] = null; });
    if (Object.values(ids).some(v => !v)) { saveGame(); delete window.showSaveFilePicker; return ids; }
    const mk = id => ({ id, uid: uid(), cnt: 1, en: 0, bless: false, anc: false, attr: false, seteff: false, lock: false, junk: false });
    ['wpn', 'helm', 'amulet'].forEach(k => { player.eq[k] = mk(ids[k]); });
    const P = REFORGE_AFFIX_POOLS, B = (c, k, t) => _buildAffixObj(P[c].find(a => a.key === k), t);
    player.eq.wpn.qualityTier = 2; player.eq.wpn.reforgeAffixes = [B('weapon', 'vampPct', 'blue'), B('weapon', 'physDmgPct', 'gold')];
    const ar = mk(ids.arrow); ar.relicStar = 1; player.inv.push(ar);   // 既有的突破欄位要原樣保留
    player.inv.push(mk(ids.low), mk(ids.quiver));
    calcStats(); saveGame(); delete window.showSaveFilePicker;
    return ids;
  });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => exportSave(1))]);
  const text = require('fs').readFileSync(await dl.path(), 'utf8');
  await ctx.close();
  errs.forEach(e => fail.push('遊戲建角錯誤：' + e));
  MADE['knight-鍛造.json'] = text;
  const miss = Object.keys(setup).filter(k => !setup[k]);
  if (miss.length) { fail.push('遊戲裡找不到測試用裝備：' + miss.join('、')); return fail.map(f => label + '：' + f); }
  const E = await newEditorPage(browser, editorUrl);
  const ed = await E.pg.evaluate(async ([text, ids]) => {
    const res = {}, w = () => new Promise(r => setTimeout(r, 60));
    const nav = n => [...document.querySelectorAll('.nav-item')].find(e => (e.getAttribute('onclick') || '').includes("'" + n + "'")).click();
    loadSaveObject(parseSaveText(text).data, 'fable5_save_1_test.json');
    nav('eq'); await w(); nav('inv'); await w(); nav('eq'); await w();
    res.summary = document.querySelector('#eq_wpn_fg .fg-sum').textContent;
    // 開視窗直接按確定：不能改到存檔
    ['wpn', 'helm', 'amulet'].forEach(k => { fgOpenEqModal(k); fgApply(); });
    res.unmod = buildExportText();
    // 武器：品質大師、第 2 條改創世、第 3 條加弒神威壓
    fgOpenEqModal('wpn'); fgDraftQuality('4'); fgDraftAffix(1, 'tier', 'genesis'); fgDraftAffix(2, 'key', 'bossSlayer'); fgApply();
    fgOpenEqModal('helm'); fgDraftQuality('3'); fgDraftAffix(0, 'key', 'mhp'); fgDraftAffix(1, 'key', 'dr'); fgDraftAffix(2, 'key', 'ac'); fgApply();
    fgOpenEqModal('amulet'); fgDraftMax(); fgDraftAffix(0, 'key', 'mpFlow'); fgApply();
    // 重複的詞綴必須被擋下
    fgOpenEqModal('wpn'); _fgCtx.draft.affixes[0] = _deepClone(_fgCtx.draft.affixes[1]); fgApply(); res.dupBlocked = !!_fgCtx; fgClose();
    nav('inv'); await w();
    const at = id => G.p.inv.findIndex(i => i.id === id);
    fgOpenListModal('inv', at(ids.quiver)); fgDraftMax(); fgApply();
    res.arrowBlocked = !fgEditable(G.p.inv[at(ids.arrow)]);
    fgOpenListModal('inv', at(ids.low)); fgDraftMax(); fgApply();
    const d = computeHpMpDetail(G.p.lv); res.mhp = d.mhp; res.mmp = d.mmp;
    res.mod = buildExportText();
    // 換成低階武器：品質與詞綴數要自動降到上限（只檢查，不匯出）
    nav('eq'); await w();
    document.getElementById('eq_wpn_id').value = ids.low; onEqFieldChange('wpn');
    res.swap = [G.p.eq.wpn.qualityTier, G.p.eq.wpn.reforgeAffixes.length];
    // 全部清除
    fgOpenEqModal('helm'); fgDraftClear(); fgApply();
    res.clear = [G.p.eq.helm.qualityTier, G.p.eq.helm.reforgeAffixes.length];
    return res;
  }, [text, setup]);
  await E.ctx.close();
  E.errs.forEach(e => fail.push('修改器錯誤：' + e));
  const d1 = diff(parseSig1(text), parseSig1(ed.unmod));
  if (d1.length) fail.push('開視窗不改直接確定，匯出與原檔不同：' + d1.join('；'));
  if (!/精良/.test(ed.summary) || !/重鑄 2\/3/.test(ed.summary)) fail.push('裝備頁摘要不對：' + ed.summary);
  if (!ed.dupBlocked) fail.push('重複詞綴沒有擋下');
  if (ed.swap.join() !== '1,1') fail.push('換成低階武器後品質／詞綴數沒有降到上限：' + ed.swap);
  if (!ed.arrowBlocked) fail.push('箭矢不該能鍛造');
  if (ed.clear.join() !== '0,0') fail.push('全部清除沒有生效：' + ed.clear);
  const G2 = await newGamePage(browser, gameUrl);
  const [fc] = await Promise.all([G2.pg.waitForEvent('filechooser'), G2.pg.evaluate(() => importSave(2))]);
  await fc.setFiles({ name: 'fable5_save_2_test.json', mimeType: 'application/json', buffer: Buffer.from(ed.mod, 'utf8') });
  await G2.pg.waitForTimeout(2000);
  const g = await G2.pg.evaluate(async (ids) => {
    currentSlot = 2; loadGame();
    await new Promise(r => setTimeout(r, 2500));
    const chk = it => {
      if (!it) return { bad: ['裝備不見了'] };
      const bad = [], kind = getItemReforgeType(it), af = it.reforgeAffixes || [];
      if ((it.qualityTier || 0) > getQualityMaxTier(it)) bad.push('品質超過上限');
      if (af.length > getReforgeMaxSlots(it)) bad.push('詞綴超過槽數');
      af.forEach(a => {
        const def = REFORGE_AFFIX_POOLS[kind].find(d => d.key === a.key);
        if (!def || JSON.stringify(_buildAffixObj(def, a.tier)) !== JSON.stringify(a)) bad.push('詞綴內容與遊戲不同 ' + a.key);
      });
      return { bad, v: [it.qualityTier || 0, af.map(a => a.key + ':' + a.tier).join('+')].join('|') };
    };
    const inv = id => player.inv.find(i => i.id === id);
    return { mhp: player.mhp, mmp: player.mmp, r: { wpn: chk(player.eq.wpn), helm: chk(player.eq.helm), amulet: chk(player.eq.amulet), low: chk(inv(ids.low)) }, quiver: (inv(ids.quiver) || {}).relicStar };
  }, setup);
  await G2.ctx.close();
  G2.errs.forEach(e => fail.push('遊戲錯誤：' + e));
  if (g.quiver !== 3) fail.push('箭筒的突破星級沒有生效：' + g.quiver);
  Object.entries(g.r).forEach(([k, v]) => v.bad.forEach(b => fail.push(`${k}：${b}`)));
  const want = { wpn: /^4\|vampPct:blue\+physDmgPct:genesis\+bossSlayer:genesis$/, helm: /^3\|mhp:genesis\+dr:genesis\+ac:genesis$/, amulet: /^4\|mpFlow:genesis\+.+\+.+$/, low: /^1\|[^+]+$/ };
  Object.entries(want).forEach(([k, re]) => { if (g.r[k].v && !re.test(g.r[k].v)) fail.push(`${k} 沒有照修改器設定：${g.r[k].v}`); });
  if (g.mhp !== ed.mhp || g.mmp !== ed.mmp) fail.push(`HP/MP 上限 遊戲 ${g.mhp}/${g.mmp}，修改器 ${ed.mhp}/${ed.mmp}`);
  log(`  ${fail.length ? '✗' : '✓'} 鍛造：武器 ${g.r.wpn.v}；頭盔 ${g.r.helm.v}；HP ${g.mhp} MP ${g.mmp}`);
  return fail.map(f => label + '：' + f);
}

// 傭兵裝備、寵物裝備、進度與偏好：讀保存的全帳號備份 → 隊長改偏好與寵物裝備 → 跳到傭兵來源角色換頭盔 → 返回隊長 → 遊戲還原後檢查
async function partyRoundTrip(browser, gameUrl, editorUrl, log) {
  const fail = [], label = '傭兵／寵物裝備／偏好', file = '全帳號備份-騎士帶法師傭兵.json';
  const text = require('fs').readFileSync(require('path').join(FIX_DIR, file), 'utf8');
  const E = await newEditorPage(browser, editorUrl);
  const ed = await E.pg.evaluate(async text => {
    const res = {}, w = () => new Promise(r => setTimeout(r, 60));
    const nav = n => [...document.querySelectorAll('.nav-item')].find(e => (e.getAttribute('onclick') || '').includes("'" + n + "'")).click();
    fbOpenBackup(JSON.parse(text), 'b.json'); fbPickSlot(1); await w();
    res.pristine = fbBuildBackupText().changed;
    nav('advanced'); await w();
    const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    const box = () => document.getElementById('progressPrefs'), nums = () => [...box().querySelectorAll('input[type=number]')];
    set(nums()[0], '8'); set(nums()[1], '99'); set(nums()[2], '9'); set(nums()[3], '4'); set(nums()[4], '2');
    res.poly = GAME_MISC.poly[3]; set(document.getElementById('pp_poly'), res.poly);
    set(document.getElementById('pp_dis'), '30'); set(document.getElementById('pp_keep'), '2'); document.getElementById('pp_first').click();
    const fb = GAME_MISC.fixedBoss; G.p.bossRespawnAt = { [fb[0].v]: Date.now() + 9e5, [fb[1].v]: Date.now() + 9e5 }; renderProgressPrefs(); ppClearBoss(fb[0].v);
    res.boss = [fb[0].v, fb[1].v];
    const bm = GAME_MISC.bossMaps.find(m => m.b.length > 1); set(document.getElementById('pp_bossMap'), bm.v);
    [...box().querySelectorAll('input[type=checkbox]')].find(c => (c.getAttribute('onchange') || '').includes(bm.b[0][0])).click();
    res.avoid = [bm.v, bm.b[0][0], bm.b[1][0]];
    nav('pets'); await w();
    const opt = k => [...document.getElementById('pt_0_eq_' + k).options].map(o => o.value).filter(Boolean)[0];
    res.gear = [opt('wpn'), opt('arm')]; res.petUid = G.pets[0].uid;
    set(document.getElementById('pt_0_eq_wpn'), res.gear[0]); set(document.getElementById('pt_0_eq_wpn_en'), '5'); set(document.getElementById('pt_0_eq_arm'), res.gear[1]);
    document.getElementById('f_gold').value = '24680';
    nav('eq'); await w();
    res.allyBtns = document.querySelectorAll('#allyBar button').length;
    document.querySelector('#allyBar button').click(); await w();
    res.at = [_fullBackup.slot, G.p.cls];
    res.helm = Object.keys(ITEM_DB).find(k => ITEM_DB[k].slot === 'helm' && ITEM_DB[k].mmp && !ITEM_DB[k].relic && gameCanEquip(G.p, { id: k })) || Object.keys(ITEM_DB).find(k => ITEM_DB[k].slot === 'helm' && gameCanEquip(G.p, { id: k }));
    nav('eq'); await w();
    document.getElementById('eq_helm_id').value = res.helm; onEqFieldChange('helm');
    fgOpenEqModal('helm'); fgDraftMax(); fgApply();
    document.querySelector('#allyBar button').click(); await w();
    res.back = [_fullBackup.slot, G.p.cls, G.p.gold];
    const r = fbBuildBackupText(); res.text = r.text; res.dirty = [..._fullBackup.dirty].sort();
    return res;
  }, text);
  await E.ctx.close();
  E.errs.forEach(e => fail.push('修改器錯誤：' + e));
  if (ed.pristine.length) fail.push('不修改就有條目被改：' + ed.pristine);
  if (ed.allyBtns !== 1) fail.push('裝備頁沒有列出傭兵');
  if (ed.at.join() !== '2,mage') fail.push('沒有切到傭兵來源角色：' + ed.at);
  if (ed.back.join() !== '1,knight,24680') fail.push('返回隊長後修改沒有保留：' + ed.back);
  if (ed.dirty.join() !== 'fb5_pet_roster,lineage_idle_save_1,lineage_idle_save_2') fail.push('改到的條目不對：' + ed.dirty);
  const G2 = await newGamePage(browser, gameUrl);
  const ok = await G2.pg.evaluate(t => window.FullBackup.restoreFullBackupFromJson(t), ed.text);
  if (!ok || !ok.ok) fail.push('遊戲還原失敗：' + JSON.stringify(ok));
  await G2.pg.reload({ waitUntil: 'load' }); await G2.pg.waitForTimeout(2500);
  const g = await G2.pg.evaluate(async ({ avoid, petUid }) => {
    currentSlot = 1; loadGame(); await new Promise(r => setTimeout(r, 2500));
    const h = ((player.allies || [])[0] || { eq: {} }).eq.helm || {}, pet = petRoster().find(p => p.uid === petUid) || { eq: {} };
    return { quality: player.qualityPityCounter, relic: player.relicPityCounter, rf: [_getReforgePity('tier3'), _getReforgePity('tier4')], gift: _wcGetDailyReturnGiftState().cnt,
      poly: player.lastPolyChoice, polyOk: !!findPolyForm(player.lastPolyChoice), dis: player.rsAutoDismantleBelow, keep: rsGetAutoKeepTier(), first: rsGetAutoKeepFirst(),
      boss: Object.keys(player.bossRespawnAt || {}), avoid: [shouldAutoAvoidBoss(avoid[0], { id: avoid[1], boss: true }), shouldAutoAvoidBoss(avoid[0], { id: avoid[2], boss: true })],
      helm: [h.id, h.qualityTier, (h.reforgeAffixes || []).length], pet: [(pet.eq.wpn || {}).id, (pet.eq.wpn || {}).en, (pet.eq.arm || {}).id] };
  }, ed);
  await G2.ctx.close();
  G2.errs.forEach(e => fail.push('遊戲錯誤：' + e));
  const eq = (n, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail.push(`${n}：遊戲 ${JSON.stringify(a)}，應為 ${JSON.stringify(b)}`); };
  eq('品質保底', g.quality, 8); eq('突破保底', g.relic, 10); eq('重鑄保底', g.rf, [9, 4]); eq('每日回禮', g.gift, 2);
  eq('自動變身', [g.poly, g.polyOk], [ed.poly, true]); eq('自動分解', [g.dis, g.keep, g.first], [30, 2, false]);
  eq('首領冷卻', g.boss, [ed.boss[1]]); eq('首領迴避', g.avoid, [false, true]);
  eq('傭兵頭盔', [g.helm[0], g.helm[1] > 0, g.helm[2] > 0], [ed.helm, true, true]); eq('寵物裝備', g.pet, [ed.gear[0], 5, ed.gear[1]]);
  log(`  ${fail.length ? '✗' : '✓'} ${label}：傭兵頭盔 ${g.helm.join('/')}、寵物 ${g.pet.join('/')}、變身 ${g.poly}`);
  return fail.map(f => label + '：' + f);
}

// 每項測試各用自己的瀏覽器環境，互不影響，所以同時跑（數量依 CPU，避免過載使固定等待時間不夠）；結果仍照順序印出
async function runAll(browser, gameUrl, editorUrl, log, opt = {}) {
  const hp = async (mode, title, L) => {
    const h = await hpCompare(browser, gameUrl, editorUrl, mode === 'sets' ? 0 : (opt.hpCases || 400), mode);
    L(`  ${h.bad.length ? '✗' : '✓'} ${title}：${h.total} 組，不一致 ${h.bad.length} 組`);
    return h.bad.slice(0, 5).map(b => `${title} 不一致：${b.cls} Lv${b.lv} 遊戲 ${b.g} 修改器 ${b.e} ${b.err || ''} 裝備 ${b.eq}`);
  };
  const chars = [['knight', 'm_knight', { rich: true }, '騎士（背包／倉庫／寵物）'], ['fencer', 'f_fencer', { rich: true }, '劍士（背包／倉庫／寵物）'],
                 ['illusion', 'm_illusionist', {}, '幻術士'], ['dark', 'f_dark', { cards: true }, '黑暗妖精（全卡片加成）'],
                 ['mage', 'f_mage', { cards: true, over: true }, '法師（體質/精神超過100＋全卡片）']];
  const all = [
    ['HP/MP 隨機', L => hp('random', 'HP/MP 公式（隨機角色）', L)],
    ['HP/MP 套裝', L => hp('sets', 'HP/MP 公式（每種套裝×每個職業）', L)],
    ...chars.map(([cls, raw, o, label]) => ['存檔來回 ' + label, async L => {
      const ex = await makeCharExport(browser, gameUrl, cls, raw, o);
      return [...ex.errs.map(e => label + '：遊戲建角錯誤：' + e), ...await roundTrip(browser, gameUrl, editorUrl, label, ex.text, L)];
    }]),
    ['遺物石', L => relicRoundTrip(browser, gameUrl, editorUrl, L)],
    ['鍛造', L => forgeRoundTrip(browser, gameUrl, editorUrl, L)],
    ['全帳號備份', L => fullBackupRoundTrip(browser, gameUrl, editorUrl, L)],
  ];
  const fs = require('fs'), saved = fs.existsSync(FIX_DIR) ? fs.readdirSync(FIX_DIR).filter(f => f.endsWith('.json')).sort() : [];
  saved.filter(f => !f.startsWith('全帳號備份')).forEach(f => all.push(['保存的角色 ' + f, L => savedCharTest(browser, gameUrl, editorUrl, f, L)]));
  if (saved.some(f => f.startsWith('全帳號備份'))) all.push(['傭兵', L => partyRoundTrip(browser, gameUrl, editorUrl, L)]);
  const jobs = opt.only ? all.filter(([n]) => n.includes(opt.only)) : all;
  if (!jobs.length) return ['--only 沒有符合的測試：' + opt.only];
  const par = Math.max(1, Math.min(3, require('os').cpus().length - 1));
  log(`▶ 自動測試 ${jobs.length} 項（同時 ${par} 項）`);
  const out = jobs.map(() => ({ lines: [], fails: [], done: false }));
  let next = 0, shown = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      try { out[i].fails = await jobs[i][1](s => out[i].lines.push(s)); } catch (e) { out[i].fails = [`${jobs[i][0]}：測試中斷：${e.message}`]; }
      out[i].done = true;
      while (shown < jobs.length && out[shown].done) out[shown++].lines.forEach(log);
    }
  };
  await Promise.all(Array.from({ length: par }, worker));
  const fails = out.flatMap(o => o.fails);
  if (opt.saveChars) {
    if (fails.length) log('  有測試失敗，不保存測試角色。');
    else { fs.mkdirSync(FIX_DIR, { recursive: true }); Object.entries(MADE).forEach(([f, t]) => fs.writeFileSync(require('path').join(FIX_DIR, f), t)); log(`  ✓ 已保存 ${Object.keys(MADE).length} 份測試角色到 tools/mythic-update/fixtures/`); }
  }
  return fails;
}

module.exports = { runAll, parseSig1 };

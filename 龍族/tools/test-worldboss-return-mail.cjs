// 世界王結算後回原本地圖＋獎勵信自動領取（2026-12-06 實測行為）
//  - 結算（phase 3）後遊戲顯示「返回原本位置」、倒數 60 秒才自己送回；桌寵在 3～6 秒後按遊戲自己的 wbReturn 一次，不重複送。
//  - 房間裡直接 mailbox{claim} 伺服器回 marketNotice「請按「領取附件」收取這封信。」；要用遊戲的 mailLeave（離房→領→回同一張圖），組隊中也一樣。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const base = process.env.RAJA_TEST_ANDROID ? 'android/content' : 'content';
const version = process.env.RAJA_TEST_VERSION || JSON.parse(fs.readFileSync(`${base}/manifest.json`)).version;
const src = fs.readFileSync(`${base}/${version}/game-hook.js`, 'utf8');
const hasMail = false; // Native mail buttons are covered by test-native-mail.cjs.
const code = src.replace('// ---------- 掛 WebSocket ----------',
  `globalThis.testHook={S,wbTick,wbRun,${hasMail ? 'mailTick,mailText:()=>mailState,' : ''}back:v=>wbBack=v};\n// ---------- 掛 WebSocket ----------`);

function fixture({ team = false, inRoom = true } = {}) {
  let now = 1_000_000; class Clock extends Date { static now() { return now; } }
  const st = { character: { id: 1, name: 'Mage', classId: 'mage' }, room: { status: 'in' }, roomMeta: inRoom ? { mapId: 'VENOM3', code: 'ROOM1', id: 644 } : null,
    auto: { mode: 'auto', targetId: 3 }, party: team ? { members: [['Mage'], ['Leader']] } : null, serviceAttention: { mail: true } };
  let wb = { phase: 2, bossId: 4, eventId: 'e1' };
  const logs = [], calls = [], listeners = [];
  let letters = [], left = false, busyOnce = false;
  const reply = () => ({ op: 'mailbox', more: false, letters: letters.map(l => ({ ...l })) });
  const api = {
    state: () => st, store: { setState: v => Object.assign(st, v) },
    wbStore: { getState: () => ({ state: wb, hazards: [] }) }, wbBoss: () => ({ name: '裂風獅鷲', arena: { mapId: 'SKY1' } }),
    towns: [{ nation: 1, mapId: 'TOWN' }], item: no => ({ name: '道具' + no }),
    wbMark: () => calls.push('wbMark'),
    wbReturn: async () => { calls.push('wbReturn'); return null; },
    joinRoom: async (map, opt) => { calls.push('joinRoom:' + map + JSON.stringify(opt)); if (map === 'SKY1') { st.roomMeta = { mapId: 'SKY1', code: 'WB', worldBoss: 4 }; } return null; },
    mailLeave: async fn => { calls.push('mailLeave'); if (busyOnce) { busyOnce = false; const e = new Error('BUSY'); e.code = 'BUSY'; throw e; } left = true; try { return await fn(); } finally { left = false; } },
    net: {
      post: p => calls.push('post:' + p.op),
      request: async b => {
        calls.push('req:' + JSON.stringify(b));
        if (b.op !== 'mailbox') return { op: 'error' };
        if (b.claim) {
          const l = letters.find(x => x.id === b.claim);
          const hasItem = l && (l.item > 0 || l.gold > 0);
          if (hasItem && st.roomMeta && !left) return { op: 'marketNotice', text: '請按「領取附件」收取這封信。' };
          if (l) { if (hasItem && l.account) letters = letters.filter(x => x !== l); else l.received = true; }
        }
        if (b.remove) letters = letters.filter(x => x.id !== b.remove);
        return reply();
      },
    },
  };
  const window = { RajaPotionSupply: {}, __rajaGame: api, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); }, postMessage: m => { if (m && m.__rajaPetLog) logs.push(m.__rajaPetLog.text); }, WebSocket: class {} };
  const setTimeout = (f, ms) => { if (ms < 10000) Promise.resolve().then(f); return 1; };
  const ctx = { window, localStorage: window.localStorage, location: { origin: 'https://fixture.invalid' }, Date: Clock, TextDecoder, console, setInterval() {}, setTimeout, clearTimeout() {} };
  vm.runInNewContext(code, ctx);
  const h = ctx.testHook;
  Object.assign(h.S, { status: 'ingame', town: false, mapId: 'VENOM3', nation: 1, character: st.character });
  listeners.forEach(fn => fn({ source: window, data: { __rajaPetCmd: { type: 'settings', settings: { supply: { enabled: false }, fuse: [], revive: { enabled: false }, worldBoss: { enabled: true }, mail: { enabled: true, del: true } } } } }));
  return { h, st, api, logs, calls, advance: ms => (now += ms), set wb(v) { wb = v; }, set letters(v) { letters = v; }, get letters() { return letters; }, busy() { busyOnce = true; } };
}

(async () => {
  // ---- 回原本地圖 ----
  {
    const x = fixture();
    x.st.roomMeta = { mapId: 'VENOM3', code: 'ROOM1' };
    await x.h.wbRun();
    assert.deepEqual(x.calls.slice(0, 2), ['wbMark', 'joinRoom:SKY1{"worldBoss":true}'], '進場前先讓遊戲記下原本地圖');
  }
  {
    const x = fixture();
    x.st.roomMeta = { mapId: 'SKY1', code: 'WB', worldBoss: 4 }; x.h.S.mapId = 'SKY1';
    x.h.back({ hunt: true, target: { id: 'VENOM3', name: '毒' }, mode: 'auto' });
    x.wb = { phase: 3, bossId: 4, killed: true };
    assert.equal(await x.h.wbTick(), true);
    assert(!x.calls.includes('wbReturn'), '結算當下不馬上按（等 3～6 秒）');
    x.advance(2000); await x.h.wbTick(); assert(!x.calls.includes('wbReturn'));
    x.advance(5000); await x.h.wbTick();
    assert.equal(x.calls.filter(c => c === 'wbReturn').length, 1, '結算後按一次「返回原本位置」');
    for (let i = 0; i < 10; i++) { x.advance(5000); await x.h.wbTick(); }
    assert.equal(x.calls.filter(c => c === 'wbReturn').length, 1, '不重複按');
    assert(!x.calls.some(c => c.startsWith('joinRoom')), '70 秒內不自己 joinRoom，跟遊戲搶');
    x.advance(25000); await x.h.wbTick();
    assert(x.calls.some(c => c.startsWith('joinRoom:VENOM3')), '70 秒還在場內才自己回去');
    assert(x.logs.some(t => t.includes('返回原本位置')));
  }
  {
    // 倒下中不按，活了才按
    const x = fixture();
    x.st.roomMeta = { mapId: 'SKY1', code: 'WB', worldBoss: 4 };
    x.wb = { phase: 3, bossId: 4 }; x.h.S.dead = true;
    await x.h.wbTick(); x.advance(8000); await x.h.wbTick(); assert(!x.calls.includes('wbReturn'));
    x.h.S.dead = false; await x.h.wbTick(); assert.equal(x.calls.filter(c => c === 'wbReturn').length, 1);
  }

  console.log(`PASS ${base}/${version}: world-boss settle → game return button once (3~6s, no duplicate, 70s fallback, wait while dead), wbMark before join${hasMail ? ', mail claim via game mailLeave in party room, BUSY retry, direct when out of room, flagged mailbox throttled' : ''}`);
})().catch(e => { console.error(e); process.exit(1); });

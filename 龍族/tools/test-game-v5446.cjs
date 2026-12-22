// 1.1.23：遊戲 v1.3.5446 的新功能（追蹤裝備、混沌熔爐、批量鑑定、掛機設置新欄位）離線測試：node tools/test-game-v5446.cjs
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const J = (x) => JSON.parse(JSON.stringify(x));
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
(async () => {
  for (const base of ["content", "android/content"]) {
    const ver = JSON.parse(fs.readFileSync(path.join(project, base, "manifest.json"))).version;
    const src = fs.readFileSync(path.join(project, base, ver, "game-hook.js"), "utf8");
    // ── 追蹤裝備：新版 4 個參數、舊版 3 個參數都要傳對 ──
    {
      const calls = [];
      const g = { state: () => ({ character: { id: "A" } }), trackedItems: () => [77] };
      const ctx = { G: () => g, localStorage: { getItem: () => "[5,6,\"x\"]" } };
      vm.runInNewContext(between(src, "  function trackedItemsNow() {", "  const has = (keys)") + "\nthis.skip=fuseSkipOf;this.items=trackedItemsNow;", ctx);
      g.fuseExclude = (bag, aff, items, tier) => { calls.push([aff, items, tier]); return new Set(); };
      ctx.skip([], [1], 2); assert.deepEqual(J(calls.pop()), [[1], [77], 2]);
      g.fuseExclude = (bag, aff, tier) => { calls.push([aff, tier]); return new Set(); };
      ctx.skip([], [1], 2); assert.deepEqual(J(calls.pop()), [[1], 2]);
      delete g.trackedItems; assert.deepEqual(J(ctx.items()), [5, 6], "沒接到函式就讀遊戲存的清單");
    }
    // ── 混沌熔爐：手動、一次一份、檢查都在送出前 ──
    {
      const make = vm.runInNewContext(between(src, "  function forgeMake(x) {", "  // FORGE-END") + ";forgeMake");
      const setup = (o = {}) => {
        const gear = (no, x = 0) => [no, 100, 100, 0, 0, 1 | (1 << 5) | (3 << 9) | 32768 | x, 0, 0, 0, 0];
        const bag = [[], gear(1), gear(2), gear(3), gear(4, 5 << 1)], sent = [];
        let busy = !!o.busy, town = o.town !== false;
        const g = { state: () => ({ character: { id: "A", gold: o.gold ?? 9e7 } }), item: (no) => ({ name: "裝" + no }), chaosNames: ["史詩重鑄爐", "獨特獻祭爐"], chaosGold: [5e6, 2e7], chaosTiers: ["淬鍊史詩裝", "★ 史詩裝"],
          chaosRates: [[{ tier: 0, weight: 5500 }], [{ tier: 1, weight: 5500 }]], chaosCandidates: (b, m) => (m ? [] : [1, 2, 3, 4].filter((i) => b[i].length)), chaosPrecious: (s) => s[0] === 4, chaosAuto: (b, m, ex, keep) => [1, 2, 3].filter((i) => !keep.has(i)),
          net: { request: async (b) => { sent.push(b); if (o.err) { const e = new Error("x"); e.code = "GAMBLE_NOT_IN_TOWN"; throw e; } for (const i of b.slots) bag[i] = []; return { op: "chaosFurnaced", tier: 1, items: [gear(9)], bound: true }; } }, forgeErr: (c) => c };
        const f = make({ G: () => g, rawBag: () => bag, invNow: () => ({ equip: [], bag }), log() {}, timed: (p) => p, sleep: async () => {}, randMs: () => 0, errText: (e) => e.message || String(e), waitFor: async (p) => p(), isDead: () => false,
          setBusy: (on) => { if (on) { if (busy) return false; busy = true; return true; } busy = false; return true; }, inTown: () => town, chaosKeep: (s) => (s[0] === o.keep ? "追蹤的裝備" : "") });
        const picks = (...n) => n.map((slot) => ({ slot, sig: JSON.stringify(bag[slot]) }));
        return { f, bag, sent, picks, busy: () => busy };
      };
      let t = setup(), l = t.f.chaosList();
      assert.equal(l.modes[0].items.length, 4); assert.equal(l.modes[0].items[3].grown, true); assert.deepEqual(J(l.modes[0].auto), [1, 2, 3]); assert.equal(l.modes[0].rates[0].rate, 55);
      assert.deepEqual(J(setup({ keep: 2 }).f.chaosList().modes[0].auto), [], "有要保留的、湊不滿 3 件就不自動選");
      let r = await t.f.run({ action: "chaos", mode: 0, picks: t.picks(1, 2, 3) });
      assert.match(r.done, /★ 史詩裝：裝9（綁定）/); assert.deepEqual(J(t.sent), [{ op: "chaosFurnace", mode: 0, slots: [1, 2, 3] }]); assert.equal(t.busy(), false);
      const no = async (o, fn, re) => { const x = setup(o), res = await x.f.run(fn(x)); assert.match(res.error, re); assert.equal(x.sent.length, 0, String(re)); return x; };
      await no({}, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2) }), /剛好選 3 件/);
      await no({}, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 1, 2) }), /剛好選 3 件/);
      await no({}, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2, 4) }), /貴重或保留/);
      await no({ keep: 2 }, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2, 3) }), /貴重或保留/);
      await no({}, (x) => { const p = x.picks(1, 2, 3); x.bag[2] = [...x.bag[2]]; x.bag[2][0] = 8; return { action: "chaos", mode: 0, picks: p }; }, /背包有變動/);
      await no({ town: false }, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2, 3) }), /主城/);
      await no({ gold: 100 }, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2, 3) }), /金幣不夠/);
      const b = await no({ busy: true }, (x) => ({ action: "chaos", mode: 0, picks: x.picks(1, 2, 3) }), /正在忙/); assert.equal(b.busy(), true, "別人的鎖不能放掉");
      t = setup(); r = await t.f.run({ action: "chaos", mode: 0, precious: true, picks: t.picks(1, 2, 4) }); assert.ok(r.done, "確認過的貴重可以投入");
      t = setup({ err: true }); r = await t.f.run({ action: "chaos", mode: 0, picks: t.picks(1, 2, 3) }); assert.ok(r.error); assert.equal(t.busy(), false); assert.equal(t.f.status().job, null);
    }
    // ── 掛機設置新欄位：新版收、舊版不收 ──
    {
      const setFn = src.match(/function prefsSet\(key, v\) \{[^]*?\n  \}/)[0], maskFn = between(src, "  const PICK_ALL = 159;", "  // 遊戲 v1.3.5446 起的掛機設置欄位"), helpers = between(src, "  const gearModeUpkeep =", "  function setUpkeep(patch) {");
      const run = (u, feature = true) => {
        const sent = [], np = [40308];
        const g = { upkeepGet: () => u, feature: () => feature, item: (no) => ({ 1: { wearAble: 2, name: "劍" }, 2: { healHp: 5, name: "紅水" }, 40308: { name: "紅色藥水" }, 9: { name: "石" } })[no], store: { getState: () => ({ noPickup: np }) }, net: { request: async (b) => { sent.push(b); np.push(b.itemNo); return { op: "ok" }; } } };
        const ctx = { G: () => g, setUpkeep: (p) => { u = { ...u, ...p }; }, prefsSnapshot: () => u, potionAtOk: () => true, timed: (p) => p, waitFor: async (f) => f(), errText: String, rawBag: () => [[1, 1, 1, 0], [2, 3], [9, 1], [], [40308, 1]], PART_OF: { 2: "weapon" }, isUnique: () => false };
        vm.runInNewContext(maskFn + helpers + setFn + "\nthis.set=prefsSet;this.mask=pickupMaskOf;this.np=noPickupInfo;", ctx);
        return { set: ctx.set, mask: ctx.mask, np: ctx.np, u: () => u, sent };
      };
      const NEW = { gearMode: 0, sellExtra: 0, sellRarity: 1, lootFilter: { pickupMask: 415 } };
      let t = run(NEW);
      assert.equal(t.mask(NEW), 415, "滿值 256 要保留");
      t.set("pickupMask", 415 ^ 1); assert.equal(t.u().lootFilter.pickupMask, 414);
      t.set("sellExtra", 56); assert.equal(t.u().sellExtra, 56);
      t.set("skipArrows", true); assert.equal(t.u().lootFilter.skipArrows, true); t.set("skipArrows", false); assert.ok(!("skipArrows" in t.u().lootFilter));
      t.set("gearMode", 1); assert.equal(t.u().gearMode, 1); t.set("gearMode", 7); assert.equal(t.u().gearMode, 1);
      assert.deepEqual(J(t.np()), { list: [{ no: 40308, name: "紅色藥水" }], choices: [{ no: 2, name: "紅水", kind: "藥水" }, { no: 1, name: "劍", kind: "裝備" }].sort((a, b) => a.kind.localeCompare(b.kind)) });
      await t.set("noPickup", { no: 2, on: true }); assert.deepEqual(J(t.sent), [{ op: "setNoPickup", itemNo: 2, on: true }]);
      t = run(NEW, false); t.set("gearMode", 1); assert.equal(t.u().gearMode, 0, "遊戲沒開內建分解就不能切");
      t = run({ sellExtra: 0, lootFilter: { pickupMask: 159 } }); t.set("sellExtra", 56); assert.equal(t.u().sellExtra, 0); t.set("pickupMask", 415); assert.equal(t.u().lootFilter.pickupMask, 159); t.set("gearMode", 1); assert.ok(!("gearMode" in t.u()));
    }
    console.log(`PASS ${base}/${ver}：追蹤裝備、混沌熔爐、掛機設置新欄位`);
  }
  // ── 批量鑑定（電腦版才有自動藏寶圖） ──
  {
    const t0 = fs.readFileSync(path.join(__dirname, "test-treasure.cjs"), "utf8");
    const body = t0.slice(t0.indexOf('const fs = require("fs")'), t0.indexOf("(async () => {"));
    const make = new Function("require", "__dirname", body + "\nreturn make;")(require, __dirname);
    const go = async (reply) => {
      const t = make({ bag: [[], [10279, 5], [10281, 2], [], [], [], []] }), ops = [];
      t.game.trackedItems = () => []; t.game.treasureUnid = [10279, 10281, 10282, 10283];
      const old = t.game.net.request;
      t.game.net.request = async (b) => { ops.push(b); return b.op === "identifyMaps" ? reply(b, t) : old(b); };
      const s = await t.t.start({}); assert.ok(s.ok, JSON.stringify(s));
      for (let i = 0; i < 3; i++) { await t.api.treasureTick(); t.ctx.now += 6000; }
      return { t, ops };
    };
    let r = await go((b, t) => { t.inv.b[1] = []; t.inv.b[2] = []; const maps = Array.from({ length: 7 }, () => [10277, 101, 0, 0, 0, 1]); maps.slice(0, 4).forEach((m, i) => { t.inv.b[3 + i] = m; }); return { op: "identified", maps }; });
    assert.deepEqual(J(r.ops[0]), { op: "identifyMaps", items: [[10279, 5], [10281, 2]] }); assert.equal(r.ops.filter((o) => o.op === "useItem").length, 0); assert.equal(r.t.api.treasureStatus().job.identified, 7);
    r = await go(() => { throw new Error("UNKNOWN"); });
    assert.equal(r.ops.filter((o) => o.op === "identifyMaps").length, 1, "不支援就不再試"); assert.ok(r.ops.some((o) => o.op === "useItem"), "退回一張一張鑑定");
    r = await go(() => { throw new Error("BAG_FULL"); });
    assert.equal(r.ops.filter((o) => o.op === "identifyMaps").length, 1); assert.equal(r.ops.filter((o) => o.op === "useItem").length, 0); assert.ok(r.t.logs.some((l) => /背包滿了/.test(l[0])));
    console.log("PASS 批量鑑定：一次送出、退回單張、背包滿");
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

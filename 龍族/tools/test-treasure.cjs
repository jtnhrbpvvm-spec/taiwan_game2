// 自動藏寶圖（game-hook.js 的 TREASURE-BEGIN～TREASURE-END）＋龍息躲避戰「打到通關為止」離線測試：node tools/test-treasure.cjs [session-*.js]
// 用假的遊戲函式跑：開始前的檢查、鑑定、出發、藏寶圖裡交給一般練功、過關回練功圖、補給／倒下後回藏寶圖、出發失敗換下一張、全部打完；
// 龍息：沒撐滿自動回主城再挑戰、撐滿就停、伺服器通關紀錄、停止。給了 session 檔就順便確認藏寶圖接點找得到。
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const version = JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"))).version;
const src = fs.readFileSync(path.join(project, "content", version, "game-hook.js"), "utf8");
const seg = src.slice(src.indexOf("  // TREASURE-BEGIN"), src.indexOf("  // TREASURE-END"));
assert.ok(seg.length > 1000, "找不到 TREASURE 段落");
assert.ok(src.includes("if (breathRepeat) return;"), "autoTick 沒在重複挑戰時暫停");
assert.ok(/if \(treasureJob && !S\.dead && !wbIn\(\) && !wbWant\(\)\) \{\s*busy = true;/.test(src), "autoTick 沒接藏寶圖");
assert.ok(src.includes("if (treasureJob && treasureRunOpen()) { await humanPause(); await treasureRejoin("), "backToHunt 沒接回藏寶圖");
assert.ok(src.includes("info.treasure === undefined && info.borderWar !== true && !towerRoomName"), "藏寶圖地點不能記成最後練功圖");
assert.ok(src.includes("S.treasure = treasureStatus()"), "狀態沒帶藏寶圖");

// 桌寵頭上「撿到」用遊戲物品名、查不到不冒編號（使用者 2026-12-16 看到「物品 1125」）
{ const c = fs.readFileSync(path.join(project, "content", version, "companion.js"), "utf8");
  const fn = c.slice(c.indexOf("const itemName ="), c.indexOf('ipcMain.on("game:state"'));
  const box = { art: { items: { 40308: "紅色藥水" } }, MAX_LOOT_SHOWN: 5 }; vm.createContext(box); vm.runInContext(fn + ";this.diffEvents=diffEvents;", box);
  const ch = { name: "A", level: 1, exp: 0, gold: 0 };
  const ev = JSON.parse(JSON.stringify(box.diffEvents({ status: "ingame", character: ch, bag: { 40308: 1 } }, { status: "ingame", character: ch, bag: { 40308: 3, 10277: 1, 1125: 1 }, bagNames: { 10277: "稀有藏寶圖" } })));
  assert.deepEqual(ev.map((e) => e.name).sort(), ["稀有藏寶圖", "紅色藥水"].sort(), "撿到用遊戲名、查不到的不冒字");
  assert.ok(!ev.some((e) => /物品/.test(e.name)) && ev.length === 2); }
const PLACES = ["BIG_TREE", "ICE-W01", "ABYSS_1"];
function make(opts = {}) {
  const sent = [], joins = [], logs = [], backs = [], store = {};
  const st = { character: { id: 7, name: "法師", level: opts.level ?? 130 }, ops: { treasureMapOpen: opts.closed ? 0 : 1 }, auto: { mode: "auto" },
    room: { status: "in", mapId: "SKY2" }, roomMeta: { name: "錫克之塔", mapId: "SKY2" } };
  const inv = { b: opts.bag || [[], [40308, 2], [], [10279, 1]] };
  const ctx = { now: 1e9, S: { status: "ingame", nation: 1, dead: false, town: false, mapId: "SKY2", lastHuntMap: { id: "SKY2", name: "錫克之塔" } }, AUTO: { supply: {}, sellRules: [1], sell: {} },
    setInterval: () => 0, PAUSED: false, LIFE_ONLY: false, TEAM: opts.team || null, towerJob: null, breathRepeat: null, console, Promise, JSON, Math, Number, String, Array, Object, Error, Set, Infinity };
  ctx.Date = class extends Date { static now() { return ctx.now; } };
  const run = (no, state, k = 0) => { store["idle.treasureRun"] = JSON.stringify({ state: { run: { no, who: "法師", kills: k, goal: 300, state, endsAt: ctx.now + 3600e3, own: true, map: [10277, 101] }, seen: 0 }, version: 0 }); };
  const enterTreasure = (no) => { st.roomMeta = { name: "藏寶圖", mapId: "ABYSS_1", treasure: [0, 0] }; st.room.mapId = "ABYSS_1"; ctx.S.mapId = "ABYSS_1"; ctx.S.town = false; run(no, 0); };
  const game = {
    state: () => st, store: { getState: () => ({ inventory: inv }) }, huntMaps: [{ id: "SKY2", name: "錫克之塔" }, { id: "ABYSS_1", name: "深淵1" }],
    towns: [{ mapId: "RENES_C", nation: 1 }], item: (no) => ({ name: "物品" + no }),
    treasureInfo: (s) => (s && [10990, 10277, 10276, 10278].includes(s[0]) ? { rarity: 1, place: PLACES[(s[1] % 100) - 1], odd: 0 } : undefined),
    treasureIsMap: (no) => [10990, 10277, 10276, 10278].includes(no),
    net: { request: async (b) => {
      sent.push(b);
      if (b.op === "useItem") { if (opts.bagFull) throw new Error("BAG_FULL"); if (opts.identifyErr) throw new Error("BUSY"); const got = [10277, 103, 0, 0, 0, 1]; inv.b[b.from] = got; return { op: "ok", boxReward: got }; }
      return { op: b.op };
    }, post: (b) => sent.push(b) },
    joinRoom: async (mapId, o) => {
      joins.push([mapId, o]);
      if (opts.startErr && o?.treasure?.length) { opts.startErr--; return "這張藏寶圖現在不能用：先解除鎖定，並回到練功圖或主城再出發。"; }
      if (o?.treasure) { const s = o.treasure.length ? inv.b[o.treasure[0]] : null; if (s) inv.b[o.treasure[0]] = []; enterTreasure(o.room || 55); }
      return undefined;
    },
  };
  ctx.window = { __rajaGame: game };
  ctx.sessionStorage = { getItem: (k) => store[k] ?? null };
  Object.assign(ctx, {
    G: () => game, log: (t, l) => logs.push([t, l]), schedulePost: () => {}, errText: (e) => (e && (e.code || e.message)) || String(e),
    timed: (p) => Promise.resolve(p), roomMetaNow: () => (st.room.status === "in" ? st.roomMeta : null), wbIn: () => false, wbWant: () => false, inBreath: () => false,
    towerIn: () => false, myName: () => st.character.name, autoOn: () => sent.push({ op: "setAuto", locked: false }), huntTarget: () => ({ id: "SKY2", name: "錫克之塔" }),
    restoreAuto: () => {}, humanPause: async () => {}, sleep: async () => {}, waitFor: async (f) => f(),
    sellPlan: () => ({ slots: opts.sellable ? [1] : [] }), sellRun: async () => { ctx.sold = (ctx.sold || 0) + 1; if (opts.sellable) { opts.sellable = 0; opts.bagFull = false; return 1; } return 0; },
    backToHunt: async (t, mode, what) => { backs.push([t && t.id, mode, what]); st.roomMeta = { name: "錫克之塔", mapId: "SKY2" }; st.room.mapId = "SKY2"; ctx.S.mapId = "SKY2"; },
  });
  vm.createContext(ctx);
  vm.runInContext(seg.replace('Object.defineProperty(window, "__rajaPetTreasure",', "ctx_api = (") + "\n;this.api={treasureTick,treasureStatus,treasureRunOpen,get job(){return treasureJob}};", ctx);
  return { ctx, st, inv, game, sent, joins, logs, backs, run, api: ctx.api, t: ctx.ctx_api.value };
}
(async () => {
  // 開始前的檢查
  assert.match((await make({ closed: true }).t.start({})).error, /沒有開放/);
  assert.match((await make({ level: 100 }).t.start({})).error, /Lv110/);
  assert.match((await make({ team: { role: "leader" } }).t.start({})).error, /組隊/);
  assert.match((await make({ bag: [[1, 1]] }).t.start({})).error, /沒有可以打/);
  assert.match((await make({ bag: [[10279, 1]] }).t.start({ identify: false })).error, /沒有可以打/, "不鑑定時只有未鑑定的不能開始");

  // 鑑定 → 出發 → 裡面打怪交給一般練功 → 過關 → 回練功圖 → 打完
  let h = make();
  assert.deepEqual(JSON.parse(JSON.stringify(await h.t.start({}))), { ok: true });
  assert.equal(await h.api.treasureTick(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.sent.at(-1))), { op: "useItem", from: 3, expectedBox: 10279 }, "先鑑定");
  assert.equal(h.api.job.identified, 1);
  assert.equal(await h.api.treasureTick(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.joins.at(-1))), ["ABYSS_1", { treasure: [3, 10277, 103, 0, 0, 0, 1] }], "用遊戲的出發格式");
  assert.equal(h.api.job.started, 1);
  { const o = h.t.status().opened; assert.equal(o.length, 1); assert.equal(o[0].rarity, 1, "記下開啟的稀有度（10277＝第 2 種）"); assert.equal(o[0].name, "物品10277"); }
  h.st.auto.mode = "manual";
  assert.equal(await h.api.treasureTick(), false, "藏寶圖裡打怪交給一般練功");
  h.ctx.now += 5000; await h.api.treasureTick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.sent.at(-1))), { op: "setAuto", locked: false }, "被打斷的自動戰鬥 4 秒後打開");
  h.st.auto.mode = "auto";
  h.run(55, 1); assert.equal(await h.api.treasureTick(), false); assert.equal(h.api.job.phase, "打守護首領");
  h.run(55, 2, 300);
  assert.equal(await h.api.treasureTick(), true, "過關後接手");
  assert.equal(h.api.job.done, 1); assert.equal(h.joins.length, 1, "過關先等一下再離開");
  h.ctx.now += 2000; await h.api.treasureTick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.joins.at(-1))), ["RENES_C", { town: true }], "過關後立刻回主城");
  h.st.roomMeta = { name: "瑞內斯", mapId: "RENES_C", town: true }; h.ctx.S.town = true; h.st.room.mapId = "RENES_C"; h.ctx.S.mapId = "RENES_C"; h.ctx.now += 31000;
  assert.equal(await h.api.treasureTick(), true);
  assert.equal(h.api.job, null, "背包沒圖了就結束");
  assert.ok(h.logs.some(([t]) => /都打完了（完成 1 張、鑑定 1 張）/.test(t)));
  assert.equal(h.ctx.S.lastHuntMap.id, "SKY2", "最後練功圖還原");

  // 省電時遊戲 sceneLoading 一直是 true：照樣鑑定、出發（2026-12-17 法師卡在「準備中」）
  h = make(); await h.t.start({}); h.st.sceneLoading = true; h.game.powerSave = { getState: () => ({ active: true }) };
  await h.api.treasureTick(); assert.equal(h.sent.at(-1)?.op, "useItem", "省電也要動");
  h.game.powerSave = { getState: () => ({ active: false }) }; const n0 = h.sent.length; await h.api.treasureTick(); assert.equal(h.sent.length, n0, "真的在載入就等");
  // 補給／倒下後回藏寶圖（還沒打完）
  h = make({ bag: [[10277, 102], [10277, 103]] });
  await h.t.start({}); await h.api.treasureTick();
  assert.equal(h.joins.at(-1)[0], "ICE-W01");
  h.st.roomMeta = { name: "瑞內斯", mapId: "RENES_C", town: true }; h.ctx.S.town = true; h.st.room.mapId = "RENES_C";
  assert.equal(h.api.treasureRunOpen(), true);
  assert.equal(await h.api.treasureTick(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.joins.at(-1))), ["RENES_C", { treasure: [], room: 55 }], "回藏寶圖用 room 號");
  // 時間到 → 下一張
  h.run(55, 3, 120); await h.api.treasureTick(); h.ctx.now += 7000; await h.api.treasureTick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.joins.at(-1))), ["RENES_C", { town: true }], "時間到也先回主城");
  h.st.roomMeta = { name: "瑞內斯", mapId: "RENES_C", town: true }; h.ctx.S.town = true; h.st.room.mapId = "RENES_C";
  assert.equal(h.api.job.done, 0, "時間到不算完成");
  await h.api.treasureTick();
  assert.equal(h.joins.at(-1)[0], "ABYSS_1", "接著開第二張"); assert.equal(h.api.job.started, 2);

  // 出發失敗換下一張、連續 3 次停
  h = make({ bag: [[10277, 101], [10277, 102]], startErr: 1 });
  await h.t.start({}); await h.api.treasureTick();
  assert.equal(h.api.job.started, 0); assert.ok(h.logs.some(([t]) => /第 1 格出發不了/.test(t)));
  h.ctx.now += 6000; await h.api.treasureTick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.joins.at(-1))), ["ICE-W01", { treasure: [1, 10277, 102] }], "跳過失敗那張");
  h = make({ bag: [[10277, 101], [10277, 102], [10277, 103]], startErr: 3 });
  await h.t.start({}); for (let i = 0; i < 3; i++) { await h.api.treasureTick(); h.ctx.now += 6000; }
  assert.equal(h.api.job, null, "連續失敗 3 次停止");
  // 停止不放棄
  h = make({ bag: [[10277, 101]] }); await h.t.start({}); await h.api.treasureTick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.t.stop())), { ok: true }); assert.equal(h.api.job, null);
  assert.ok(!h.sent.some((b) => b.op === "quitTreasure"), "停止不送放棄");
  const st = h.t.status(); assert.equal(st.inside, true); assert.equal(st.run.open, true);
  assert.equal(st.run.place, "BIG_TREE", "狀態帶藏寶圖地點（給隊員跟）");
  // 隊伍裡隊長是別人：不自己開圖、不回自己的圖（2026-12-16 祭司自己跑去開掉落的圖）
  h = make({ bag: [[10279, 1], [10277, 101]] }); await h.t.start({}); h.st.party = { leader: "劍士", members: [["劍士", 150, 0, "SKY2", 0], ["法師", 150, 1, "SKY2", 0]] };
  assert.equal(await h.api.treasureTick(), false); assert.match(h.api.job.phase, /等隊長 劍士/); assert.equal(h.joins.length + h.sent.length, 0, "隊員不鑑定不出發");
  assert.deepEqual(JSON.parse(JSON.stringify(h.t.status().party)), { leader: "劍士", members: ["劍士", "法師"] });
  h.st.party.leader = "法師"; await h.api.treasureTick(); assert.equal(h.sent.at(-1).op, "useItem", "自己是隊長才開始");
  assert.deepEqual(JSON.parse(JSON.stringify(h.t.follow("劍士", "ABYSS_1"))), { ok: true });
  // 1.1.16 背包滿（BAG_FULL）：先賣一次；賣完能鑑定就繼續，還是滿就不鑑定、打已鑑定的，不要連續失敗 3 次就停
  { let b = make({ bagFull: true, sellable: true });
    await b.t.start({}); await b.api.treasureTick();
    assert.equal(b.ctx.sold, 1, "背包滿先賣"); assert.equal(b.api.job.identify, true);
    await b.api.treasureTick(); assert.equal(b.api.job.identified, 1, "賣完再鑑定");
    b = make({ bagFull: true, bag: [[10277, 101], [40308, 2], [], [10279, 1]] });
    await b.t.start({}); await b.api.treasureTick();
    assert.equal(b.api.job.identify, false, "還是滿就不鑑定"); assert.equal(b.api.job.errors, 0);
    await b.api.treasureTick(); assert.equal(b.api.job.started, 1, "打已鑑定的");
    b = make({ bagFull: true, bag: [[], [40308, 2], [], [10279, 1]] });
    await b.t.start({}); await b.api.treasureTick(); await b.api.treasureTick();
    assert.equal(b.api.job, null); const last = b.t.status().last; assert.equal(last.ok, true, "沒圖可打算用光（讓用光後的動作接手）"); assert.match(last.result, /背包滿/); }
  console.log("PASS treasure: checks, identify, start format, hunt inside, clear→town→return, rejoin after supply/death, timeout→next, start error skip/stop, stop keeps map, party member waits for leader, opened rarity log, power-save scene flag");

  // ── 龍息躲避戰「打到通關為止」
  // 龍息「打到通關」安卓版 1.1.25 起也有：BREATH_BASE=android/content 改測安卓那份
  const bhook = process.env.BREATH_BASE ? fs.readFileSync(path.join(project, process.env.BREATH_BASE, JSON.parse(fs.readFileSync(path.join(project, process.env.BREATH_BASE, "manifest.json"))).version, "game-hook.js"), "utf8") : src;
  const bsrc = bhook.slice(bhook.indexOf("  // BREATH-CONTROL-BEGIN"), bhook.indexOf("  const dodgeBusy ="));
  function makeBreath(o = {}) {
    const sent = [], joins = [], logs = [];
    const st = { character: { id: 7, name: "劍士" }, roomMeta: { town: true, name: "瑞內斯" }, room: { status: "in" }, party: null, sceneLoading: false };
    let full = o.full ?? 0;
    const game = { state: () => st, world: { info: { selfId: 9 } }, towns: [{ mapId: "RENES_C", nation: 1 }], breathWalkable: () => true, powerSave: { getState: () => ({ active: false }) },
      net: { serverNow: () => ctx.now, request: async (b) => { sent.push(b); return b.op === "breathQuota" ? { op: "breathQuota", full, got: [] } : { op: b.op }; }, post: (b) => sent.push(b) },
      joinRoom: async (m, op) => { joins.push([m, op]); if (op?.slime) st.roomMeta = { name: "龍息躲避戰・普通", breath: { diff: op.slime - 180, startAt: ctx.now, endsAt: ctx.now + 18e4, players: [[9, 4]] } }; else if (op?.town) st.roomMeta = { town: true, name: "瑞內斯" }; return undefined; } };
    const ctx = { now: 1e9, S: { status: "ingame", nation: 1, dead: false, nation: 1 }, busy: false, walking: false, harvest: null, offlineLifeJob: null, towerJob: null, treasureJob: null, console, Promise, JSON, Math, Number, String, Array, Object, Error, Infinity, setInterval: () => 0 };
    ctx.Date = class extends Date { static now() { return ctx.now; } };
    Object.assign(ctx, { sceneBusy: () => !!game.state().sceneLoading && !game.powerSave?.getState?.().active, G: () => game, window: {}, log: (t, l) => logs.push([t, l]), schedulePost: () => {}, errText: (e) => (e && e.message) || String(e), timed: (p) => Promise.resolve(p),
      waitFor: async (f) => f(), applyPowerSave: () => {}, breathPlan: () => null, dodgeServerNow: () => ctx.now });
    vm.createContext(ctx);
    vm.runInContext(bsrc.replace('Object.defineProperty(window,"__rajaPetBreath",', "ctx_api=(") + "\n;this.t={breathRepeatTick,breathLeaveTick,breathStatus,get rep(){return breathRepeat},get last(){return breathLast}};", ctx);
    return { ctx, st, game, sent, joins, logs, t: ctx.t, api: ctx.ctx_api.value, setFull: (v) => { full = v; } };
  }
  let b = makeBreath();
  assert.deepEqual(JSON.parse(JSON.stringify(await b.api.enter(0, true))), { ok: true });
  assert.equal(b.joins.length, 1); assert.ok(b.t.rep, "有重複挑戰");
  await b.t.breathRepeatTick(); assert.equal(b.t.rep.seen, true);
  // 第 1 次：愛心歸零沒撐滿 → 被送回練功圖
  b.st.roomMeta.breath.players = [[9, 0]]; b.ctx.now += 60000; await b.t.breathRepeatTick();
  b.st.roomMeta = { name: "錫克之塔" }; await b.t.breathRepeatTick();
  assert.equal(b.t.rep.tries, 1); assert.ok(b.logs.some(([t]) => /第 1 次沒撐滿/.test(t)));
  await b.t.breathRepeatTick(); assert.equal(b.joins.length, 1, "先等幾秒");
  b.ctx.now += 13000; await b.t.breathRepeatTick();
  assert.deepEqual(JSON.parse(JSON.stringify(b.joins.at(-1))), ["RENES_C", { town: true }], "不在主城先回主城");
  b.ctx.now += 4000; await b.t.breathRepeatTick();
  assert.deepEqual(JSON.parse(JSON.stringify(b.joins.at(-1))), ["FIREDUN2", { slime: 180 }], "再挑戰同一難度");
  // 第 2 次：撐滿 3 分鐘還有愛心 → 通關停止
  await b.t.breathRepeatTick(); b.ctx.now += 181000; await b.t.breathRepeatTick();
  b.st.roomMeta = { town: true, name: "瑞內斯" }; await b.t.breathRepeatTick();
  assert.equal(b.t.rep, null, "通關就停"); assert.equal(b.t.last.ok, true); assert.match(b.t.last.text, /普通難度通關（第 2 次挑戰）/);
  // 伺服器紀錄這難度第一次通關也算
  b = makeBreath({ full: 1 }); assert.deepEqual(JSON.parse(JSON.stringify(await b.api.enter(1, true))), { ok: true }); await b.t.breathRepeatTick();
  b.st.roomMeta.breath.players = [[9, 0]]; b.setFull(3); b.st.roomMeta = { town: true }; await b.t.breathRepeatTick();
  assert.equal(b.t.rep, null, "伺服器記通關");
  // 不勾就不重複、停止
  b = makeBreath(); await b.api.enter(0, false); assert.equal(b.t.rep, null);
  b = makeBreath(); await b.api.enter(0, true); b.api.stop(); assert.equal(b.t.rep, null); assert.match(b.t.last.text, /已停止/);
  assert.ok(b.t.breathStatus().last, "狀態帶上次結果");
  // 結算後桌寵自己離開（遊戲的回主城按鈕沒反應），被送回練功圖再回主城
  b = makeBreath(); await b.api.enter(0, false); b.st.roomMeta.breath.ended = true;
  await b.t.breathLeaveTick(); assert.equal(b.joins.length, 1, "結算先等 5 秒");
  b.ctx.now += 6000; b.game.joinRoom = async (m, op) => { b.joins.push([m, op]); b.st.roomMeta = op && op.town ? { town: true } : { name: "錫克之塔" }; };
  await b.t.breathLeaveTick(); assert.deepEqual(JSON.parse(JSON.stringify(b.joins.at(-1))), ["DESERT2", { slime: 0 }], "用遊戲的離開副本");
  await b.t.breathLeaveTick(); assert.deepEqual(JSON.parse(JSON.stringify(b.joins.at(-1))), ["RENES_C", { town: true }], "沒回到主城就再回主城");
  await b.t.breathLeaveTick(); assert.equal(b.joins.length, 3, "到主城就不再動");
  // 重複挑戰用遊戲結算判斷輸贏
  b = makeBreath(); await b.api.enter(0, true); await b.t.breathRepeatTick(); b.st.roomMeta.breath.ended = true; b.st.roomMeta.breath.players = [[9, 0], [8, 2]];
  await b.t.breathRepeatTick(); b.st.roomMeta = { town: true }; await b.t.breathRepeatTick(); assert.equal(b.t.rep, null, "隊友撐到最後也算通關");
  console.log("PASS breath repeat: retry after fail (town first), stop on full-time clear, server clear bit, team win, unchecked once, stop; auto leave after result + back to town");

  if (process.argv[2]) {
    const { patchBoot } = require(path.join(project, "content", version, "game-patch"));
    const found = patchBoot(fs.readFileSync(process.argv[2], "utf8")).found;
    for (const k of ["treasureInfo", "treasureIsMap", "treasurePlaces", "treasureUnid", "breathWalkable"]) assert.ok(found[k], "session 找不到 " + k);
    console.log("PASS treasure hooks found in", path.basename(process.argv[2]));
  }
})().catch((e) => { console.error(e); process.exit(1); });

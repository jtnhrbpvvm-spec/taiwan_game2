// 組隊練功的流程測試（假的遊戲伺服器，兩隻桌寵各跑一份 game-hook）：node tools/test-team.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const code = fs.readFileSync(path.join(__dirname, "..", ...(process.env.RAJA_TEST_ANDROID?["android","content"]:["content"]), process.env.RAJA_TEST_VERSION || JSON.parse(fs.readFileSync(path.join(__dirname, "..", ...(process.env.RAJA_TEST_ANDROID?["android","content"]:["content"]), "manifest.json"), "utf8")).version, "game-hook.js"), "utf8")
  .replace("// ---------- 掛 WebSocket ----------", "globalThis.testHook = {S, teamTick, backToHunt, reviveRun, leaderPubNow: () => leaderPub, autoTick, retry: t=>nextTeamAt=t, syncAutoFollow};\n// ---------- 掛 WebSocket ----------");

// ── 假伺服器：隊伍、私人房 ──
const server = { parties: new Map(), nextId: 1, rooms: new Map(), nextRoom: 1, pub: new Map([["MANDUN1#7", 5], ["MANDUN1#9", 16]]), nextPub: 20 };
const towns = [{ mapId: "RENES_C", name: "雷諾斯市", nation: 4, npcs: [] }];
function makeGame(name) {
  const st = {
    character: { name, ab: [], point: 0, classId: "mage" },
    party: null, partyAsk: null, room: { status: "in" }, roomMeta: { code: "town-1", mapId: "RENES_C", town: true }, auto: { mode: "auto" },
    setPartyAsk(v) { st.partyAsk = v; },
  };
  const g = { st, logs: [], joins: [] };
  const partyOf = (n) => [...server.parties.values()].find((p) => p.members.some((m) => m[0] === n));
  const sync = () => { for (const h of hooks.values()) h.game.st.party = partyOf(h.name) ? JSON.parse(JSON.stringify(partyOf(h.name))) : null; };
  g.api = {
    state: () => st,
    towns,
    toggleAuto: () => { st.auto.mode = st.auto.mode === "auto" ? "locked" : "auto"; },
    net: {
      request: async (r) => {
        if (r.op === "listRooms") {
          assert.equal(r.publicHunts, true);
          const list = [...server.pub].filter(([k]) => k.startsWith(r.huntMap + "#")).map(([k, n]) => [Number(k.split("#")[1]), n]).filter(([no]) => !r.huntAfter || no > r.huntAfter);
          return { op: "rooms", huntCounts: [[r.huntMap, list.reduce((a, x) => a + x[1], 0)]], huntRooms: list, huntMore: false };
        }
        if (r.op !== "party") throw new Error("unexpected op " + r.op);
        if (r.act === "create") { const p = { id: server.nextId++, leader: name, members: [[name, 1, 1, "mage", 1]] }; server.parties.set(p.id, p); }
        else if (r.act === "invite") { const h = hooks.get(r.name); if (!h) throw Object.assign(new Error("PARTY_TARGET"), { code: "PARTY_TARGET" }); h.game.st.partyAsk = { id: partyOf(name).id, from: name }; }
        else if (r.act === "accept") { const p = server.parties.get(st.partyAsk.id); p.members.push([name, 1, 1, "mage", 1]); st.partyAsk = null; }
        else if (r.act === "transfer") { const p = partyOf(name); if (p.leader !== name) throw Object.assign(new Error("PARTY_LEADER"), { code: "PARTY_LEADER" }); p.leader = r.name; }
        else if (r.act === "leave") { const p = partyOf(name); p.members = p.members.filter((m) => m[0] !== name); }
        sync();
        return {};
      },
      post: () => {},
    },
    joinRoom: async (mapId, opt) => {
      g.joins.push({ mapId, ...opt });
      const hook = hooks.get(name).hook;
      if (opt.town) { st.roomMeta = { code: "town-1", mapId, town: true }; hook.S.town = true; hook.S.mapId = mapId; return; }
      if (opt.hunt === "private") {
        const code = `p${server.nextRoom++}`;
        server.rooms.set(code, mapId);
        const p = partyOf(name);
        p.destination = { from: name, mapId, code };
        sync();
        st.roomMeta = { code, mapId }; hook.S.town = false; hook.S.mapId = mapId; return;
      }
      if (opt.code) {
        if (!server.rooms.has(opt.code)) return "ROOM_GONE";
        st.roomMeta = { code: opt.code, mapId }; hook.S.town = false; hook.S.mapId = mapId; return;
      }
      if (opt.hunt === "public") {
        let no = opt.room;
        if (no) { const n = server.pub.get(`${mapId}#${no}`); if (n === undefined) return "ROOM_GONE"; if (n >= 16) return "ROOM_FULL"; }
        else { no = server.nextPub++; }
        server.pub.set(`${mapId}#${no}`, (server.pub.get(`${mapId}#${no}`) || 0) + 1);
        st.roomMeta = { code: `pub-${mapId}-${no}`, mapId, vis: 0, no }; hook.S.town = false; hook.S.mapId = mapId; return;
      }
      st.roomMeta = { code: "public", mapId }; hook.S.town = false; hook.S.mapId = mapId;
    },
  };
  return g;
}
const hooks = new Map();
function makeHook(name, startMap) {
  const game = makeGame(name);
  const listeners = [];
  const window = { RajaPotionSupply: {}, __rajaGame: game.api, addEventListener: (t, fn) => t === "message" && listeners.push(fn), postMessage: (e) => { if (e.__rajaPetLog) game.logs.push(e.__rajaPetLog.text); }, WebSocket: class {} };
  const mem = new Map(); window.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const immediate=[];
  const ctx = { window, localStorage: window.localStorage, location: { origin: "https://fixture.invalid" }, TextDecoder, setTimeout: (fn, ms) => { if(ms===0)immediate.push(fn);else if (!(ms >= 20000)) fn(); return 1; }, clearTimeout() {}, setInterval() {}, console };
  vm.runInNewContext(code, ctx);
  const hook = ctx.testHook;
  Object.assign(hook.S, { status: "ingame", mapId: startMap, town: false, nation: 4, character: { name, hp: 100 } });
  game.st.roomMeta = { code: "public", mapId: startMap };
  const h = { name, game, hook, window, runImmediate:async()=>{while(immediate.length)await immediate.shift()();}, send: (settings) => listeners.forEach((fn) => fn({ source: window, data: { __rajaPetCmd: { type: "settings", settings, watching: false } } })) };
  hooks.set(name, h);
  return h;
}

(async () => {
  const L = makeHook("渾沌", "MANDUN1"), M = makeHook("混沌之影", "BIG_TREE");
  const base = { supply: { enabled: false }, fuse: [], revive: { enabled: false } };
  L.send({ ...base, team: { role: "leader", members: ["混沌之影"], mapId: "MANDUN1", mapName: "練功圖" } });
  M.send({ ...base, team: { role: "member", leader: "渾沌" } });

  // 隊員：回主城等
  await M.hook.teamTick();
  assert.equal(M.hook.S.town, true, "member goes to town to wait");
  // 隊長：建隊 → 邀請
  await L.hook.teamTick();
  assert.equal(L.game.st.party.leader, "渾沌");
  await L.hook.teamTick();
  assert.equal(M.game.st.partyAsk.from, "渾沌", "member received invite");
  // 隊員：接受
  await M.hook.teamTick();
  assert.deepEqual(M.game.st.party.members.map((m) => m[0]), ["渾沌", "混沌之影"]);
  // 隊長：到齊 → 帶隊進私人房
  await L.hook.teamTick();
  const dest = L.game.st.party.destination;
  assert.equal(dest.mapId, "MANDUN1");
  assert.deepEqual(L.game.joins.at(-1), { mapId: "MANDUN1", hunt: "private" });
  // 隊員：跟上同一間
  await M.hook.teamTick();
  assert.equal(M.game.st.roomMeta.code, dest.code, "member followed to the same private room");
  assert.equal(M.hook.S.town, false);

  // 倒下復活後（在主城）回到同一間：backToHunt 走隊伍房間的 code
  M.game.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true;
  await M.hook.backToHunt(undefined, "auto", "復活完成");
  assert.equal(M.game.st.roomMeta.code, dest.code, "after death the member returns to the same room");
  // 隊長也一樣；原房間不見了就重開一間私人房，隊員下一輪跟上新房間
  server.rooms.delete(dest.code);
  L.game.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; L.hook.S.town = true;
  await L.hook.backToHunt(undefined, "auto", "復活完成");
  const dest2 = L.game.st.party.destination;
  assert.notEqual(dest2.code, dest.code, "leader reopened a private room");
  await M.hook.teamTick();
  assert.equal(M.game.st.roomMeta.code, dest2.code, "member follows the new room");

  // ── 公開房（使用者 2026-11-23）：讀清單、隊長換到公開房 7、主程式轉房號、隊員跟上 ──
  const list = await L.window.__rajaPetRooms.list("MANDUN1", 0);
  assert.equal(list.total, 21);
  assert.equal(JSON.stringify(list.rooms), "[[7,5],[9,16]]");
  const shared = { role: "leader", members: ["混沌之影"], mapId: "MANDUN1", mapName: "練功圖" };
  L.send({ ...base, team: { ...shared, room: { kind: "public", no: 7, rev: 1 } } });
  M.send({ ...base, team: { role: "member", leader: "渾沌", room: { kind: "public", no: 7, rev: 1 }, dest: null } });
  await M.hook.teamTick();
  assert.equal(M.game.st.roomMeta.code, dest2.code, "member waits in the old room until the leader's public room is relayed");
  await L.hook.teamTick();
  assert.deepEqual(L.game.joins.at(-1), { mapId: "MANDUN1", hunt: "public", room: 7 });
  assert.equal(L.game.st.roomMeta.no, 7);
  const pub = L.hook.leaderPubNow();
  assert.equal(pub.no, 7); assert.equal(pub.rev, 1);
  M.send({ ...base, team: { role: "member", leader: "渾沌", room: { kind: "public", no: 7, rev: 1 }, dest: { mapId: "MANDUN1", no: 7, code: pub.code } } });
  await M.hook.teamTick();
  assert.deepEqual(M.game.joins.at(-1), { mapId: "MANDUN1", hunt: "public", room: 7 });
  assert.equal(M.game.st.roomMeta.no, 7, "member followed to public room 7");
  // 隊員倒下復活：回同一間公開房（不是 party.destination 那間私人房）
  M.game.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true;
  await M.hook.backToHunt(undefined, "auto", "復活完成");
  assert.equal(M.game.st.roomMeta.no, 7, "member returns to public room 7 after death");
  // 隊長回城時 7 號滿了：快速加入別間、房號更新
  server.pub.set("MANDUN1#7", 16);
  L.game.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; L.hook.S.town = true;
  await L.hook.backToHunt(undefined, "auto", "復活完成");
  const pub2 = L.hook.leaderPubNow();
  assert.notEqual(pub2.no, 7, "leader quick-joined another public room");
  assert.equal(L.game.st.roomMeta.no, pub2.no);
  M.send({ ...base, team: { role: "member", leader: "渾沌", room: { kind: "public", no: 7, rev: 1 }, dest: { mapId: "MANDUN1", no: pub2.no, code: pub2.code } } });
  await M.hook.teamTick();
  assert.equal(M.game.st.roomMeta.no, pub2.no, "member follows to the new public room");
  // 換回私人房（rev 2）：隊長開新私人房，隊員照 party.destination 跟上
  L.send({ ...base, team: { ...shared, room: { kind: "private", rev: 2 } } });
  M.send({ ...base, team: { role: "member", leader: "渾沌", room: { kind: "private", rev: 2 }, dest: null } });
  await L.hook.teamTick();
  const dest3 = L.game.st.party.destination;
  assert.notEqual(dest3.code, dest2.code, "leader opened a new private room");
  assert.equal(L.game.st.roomMeta.code, dest3.code);
  await M.hook.teamTick();
  assert.equal(M.game.st.roomMeta.code, dest3.code, "member follows back to the private room");

  // ── 遊戲內建跟隨：私人房＝「自動跟隨隊長」，公開房＝「前往」；不成功才用桌寵自己的 ──
  {
    const g = M.game, d = g.st.party.destination, n0 = g.joins.length, calls = [], store = { on: false };
    const town = () => { g.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true; };
    g.api.autoFollowStore = { getState: () => store, setState: (x) => Object.assign(store, x) };
    g.api.autoFollowSet = (on) => { calls.push(on); store.on = on; if (on) { g.st.roomMeta = { code: d.code, mapId: d.mapId }; M.hook.S.town = false; M.hook.S.mapId = d.mapId; } };
    town(); await M.hook.backToHunt(undefined, "auto", "補給完成");
    assert.equal(calls.length, 0, "return after supply is the pet's own"); assert.equal(g.st.roomMeta.code, d.code); assert.equal(g.joins.length, n0 + 1); g.joins.pop();
    town(); await M.hook.teamTick();
    assert.equal(calls.join(), "true"); assert.equal(g.st.roomMeta.code, d.code, "game auto-follow brought the member back"); assert.equal(g.joins.length, n0, "pet did not join by itself");
    g.api.autoFollowSet = (on) => { calls.push(on); store.on = on; }; // 遊戲沒跟上
    town(); await M.hook.teamTick();
    assert.equal(g.st.roomMeta.code, d.code, "falls back to the room code"); assert.equal(g.joins.length, n0 + 1);
    // 自動跟隨的開關：平常開、倒下／停止練功關，公開房和解散後恢復原本
    const ls = M.window.localStorage, sync = M.hook.syncAutoFollow;
    g.api.autoFollowSet = (on) => { store.on = on; };
    let pulled = 0; g.api.autoFollowSet = (on) => { store.on = on; if (on) pulled++; };
    store.on = false; sync(); assert.equal(store.on, true); assert.equal(pulled, 0, "turning it on does not pull the pet back by itself"); assert.equal(ls.getItem("rajaPet:autoFollowBefore"), "0");
    M.hook.S.dead = true; sync(); assert.equal(store.on, false, "off while dead"); M.hook.S.dead = false; sync(); assert.equal(store.on, true);
    const pm = { role: "member", leader: "渾沌", room: { kind: "public", no: 0, best: true, rev: 5 }, dest: { mapId: "MANDUN1", no: pub2.no, code: pub2.code } };
    M.send({ ...base, team: pm }); sync(); assert.equal(store.on, false, "public team: restored"); assert.equal(ls.getItem("rajaPet:autoFollowBefore"), null);
    // 公開房：前往隊長
    g.st.party.members[0] = ["渾沌", 1, 1, "MANDUN1", 0];
    const join = g.api.joinRoom; let mates = 0, refuse = false;
    g.api.joinRoom = async (mapId, o) => { if (!o.mate) return join(mapId, o); mates++; if (refuse) return "對方所在的房間已滿。"; g.st.roomMeta = { code: "x", mapId, vis: 0, no: pub2.no, members: [[1, "渾沌", 1, 1]] }; M.hook.S.town = false; M.hook.S.mapId = mapId; };
    g.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true;
    await M.hook.teamTick(); assert.equal(mates, 1); assert.equal(g.st.roomMeta.no, pub2.no);
    refuse = true; server.pub.set(`MANDUN1#${pub2.no}`, 3);
    g.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true;
    await M.hook.teamTick(); assert.equal(mates, 2); assert.deepEqual(g.joins.at(-1), { mapId: "MANDUN1", hunt: "public", room: pub2.no }, "falls back to room number");
    g.api.joinRoom = join; delete g.api.autoFollowSet; delete g.api.autoFollowStore;
    M.send({ ...base, team: { role: "member", leader: "渾沌", room: { kind: "private", rev: 2 }, dest: null } });
    await M.hook.teamTick(); assert.equal(g.st.roomMeta.code, g.st.party.destination.code);
  }
  // ── 轉移隊長（私人房）：換身分後、遊戲還沒交棒前不能離隊；交棒後留在同一間，新隊長不重開房 ──
  const partyId = L.game.st.party.id, ho = { from: "渾沌", to: "混沌之影", until: Date.now() + 60000, dest: null };
  L.send({ ...base, team: { role: "member", leader: "混沌之影", room: { kind: "private", rev: 2 }, dest: null, handover: ho } });
  M.send({ ...base, team: { ...shared, members: ["渾沌"], room: { kind: "private", rev: 2 }, handover: ho } });
  const joinsBefore = [L.game.joins.length, M.game.joins.length];
  await L.hook.teamTick(); await M.hook.teamTick();
  assert.equal(L.game.st.party.members.length, 2, "nobody leaves while the handover is pending");
  assert.equal((await M.window.__rajaPetParty.transfer("路人")).error, "遊戲裡的隊長現在是 渾沌", "only the in-game leader can hand over");
  assert.match((await L.window.__rajaPetParty.transfer("路人")).error, /還沒進到遊戲隊伍/);
  assert.equal(JSON.stringify(await L.window.__rajaPetParty.transfer("混沌之影")), "{}");
  assert.equal(M.game.st.party.leader, "混沌之影");
  for (let i = 0; i < 3; i++) { await L.hook.teamTick(); await M.hook.teamTick(); }
  assert.equal(M.game.st.party.id, partyId, "same party kept");
  assert.equal(M.game.st.party.members.length, 2);
  assert.deepEqual([L.game.joins.length, M.game.joins.length], joinsBefore, "everyone stays in the same room");
  // 公開房：新隊長沿用全隊那間，就算他剛好在城裡也回那間
  const pr = { kind: "public", no: 0, best: true, rev: 3 }, d = { mapId: "MANDUN1", no: pub2.no, code: pub2.code };
  M.game.st.roomMeta = { code: "town-1", mapId: "RENES_C", town: true }; M.hook.S.town = true; M.hook.S.mapId = "RENES_C";
  const ho2 = { from: "混沌之影", to: "渾沌", until: Date.now() + 60000, dest: d };
  M.send({ ...base, team: { role: "member", leader: "渾沌", room: pr, dest: d, handover: ho2 } });
  L.send({ ...base, team: { ...shared, room: pr, handover: ho2 } });
  assert.equal(L.hook.leaderPubNow().no, pub2.no, "new leader keeps the team's public room");
  assert.equal(JSON.stringify(await M.window.__rajaPetParty.transfer("渾沌")), "{}");
  await L.hook.teamTick(); await M.hook.teamTick();
  assert.equal(L.game.st.roomMeta.no, pub2.no); assert.equal(M.game.st.roomMeta.no, pub2.no);
  assert.equal(L.game.st.party.leader, "渾沌"); assert.equal(L.game.st.party.members.length, 2);
  // 隊員只接受指定隊長的邀請、在別人的隊伍會先離開
  const X = makeHook("路人", "EASY");
  X.send({ ...base, team: { role: "member", leader: "渾沌" } });
  X.game.st.partyAsk = { id: 999, from: "陌生人" };
  X.game.st.party = null;
  await X.hook.teamTick();
  assert.equal(X.game.st.partyAsk.from, "陌生人", "does not accept strangers");

  // 解散：離開隊伍
  M.send({ ...base, team: null, teamLeave: 123 });
  await M.hook.teamTick();
  assert.equal(M.game.st.party, null, "left the party on disband");
  console.log("PASS: team flow (wait in town, create, invite, accept, private room, follow, return after death, reopen lost room, public room list/pick/relay/follow/full fallback/switch back, hand over leader without leaving the party or room, ignore strangers, disband)");
})().catch((e) => { console.error(e); process.exitCode = 1; });

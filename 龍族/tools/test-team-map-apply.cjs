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


(async()=>{
 const L=makeHook('Leader','MAP_A'),M=makeHook('Member','MAP_A');
 const base={supply:{enabled:false},fuse:[],revive:{enabled:false}};
 const lead=(mapId,room)=>({...base,team:{role:'leader',members:['Member'],mapId,mapName:mapId,room}});
 const member=(mapId,room,dest)=>({...base,team:{role:'member',leader:'Leader',mapId,room,dest}});
 const room={kind:'private',rev:1};L.send(lead('MAP_A',room));M.send(member('MAP_A',room));
 await L.hook.teamTick();await L.hook.teamTick();await M.hook.teamTick();await L.hook.teamTick();await M.hook.teamTick();
 const originalParty=L.game.st.party.id;
 const O=makeHook('OtherLeader','MAP_OTHER');O.send({...base,team:{role:'leader',members:[],mapId:'MAP_OTHER',room:{kind:'private',rev:1}}});
 await O.hook.teamTick();await O.hook.teamTick();const otherRoom=O.game.st.roomMeta.code,otherJoins=O.game.joins.length;
 // 錯誤重試尚有30秒，套用另一張圖仍須立即執行；隊員不得先跟回舊目的地。
 L.hook.retry(Date.now()+30000);
 const changed={kind:'private',rev:2};
 L.send(lead('MAP_B',changed));M.send(member('MAP_B',changed));
 const before=M.game.joins.length;await M.runImmediate();assert.equal(M.game.joins.length,before);
 await L.runImmediate();assert.equal(L.game.st.roomMeta.mapId,'MAP_B','apply runs without waiting for periodic tick or old retry');
 await M.hook.teamTick();assert.equal(M.game.st.roomMeta.code,L.game.st.roomMeta.code);assert.equal(L.game.st.party.id,originalParty);
 assert.equal(O.game.st.roomMeta.code,otherRoom);assert.equal(O.game.joins.length,otherJoins,'other team stays in its own room');
 // 單改怪物／先找BOSS不重建房間。
 const count=L.game.joins.length;L.send({...lead('MAP_B',changed),team:{...lead('MAP_B',changed).team,mob:42,bossFirst:true}});await L.runImmediate();await L.hook.teamTick();assert.equal(L.game.joins.length,count);
 // 重新接回時目的地仍是舊地圖，rev已相同也不能沿用舊房。
 const p=server.parties.get(originalParty);server.rooms.set('old-room','MAP_A');p.destination={from:'Leader',mapId:'MAP_A',code:'old-room'};
 const R=makeHook('Leader','MAP_A');R.game.st.party=JSON.parse(JSON.stringify(p));R.send(lead('MAP_B',changed));
 await R.hook.teamTick();assert.equal(R.game.st.roomMeta.mapId,'MAP_B','restart validates actual destination map');
 // 公開房同樣換圖，隊員等新的隊長目的地。
 const pub={kind:'public',no:0,rev:3};R.send(lead('MAP_C',pub));await R.runImmediate();
 assert.equal(R.game.st.roomMeta.mapId,'MAP_C');const dest={mapId:'MAP_C',no:R.game.st.roomMeta.no,code:R.game.st.roomMeta.code};
 M.send(member('MAP_C',pub,dest));await M.runImmediate();assert.equal(M.game.st.roomMeta.code,dest.code);
 const rapidStart=R.game.joins.length;
 R.send(lead('MAP_D',{kind:'private',rev:4}));R.send(lead('MAP_E',{kind:'private',rev:5}));await R.runImmediate();
 assert.equal(R.game.st.roomMeta.mapId,'MAP_E');assert(!R.game.joins.slice(rapidStart).some(j=>j.mapId==='MAP_D'),'queued changes use newest destination');
 console.log('PASS map apply: immediate private/public travel, stale member target ignored, cooldown reset, same party retained, restart map validation, priority-only edit does not move');
})().catch(e=>{console.error(e);process.exitCode=1;});

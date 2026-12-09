// 試煉之塔閃避：towerBoard.hazards 轉換成閃避形狀、點名自己的天雷不閃、桌機／安卓一致
const fs = require("fs"), path = require("path"), assert = require("node:assert/strict"), vm = require("vm");
const project = path.resolve(__dirname, "..");
const ver = JSON.parse(fs.readFileSync(project + "/content/manifest.json", "utf8")).version;
const aver = JSON.parse(fs.readFileSync(project + "/android/content/manifest.json", "utf8")).version;
function load(file) {
  const s = fs.readFileSync(file, "utf8");
  const a = s.indexOf("  function createDodgeGeometry() {"), b = s.indexOf("  const dodgeGeometry = createDodgeGeometry();");
  const c = s.indexOf("  // 試煉之塔的招式預警放在"), d = s.indexOf("  function dodgeTick() {", c);
  assert(a > 0 && b > a && c > 0 && d > c, "segments in " + file);
  assert(s.includes("...(tower ? towerHazards(g, meta, serverNow) : [])"), "dodgeTick uses tower hazards");
  assert(s.includes("(tower || (AUTO && AUTO.supply?.dodge !== false))"), "tower ignores dodge switch");
  const ctx = { window: {}, Date, Math, JSON, Set, Number, Array };
  vm.createContext(ctx);
  vm.runInContext(s.slice(a, b) + s.slice(c, d) + "\n;this.api={geo:createDodgeGeometry(),towerHazards,inTowerRoom,seen:()=>window.__rajaPetTowerSeen};", ctx);
  return ctx.api;
}
for (const file of [`${project}/content/${ver}/game-hook.js`, `${project}/android/content/${aver}/game-hook.js`]) {
  const { geo, towerHazards, inTowerRoom, seen } = load(file);
  const now = 1_000_000, g = { world: { info: { selfId: 7 } } };
  const meta = { name: "試煉之塔・第3層・第 1 輪・普通", towerBoard: { floor: 3, hazards: [
    { move: "venom", x: 10, y: 10, dx: 0, dy: 0, until: now + 2000, target: 0, source: 1 },
    { move: "fan", x: 30, y: 10, dx: 1, dy: 0, until: now + 1500, target: 0, source: 1 },
    { move: "bull", x: 0, y: 30, dx: 1, dy: 0, until: now + 1500, target: 0, source: 1 },
    { move: "lightning", x: 50, y: 50, dx: 0, dy: 0, until: now + 1500, target: 7, source: 1 },
    { move: "lightning", x: 60, y: 60, dx: 0, dy: 0, until: now + 1500, target: 8, source: 1 },
  ] } };
  assert(inTowerRoom(meta) && !inTowerRoom({ name: "主城" }));
  const hs = towerHazards(g, meta, now).filter(h => geo.valid(h, now));
  assert.equal(hs.length, 4, "lightning on self skipped");
  assert(geo.unsafe(hs, [11, 11]) && !geo.unsafe(hs, [15, 10]), "green venom circle r3.25");
  assert(geo.unsafe(hs, [35, 11]) && !geo.unsafe(hs, [25, 10]), "fan faces +x");
  assert(geo.unsafe(hs, [40, 30]) && !geo.unsafe(hs, [40, 33]), "bull lane 52 long");
  assert(geo.unsafe(hs, [62, 62]), "lightning on teammate avoided");
  const area = { x: 0, y: 0, width: 80, height: 80 };
  const p = geo.plan(hs, [10, 10], area);
  assert(p && !geo.unsafe(hs, p[p.length - 1]), "plan escapes venom");
  // 本機時間的 until 換成伺服器時間
  const skew = towerHazards(g, { towerBoard: { hazards: [{ move: "rock", x: 1, y: 1, dx: 0, dy: 0, until: Date.now() + 2000 }] } }, now);
  assert(skew[0][7] > now && skew[0][7] - now < 5000);
  const s = seen();
  assert.equal(s[3].venom.n, 1); assert.equal(s[3].lightning.me, 1);
}
// 塔裡沒目標 4 秒鎖最近的怪；首領破綻時集火首領（桌機）
{
  const s = fs.readFileSync(`${project}/content/${ver}/game-hook.js`, "utf8");
  const a = s.indexOf("  let towerTarget = null;"), b = s.indexOf("  let lastSeekAt = 0", a);
  assert(a > 0 && b > a);
  let now = 0, target = null; const calls = [], logs = [];
  const mobs = [[1, 1, 12, 10, 0, 100], [2, 1, 30, 10, 0, 100], [50, 1, 14, 10, 0, 100]];
  const board = { chiefs: [] };
  const g = { state: () => ({ auto: { mode: "auto" }, roomMeta: { towerBoard: board } }), selfPos: () => [10, 10], targetEntity: id => { calls.push(id); target = mobs.find(m => m[0] === id); }, net: { serverNow: () => now } };
  const ctx = { G: () => g, Date: { now: () => now }, Math, S: { dead: false }, PAUSED: false, LIFE_ONLY: false, dodgeBusy: () => false, currentTarget: () => target, liveMonsters: () => mobs, cheb: (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])), MAGE_HIT_R: 15, log: m => logs.push(m), autoOn: () => calls.push("auto"), dodgeServerNow: x => x.net.serverNow() };
  vm.createContext(ctx);
  vm.runInContext(s.slice(a, b) + ";this.tick=towerTargetTick;", ctx);
  ctx.tick(); now = 3000; ctx.tick(); assert.equal(calls.length, 0, "waits 4s");
  now = 4100; ctx.tick(); assert.deepEqual(calls, [1, "auto"], "nearest mob");
  board.chiefs = [{ id: 50, exposedUntil: now + 5000 }]; now += 500; ctx.tick(); assert.deepEqual(calls.slice(2), [50, "auto"], "exposed chief focus");
  now += 2000; ctx.tick(); assert.equal(calls.length, 4, "already on chief");
  // 兩隻首領：沒有破綻時打沒在減傷的那隻；之後換成另一隻露破綻就換過去
  mobs.push([51, 1, 16, 10, 0, 100]);
  board.chiefs = [{ id: 50, shielded: true, percent: 80 }, { id: 51, percent: 90 }]; now += 2000; ctx.tick(); assert.deepEqual(calls.slice(4), [51, "auto"], "unshielded chief");
  now += 2000; ctx.tick(); assert.equal(calls.length, 6, "stays on same chief");
  board.chiefs = [{ id: 50, exposedUntil: now + 4000, percent: 80 }, { id: 51, shielded: true, percent: 90 }]; now += 100; ctx.tick(); assert.deepEqual(calls.slice(6), [50, "auto"], "switch to exposed");
  board.chiefs = [{ id: 51, percent: 70 }, { id: 50, percent: 70 }]; target = mobs[0]; now += 2000; ctx.tick(); assert.deepEqual(calls.slice(8), [50, "auto"], "tie → lower id, overrides plain mob");
}
console.log("PASS tower target: 4s no-target → nearest, exposed chief focus; tower dodge: venom/meteor/rock circles, fan/breath sectors, lanes, lightning-on-self skipped, clock skew, desktop+Android");

// 1.1.25：遊戲 v1.3.5519（製作裝備帶製作者名字、國戰戰場、接點改名）與安卓特殊副本的離線測試：node tools/test-game-v5519.cjs [boot 檔 session 檔]
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict"), cp = require("child_process");
const project = path.resolve(__dirname, ".."), J = (x) => JSON.parse(JSON.stringify(x));
const verOf = (b) => JSON.parse(fs.readFileSync(path.join(project, b, "manifest.json"))).version;
const read = (b, f) => fs.readFileSync(path.join(project, b, verOf(b), f), "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
(async () => {
  const OLD = "i=H(n[0]),a=i&&xi(i.wearAble)>0,o=S(n),s=ne(n[0]),c=s?`獨特`:o===3?`傳說`:o===4?`史詩`:ma[o],l=Bn(n[0])||ar(n[0]),u=$de(n[0]),d=l?`x`:1,f=Hr(n),p=f>0&&(r)";
  const NEW = "i=W(n[0]),a=i&&vo(i.wearAble)>0,s=rr(n),c=ds(n[0]),l=c?`獨特`:s===3?`傳說`:s===4?`史詩`:T[s],u=o(n[0])||Hn(n[0]),d=ape(n[0]),f=u?`x`:1,p=oe(n),m=p>0&&(r)";
  const { patchBoot } = require(path.join(project, "content", verOf("content"), "game-patch.js"));
  const defs = JSON.parse(read("android/content", "patch-finders.json"));
  const android = (code) => { const o = {}; for (const f of defs) for (const re of f.res || [f.re]) { const m = code.match(new RegExp(re)); if (m) { f.keys.forEach((k, i) => (o[k] = m[i + 1])); break; } } return o; };
  const want = { old: ["xi", "S", "ne", "ma", "Hr"], now: ["vo", "rr", "ds", "T", "oe"] }, keys = ["wearSlots", "rarityOf", "uniqueOf", "rarityNames", "gradeOf"];
  for (const f of [(c) => patchBoot(c).found, android]) {
    assert.deepEqual(keys.map((k) => f(OLD)[k]), want.old); assert.deepEqual(keys.map((k) => f(NEW)[k]), want.now);
    assert.equal(f("function Yre({where:e,index:t,stack:n,label:r,active:i,upgrade:o,picked:s,dim:c").itemSlot, "Yre");
  }
  if (process.argv.length > 2) {
    const code = process.argv.slice(2).map((p) => fs.readFileSync(p, "utf8")), d = Object.assign({}, ...code.map((c) => patchBoot(c).found)), a = Object.assign({}, ...code.map(android));
    for (const k of [...keys, "itemSlot", "sellCheck", "fuseCandidates", "breathWalkable", "breathLimits", "targetEntity"]) assert.ok(d[k] && a[k], "新版遊戲接不到 " + k);
    console.log("PASS 新版遊戲檔：電腦與安卓接點都在");
  }
  for (const base of ["content", "android/content"]) {
    const src = read(base, "game-hook.js");
    const parse = vm.runInNewContext(cut(src, "  const STACK_MAX", "\n  const ") + "\n" + cut(src, "  const parseStack", "\n") + "\nparseStack");
    const crafted = [6003, 100, 100, 0, 0, 33, 1, 2, 3, 4, ...Array(12).fill(4294967295)], sig = JSON.stringify(crafted);
    assert.equal(crafted.length, 22); assert.ok(sig.length < 300); assert.deepEqual(J(parse(sig)), crafted, "有製作者名字的裝備要讀得到");
    assert.equal(parse(JSON.stringify(Array(33).fill(1))), null); assert.equal(parse("[1,\"x\"]"), null);
    const tick = cut(src, "  async function autoTick() {", "  setInterval(autoTick");
    assert.ok(tick.indexOf("if (warIn()) return;") > 0 && tick.indexOf("if (warIn()) return;") < tick.indexOf("reviveNow"), "戰場裡不能替玩家復活回城");
    const war = (m) => vm.runInNewContext(cut(src, "  function warIn() {", "\n") + ";warIn()", { roomMetaNow: () => m });
    assert.equal(war({ borderWar: true }), true); assert.equal(war({ name: "x" }), false); assert.equal(war(null), false);
  }
  const comp = read("content", "companion.js"); assert.ok(!/item\.length (<=|>) 20/.test(comp), "對話的裝備長度上限");
  // 安卓特殊副本：指令通道、塔開始前檢查、回合接線
  const src = read("android/content", "game-hook.js"), tick = cut(src, "  async function autoTick() {", "  setInterval(autoTick");
  const at = (s) => { const i = tick.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("await wbTick()") < at("await towerTick()") && at("await towerTick()") < at("if (breathRepeat) return;") && at("if (breathRepeat) return;") < at("await treasureTick()") && at("await treasureTick()") < at("await supplyRun(sup)"));
  for (const bad of ["treasureJob) return { error", "TEAM) return { error", "breathRepeat || inBreath()) return { error"]) assert.ok(cut(src, "  async function towerStart(", "  async function towerStop(").includes(bad), bad);
  const calls = [], rec = (n, r = { ok: true }) => (...a) => (calls.push([n, ...a]), r);
  const w = { listeners: [], addEventListener: (t, f) => w.listeners.push(f), __rajaPetTower: { status: rec("ts", { in: false }), quota: async () => ({ open: true }), start: rec("tower"), stop: rec("tstop") }, __rajaPetBreath: { enter: rec("breath"), stop: rec("bstop"), quota: async () => ({ boxes: 4 }) } };
  vm.runInNewContext(read("android/content", "mobile-game.js"), { window: w, location: {}, Promise });
  w.listeners[0]({ source: w, data: { __rajaPet: { status: "ingame", breath: { inside: false } } } });
  const call = (method, args) => w.__rajaMobile.call({ method, args });
  assert.deepEqual(J(await call("forge.get", { dungeon: "status" })), { dungeon: { tower: { in: false }, breath: { inside: false }, ready: true } });
  assert.deepEqual(J(await call("forge.get", { dungeon: "quota" })), { tower: { open: true }, breath: { boxes: 4 } });
  calls.length = 0;
  await call("forge.run", { dungeon: "tower.start", diff: 2, floor: 6, until: 10, role: "leader" }); await call("forge.run", { dungeon: "tower.stop" });
  await call("forge.run", { dungeon: "breath.enter", diff: 1, repeat: true }); await call("forge.run", { dungeon: "breath.stop" });
  assert.deepEqual(J(calls), [["tower", { role: "solo", size: 1, diff: 2, floor: 6, until: 10 }], ["tstop"], ["breath", 1, true], ["bstop"]]);
  await assert.rejects(call("forge.run", { dungeon: "x" }));
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, "test-tower.cjs"), "android/content"], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); console.log(r.stdout.trim());
  console.log("ALL PASS test-game-v5519");
})().catch((e) => { console.error(e); process.exit(1); });

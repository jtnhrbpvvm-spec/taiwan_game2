// 1.1.16：藏寶圖頁「拉進隊伍」— 已經同一隊只是隊長是另一隻就轉隊長不重組；隊員同時離舊隊、隊長遇 PARTY_IN 會重邀（node tools/test-treasure-party.cjs）
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..", "content");
const ver = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
const main = fs.readFileSync(path.join(root, ver, "main.js"), "utf8");
const hook = fs.readFileSync(path.join(root, ver, "game-hook.js"), "utf8");
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + 1); assert.ok(a > 0 && b > a, "找不到 " + from); return src.slice(a, b); };
const handler = cut(main, 'ipcMain.handle("tower:treasureParty"', "let treasureChain=null;");

function setup(party) {
  const pets = new Map(), calls = [];
  const fake = (id, name) => ({ accountId: id, logs: [], xfer: [],
    info: { accountId: id, name, status: "ingame", party },
    teamInfo() { return this.info; }, log(t) { this.logs.push(t); },
    partyTransfer(n) { this.xfer.push(n); return {}; },
    async treasureParty(op) { calls.push([name, op.act]); return { ok: true }; } });
  pets.set("A", fake("A", "甲")); pets.set("B", fake("B", "乙")); pets.set("C", fake("C", "丙"));
  let h;
  const ctx = { pets, Promise, Set, Map, Array, Object, JSON, String, console, fromTower: () => true,
    teamSlot: () => ({ current: null, pending: null }), teamIds: (t) => t ? [t.leaderId, ...(t.memberIds || [])] : [],
    ipcMain: { handle: (n, f) => { h = f; } } };
  vm.runInNewContext(handler, ctx);
  return { pets, calls, run: (l, m) => h({}, l, m) };
}

(async () => {
  // 三隻都在丙（祭司）的隊伍，選甲當隊長：叫丙轉隊長，不離隊重組
  let t = setup({ leader: "丙", members: ["甲", "乙", "丙"] });
  let r = await t.run("A", ["B", "C"]);
  assert.equal(r.ok, true); assert.equal(r.already, true);
  assert.equal(t.pets.get("C").xfer.join(), "甲"); assert.equal(t.calls.length, 0, "不能跑建隊／離隊");
  // 已經是隊長
  t = setup({ leader: "甲", members: ["甲", "乙", "丙"] });
  r = await t.run("A", ["B", "C"]); assert.equal(r.already, true); assert.equal(t.calls.length, 0);
  // 不在同一隊：隊員和隊長同時動（隊員先開始離隊等邀請）
  t = setup(null);
  r = await t.run("A", ["B", "C"]); assert.equal(r.ok, true);
  assert.deepEqual(t.calls.map((c) => c.join(":")), ["乙:join", "丙:join", "甲:lead"]);
  console.log("PASS main：同一隊只轉隊長；不同隊時隊員同時離隊等邀請");

  // game-hook lead：PARTY_IN 隔一下重邀
  const fn = cut(hook, "  async function treasureParty(op) {", "  /** 有藏寶圖正在打或要打");
  const st = { party: { leader: "甲", members: [["甲"]] } }, logs = [];
  let inParty = 2; // 乙前兩次還在舊隊伍
  const sent = [];
  const ctx = { console, Promise, Array, Set, JSON, TEAM: null, AUTO: null, S: { status: "ingame" },
    G: () => ({ state: () => st }), myName: () => "甲", inBreath: () => false, towerIn: () => false, towerJob: null,
    sleep: async () => {}, randMs: () => 0, waitFor: async (f) => f(), log: (t) => logs.push(t), errText: (e) => (e && e.message) || String(e),
    partyReq: async (b) => { sent.push(b); if (b.act === "invite" && b.name === "乙" && inParty-- > 0) throw new Error("PARTY_IN"); return {}; } };
  vm.runInNewContext(fn + "\nthis.f=treasureParty;", ctx);
  const res = await ctx.f({ act: "lead", names: ["乙", "丙"] });
  assert.equal(res.ok, true); assert.equal([...res.invited].sort().join(), "丙,乙".split(",").sort().join());
  assert.equal(sent.filter((b) => b.name === "乙").length, 3, "乙要重邀到成功");
  assert.ok(!logs.some((l) => /沒成功/.test(l)), "重邀成功不報錯");
  console.log("PASS game-hook：PARTY_IN 重邀");
  console.log("ALL PASS test-treasure-party");
})().catch((e) => { console.error(e); process.exit(1); });

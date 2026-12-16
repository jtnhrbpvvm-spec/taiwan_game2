// 回到主城喝藥補滿（game-hook.js topUpInTown）離線測試：node tools/test-town-topup.cjs
// 慢慢回的藥水要等回完才喝下一瓶；MP 很少的職業缺三成以上照喝；缺一點點不浪費；autoTick 進城就補。
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const project = path.resolve(__dirname, "..");
const version = JSON.parse(fs.readFileSync(path.join(project, "content/manifest.json"))).version;
const src = fs.readFileSync(path.join(project, "content", version, "game-hook.js"), "utf8");
const a = src.indexOf("  async function topUpInTown("), b = src.indexOf("\n  }\n", a) + 4;
const fn = src.slice(a, b);
assert.ok(/if \(S\.town && !S\.dead && !LIFE_ONLY\) \{\s*const key = JSON\.stringify/.test(src), "autoTick 進城沒有先喝藥");
const potions = { selection: () => 0, types: { hp: [[4009, "高級"]], mp: [[4008, "中級"], [4010, "高級"]] }, count: ({ bag }, id) => bag.filter((s) => s && s[0] === id).reduce((n, s) => n + (s[1] || 1), 0) };
async function run(c, opts = {}) {
  const used = [], logs = [];
  let now = 0;
  const ctx = { S: { town: true, dead: false, character: c }, AUTO: { supply: {} }, potions, logs, used, console, JSON, Map, Math,
    G: () => ({ net: { request: async (r) => { used.push(r.from); const id = ctx.bag[r.from][0]; const heal = id === 4009 ? 9600 : id === 4010 ? 600 : 400;
      const k = id === 4009 ? "hp" : "mp", mk = k === "hp" ? "maxHp" : "maxMp";
      // 慢慢回：分 4 次
      for (let i = 1; i <= 4; i++) setTimeout(() => { c[k] = Math.min(c[mk], c[k] + heal / 4); }, i * 100);
      return { op: "ok" }; } }, store: {}, invView: () => ({}), potionChoices: { hp: [{ itemNo: 4009, healHp: 9600 }], mp: [{ itemNo: 4008, healMp: 400 }, { itemNo: 4010, healMp: 600 }] } }),
    invNow: () => ({ bag: ctx.bag }), bag: opts.bag || [[4009, 50], [4008, 5], [4010, 5]],
    timed: (p) => p, errText: String, log: (t) => logs.push(t), randMs: () => 0, townTopKey: "", townArrivedAt: 0, roomMetaNow: () => ({ id: 1 }),
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 60))),
    waitFor: async (f, ms) => { for (let t = 0; t < ms; t += 20) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return f(); } };
  vm.createContext(ctx); vm.runInContext(fn + ";this.t=topUpInTown;", ctx);
  await ctx.t("回到主城");
  return { used, logs, c };
}
(async () => {
  let r = await run({ hp: 150000, maxHp: 150000, mp: 46, maxMp: 130 });
  assert.equal(r.used.length, 1, "MP 少的劍士：缺 84／130 照喝一瓶，慢慢回也只喝一瓶");
  assert.equal(r.c.mp, 130);
  r = await run({ hp: 135000, maxHp: 150000, mp: 130, maxMp: 130 });
  assert.equal(r.used.length, 2, "HP 缺 15000：等第一瓶回完才喝第二瓶（不會一口氣喝很多瓶）");
  r = await run({ hp: 148000, maxHp: 150000, mp: 125, maxMp: 130 });
  assert.equal(r.used.length, 0, "只缺一點點不喝");
  console.log("PASS town top-up: slow potions wait, low-MP class fills, tiny gaps skipped, autoTick hook");
})().catch((e) => { console.error(e); process.exit(1); });

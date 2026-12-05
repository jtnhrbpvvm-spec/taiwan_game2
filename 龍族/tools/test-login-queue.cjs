// 登入排隊（遊戲 v1.3.4238 起分流滿了要排隊）：排隊中不可當成「還沒登入」，不然主程式會清掉登入資料、開 Chrome，丟掉排隊位置（2026-12-05 實測）
// 用法：node tools/test-login-queue.cjs（在 龍族 資料夾）
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const root = path.join(__dirname, "..");
const base = path.join(root, process.env.RAJA_TEST_ANDROID ? "android/content" : "content");
const version = process.env.RAJA_TEST_VERSION || JSON.parse(fs.readFileSync(path.join(base, "manifest.json"))).version;
const src = fs.readFileSync(path.join(base, version, "game-hook.js"), "utf8");
const code = src.replace("// ---------- 掛 WebSocket ----------", "globalThis.testHook={S,onMessage};\n// ---------- 掛 WebSocket ----------");
assert.notEqual(code, src, "找不到掛 WebSocket 的位置");

let timers = [];
const memory = new Map(), localStorage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) };
const window = { RajaPotionSupply: {}, localStorage, addEventListener() {}, postMessage() {}, WebSocket: class {} };
const ctx = { window, localStorage, Date, TextDecoder, location: { origin: "https://fixture.invalid" }, console,
  setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout(id) { if (timers[id - 1]) timers[id - 1].fn = null; }, setInterval() {} };
vm.runInNewContext(code, ctx);
const { S, onMessage } = ctx.testHook;
const runTimers = () => { const t = timers; timers = []; for (const x of t) x.fn?.(); };

// 重開後接回：hello → 伺服器回排隊位置（沒有 auth）
S.status = "connecting";
onMessage({ op: "hello" });
onMessage({ op: "loginPosition", ahead: 12, total: 14, line: 5, etaSec: 377 });
runTimers(); // hello 後 6 秒的「還沒登入」判斷
assert.equal(S.status, "queue", "排隊中不能被 hello 計時改成 login");
assert.equal(S.queue.ahead, 12); assert.equal(S.queue.total, 14); assert.equal(S.queue.line, 5); assert.equal(S.queue.eta, 377);

// 排到了：auth 帶角色 → ingame，清掉排隊資料
onMessage({ op: "loginPosition", ahead: 0, total: 9, line: 5 });
assert.equal(S.queue.ahead, 0);
onMessage({ op: "auth", character: { name: "渾沌之影", level: 105 } });
assert.equal(S.status, "ingame"); assert.equal(S.queue, null);

// 排太久（30 分鐘）或玩家離開隊列：回到「還沒登入」
S.status = "connecting";
onMessage({ op: "loginPosition", ahead: 3, total: 5, line: 2 });
onMessage({ op: "error", code: "QUEUE_EXPIRED" });
assert.equal(S.status, "login"); assert.equal(S.queue, null);

// 排隊中斷線：算斷線（遊戲會自己重連、重新排）
S.status = "connecting";
onMessage({ op: "loginPosition", ahead: 3, total: 5, line: 2 });
assert.equal(S.status, "queue");

// 沒有排隊的一般流程不變：hello 後 6 秒沒有 auth → login
S.status = "connecting"; S.queue = null;
onMessage({ op: "hello" });
runTimers();
assert.equal(S.status, "login");

console.log("test-login-queue: OK", version);

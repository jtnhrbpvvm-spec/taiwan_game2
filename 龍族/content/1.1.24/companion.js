"use strict";
const { app, BrowserWindow, Menu, Tray, screen, globalShortcut, shell, Notification, nativeImage, session } = require("electron");
const { patchBoot } = require("./game-patch");
const fs = require("fs");
const path = require("path");
const art = require("./art.json");
const { loginWithBrowser, findBrowser } = require("./login-browser");
const accounts = require("./accounts");
const potions = require("./potion-supply");
const codex = require("./codex-data");
const statAlloc = require("./stat-alloc");
const { cleanRules, cleanSell } = require("./sell-rules");
const { spawn } = require("child_process");
const vpn = require("./vpn");

const GAME_ORIGIN = "https://play.17raja.com";
const GAME_URL = GAME_ORIGIN + "/";
// 每個帳號各自一份遊戲資料（登入、遊戲設定）和登入用的 Chrome 設定檔，換帳號不會互相蓋掉。
// 沒指定帳號（0.1 版留下來的登入）用原本的 persist:raja 和 login-browser
const partitionOf = (id) => (id ? `persist:raja-acct-${id}` : "persist:raja");
const loginDirOf = (id) => path.join(app.getPath("userData"), id ? `login-browser-${id}` : "login-browser");
const TOGGLE_KEY = "Control+Alt+R"; // 叫出／藏起遊戲視窗
const CLICK_THROUGH_KEY = "Control+Alt+P"; // 專注模式（桌寵不擋滑鼠）
const PET_STRIP_HEIGHT = 300;
const GAME_WIDTH = 1280;
const GAME_HEIGHT = 760;
const LOGIN_WAIT_MS = 8000; // 載入後這麼久還是「還沒登入」，就把遊戲叫出來讓玩家登入
const NO_STATE_WAIT_MS = 30000; // 載入後這麼久都沒收到任何狀態（遊戲沒連上），也叫出來
const GAME_RETRY_MS = 30000;
const ASSET_KEEP_MS = 7 * 24 * 60 * 60 * 1000; // 角色圖在本機留 7 天
const SIZE_CHOICES = [60, 80, 100, 130, 160, 200];
const MAX_LOOT_SHOWN = 4;
const patchedSessions = new WeakSet();
let bootPatch;


// 每隻桌寵擁有自己的視窗、遊戲 Session、登入流程、角色外觀、事件與自動設定。
module.exports = function createCompanion({ accountId = null, slot = 0, onChange, onClose, managerMenu, onTeamLog, openTeam, openTraining }) {
  const events = new Map(), handlers = new Map();
  const ipcMain = { on: (name, fn) => events.set(name, fn), handle: (name, fn) => handlers.set(name, fn) };
  const currentAccount = () => accountId;
  const gameSession = () => session.fromPartition(partitionOf(accountId));
  // 這個帳號有設 VPN／指定網卡就先開好轉接、讓遊戲視窗走它；沒設就直連。開不起來不改走直連（會撞到別隻的 IP），交給重試。
  let proxyApplied = ""; // Session 的代理不會存檔，重開都是直連
  async function readyNetwork() {
    const spec = accountId ? accounts.netSpec(accountId) : null;
    const proxy = spec ? await vpn.start(accountId, spec, (t) => notice(t)) : "";
    if (proxy !== proxyApplied) {
      const ses = gameSession();
      await ses.setProxy(proxy ? { mode: "fixed_servers", proxyRules: proxy } : { mode: "direct" });
      await ses.closeAllConnections?.();
      if (proxy) logGame(`這隻桌寵走 ${accounts.find(accountId)?.vpn || "VPN"}`);
      proxyApplied = proxy;
    }
    return proxy;
  }
  const accountLabel = () => { const a = accounts.find(accountId); return a ? a.label || a.username : "舊的登入"; };
let petWin;
let petHidden = false; // 只控制桌面娃娃；遊戲視窗、連線及練功設定都不變。
let quitting = false;
let clickThrough = false;
let petInteractive = false;
const game = { win: undefined, shown: false, loading: false, failures: 0, retryTimer: undefined, loadedAt: 0, asked: false, state: undefined, lastState: undefined };

// ── 設定 ──────────────────────────────────────────────────

const settingsFile = () => path.join(app.getPath("userData"), accountId ? `pet-settings-${accountId}.json` : "pet-settings.json");
// 藥水一格最多疊 100 萬（遊戲 jm=1e6）；2026-12-17 祭司實測完全魔力回復藥水 6528＋3500＝10028 同一格
const POTION_MAX = 1000000;
// 自動補給、自動合成的設定（設定視窗 ui/auto.html）。預設全部關閉；門檻填 0＝不看這一種
const DEFAULT_AUTO = {
  supply: { enabled: false, town: "", huntMap: "", hpItem: 0, mpItem: 0, hpMin: 0, hpTo: 0, mpMin: 0, mpTo: 0, ammoMin: 0, ammoTo: 0 },
  fuse: [{ enabled: false, count: 5 }, { enabled: false, count: 5 }, { enabled: false, count: 5 }],
  // 自動復活：倒下後回主城念咒語復活；supply＝復活後照「自動補給」的設定買藥，再回練功地圖
  revive: { enabled: false, supply: true, rest: true, wait: false }, // wait＝先等祭司復活 3 分鐘
  // 自動修理損壞的裝備（遊戲 beta-v1.2.2989 起強化失敗會損壞）：買同名裝備當材料修，買不到就不管那件
  repair: { enabled: true },
  // 每天自動公會簽到（有公會、今天還沒簽才簽）
  guild: { checkin: true },
  // 世界王出來就優先前往（停止練功除外）
  worldBoss: { enabled: true },
  // 自動分解（遊戲 beta-v1.2.2989 背包「分解」）：背包剩 freeSlots 格以下就把普通裝拆成強化素材
  // rarities＝[普通, 稀有, 高級, 史詩, 獨特] 要不要拆；parts＝武器／防具／飾品（跟遊戲分解視窗一樣）；設定在分解視窗 ui/dismantle.html
  dismantle: { enabled: false, freeSlots: 10, rarities: [true, false, false, false], parts: { weapon: true, armor: true, acc: true } },
  // 自動配點：有可分配點數就照 ratio（{int:6, wsps:3, con:1}）分，見 stat-alloc.js
  // target＝小百科指定的目標裝備 { itemNo, setAt }：先配到剛好能用它（不管 enabled），達成就清掉；history＝以前的目標紀錄
  alloc: { enabled: false, ratio: {}, target: null, history: [] },
  // 自動販售（這隻自己的規則）：useGlobal＝也套用「全部桌寵」的規則；背包剩 freeSlots 格以下就回城賣；sellPrecious＝稀有、強化等貴重的也賣
  sell: { enabled: false, rules: [], useGlobal: true, freeSlots: 10, sellPrecious: false },
  // 生活技能：在主城練製作技能（ui/life.html）。mode "best"＝只做目前最高等級能做的、"recipe"＝指定配方；count 0＝一直做
  life: { enabled: false, skill: 0, mode: "best", recipe: 0, count: 0, buy: false, chain: true },
};
// 要記的遊戲掛機設定（localStorage 的鍵），跟 game-preload.js 一樣
const PREF_RE = /^idle:(upkeep|autoPotion|autoMpPotion|potionPriority|junk:.+|tracked-affixes:.+|tracked-items:.+|skillsets:.+|sound|soundVolume|music|musicVolume|graphics|effects|shake)$/;
let settings = { size: 100, stay: false, gameBounds: undefined, autoStart: false, auto: DEFAULT_AUTO };
const num = (v, min, max) => Math.max(min, Math.min(max, Math.floor(Number(v)) || 0));
// ── 生活技能 ──
function cleanLife(l) {
  // 製作技能或採集技能（採礦、伐木…，2026-11-23 加）
  const gather = codex.gatherSkills.some((s) => s.skill === l?.skill);
  const skill = gather || codex.craftSkills.some((s) => s.skill === l?.skill) ? l.skill : codex.craftSkills[0].skill;
  const recipe = codex.recipes.find((r) => r[0] === l?.recipe && r[3] === skill) ? l.recipe : 0;
  return { enabled: !!l?.enabled && (gather || l?.mode !== "recipe" || recipe > 0), skill, mode: l?.mode === "recipe" ? "recipe" : "best", recipe, count: num(l?.count, 0, 100000), buy: !!l?.buy, chain: l?.chain !== false, useUp: !!l?.useUp, fuse: l?.fuse !== false };
}

// ── 配點目標（小百科「設為配點目標」）──
const HISTORY_MAX = 30;
const codexItem = (no) => codex.items.find((i) => i.no === Number(no));
const time = (t) => (Number.isFinite(t) && t > 0 ? Math.floor(t) : 0);
function cleanTarget(t) {
  const it = t && codexItem(t.itemNo);
  return it ? { itemNo: it.no, setAt: time(t.setAt) || Date.now() } : null;
}
function cleanHistory(h) {
  const it = h && codexItem(h.itemNo);
  if (!it || !["done", "canceled", "replaced"].includes(h.result)) return null;
  return { itemNo: it.no, name: it.name, setAt: time(h.setAt), endAt: time(h.endAt), result: h.result };
}
/** 目前目標結束（達成、取消、換別件），記到紀錄最前面。 */
function endTarget(result) {
  const t = settings.auto.alloc.target;
  if (!t) return;
  const it = codexItem(t.itemNo);
  settings.auto.alloc.history = [{ itemNo: t.itemNo, name: it?.name || String(t.itemNo), setAt: t.setAt, endAt: Date.now(), result }, ...settings.auto.alloc.history].slice(0, HISTORY_MAX);
  settings.auto.alloc.target = null;
}
function setAllocTarget(itemNo) {
  const it = itemNo == null ? null : codexItem(itemNo);
  if (itemNo != null && !it) return { error: "找不到這件裝備" };
  const ch = game.state?.auto?.char;
  if (it && ch && it.classes && !it.classes.includes(ch.classId)) return { error: "這件裝備你的職業不能用，不能設成目標" };
  if (it && ch && statAlloc.targetShort(codex, it, ch).overCap.length) return { error: "這件裝備要求的能力超過你目前職業、轉職的上限，配點配不到" };
  if (settings.auto.alloc.target?.itemNo === it?.no) return {};
  endTarget(it ? "replaced" : "canceled");
  if (it) {
    settings.auto.alloc.target = { itemNo: it.no, setAt: Date.now() };
    logGame(`配點目標：${it.name}`);
  }
  saveSettings();
  sendAuto();
  checkAllocTarget();
  return {};
}
/** 角色能力已經夠用目標裝備（能力類條件都滿足）：記成達成、清掉目標、冒泡說一聲。 */
function checkAllocTarget() {
  const t = settings.auto.alloc.target, ch = game.state?.auto?.char;
  const it = t && codexItem(t.itemNo);
  if (!it || !ch || !Array.isArray(ch.ab)) return;
  if (statAlloc.targetShort(codex, it, ch).total > 0) return;
  endTarget("done");
  saveSettings();
  sendAuto();
  notice(`配點目標達成：能力已經夠用「${it.name}」了`);
  logGame(`配點目標達成：${it.name}`);
}
function allocInfo() {
  const a = settings.auto.alloc, ch = game.state?.auto?.char;
  const it = a.target && codexItem(a.target.itemNo);
  return {
    target: it ? { itemNo: it.no, name: it.name, setAt: a.target.setAt, ...(ch ? { short: statAlloc.targetShort(codex, it, ch) } : {}) } : null,
    history: a.history,
    enabled: a.enabled,
  };
}

function cleanDismantle(d) {
  const r = Array.isArray(d?.rarities) ? d.rarities : [true, false, false, false];
  return {
    enabled: !!d?.enabled, freeSlots: num(d?.freeSlots ?? 10, 0, 90),
    rarities: [0, 1, 2, 3, 4].map((i) => !!r[i]), // 4＝獨特（1.1.21）
    parts: { weapon: d?.parts?.weapon !== false, armor: d?.parts?.armor !== false, acc: d?.parts?.acc !== false },
    precious: !!d?.precious, // 1.1.20：貴重的（+強化、升階、★／滿值詞綴…）也分解
  };
}
/** 設定視窗送來的值不能全信，整理成合法的數字。 */
function cleanAuto(a) {
  const s = a?.supply ?? {};
  return {
    supply: {
      enabled: !!s.enabled,
      town: typeof s.town === "string" ? s.town.slice(0, 40) : "",
      huntMap: typeof s.huntMap === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s.huntMap) ? s.huntMap : "",
      huntRoom: s.huntRoom?.kind === "private" ? { kind: "private", tier: num(s.huntRoom.tier, 0, 3) } : { kind: "public" },
      huntBossFirst: s.huntBossFirst === true,
      huntBossMap: typeof s.huntBossMap === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s.huntBossMap) ? s.huntBossMap : "",
      huntMob: num(s.huntMob, 0, 999999), // 指定怪物（遊戲怪物編號，0＝不指定）
      huntMobMap: typeof s.huntMobMap === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s.huntMobMap) ? s.huntMobMap : "",
      hpItem: potions.selection("hp", s.hpItem), mpItem: potions.selection("mp", s.mpItem),
      hpMin: num(s.hpMin, 0, POTION_MAX), hpTo: num(s.hpTo, 0, POTION_MAX),
      mpMin: num(s.mpMin, 0, POTION_MAX), mpTo: num(s.mpTo, 0, POTION_MAX),
      ammoMin: num(s.ammoMin, 0, POTION_MAX), ammoTo: num(s.ammoTo, 0, POTION_MAX),
    },
    fuse: [0, 1, 2].map((i) => ({ enabled: !!a?.fuse?.[i]?.enabled, count: num(a?.fuse?.[i]?.count ?? 5, 5, 96) })),
    // 使用者 2026-12-06：自動合成時優先把指定的身上裝備（裝備格 slot）提升稀有度到 target（1 稀有 2 高級 3 史詩）
    // 1.0.86 起可以選背包裡的裝備（bag＝true、slot＝背包格）；sig＝選的時候那件的內容，背包整理換了格子時用來找回同一件
    fusePriority: { enabled: !!a?.fusePriority?.enabled, bag: !!a?.fusePriority?.bag, slot: num(a?.fusePriority?.slot, 0, a?.fusePriority?.bag ? 999 : 20),
      target: num(a?.fusePriority?.target ?? 3, 1, 3) || 3,
      sig: typeof a?.fusePriority?.sig === "string" ? a.fusePriority.sig.slice(0, 300) : "", name: typeof a?.fusePriority?.name === "string" ? a.fusePriority.name.slice(0, 80) : "" },
    weeklyBuy: { enabled: a?.weeklyBuy?.enabled === true, items: [...new Set((Array.isArray(a?.weeklyBuy?.items) ? a.weeklyBuy.items : [1046,10058,10059]).filter(n => Number.isInteger(n) && n > 0 && n < 100000))].slice(0,16) },
    mail: { enabled: a?.mail?.enabled !== false, del: true },
    revive: { enabled: !!a?.revive?.enabled, supply: a?.revive?.supply !== false, spot: a?.revive?.spot !== false, rest: a?.revive?.rest !== false, wait: a?.revive?.wait === true },
    repair: { enabled: a?.repair?.enabled !== false },
    guild: { checkin: a?.guild?.checkin !== false },
    worldBoss: { enabled: a?.worldBoss?.enabled !== false, crowd: a?.worldBoss?.crowd === true }, // crowd＝練功時往怪多的地方前進
    dismantle: cleanDismantle(a?.dismantle),
    sell: cleanSell(a?.sell),
    life: cleanLife(a?.life),
    alloc: {
      enabled: !!a?.alloc?.enabled,
      ratio: Object.fromEntries(codex.statKeys.map((k) => [k, num(a?.alloc?.ratio?.[k], 0, 100)]).filter(([, v]) => v > 0)),
      target: cleanTarget(a?.alloc?.target),
      history: (Array.isArray(a?.alloc?.history) ? a.alloc.history : []).map(cleanHistory).filter(Boolean).slice(0, HISTORY_MAX),
    },
  };
}
function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch {}
  if (!SIZE_CHOICES.includes(settings.size)) settings.size = 100;
  settings.auto = cleanAuto(settings.auto);
  settings.gamePrefs = cleanPrefs(settings.gamePrefs);
}
function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 1));
  } catch {}
}

function logGame(text) {
  const line = `[${accountId || "舊的登入"}] ${new Date().toLocaleString("zh-TW", { hour12: false })} ${text}\n`;
  console.log(line.trim());
  try {
    const file = path.join(app.getPath("userData"), "game-log.txt");
    if (fs.existsSync(file) && fs.statSync(file).size > 200 * 1024) fs.writeFileSync(file, fs.readFileSync(file, "utf8").slice(-100 * 1024));
    fs.appendFileSync(file, line);
  } catch {}
}

// ── 遊戲視窗 ──────────────────────────────────────────────

/** 跟一般 Chrome 一樣的 User-Agent（拿掉 Electron／程式名稱）：Cloudflare 人機驗證看到 Electron 比較容易判定成機器人。 */
function chromeUserAgent(ses) {
  return ses.getUserAgent().replace(/\s(?:Electron|raja-desktop-pet|龍族桌寵)\/\S+/g, "");
}

// 遊戲主程式（app/boot-*.js）載入時在最後加一行，把遊戲自己的傳送、買東西、合成函式接出來（game-patch.js）。
// 其他請求原封不動放行。只影響桌寵的遊戲視窗。
const BOOT_RE = /^https:\/\/play\.17raja\.com\/app\/(?:boot|session)-[\w-]+\.js(\?.*)?$/;
function installBootPatch(ses) {
  if (patchedSessions.has(ses)) return;
  patchedSessions.add(ses);
  const resolved = new Set();
  ses.protocol.handle("https", async (req) => {
    const pass = () => ses.fetch(req, { bypassCustomProtocolHandlers: true });
    if (req.method !== "GET" || !BOOT_RE.test(req.url)) return pass();
    const res = await pass();
    if (!res.ok) return res;
    const { code, found, missing } = patchBoot(await res.text());
    Object.keys(found).forEach(key => resolved.add(key));
    bootPatch = { found: resolved.size, missing: missing.filter(key => !resolved.has(key)) };
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(code, { status: res.status, headers });
  });
}

function createGame() {
  const ses = gameSession();
  ses.setUserAgent(chromeUserAgent(ses));
  installBootPatch(ses);
  // 之前裝過的 Service Worker、它存的主程式清掉（不然會直接用沒加料的舊檔，見 game-preload.js）
  ses.clearStorageData({ storages: ["serviceworkers", "cachestorage"] }).catch(() => {});
  const acct = currentAccount() && accounts.find(currentAccount());
  game.win = new BrowserWindow({
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    show: false,
    skipTaskbar: true,
    title: `桌寵，${acct ? acct.label || acct.username : "龍族"}`,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      session: ses,
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: false, // preload 要讀 game-hook.js
      preload: path.join(__dirname, "game-preload.js"),
    },
  });
  game.win.webContents.setAudioMuted(true);
  updateGameMenu();
  parkGame();
  game.win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    showGame(false);
  });
  // 最小化的視窗 Chromium 不畫畫面，當成藏起來
  game.win.on("minimize", () => {
    game.win.restore();
    showGame(false);
  });
  game.win.on("page-title-updated", (e) => e.preventDefault());
  game.win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  game.win.webContents.on("render-process-gone", (_e, d) => {
    if (quitting) return;
    logGame(`遊戲網頁當掉（${d.reason}），重新載入`);
    setTimeout(() => game.win && !game.win.isDestroyed() && loadGame(), 1000);
  });
  game.win.webContents.on("did-finish-load", () => {
    game.loadedAt = Date.now();
    game.asked = false;
    syncParked();
    sendAuto();
  });
  loadGame();
}

// 遊戲視窗上方：標題「桌寵，角色名(經驗%)」、選單列一個「停止練功／開始練功」按鈕（使用者 2026-11-23）
function gameTitle() {
  const s = game.state;
  const name = s?.character?.name || accountLabel();
  const pct = typeof s?.expPct === "number" ? `(${s.expPct.toFixed(2)}%)` : "";
  return `桌寵，${name}${pct}${settings.paused ? "　停止練功中" : trainMode() === "life" ? "　練生活技能" : ""}`;
}
function updateGameTitle() {
  if (!game.win || game.win.isDestroyed()) return;
  const t = gameTitle();
  if (game.win.getTitle() !== t) game.win.setTitle(t);
}
function updateGameMenu() {
  if (!game.win || game.win.isDestroyed()) return;
  // 使用者 2026-11-23：原本的「停止練功」鈕換成跟右鍵一樣的「停止目前所有動作」（停止戰鬥／停止生活技能／全部停止）；停著時多「開始練功」
  game.win.setMenu(Menu.buildFromTemplate([
    { label: "停止目前所有動作", submenu: stopMenuItems() },
    ...(settings.paused ? [{ label: trainMode() === "life" ? "▶ 開始練生活技能" : "▶ 開始練功", click: togglePause }] : []),
  ]));
  game.win.setAutoHideMenuBar(false);
  game.win.setMenuBarVisibility(true);
}
/** 停止練功：回主城待著，補給、組隊跟隨、販售等自動功能先停（倒下照樣復活）；開始練功：回練功區／隊伍打。記在設定裡，重開也一樣。 */
function togglePause() {
  settings.paused = !settings.paused;
  saveSettings();
  const what = trainMode() === "life" ? "練生活技能" : "練功";
  logGame(settings.paused ? "停止練功" : `開始${what}`);
  notice(settings.paused ? "停止練功，回主城休息" : `開始${what}`);
  updateGameMenu();
  updateGameTitle();
  sendAuto();
  onChange();
}

// 練功設定最上面三選一（使用者 2026-11-25：要練生活技能時一直被拉回練功地點）：
//   停止練功＝paused；打怪練功＝trainMode "hunt"（生活技能關掉）；練生活技能＝trainMode "life"（待在主城練，不回練功地圖、不跟組隊出門）
const trainMode = () => (settings.trainMode === "life" ? "life" : "hunt");
function setTrainMode(mode) {
  if (mode === "stop") { if (!settings.paused) togglePause(); return; }
  const wasPaused = !!settings.paused;
  settings.paused = false;
  settings.trainMode = mode;
  let needLife = false;
  if (mode === "hunt") {
    if (settings.auto.life.enabled) settings.auto.life = cleanLife({ ...settings.auto.life, enabled: false });
  } else {
    settings.auto.life = cleanLife({ ...settings.auto.life, enabled: true });
    needLife = !settings.auto.life.enabled; // 指定配方卻沒選配方：先去生活技能頁選
  }
  saveSettings();
  logGame(mode === "life" ? "切換：練生活技能" : "切換：打怪練功");
  notice(mode === "life" ? (needLife ? "練生活技能：先在生活技能頁選好要練的" : "練生活技能，回主城練") : (wasPaused ? "開始打怪練功" : "打怪練功（生活技能已關）"));
  updateGameMenu();
  updateGameTitle();
  sendAuto();
  onChange();
  if (needLife) openLife();
}

/** 右鍵「停止目前所有動作」：fight＝停止戰鬥（同「停止練功」：回主城休息、自動功能都停）；life＝關掉生活技能；all＝兩個都做。 */
function stopMenuItems() {
  return [
    { label: settings.paused ? "停止戰鬥（已停止，回主城休息中）" : "停止戰鬥（回主城休息）", enabled: !settings.paused, click: () => stopActions("fight") },
    { label: settings.auto.life.enabled ? "停止生活技能" : "停止生活技能（沒有在練）", enabled: !!settings.auto.life.enabled, click: () => stopActions("life") },
    { type: "separator" },
    { label: "全部停止", enabled: !settings.paused || !!settings.auto.life.enabled, click: () => stopActions("all") },
    { type: "separator" },
    { label: "要繼續：練功設定 → 勾「打怪練功」或「練生活技能」", enabled: false },
  ];
}
function stopActions(kind) {
  const done = [];
  if ((kind === "fight" || kind === "all") && !settings.paused) { settings.paused = true; done.push("戰鬥"); }
  if ((kind === "life" || kind === "all") && settings.auto.life.enabled) { settings.auto.life = cleanLife({ ...settings.auto.life, enabled: false }); done.push("生活技能"); }
  if (!done.length) return;
  saveSettings();
  logGame(`停止目前動作：${done.join("、")}`);
  notice(`已停止${done.join("、")}${done.includes("戰鬥") ? "，回主城休息" : ""}`);
  updateGameMenu();
  updateGameTitle();
  sendAuto();
  onChange();
}

async function loadGame() {
  if (offlineLifeHold) return; // 下線結果未明時，背景重試不得把角色重新開回遊戲。
  clearTimeout(game.retryTimer);
  game.loading = true;
  game.state = undefined;
  try {
    const win = game.win;
    if (quitting || !win || win.isDestroyed()) return;
    try { await readyNetwork(); } catch (e) { throw new Error(`指定的連線（VPN／網卡）沒接上：${e.message}`); }
    if (quitting || win.isDestroyed()) return;
    await win.loadURL(GAME_URL);
    game.failures = 0;
  } catch (e) {
    if (quitting || !game.win || game.win.isDestroyed()) return;
    logGame(`遊戲載入失敗，稍後再試：${e.message}`);
    game.retryTimer = setTimeout(loadGame, game.failures++ === 0 ? 2000 : GAME_RETRY_MS);
  } finally {
    game.loading = false;
  }
}

/** 藏起來＝停在螢幕外只露 1 像素、幾乎透明、滑鼠穿過，但還是「顯示中」的視窗（沒顯示的視窗 Chromium 會停掉畫面和計時器）。 */
function parkGame() {
  const area = screen.getPrimaryDisplay().workArea;
  const { width, height } = game.win.getBounds();
  game.win.setSkipTaskbar(true);
  game.win.setIgnoreMouseEvents(true);
  game.win.setFocusable(false);
  game.win.setOpacity(0.01);
  game.win.setBounds({ x: area.x - width + 1, y: area.y - height + 1, width, height });
  if (!game.win.isVisible()) game.win.showInactive();
}

/** 藏著而且已經進到遊戲才降低畫面格數；載入、登入的時候照常（遊戲載入進度是一格一格跑的，降格數會載很久）。 */
function syncParked() {
  const parked = !game.shown && game.state?.status === "ingame";
  // 藏著＝也開遊戲的「省電掛機」（畫面全停，比只降格數更省）；叫出遊戲視窗就關掉（使用者 2026-11-23）
  if (game.win && !game.win.isDestroyed()) game.win.webContents.executeJavaScript(`window.__rajaPetParked && __rajaPetParked(${parked}); window.__rajaPetPowerSave && __rajaPetPowerSave(${parked})`).catch(() => {});
}

function showGame(on) {
  if (!game.win || game.win.isDestroyed()) return;
  if (on === game.shown) {
    if (on) game.win.focus();
    return;
  }
  game.shown = on;
  game.autoShown = false;
  logGame(on ? "叫出遊戲視窗" : "藏起遊戲視窗");
  if (on) {
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(GAME_WIDTH, area.width - 40), height = Math.min(GAME_HEIGHT, area.height - 40);
    const at = settings.gameBounds ?? { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) };
    game.win.setBounds({
      x: Math.max(area.x, Math.min(at.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(at.y, area.y + area.height - height)),
      width, height,
    });
    game.win.setOpacity(1);
    game.win.setIgnoreMouseEvents(false);
    game.win.setFocusable(true);
    game.win.setSkipTaskbar(false);
    game.win.show();
    game.win.focus();
    if (game.win.webContents.isCrashed()) loadGame();
  } else {
    const { x, y } = game.win.getBounds();
    settings.gameBounds = { x, y };
    saveSettings();
    parkGame();
  }
  game.win.webContents.setAudioMuted(true);
  syncParked();
  sendAuto(); // 遊戲叫出來（玩家在看）時自動功能先停，藏回去再繼續
}

// ── 自動補給、自動合成 ────────────────────────────────────

const autoLog = []; // 最近的紀錄（設定視窗顯示）
// 組隊練功（main.js 的組隊視窗指定）：team＝{role:"leader",members,mapId,mapName}／{role:"member",leader}；teamLeave＝解散的時間（叫遊戲離隊一次）
// 只放在記憶體：重開桌寵就不再自動組隊
let team = null, teamLeave = 0;
// 不組隊自己打：{ id, mapId }，hook 看到新的 id 就去那張圖一次（只放記憶體）
let goHunt = null;
let nativeTarget=null,nativeTargetSeq=0;
function setNativeTarget(mapId,mob){if(!mapId)return;nativeTarget={id:String(Date.now())+":"+(++nativeTargetSeq),mapId,monsters:Array.isArray(mob)?mob:mob>0?[mob]:[]};}
// 指定交易（main.js 的物品欄視窗指定）：{ id, role:"give", to, items, gold } 或 { id, role:"take", from, count, gold, meet }
let trade = null;
// 「全部桌寵」的販售規則（main.js 管、存在 sell-global.json）：{ enabled, rules }
let sellGlobal = { enabled: false, rules: [] };
/** 這隻實際要用的販售規則＝自己的（有開）＋全部桌寵的（有開、這隻也套用）。 */
function sellRules() {
  const own = settings.auto.sell;
  // 1.1.20：「允許販售貴重」照規則來源標在規則上（這隻的勾選管自己的規則、全部桌寵的勾選管全部桌寵的規則）
  const mark = (rules, on) => (rules || []).map((r) => (on && !r.keep ? { ...r, precious: true } : r));
  const list = cleanRules([...(own.enabled ? mark(own.rules, own.sellPrecious) : []), ...(sellGlobal.enabled && own.useGlobal ? mark(sellGlobal.rules, sellGlobal.sellPrecious) : [])]);
  return list.some((r) => !r.keep) ? list : []; // 只有「保留不賣」規則＝沒有要賣的，不觸發回城販售（1.1.17）
}
/** 「保留不賣」規則（1.1.19，使用者 2026-12-18）：自動販售、自動分解共用。保護用，不管販售開關：自己的＋全部桌寵的（這隻有套用全部桌寵時）。 */
function keepRules() {
  const own = settings.auto.sell;
  return cleanRules([...(own.rules || []), ...(own.useGlobal ? sellGlobal.rules : [])]).filter((r) => r.keep);
}
/** 組隊練功的地圖、指定怪物同步到自動補給的「補給後前往」（使用者 2026-11-30：第 2 組設了地圖，自動補給還停在舊地圖）。 */
function teamSupplyMap() {
  if (!team?.mapId) return null;
  const maps = game.state?.auto?.huntMaps ?? [];
  return !maps.length || maps.some((m) => m.id === team.mapId) ? team.mapId : null; // 這隻不能選的地圖就不同步（會害補給失敗）
}
function syncTeamMap() {
  const mapId = teamSupplyMap();
  if (!mapId) return;
  const mob = team.mob > 0 ? team.mob : 0;
  const want = { huntMap: mapId, huntMob: mob, huntMobMap: mob ? mapId : "" };
  const sup = settings.auto.supply;
  if (Object.entries(want).every(([k, v]) => sup[k] === v)) return;
  settings.auto.supply = { ...sup, ...want };
  saveSettings();
}
function sendAuto() {
  if (game.win && !game.win.isDestroyed()) game.win.webContents.send("auto:settings", { ...settings.auto, paused: !!settings.paused, lifeOnly: trainMode() === "life", team, teamLeave, goHunt, nativeTarget, trade, sellRules: sellRules(), keepRules: keepRules() }, game.shown, settings.lastHuntMap ?? null);
  autoWin?.webContents.send("auto:status", autoStatus());
}
function autoStatus() {
  const a = game.state?.auto;
  return {
    settings: settings.auto,
    potions: potions.types,
    towns: a?.towns ?? [],
    huntMaps: a?.huntMaps ?? [],
    lastHuntMap: game.state?.lastHuntMap ?? settings.lastHuntMap ?? null,
    teamMap: teamSupplyMap(), // 組隊中：「補給後前往」跟著隊伍，不能另外選
    nation: a?.nation,
    counts: a?.counts ?? null,
    fusable: a?.fusable ?? null,
    fuseSkipped: a?.fuseSkipped ?? null,
    equipGear: a?.equipGear ?? null,
    fusePriority: a?.fusePriority ?? null,
    weeklyBuy: a?.weeklyBuy ?? null,
    mailState: a?.mailState ?? "",
    mailLog: Array.isArray(settings.mailLog) ? settings.mailLog : [],
    guild: a?.guild ?? null,
    worldBoss: a?.worldBoss || "",
    supplyOk: !!a?.supplyOk,
    supplyState: a?.supplyState || "",
    mobState: a?.mobState || "",
    nativeTargets:a?.nativeTargets||{available:false},
    fuseOk: !!a?.fuseOk,
    char: a?.char ?? null,
    allocTarget: allocInfo(),
    stats: { keys: codex.statKeys, names: codex.statNames },
    classes: codex.classes.map((c) => ({ id: c.id, name: c.name, base: c.base, recommend: c.recommend })),
    missing: a?.missing ?? bootPatch?.missing ?? [],
    connected: game.state?.status === "ingame",
    watching: game.shown,
    log: autoLog.slice(-30),
  };
}
// 每帳號一份離線收穫流水；先落盤才准許遊戲確認閱讀。重試只更新同筆報告。
handlers.set("game:harvest-save", (e, entry) => {
  if (!game.win || e.sender !== game.win.webContents || !entry || typeof entry.characterId !== 'string' || !Number.isSafeInteger(entry.report?.claimedAt)) return false;
  try {
    const json = JSON.stringify(entry);
    if (json.length > 200000) return false;
    const file = path.join(app.getPath('userData'), `offline-harvest-${accountId || 'legacy'}.json`);
    let rows = [];
    if (fs.existsSync(file)) { rows = JSON.parse(fs.readFileSync(file, 'utf8')); if (!Array.isArray(rows)) return false; }
    const key = row => row.characterId + ':' + row.report?.claimedAt;
    const index = rows.findIndex(row => key(row) === key(entry));
    if (index < 0) rows.push(entry); else rows[index] = entry;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
});
ipcMain.on("game:auto-log", (e, entry) => {
  if (!game.win || e.sender !== game.win.webContents || !entry || typeof entry.text !== "string") return;
  const text = entry.text.slice(0, 200);
  const line = `${new Date().toLocaleTimeString("zh-TW", { hour12: false })} ${text}`;
  autoLog.push(line);
  if (autoLog.length > 200) autoLog.splice(0, autoLog.length - 200);
  logGame(`自動：${text}`);
  // 頭上只冒重要的（開始補給、完成、出問題、合成結果），買了幾瓶這種細項只記在設定視窗
  if (/^補給：回|補給完成|沒有完成|停止|完成：|金幣不夠|沒有賣|出錯|^倒下|^復活|^組隊：(加入|帶隊伍|已進|跟上|回「)|^交易：成功|^販售：(賣了|背包只剩)|^生活技能：(完成|材料不夠)/.test(text)) notice(text);
  onTeamLog?.();
  autoWin?.webContents.send("auto:status", autoStatus());
});

let autoWin;
function openAutoSettings() {
  if(openTraining)return openTraining("auto",accountId);
  if (autoWin && !autoWin.isDestroyed()) return autoWin.focus();
  autoWin = new BrowserWindow({
    width: 520,
    height: 720,
    title: "自動補給、合成與配點",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "settings-preload.js"), additionalArguments: ["--raja-settings=auto"] },
  });
  autoWin.loadFile(path.join(__dirname, "ui", "auto.html"));
  autoWin.on("closed", () => (autoWin = undefined));
}
ipcMain.handle("auto:get", () => autoStatus());
function saveAuto(a) {
  const oldSupply=settings.auto.supply;
  const keep = settings.auto.alloc;
  // 設定視窗只送補給／合成／復活／配點；販售規則（物品欄視窗管）、生活技能（生活技能視窗管）要沿用，
  // 不然每按一次「儲存」就被清空（使用者 2026-11-24：自動販售清單一直消失）
  settings.auto = cleanAuto({ ...a, fuse: a?.fuse ?? settings.auto.fuse, fusePriority: a?.fusePriority ?? settings.auto.fusePriority, mail: a?.mail ?? settings.auto.mail, weeklyBuy: a?.weeklyBuy ?? settings.auto.weeklyBuy, supply: { huntRoom: settings.auto.supply.huntRoom, huntBossFirst: settings.auto.supply.huntBossFirst, huntBossMap: settings.auto.supply.huntBossMap, ...a?.supply }, sell: settings.auto.sell, life: settings.auto.life, dismantle: settings.auto.dismantle }); // 分解由分解視窗管
  if (a?.alloc?.target === null && keep.target) { settings.auto.alloc.target = keep.target; endTarget("canceled"); } // 設定視窗按了「取消目標」
  else settings.auto.alloc.target = keep.target;
  settings.auto.alloc.history = keep.history;
  syncTeamMap(); // 組隊中：地圖、指定怪物跟隊伍
  if(!a?.supply?.nativeKeepTargets&&(a?.supply?.nativeKeepTargets===false||oldSupply.huntMob!==settings.auto.supply.huntMob||oldSupply.huntMobMap!==settings.auto.supply.huntMobMap))setNativeTarget(settings.auto.supply.huntMobMap||settings.auto.supply.huntMap,settings.auto.supply.huntMob);
  saveSettings();
  sendAuto();
  return autoStatus();
}
ipcMain.on("auto:set", (e, a) => {
  if (autoWin && e.sender === autoWin.webContents) saveAuto(a);
});
// ── 分解（ui/dismantle.html：勾稀有度＋部位、看可能拿到的素材、目前背包符合的裝備；使用者 2026-11-26） ──
let dismantleWin;
function openDismantle() {
  if (dismantleWin && !dismantleWin.isDestroyed()) return dismantleWin.focus();
  dismantleWin = new BrowserWindow({
    width: 760, height: 780, title: `分解・${accountLabel()}`, autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "settings-preload.js"), additionalArguments: ["--raja-settings=dismantle"] },
  });
  dismantleWin.loadFile(path.join(__dirname, "ui", "dismantle.html"));
  dismantleWin.on("closed", () => (dismantleWin = undefined));
}
const fromDismantle = (e) => dismantleWin && !dismantleWin.isDestroyed() && e.sender === dismantleWin.webContents;
async function dismantleInfo() {
  let bag = { items: [], free: 0, ok: false };
  if (game.win && !game.win.isDestroyed() && !game.loading) {
    try { bag = (await game.win.webContents.executeJavaScript("window.__rajaPetDismantle ? window.__rajaPetDismantle.list() : null")) || bag; } catch {}
  }
  return { name: game.state?.character?.name || "", status: game.state?.status || "connecting", cfg: settings.auto.dismantle, bag,
    log: autoLog.filter((l) => / 分解/.test(l)).slice(-15) };
}
handlers.set("dismantle:get", (e) => (fromDismantle(e) ? dismantleInfo() : null));
function saveDismantle(cfg) {
  settings.auto.dismantle = cleanDismantle(cfg);
  saveSettings();
  sendAuto();
  return dismantleInfo();
}
handlers.set("dismantle:set", (e, cfg) => fromDismantle(e) ? saveDismantle(cfg) : {error:"not allowed"});
async function runDismantle(cfg) {
  if (!game.win || game.win.isDestroyed() || game.loading) return { error: "遊戲還沒載入" };
  const c = JSON.stringify(cleanDismantle(cfg));
  const r = await game.win.webContents.executeJavaScript(`window.__rajaPetDismantle ? window.__rajaPetDismantle.run(${c}) : { error: "遊戲還沒載入" }`).catch(() => ({ error: "沒有回應" }));
  return { ...(r || {}), info: await dismantleInfo() };
}
handlers.set("dismantle:run", (e, cfg) => fromDismantle(e) ? runDismantle(cfg) : {error:"not allowed"});
// ── 裝備強化（ui/forge.html：身上裝備的強化、提升稀有度全自動，洗鍊、重擲品質、升階按一次做一次；使用者 2026-12-06） ──
let forgeWin;
function openForge() {
  if (forgeWin && !forgeWin.isDestroyed()) return forgeWin.focus();
  forgeWin = new BrowserWindow({
    width: 1120, height: 900, title: `裝備強化・${accountLabel()}`, autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "settings-preload.js"), additionalArguments: ["--raja-settings=forge"] },
  });
  forgeWin.loadFile(path.join(__dirname, "ui", "forge.html"));
  forgeWin.on("closed", () => (forgeWin = undefined));
}
const forgeGame = (js, fallback) => !game.win || game.win.isDestroyed() || game.loading
  ? Promise.resolve(fallback)
  : game.win.webContents.executeJavaScript(`window.__rajaPetForge ? ${js} : ${JSON.stringify(fallback)}`).catch(() => fallback);
async function forgeInfo(sel) {
  const pick = sel && typeof sel === "object" && Number.isInteger(sel.slot) ? { bag: !!sel.bag, slot: sel.slot } : null;
  const r = await forgeGame(`window.__rajaPetForge.get(${JSON.stringify(pick)})`, { ok: false, gear: [], equip: [], bagCells: [], log: [] });
  const a = game.state?.auto;
  // 自動合成（使用者 2026-12-06：整個從「補給、合成與配點」搬到裝備強化視窗）
  const fuse = { fuse: settings.auto.fuse, fusePriority: settings.auto.fusePriority, fusable: a?.fusable ?? null, fuseSkipped: a?.fuseSkipped ?? null, priority: a?.fusePriority ?? null, fuseOk: !!a?.fuseOk };
  return { ...r, fuse, name: game.state?.character?.name || "", status: game.state?.status || "connecting" };
}
function saveFuse(x) {
  const keep = settings.auto.alloc;
  settings.auto = cleanAuto({ ...settings.auto, fuse: x?.fuse ?? settings.auto.fuse, fusePriority: x?.fusePriority ?? settings.auto.fusePriority });
  settings.auto.alloc.target = keep.target;
  settings.auto.alloc.history = keep.history;
  saveSettings();
  sendAuto();
  return { ok: true };
}
async function forgeRun(job) {
  const r = await forgeGame(`window.__rajaPetForge.run(${JSON.stringify(job && typeof job === "object" ? job : {})})`, { error: "遊戲還沒載入" });
  return { ...(r || {}), info: await forgeInfo(job) };
}
// ── 生活技能（ui/life.html：選技能、配方或「最高等級」，材料不夠要不要買、要不要先用原料做中間材料） ──
let lifeWin;
function openLife() {
  if (lifeWin && !lifeWin.isDestroyed()) return lifeWin.focus();
  lifeWin = new BrowserWindow({
    width: 900,
    height: 780,
    title: `生活技能・${accountLabel()}`,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "settings-preload.js"), additionalArguments: ["--raja-settings=life"] },
  });
  lifeWin.loadFile(path.join(__dirname, "ui", "life.html"));
  lifeWin.on("closed", () => (lifeWin = undefined));
}
const fromLife = (e) => lifeWin && !lifeWin.isDestroyed() && e.sender === lifeWin.webContents;
const lifeInfo = () => ({
  name: game.state?.character?.name || "", status: game.state?.status || "connecting", town: !!game.state?.town, watching: game.shown,
  gold: typeof game.state?.character?.gold === "number" ? game.state.character.gold : undefined, // 使用者 2026-11-23：生活技能頁要看到金幣
  now: game.state?.auto?.life ?? null, cfg: settings.auto.life, log: autoLog.filter((l) => / 生活技能/.test(l)).slice(-12),
});
handlers.set("life:get", (e) => (fromLife(e) ? lifeInfo() : null));
function saveLife(cfg, storeOnly = false) {
  if (storeOnly) {
    settings.auto.life = cleanLife({ ...cfg, enabled: settings.auto.life.enabled });
    saveSettings();
    return lifeInfo();
  }
  const wasOn = settings.auto.life.enabled;
  settings.auto.life = cleanLife(cfg);
  // 在生活技能頁打開：練功設定跟著切到「練生活技能」（不然打怪練功會把它拉回練功地點）
  if (settings.auto.life.enabled && !wasOn && (trainMode() !== "life" || settings.paused)) {
    settings.trainMode = "life";
    settings.paused = false;
    logGame("切換：練生活技能");
  }
  saveSettings();
  sendAuto();
  updateGameMenu(); // 遊戲視窗「停止目前所有動作」裡的停止生活技能跟著開關
  updateGameTitle();
  onChange();
  return lifeInfo();
}
handlers.set("life:set", (e, cfg) => fromLife(e) ? saveLife(cfg) : {error:"not allowed"});
handlers.set("life:save", (e, cfg) => fromLife(e) ? saveLife(cfg,true) : {error:"not allowed"});
async function buyLifeTool(skill) {
  const result = await inGame(`window.__rajaPetLife ? window.__rajaPetLife.buyTool(${Number(skill)||0}) : { error: "遊戲尚未載入" }`);
  const info = lifeInfo();
  return { ...info, now: { ...info.now, ...(result?.tools ? { tools: result.tools } : {}) },
    ...(!result?.ok ? { error: result?.error || "尚未確認買到用具，請稍後再試" } : {}), purchased: !!result?.ok };
}
handlers.set("life:buyTool", (e, skill) => fromLife(e) ? buyLifeTool(skill) : {error:"not allowed"});

// ── 對話（ui/chat.html：遊戲聊天，不用開遊戲視窗也能看、能回；使用者 2026-11-23） ──
const CHAT_MAX = 300;
const chatLog = [];
let chatWin;
ipcMain.on("game:chat", (e, c) => {
  if (!game.win || e.sender !== game.win.webContents || !c || typeof c.text !== "string") return;
  const entry = { at: Number(c.at) || Date.now(), ch: Number.isInteger(c.ch) ? c.ch : 0, name: String(c.name || "").slice(0, 32), text: c.text.slice(0, 240),
    to: String(c.to || "").slice(0, 32), gm: !!c.gm, me: !!c.me, recent: !!c.recent };
  // 貼的道具：道具格（數字陣列）＋顯示用名稱、稀有度（遊戲 beta-v1.2.2989）
  if (Array.isArray(c.item) && c.item.length >= 2 && c.item.length <= 20 && c.item.every(Number.isFinite)) {
    entry.item = c.item.slice();
    const l = c.itemLabel || {};
    entry.itemLabel = { name: String(l.name || "道具").slice(0, 40), rarity: Number.isInteger(l.rarity) ? l.rarity : -1, rarityName: String(l.rarityName || "").slice(0, 4), // rarity：5 獨特 4 傳說 3 史詩…

      enh: Number(l.enh) || 0, grade: Number(l.grade) || 0, damaged: !!l.damaged, count: Number(l.count) || 0 };
  }
  // 進房間時遊戲會再送一次頭上的對話：已經有的就不重複
  if (entry.recent && chatLog.some((x) => x.name === entry.name && x.text === entry.text && entry.at - x.at < 600000)) return;
  chatLog.push(entry);
  if (chatLog.length > CHAT_MAX) chatLog.splice(0, chatLog.length - CHAT_MAX);
  // 別人密語我：桌寵頭上冒出來（對話視窗沒開著的時候）
  if (entry.ch === 1 && !entry.me && !(chatWin && !chatWin.isDestroyed() && chatWin.isVisible())) notice(`${entry.name} 密語：${entry.text}`);
  chatWin?.webContents.send("chat:new", entry);
});
function openChat() {
  if (chatWin && !chatWin.isDestroyed()) { chatWin.show(); return chatWin.focus(); }
  chatWin = new BrowserWindow({
    width: 460, height: 560, minWidth: 320, minHeight: 300,
    title: `對話・${accountLabel()}`,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "chat-preload.js") },
  });
  chatWin.loadFile(path.join(__dirname, "ui", "chat.html"));
  chatWin.on("closed", () => { chatWin = undefined; chatCall("cardClose", []); });
}
const fromChat = (e) => chatWin && !chatWin.isDestroyed() && e.sender === chatWin.webContents;
handlers.set("chat:get", (e) => (fromChat(e) ? { name: game.state?.character?.name || "", status: game.state?.status || "connecting", log: chatLog } : null));
handlers.set("chat:send", async (e, m) => {
  if (!fromChat(e) || !m || typeof m.text !== "string") return { error: "not allowed" };
  if (!game.win || game.win.isDestroyed() || game.loading) return { error: "遊戲還沒載入" };
  const args = [m.text.slice(0, 200), Number.isInteger(m.ch) ? m.ch : 0, typeof m.to === "string" ? m.to.slice(0, 32) : ""].map((v) => JSON.stringify(v)).join(",");
  return game.win.webContents.executeJavaScript(`window.__rajaPetChat ? window.__rajaPetChat.send(${args}) : { error: "遊戲還沒載入" }`).catch(() => ({ error: "送不出去" }));
});
// 表情、快捷語、貼道具、看道具內容（遊戲 beta-v1.2.2989 聊天框的功能）
const chatCall = (fn, args) => {
  if (!game.win || game.win.isDestroyed() || game.loading) return Promise.resolve({ error: "遊戲還沒載入" });
  const a = args.map((v) => JSON.stringify(v)).join(",");
  return game.win.webContents.executeJavaScript(`window.__rajaPetChat && window.__rajaPetChat.${fn} ? window.__rajaPetChat.${fn}(${a}) : { error: "遊戲還沒載入" }`).catch(() => ({ error: "送不出去" }));
};
const intOr = (v, d = 0) => (Number.isInteger(v) ? v : d);
handlers.set("chat:red-packets", (e, enabled) => (fromChat(e) ? game.win?.webContents.executeJavaScript(`window.__rajaPetRedPackets ? window.__rajaPetRedPackets.${typeof enabled === "boolean" ? "setEnabled(" + JSON.stringify(enabled) + ")" : "status()"} : {error:"請更新並重開桌寵"}`).catch(() => ({error:"遊戲尚未載入"})) : {error:"not allowed"}));
handlers.set("chat:extras", (e) => (fromChat(e) ? chatCall("extras", []) : null));
handlers.set("chat:emote", (e, no) => (fromChat(e) ? chatCall("emote", [intOr(no, -1)]) : { error: "not allowed" }));
handlers.set("chat:say", (e, i) => (fromChat(e) ? chatCall("say", [intOr(i, -1)]) : { error: "not allowed" }));
handlers.set("chat:item", (e, m) => (fromChat(e) && m ? chatCall("item", [intOr(m.where, -1), intOr(m.index, -1), intOr(m.ch), typeof m.to === "string" ? m.to.slice(0, 32) : ""]) : { error: "not allowed" }));
handlers.set("chat:detail", (e, m) => {
  if (!fromChat(e) || !m || !Array.isArray(m.item) || m.item.length > 20 || !m.item.every(Number.isFinite)) return { error: "not allowed" };
  return chatCall("itemDetail", [m.item]);
});
handlers.set("chat:style", (e) => (fromChat(e) ? chatCall("cardStyle", []) : null));
handlers.set("chat:act", (e, m) => (fromChat(e) && m ? chatCall("cardAct", [intOr(m.i, -1), typeof m.value === "string" ? m.value.slice(0, 20) : ""]) : { error: "not allowed" }));
handlers.set("chat:close-detail", (e) => (fromChat(e) ? chatCall("cardClose", []) : null));

// ── 小百科（ui/codex.html：裝備能力、使用限制；用目前角色的能力標出能不能用） ──
let codexWin;
function openCodex() {
  if (codexWin && !codexWin.isDestroyed()) return codexWin.focus();
  codexWin = new BrowserWindow({
    width: 900,
    height: 760,
    title: `小百科・${accountLabel()}`,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "codex-preload.js") },
  });
  codexWin.loadFile(path.join(__dirname, "ui", "codex.html"));
  codexWin.on("closed", () => (codexWin = undefined));
}
const fromCodex = (e) => codexWin && !codexWin.isDestroyed() && e.sender === codexWin.webContents;
handlers.set("codex:char", (e) => (fromCodex(e) ? { char: game.state?.auto?.char ?? null, name: game.state?.character?.name || "", alloc: allocInfo() } : null));
handlers.set("codex:set-target", (e, itemNo) => (fromCodex(e) ? setAllocTarget(itemNo) : { error: "not allowed" }));
// 小百科「打怪掉落」點地圖／怪物：開組隊練功頁、帶入這隻桌寵和那張地圖（使用者 2026-11-23）
handlers.set("codex:open-team", (e, p) => {
  if (!fromCodex(e) || typeof p?.mapName !== "string") return { error: "not allowed" };
  openTeam?.({ mapName: p.mapName.slice(0, 60), mobName: typeof p.mobName === "string" ? p.mobName.slice(0, 60) : "" });
  return {};
});

// ── 掛機設置（照遊戲「設置」頁，讀寫都透過遊戲網頁裡的 window.__rajaPetPrefs，見 game-hook.js） ──
let idleWin;
function openIdleSettings() {
  if(openTraining)return openTraining("idle",accountId);
  if (idleWin && !idleWin.isDestroyed()) return idleWin.focus();
  idleWin = new BrowserWindow({
    width: 520,
    height: 760,
    title: `掛機設置・${accountLabel()}`,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "settings-preload.js"), additionalArguments: ["--raja-settings=idle"] },
  });
  idleWin.loadFile(path.join(__dirname, "ui", "idle.html"));
  idleWin.on("closed", () => (idleWin = undefined));
}
const PREF_KEYS = new Set(["graphics", "effects", "soundOn", "soundVolume", "musicOn", "musicVolume", "shake", "potionAt", "mpPotionAt", "hpItem", "mpItem",
  "targetMonsters", "hold", "allySupport", "repair", "expLock", "sell", "pickupMin", "sellRarity", "rule", "allRulesOff", "allyTarget",
  "castStyle", "follow", "followRange", "followStay", "autoBasic", "spellMelee", "bossPriority", "pickupMask", "potionCap", "keepBossRelics",
  "sellExtra", "sellTrinkets", "skipArrows", "gearMode", "noPickup", "skillSetSave", "skillSetDelete", "skillSetApply", "quickSlot", "combos"]);
function inGame(code) {
  if (!game.win || game.win.isDestroyed() || game.loading) return Promise.resolve({ ready: false });
  return game.win.webContents.executeJavaScript(`window.__rajaPetPrefs ? ${code} : { ready: false }`).catch(() => ({ ready: false }));
}
const fromIdle = (e) => idleWin && !idleWin.isDestroyed() && e.sender === idleWin.webContents;
handlers.set("idle:get", (e) => (fromIdle(e) ? inGame("window.__rajaPetPrefs.get()") : null));
handlers.set("idle:set", (e, key, value) => {
  if (!fromIdle(e) || !PREF_KEYS.has(key)) return null;
  return inGame(`window.__rajaPetPrefs.set(${JSON.stringify(key)}, ${JSON.stringify(value ?? null)})`);
});
handlers.set("idle:share", (e, on) => {
  if (!fromIdle(e)) return null;
  return inGame(`window.__rajaPetPrefs.share(${typeof on === "boolean" ? on : "undefined"})`);
});

const toggleGame = () => showGame(!game.shown);

// 沒登入的話開 Chrome 讓玩家自己登入（人機驗證只能自己點，而且桌寵自己的遊戲視窗過不了，見 login-browser.js；
// 2026-11-22 又試過在遊戲視窗登入：Cloudflare 時過時不過，不開除錯埠也會要求手動勾、勾了也失敗，所以維持 Chrome）。
// 遊戲視窗開著也一樣（例如玩家在裡面登出想換帳號）：把它收起來改開 Chrome，不讓玩家在桌寵的視窗裡登入（使用者 2026-11-21 指定）。
let noStateReloaded = false;
const loginTimer = setInterval(() => {
  if (offlineLifeClosing || offlineLifeHold || !game.win || game.win.isDestroyed() || game.asked || browserLogin || !game.loadedAt || game.loading) return;
  const waited = Date.now() - game.loadedAt;
  const status = game.state?.status;
  if ((status === "login" || status === "expired") && waited > LOGIN_WAIT_MS) {
    game.asked = true;
    // 剛從 Chrome 接回登入狀態、遊戲卻還是沒登入：不要馬上又開 Chrome（會先把剛接回的資料清掉，變成一直重登），讓玩家決定
    if (game.importedAt && Date.now() - game.importedAt < 2 * 60 * 1000) {
      game.importedAt = 0;
      logGame(`接回登入狀態後遊戲還是「${STATUS_TEXT[status] || status}」，先不自動重開 Chrome`);
      notice("接回登入狀態後遊戲還是沒登入：要再試請對我按右鍵「重新登入」");
      return;
    }
    startBrowserLogin();
    return;
  }
  // 遊戲完全沒連上（連「還沒登入」都沒收到）：先重新載入一次，還是不行才把遊戲視窗叫出來給玩家看是怎麼了
  if (!game.state && !game.shown && waited > NO_STATE_WAIT_MS) {
    game.asked = true;
    if (!noStateReloaded) {
      noStateReloaded = true;
      logGame("遊戲一直沒連上，重新載入");
      loadGame();
    } else {
      notice("遊戲好像沒有連上，把遊戲視窗叫出來給你看看");
      showGame(true);
      game.autoShown = true; // 之後連上了就自己藏回去
    }
  }
}, 2000);

// ── 用 Chrome 登入，再把登入狀態接到桌寵的遊戲視窗 ─────────────────

/** 桌寵管理選了要開的角色：回傳角色名稱（Chrome 排完隊要按的那個）。 */
function pickedName() {
  const a = accountId && accounts.find(accountId);
  return (a?.pick && a.roster.find((c) => c.id === a.pick)?.name) || "";
}
/** 桌寵管理選角色：開著就馬上換（遊戲裡先回選角畫面再按開始）；還沒連上就等下次載入遊戲時套用（game-preload）。 */
async function pickChar(charId) {
  const s = game.state;
  if (!charId || !game.win || game.win.isDestroyed()) return { later: true };
  if (s?.charId === charId && s.status === "ingame") return { already: true };
  if (!Array.isArray(s?.roster) || !s.roster.some((c) => c.id === charId)) return { later: true }; // 還沒進到選角／遊戲（排隊、登入中）
  const r = await game.win.webContents.executeJavaScript(`window.__rajaPetPickChar ? window.__rajaPetPickChar(${JSON.stringify(charId)}) : { error: "遊戲還沒載入" }`).catch(() => ({ error: "遊戲沒有回應" }));
  if (r?.error) logGame(`換角色沒有完成：${r.error}`);
  return r || { error: "遊戲沒有回應" };
}

let browserLogin; // 進行中的 { promise, cancel }
let pendingStorage; // 要在遊戲程式之前放進網頁的 localStorage／sessionStorage（game-preload.js 來拿一次）

const SAME_SITE = { Strict: "strict", Lax: "lax", None: "no_restriction" };

async function importLogin({ cookies, local, session: sess }) {
  const jar = gameSession().cookies;
  for (const c of cookies) {
    const host = c.domain.replace(/^\./, "");
    await jar.set({
      url: `https://${host}${c.path || "/"}`,
      name: c.name,
      value: c.value,
      ...(c.domain.startsWith(".") ? { domain: c.domain } : {}),
      path: c.path || "/",
      secure: !!c.secure,
      httpOnly: !!c.httpOnly,
      ...(c.expires > 0 ? { expirationDate: c.expires } : {}),
      sameSite: SAME_SITE[c.sameSite] ?? "unspecified",
    }).catch((e) => logGame(`Cookie ${c.name} 放不進去：${e.message}`));
  }
  pendingStorage = { local: local ?? {}, session: sess ?? {} };
  await gameSession().cookies.flushStore().catch(() => {});
  game.importedAt = Date.now();
  // 只記名字（不記內容：裡面有登入用的 id），方便查接回後為什麼沒登入
  logGame(`從瀏覽器接回登入狀態：Cookie ${cookies.length} 個（${cookies.map((c) => c.name).join("、")}）、設定 ${Object.keys(pendingStorage.local).length + Object.keys(pendingStorage.session).length} 項（${Object.keys(pendingStorage.local).join("、")}）`);
}
// 接回來的登入資料留到真的進遊戲（ingame）才丟：中途重新載入（斷線重連、載入失敗重試）時每次都再放一次，不會弄丟
ipcMain.on("game:pending-storage", (e) => {
  e.returnValue = game.win && e.sender === game.win.webContents ? pendingStorage ?? null : null;
});

// 遊戲自己的掛機設定（自動施放、自動喝藥、撿物賣物…）：桌寵記一份，載入時寫回遊戲（見 game-preload.js）
function cleanPrefs(o) {
  if (!o || typeof o !== "object") return undefined;
  const out = {};
  for (const [k, v] of Object.entries(o).slice(0, 50)) {
    if (k.length <= 80 && PREF_RE.test(k) && typeof v === "string" && v.length <= 20000) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
// 桌寵管理選了要開的角色（還沒進到那個角色前，每次載入遊戲都改進它）
ipcMain.on("game:pick-char", (e) => {
  e.returnValue = game.win && e.sender === game.win.webContents && accountId ? accounts.find(accountId)?.pick || "" : "";
});
ipcMain.on("game:saved-prefs", (e) => {
  e.returnValue = game.win && e.sender === game.win.webContents ? settings.gamePrefs ?? null : null;
});
ipcMain.on("game:prefs", (e, o) => {
  if (!game.win || e.sender !== game.win.webContents) return;
  const prefs = cleanPrefs(o);
  if (!prefs || JSON.stringify(prefs) === JSON.stringify(settings.gamePrefs)) return;
  settings.gamePrefs = prefs;
  saveSettings();
  logGame("記下遊戲的掛機設定（自動施放等）");
});

/**
 * 登入前先清乾淨（使用者 2026-11-22）：桌寵遊戲視窗帶著舊的登入憑證（Cookie session=scoped）連著伺服器時，
 * 同一個帳號又在 Chrome 重新登入，伺服器會卡住（Chrome 一直「伺服器回應太慢」）或互踢。所以：
 *   1. 桌寵的遊戲視窗先離開遊戲（about:blank，斷線），清掉遊戲網站的 Cookie、localStorage 等登入資料（遊戲設定照樣由 gamePrefs 寫回）
 *   2. 登入用的 Chrome 設定檔整個刪掉，從乾淨的登入頁開始（刪不掉＝之前開的登入 Chrome 還開著，請玩家先關掉）
 * 回傳清遊戲視窗的 Promise（接回登入狀態前要等它清完）；Chrome 設定檔刪不掉時回傳 null。
 */
function cleanBeforeLogin(id) {
  const dir = loginDirOf(id);
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
  } catch (e) {
    logGame(`登入用的 Chrome 設定檔刪不掉（${e.code || e.message}）：之前開的登入 Chrome 可能還開著`);
    notice("之前開的登入用 Chrome 還開著：請先把它關掉，再對我按右鍵「重新登入」");
    return null;
  }
  const win = game.win;
  return (async () => {
    try {
      if (win && !win.isDestroyed()) await win.loadURL("about:blank").catch(() => {});
      game.state = undefined;
      sendState();
      const ses = gameSession();
      await ses.clearStorageData({ origin: GAME_ORIGIN, storages: ["cookies", "localstorage", "indexdb", "serviceworkers", "cachestorage", "websql"] });
      await ses.cookies.flushStore().catch(() => {});
      ses.flushStorageData();
      logGame("登入前清掉遊戲視窗的舊登入資料、登入用 Chrome 的設定檔");
    } catch (e) {
      logGame(`清遊戲視窗的登入資料沒成功：${e.message}`);
    }
  })();
}

let vpnWaiting = false;
function startBrowserLogin() {
  offlineLifeHold = false; // 使用者手動登入時才解除保留。
  if (quitting || browserLogin) return;
  if (!findBrowser()) {
    notice("找不到 Chrome 或 Edge，只好用桌寵的遊戲視窗登入（人機驗證可能過不了）");
    showGame(true);
    return;
  }
  showGame(false);
  const id = currentAccount();
  const acct = id && accounts.find(id);
  // 有設 VPN：登入用 Chrome 也要走同一個出口，不然會用電腦原本的 IP 登入、撞到別隻在線的帳號
  if (id && accounts.netSpec(id) && !vpn.proxyOf(id)) {
    if (vpnWaiting) return;
    vpnWaiting = true;
    readyNetwork().then(() => { vpnWaiting = false; startBrowserLogin(); }, (e) => { vpnWaiting = false; notice(`指定的連線（VPN／網卡）沒接上，先不開登入：${e.message}`); });
    return;
  }
  const cleaned = cleanBeforeLogin(id);
  if (!cleaned) return;
  browserLogin = loginWithBrowser({
    proxyServer: id ? vpn.proxyOf(id) : "",
    url: GAME_URL,
    origin: GAME_ORIGIN,
    userDataDir: loginDirOf(id),
    onStatus: (t) => notice(t),
    // 有記帳號就幫忙填帳號密碼（沒存密碼就只填帳號），人機驗證和按登入還是玩家自己來
    fill: acct ? { username: acct.username, password: accounts.password(id) } : undefined,
    character: pickedName() || settings.lastCharacterName, // 排完隊自動按這個角色的「開始」（桌寵管理選過角色就按那個）；沒記過、帳號只有一個角色也會按
  });
  browserLogin.promise
    .then(async (got) => {
      // 綁定帳號必須吻合，避免將另一個帳號的角色接到這隻娃娃。
      let who;
      try {
        who = JSON.parse(got.local?.["idle:profileLogin"] || "null")?.username;
      } catch {}
      if (acct && (!who || who.toLowerCase() !== acct.username.toLowerCase())) throw new Error("登入帳號與這隻桌寵綁定的帳號不符，請重新登入指定帳號");
      if (quitting || id !== currentAccount()) return; // 登入途中換了帳號，這份不是現在要的
      await cleaned;
      await importLogin(got);
      if (quitting) return;
      notice("登入狀態接過來了，桌寵的遊戲重新連線中…");
      game.asked = false;
      // 重新算等待時間：不然「遊戲一直沒連上」的計時（從登入前的 about:blank 算起）會馬上又重新載入一次，
      // 把剛載入、已經拿走登入資料的那次打斷（2026-11-22 實測：接回後變成「還沒登入」又開 Chrome）
      game.loadedAt = Date.now();
      noStateReloaded = false;
      loadGame();
    })
    .catch((e) => {
      if (quitting) return;
      logGame(`用瀏覽器登入沒有完成：${e.message}`);
      notice(`登入沒有完成（${e.message}）。要再試一次請對我按右鍵「重新登入」`);
      // 遊戲視窗登入前被斷線了：載回遊戲（會停在登入頁）
      cleaned.then(() => { if (!quitting && game.win && !game.win.isDestroyed()) loadGame(); });
    })
    .finally(() => { browserLogin = undefined; onChange(); });
  onChange();
}

// ── 遊戲狀態 → 桌寵 ───────────────────────────────────────

const STATUS_TEXT = { connecting: "連線中…", queue: "登入排隊中…", login: "還沒登入", kicked: "被踢下線（別的地方登入了）", expired: "登入過期，請重新登入", closed: "斷線，重新連線中…" };

function describe(s) {
  const c = s?.character;
  const place = s?.roomName || s?.mapId || "";
  return {
    name: c?.name,
    level: c?.level,
    classId: c?.classId,
    hp: c?.hp,
    maxHp: c?.maxHp,
    place: s?.status === "ingame" ? place : s?.status === "queue" && s.queue ? `登入排隊：前方 ${s.queue.ahead} 人` : STATUS_TEXT[s?.status] ?? "載入中…",
    doing: s?.status !== "ingame" ? "" : s.dead ? "倒下了" : s.town ? "在主城休息" : "狩獵中",
    sleeping: s?.status === "ingame" && !!s.town,
    dead: s?.status === "ingame" && !!s.dead,
    offline: s?.status !== "ingame",
  };
}

// 離線（沒在遊戲裡）時穿遊戲最強的一套（基果雷德戰鎧、頭戰盔、之槍、之盾＋鬥地主披風），全身強化到頂發七彩光；
// 性別每隻桌寵開起來時隨機決定一次，之後離線都用同一個（使用者 2026-12-05）。
const OFFLINE_GEAR = [8230, 8242, 6408, 8227, 8323];
let offlineSex = Math.random() < 0.5 ? 0 : 1;
function lookOf(s) {
  const c = s?.character;
  if (!c || s.status !== "ingame") return { sex: offlineSex, gear: OFFLINE_GEAR, colors: null, offline: true };
  const sex = s.sex === 0 || s.sex === 1 ? s.sex : c.gender === 0 ? 0 : 1;
  return { sex, gear: s.gear ?? [0, 0, 0, 0, 0], colors: s.colors ?? null };
}

// 先用遊戲自己的名字（game-hook 的 S.bagNames），再用內建名稱表；兩邊都查不到就不冒字（不顯示「物品 1125」這種編號）
const itemName = (id, names) => names?.[id] ?? art.items[id] ?? null;

/** 比較前後兩次狀態，找出要演出來的事：升級、經驗、金幣、撿到東西。 */
function diffEvents(prev, next) {
  const a = prev?.character, b = next?.character;
  if (!a || !b || a.name !== b.name || prev.status !== "ingame" || next.status !== "ingame") return [];
  const events = [];
  if (b.level > a.level) events.push({ kind: "levelup", level: b.level });
  else if (b.exp > a.exp) events.push({ kind: "exp", n: b.exp - a.exp });
  if (b.gold > a.gold) events.push({ kind: "gold", n: b.gold - a.gold });
  const loot = [];
  // 剛連上時前一次的背包是空的（還沒收到），整個背包都會變成「撿到」：這種時候不算
  const prevBagKnown = Object.keys(prev.bag ?? {}).length > 0;
  for (const [id, n] of prevBagKnown ? Object.entries(next.bag ?? {}) : []) {
    const before = prev.bag?.[id] ?? 0;
    const name = itemName(id, next.bagNames);
    if (n > before && name) loot.push({ kind: "loot", name, n: n - before });
  }
  // 一次拿很多種（例如剛從倉庫拿出來）就不一個一個冒，只講前幾個
  return events.concat(loot.slice(0, MAX_LOOT_SHOWN));
}

ipcMain.on("game:state", (e, s) => {
  if (!game.win || e.sender !== game.win.webContents || !s || typeof s !== "object") return;
  const prev = game.state;
  if (s.status === "login" || s.status === "expired" || s.status === "queue") s = { ...s, character: undefined };
  game.state = s;
  // 記住這個帳號最近玩的角色：Chrome 登入排完隊後自動按這個角色的「開始」（tools/enter-game.ps1）
  if (s.status === "ingame" && typeof s.character?.name === "string" && s.character.name && settings.lastCharacterName !== s.character.name) {
    settings.lastCharacterName = s.character.name.slice(0, 40);
    saveSettings();
  }
  // 記住這個帳號的角色格（名稱、職業、等級）給桌寵管理選；選的角色進到遊戲就算完成，之後照遊戲記的上次角色
  if (accountId && Array.isArray(s.roster)) {
    if (accounts.setRoster(accountId, s.roster, s.status === "ingame" ? s.charId : undefined)) onChange();
    const want = accounts.find(accountId)?.pick;
    if (want && s.status === "ingame" && s.charId === want) { accounts.setPick(accountId, ""); onChange(); }
    // 載入時沒進到選的角色（遊戲照上次的角色進了）：進遊戲後再換一次，每次載入只試一次
    else if (want && s.status === "ingame" && s.charId && s.roster.some((c) => c.id === want) && game.pickTried !== game.loadedAt) {
      game.pickTried = game.loadedAt;
      logGame("選的角色載入時沒進去，進遊戲後再換一次");
      setTimeout(() => { pickChar(want).then((r) => { if (r?.ok || r?.already) { accounts.setPick(accountId, ""); onChange(); } }); }, 3000);
    }
  }
  updateGameTitle();
  // 最近 10 次領信的內容物跟時間（使用者 2026-12-07）：遊戲端只記這次開遊戲後的，這裡併進設定檔保存，重開桌寵也看得到
  if (Array.isArray(s.auto?.mailGot) && s.auto.mailGot.length) {
    const have = Array.isArray(settings.mailLog) ? settings.mailLog : [];
    const who = String(s.character?.name || "").slice(0, 40);
    const add = s.auto.mailGot.filter((m) => m && Number.isFinite(m.at) && Array.isArray(m.letters) && !have.some((h) => h.at === m.at))
      .map((m) => ({ at: m.at, who, letters: m.letters.slice(0, 20).map((l) => ({ subject: String(l?.subject || "").slice(0, 60), items: (Array.isArray(l?.items) ? l.items : []).slice(0, 5).map((x) => String(x).slice(0, 60)) })) }));
    if (add.length) { settings.mailLog = [...have, ...add].sort((a, b) => a.at - b.at).slice(-10); saveSettings(); }
  }
  if (s.auto?.char && JSON.stringify(s.auto.char) !== JSON.stringify(prev?.auto?.char)) checkAllocTarget();
  if (s.status === "ingame" && s.lastHuntMap && /^[A-Za-z0-9_-]{1,64}$/.test(s.lastHuntMap.id) &&
      (settings.lastHuntMap?.id !== s.lastHuntMap.id || settings.lastHuntMap?.name !== s.lastHuntMap.name)) {
    settings.lastHuntMap = { id: s.lastHuntMap.id, name: String(s.lastHuntMap.name || s.lastHuntMap.id).slice(0, 100) };
    saveSettings();
  }
  // 使用者 2026-12-16：龍息躲避戰要開著遊戲視窗才偵測得到預警，一進場就叫出遊戲視窗（含重複挑戰的每一場）
  if (s.breath?.inside && !prev?.breath?.inside && !game.shown) { logGame("龍息躲避戰：進場，叫出遊戲視窗"); showGame(true); }
  if (prev?.status !== s.status) {
    logGame(`狀態：${s.status}` + (s.status === "queue" && s.queue ? `（登入排隊：分流 ${typeof s.queue.line === "number" ? s.queue.line + 1 : "?"}，前方 ${s.queue.ahead} 人／共 ${s.queue.total} 人）` : ""));
    if (s.status === "queue") notice("遊戲分流人滿在排隊，輪到時會自動進入，不用重新登入");
    if (s.status === "kicked") notice("在別的地方登入了，這邊被踢下線。要接回來請對我按右鍵「重新連線」");
    if (s.status === "ingame" && game.shown && game.autoShown) showGame(false);
    if (s.status === "ingame") {
      // 登入資料（Cookie、localStorage）瀏覽器是隔一陣子才寫進硬碟的；程式被強制結束、當機、關機時還沒寫的就沒了，
      // 下次打開會接回舊帳號（2026-11-21 換帳號時踩到）。進到遊戲就馬上寫一次
      setTimeout(() => {
        const ses = gameSession();
        ses.flushStorageData();
        ses.cookies.flushStore().catch(() => {});
      }, 3000);
      game.autoShown = false;
      game.asked = false; // 之後又變成沒登入（登出、過期）時可以再開 Chrome
      noStateReloaded = false;
      pendingStorage = undefined; // 接回的登入資料已經用上了
    }
    syncParked();
  }
  sendState();
  onChange();
  queueEvents(diffEvents(prev, s));
  if (autoWin && (prev?.status !== s.status || JSON.stringify(prev?.auto) !== JSON.stringify(s.auto) || JSON.stringify(prev?.lastHuntMap) !== JSON.stringify(s.lastHuntMap))) autoWin.webContents.send("auto:status", autoStatus());
  // 斷線重連的一瞬間房間名稱、地圖都還沒有：那次不記（不然會記成「出城：undefined」）
  if (prev && prev.town !== s.town && (s.roomName ?? s.mapId)) logGame(s.town ? `回到主城（${s.roomName ?? s.mapId}）` : `出城：${s.roomName ?? s.mapId}`);
});

// 打怪時狀態大約每 0.3 秒就變一次，一筆一筆冒字太吵：經驗、金幣、撿到的東西累積 EVENT_BATCH_MS 再一起冒；升級馬上演
const EVENT_BATCH_MS = 2500;
let pendingEvents = [];
let eventTimer;
function queueEvents(events) {
  if (!events.length) return;
  if (events.some((e) => e.kind === "levelup")) {
    flushEvents(events);
    return;
  }
  pendingEvents.push(...events);
  eventTimer ??= setTimeout(() => flushEvents([]), EVENT_BATCH_MS);
}
function flushEvents(extra) {
  clearTimeout(eventTimer);
  eventTimer = undefined;
  const all = pendingEvents.concat(extra);
  pendingEvents = [];
  const sum = (kind) => all.filter((e) => e.kind === kind).reduce((n, e) => n + e.n, 0);
  const loot = new Map();
  for (const e of all) if (e.kind === "loot") loot.set(e.name, (loot.get(e.name) ?? 0) + e.n);
  const out = [
    ...all.filter((e) => e.kind === "levelup").slice(-1),
    ...(sum("exp") ? [{ kind: "exp", n: sum("exp") }] : []),
    ...(sum("gold") ? [{ kind: "gold", n: sum("gold") }] : []),
    ...[...loot].slice(0, MAX_LOOT_SHOWN).map(([name, n]) => ({ kind: "loot", name, n })),
  ];
  if (!out.length) return;
  petWin?.webContents.send("pet:events", out);
  if (process.argv.includes("--snap")) logGame(`事件：${out.map((e) => (e.kind === "loot" ? `${e.name}×${e.n}` : `${e.kind} ${e.n ?? e.level}`)).join("、")}`);
}

function sendState() {
  if (!petWin || petWin.isDestroyed()) return;
  petWin.webContents.send("pet:state", { ...describe(game.state), account: accountLabel(), status: game.state?.status || "connecting" });
  const look = lookOf(game.state);
  const key = JSON.stringify(look);
  if (key !== game.lastLook) {
    game.lastLook = key;
    petWin.webContents.send("pet:look", look);
  }
}

// ── 角色圖：從遊戲站抓，存在本機 ──────────────────────────

const ASSET_RE = /^assets\/players\/[01]\/(movement\.json|movement-\d+\.webp|gear\/\d+\.json|gear\/\d+-\d+\.webp)$/;
const assetFetches = new Map();

async function getAsset(rel, bundled = false) {
  if (typeof rel !== "string" || !ASSET_RE.test(rel)) throw new Error("bad asset path");
  // 預設套裝隨小檔附上，首次啟動及離線時不必向遊戲下載；玩家外觀仍使用原快取。
  // 內附沒有的（例如另一個性別、換了裝備）就照一般方式向遊戲站抓、存快取。
  if (bundled === true) {
    try { return fs.readFileSync(path.join(__dirname, "pet", "default", ...rel.slice("assets/".length).split("/"))); } catch {}
  }
  const file = path.join(app.getPath("userData"), "assets", ...rel.split("/"));
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs < ASSET_KEEP_MS) return fs.readFileSync(file);
  } catch {}
  if (!assetFetches.has(rel)) {
    assetFetches.set(rel, (async () => {
      try {
        const res = await gameSession().fetch(`${GAME_ORIGIN}/${rel}`);
        // 網站找不到檔案會回首頁（200 + HTML），不能當成圖存
        if (!res.ok || (res.headers.get("content-type") || "").includes("text/html")) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, buf);
        return buf;
      } catch (e) {
        if (fs.existsSync(file)) return fs.readFileSync(file); // 舊的總比沒有好
        throw e;
      } finally {
        assetFetches.delete(rel);
      }
    })());
  }
  return assetFetches.get(rel);
}
ipcMain.handle("pet:asset", (_e, rel, bundled) => getAsset(rel, bundled));
ipcMain.handle("pet:art", () => ({ gear: art.gear, order: art.order, layerOrders: art.layerOrders, actions: art.actions }));

// ── 桌寵視窗 ──────────────────────────────────────────────

// 顯示卡程式（GPU process）當掉重開後，透明視窗會變成全透明、什麼都畫不出來，桌寵圖示就不見了，遊戲照跑
// （使用者 2026-11-24：跑一段時間桌寵不見；當時 GPU 程式 09:29 重開過）。收到就把桌寵視窗整個重建。
let gpuRebuildTimer, gpuRebuildLater;
// GPU-GAME-REFRESH-BEGIN
let gpuGameRefreshTimer, gpuGameResumeTimer, gpuGameRefreshSeq = 0;
async function refreshGameFrameAfterGpu(seq) {
  const win = game.win;
  if (quitting || seq !== gpuGameRefreshSeq || !game.shown || !win || win.isDestroyed()) return;
  try {
    // 與藏起再叫出遊戲相同：先進入省電卸下舊場景，再依目前顯示狀態重建，保留連線。
    await win.webContents.executeJavaScript("window.__rajaPetPowerSave && __rajaPetPowerSave(true)");
  } catch {
    if (!quitting && seq === gpuGameRefreshSeq && game.win === win && !win.isDestroyed()) syncParked();
    return;
  }
  if (quitting || seq !== gpuGameRefreshSeq || game.win !== win || win.isDestroyed()) return;
  gpuGameResumeTimer = setTimeout(() => {
    if (quitting || seq !== gpuGameRefreshSeq || game.win !== win || win.isDestroyed()) return;
    syncParked(); // 玩家在這段時間藏起視窗時，沿用隱藏狀態，不自動叫出。
    win.webContents.invalidate();
    logGame("釋放記憶體後：重新取得遊戲畫面");
  }, 200);
}
// GPU-GAME-REFRESH-END

function rebuildPetWindow(why) {
  if (quitting || !petWin) return;
  const old = petWin;
  logGame(`${why}：桌寵視窗重建`);
  createPetWindow();
  petWin.webContents.once("did-finish-load", () => setTimeout(() => { if (!old.isDestroyed()) old.destroy(); }, 500));
}
app.on("child-process-gone", (_e, d) => {
  if (d.type !== "GPU" || quitting) return;
  clearTimeout(gpuRebuildTimer);
  clearTimeout(gpuRebuildLater);
  clearTimeout(gpuGameRefreshTimer);
  clearTimeout(gpuGameResumeTimer);
  const frameSeq = ++gpuGameRefreshSeq;
  gpuGameRefreshTimer = setTimeout(() => refreshGameFrameAfterGpu(frameSeq), 5000);
  gpuRebuildTimer = setTimeout(() => rebuildPetWindow(`顯示卡程式重開（${d.reason}）`), 3000);
  // 顯示卡驅動重設（TDR）時 Windows 的桌面合成也會跟著重開、解析度來回變，太早重建的視窗會失去透明、
  // 變成一條黑底蓋住畫面底部（使用者 2026-11-29）：等穩定了再重建一次
  gpuRebuildLater = setTimeout(() => rebuildPetWindow("畫面穩定後再確認一次"), 20000);
});

/** 桌寵長條該在的位置：主螢幕工作區（不含工作列）最下面、全寬。 */
function petStripBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  return { x: area.x, y: area.y + area.height - PET_STRIP_HEIGHT, width: area.width, height: PET_STRIP_HEIGHT };
}
function fitPetWindow() {
  if (!petWin || petWin.isDestroyed()) return;
  const want = petStripBounds(), now = petWin.getBounds();
  if (["x", "y", "width", "height"].every((k) => Math.abs(now[k] - want[k]) <= 1)) return;
  petWin.setBounds(want);
  logGame(`螢幕變了：桌寵放回螢幕底部（${now.width}×${now.height} → ${want.width}×${want.height}）`);
}

function createPetWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  petWin = new BrowserWindow({
    x: area.x,
    y: area.y + area.height - PET_STRIP_HEIGHT,
    width: area.width,
    height: PET_STRIP_HEIGHT,
    transparent: true,
    // 隱藏＝透明度 0＋完全不收滑鼠，視窗本身一直顯示（見 hidePetWindow）
    show: true,
    opacity: petHidden ? 0 : 1,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    // 不讓 Chromium 把桌寵當成「沒人看到」就停畫（透明視窗停畫＝整隻不見）
    webPreferences: { preload: path.join(__dirname, "pet-preload.js"), backgroundThrottling: false },
  });
  petWin.setAlwaysOnTop(true, "screen-saver");
  petWin.on("minimize", () => {
    if(petHidden)return;
    petWin.restore();
    petWin.setAlwaysOnTop(true, "screen-saver");
  });
  petMouseOff();
  // 螢幕設定變了（休眠醒來、螢幕重新接上、縮放比例改了）Windows 會把視窗縮小或移走，桌寵就浮在半空、跑出畫面（使用者 2026-11-23）：
  // 收到螢幕變動就重新貼回底部；另外每 30 秒對一次位置（有些變動不會發事件）
  let fitTimer;
  const fitSoon = () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitPetWindow, 1500); };
  const screenEvents = ["display-metrics-changed", "display-added", "display-removed"];
  if (typeof screen.on === "function") screenEvents.forEach((ev) => screen.on(ev, fitSoon));
  const fitCheck = setInterval(fitPetWindow, 30000);
  petWin.on("closed", () => {
    if (typeof screen.removeListener === "function") screenEvents.forEach((ev) => screen.removeListener(ev, fitSoon));
    clearInterval(fitCheck);
    clearTimeout(fitTimer);
  });
  petWin.loadFile(path.join(__dirname, "pet", "index.html"));
  // 桌寵畫面那個程式當掉：重新載入
  petWin.webContents.on("render-process-gone", (_e, d) => {
    if (quitting || d.reason === "clean-exit") return;
    logGame(`桌寵畫面停掉了（${d.reason}），重新載入`);
    setTimeout(() => { if (petWin && !petWin.isDestroyed()) petWin.webContents.reload(); }, 1000);
  });
  petWin.webContents.on("did-finish-load", () => {
    petInteractive = false;
    petMouseOff();
    petWin.webContents.send("pet:hidden", petHidden);
    petWin.webContents.send("pet:size", settings.size);
    petWin.webContents.send("pet:stay", settings.stay);
    if (clickThrough) petWin.webContents.send("pet:click-through", true);
    petWin.webContents.send("pet:position", slot < 5 ? (slot + 1) / 6 : 0.1 + 0.8 * (((slot - 4) * 0.61803398875) % 1));
    game.lastLook = undefined;
    sendState();
  });
}

// 原生游標位置使用 DIP，與透明視窗及 renderer 的 CSS 座標一致。
// 不依賴 Windows 對重疊透明視窗轉送 mousemove，避免一般模式也一直穿透。
ipcMain.handle("pet:pointer", (e) => {
  if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return null;
  if (!petShown()) return { visible: false };
  const cursor = screen.getCursorScreenPoint(), bounds = petWin.getContentBounds();
  return { visible: true, x: cursor.x - bounds.x, y: cursor.y - bounds.y };
});
ipcMain.on("pet:interactive", (e, on) => {
  if (!petWin || petWin.isDestroyed() || e.sender !== petWin.webContents) return;
  if (petHidden) { petInteractive = false; return; }
  // renderer 已在勿擾模式下檢查 Ctrl；此處仍須接受暫時互動，否則永遠收不到右鍵。
  const next = on === true && !petHidden;
  if (petInteractive === next) return;
  petInteractive = next;
  petWin.setIgnoreMouseEvents(!petInteractive, { forward: true });
});
ipcMain.on("pet:toggle-game", toggleGame);
ipcMain.on("pet:menu", () => buildMenu().popup({ window: petWin }));

function notice(text) {
  if (quitting || clickThrough || petHidden) return;
  if (petShown() && !clickThrough) petWin.webContents.send("pet:notice", text);
  else if (Notification.isSupported()) new Notification({ title: "龍族桌寵", body: text }).show();
}

const petShown = () => !petHidden && !!petWin && !petWin.isDestroyed() && petWin.isVisible() && !petWin.isMinimized();
function showPet() {
  if(quitting||!petWin||petWin.isDestroyed())return false;
  const wasHidden=petHidden;petHidden=false;
  if(wasHidden){
    petInteractive=false;
    petMouseOff();
    petWin.webContents.send("pet:mouse-reset");
    petWin.webContents.send("pet:hidden", false);
    petWin.setOpacity(1);
  }
  if (petWin.isMinimized()) petWin.restore();
  if (!petWin.isVisible()) petWin.showInactive();
  petWin.setAlwaysOnTop(true, "screen-saver");
  if(wasHidden)onChange();
  return true;
}
// 隱藏不能用 petWin.hide()：桌寵視窗（focusable:false＋backgroundThrottling:false）hide() 再顯示後，
// Windows 會把滑鼠「按下」吃掉、只收得到放開 → 再也拖不動、按不到右鍵（使用者 2026-12-03 回報，實機重現）。
// 改成透明度 0＋完全不收滑鼠（不轉送移動），畫面暫停繪製省資源。
function hidePetWindow(){
  if(quitting||petHidden)return;
  petHidden=true;petInteractive=false;
  if(petWin&&!petWin.isDestroyed()){
    petMouseOff();
    petWin.webContents.send("pet:mouse-reset");
    petWin.webContents.send("pet:hidden", true);
    petWin.setOpacity(0);
  }
  onChange();
}
/** 桌寵不收點擊：顯示中轉送滑鼠移動（游標移到身上才改成可點）；隱藏中完全不收。 */
function petMouseOff() {
  if (!petWin || petWin.isDestroyed()) return;
  if (petHidden) petWin.setIgnoreMouseEvents(true);
  else petWin.setIgnoreMouseEvents(true, { forward: true });
}

function setClickThrough(on) {
  clickThrough = on;
  if (on) petInteractive = false;
  if (petHidden) petMouseOff();
  else petWin.setIgnoreMouseEvents(!petInteractive, { forward: true });
  petWin.webContents.send("pet:click-through", on);
}

function setSize(size) {
  settings.size = size;
  saveSettings();
  petWin.webContents.send("pet:size", size);
}

function setStay(on) {
  settings.stay = on;
  saveSettings();
  petWin.webContents.send("pet:stay", on);
}

function setAutoStart(on) {
  settings.autoStart = on;
  saveSettings();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on });
}

function reconnect() {
  offlineLifeHold = false;
  game.state = undefined;
  sendState();
  loadGame();
}

/** 選單最上面那行：「職業，角色名（Lv.等級 經驗%）」。 */
function menuTitle() {
  const c = game.state?.character;
  if (!c?.name) return `${accountLabel()}・尚未登入角色`;
  const cls = codex.classes?.find((x) => x.id === c.classId)?.name;
  const pct = typeof game.state?.expPct === "number" ? ` ${game.state.expPct.toFixed(2)}%` : "";
  return `${cls ? `${cls}，` : ""}${c.name}（Lv.${c.level}${pct}）`;
}

// 右鍵選單分類（使用者 2026-11-23 指定）：新功能照性質放進「登入設定／練功設定／桌寵設定」，分不出來就先問使用者
let offlineLifeClosing = false, offlineLifeHold = false;
async function closeAfterOfflineLife() {
  if (offlineLifeClosing || quitting) return { error: "此桌寵正在處理或已關閉" };
  const cfg = cleanLife({ ...settings.auto.life, enabled: true });
  if (!cfg.enabled) { notice("請先在生活技能設定選好製作配方"); openLife(); return { error: "生活技能尚未設定" }; }
  if (!game.win || game.win.isDestroyed() || game.state?.status !== "ingame") {
    notice("請先登入角色再回城掛生產"); return { error: "尚未登入角色" };
  }
  offlineLifeClosing = true; offlineLifeHold = true;
  clearTimeout(game.retryTimer);
  notice("回城掛生產中，確認下線後會關閉此桌寵");
  try {
    const result = await game.win.webContents.executeJavaScript(
      `window.__rajaPetOfflineLife ? window.__rajaPetOfflineLife.start(${JSON.stringify(cfg)}) : { error: "遊戲尚未載入，請重新連線" }`);
    if (!result?.ok) throw new Error(result?.error || "尚未確認下線成功");
    logGame("回城掛生產：已確認下線，關閉此桌寵");
    if (!quitting) onClose();
    return { ok: true };
  } catch (e) {
    logGame("回城掛生產未完成：" + e.message);
    notice("未關閉桌寵，已暫停自動登入與練功：" + e.message);
    return { error: e.message };
  } finally { offlineLifeClosing = false; }
}

function buildMenu() {
  const m = managerMenu();
  return Menu.buildFromTemplate([
    { label: menuTitle(), enabled: false },
    { type: "separator" },
    { label: game.shown ? "隱藏遊戲視窗" : "開啟遊戲視窗", accelerator: TOGGLE_KEY, click: toggleGame },
    { label: "對話…", click: openChat }, // 使用者 2026-11-23 指定放最上面這區
    ...(m.update ? [m.update] : []),
    m.manage,
    // 使用者 2026-11-23：開遊戲畫面不再自動暫停，要停由玩家自己按（放在「桌寵管理」下面）
    { label: "停止目前所有動作", submenu: stopMenuItems() },
    { type: "separator" },
    { label: browserLogin ? "登入設定（登入中）" : "登入設定", submenu: [
      { label: "重新連線（重新載入遊戲）", click: reconnect },
      ...(browserLogin ? [{ label: "登入好了，接到桌寵（幫你關掉 Chrome）", click: () => browserLogin?.done() }] : []),
      browserLogin
        ? { label: "取消用 Chrome 登入", click: () => browserLogin?.cancel() }
        : { label: currentAccount() ? "重新登入（開 Chrome，幫你填帳號密碼）…" : "登入（開 Chrome）…", click: startBrowserLogin },
      { label: "開機自動啟動", type: "checkbox", checked: app.isPackaged ? app.getLoginItemSettings().openAtLogin : false, enabled: app.isPackaged, click: (i) => setAutoStart(i.checked) },
    ] },
    { type: "separator" },
    { label: "練功設定", submenu: [
      { label: "停止練功（回主城休息）", type: "radio", checked: !!settings.paused, click: () => setTrainMode("stop") },
      { label: "打怪練功", type: "radio", checked: !settings.paused && trainMode() === "hunt", click: () => setTrainMode("hunt") },
      { label: "練生活技能（待在主城）", type: "radio", checked: !settings.paused && trainMode() === "life", click: () => setTrainMode("life") },
      { type: "separator" },
      m.team,
      m.guild,
      m.inv,
      { label: settings.auto.dismantle.enabled ? "分解（自動中）…" : "分解…", click: openDismantle }, // 使用者 2026-11-26：分解另外一個視窗
      { label: "裝備強化…", click: openForge }, // 使用者 2026-12-06：自動點身上裝備（強化、提升稀有度、洗鍊、升階）
      { label: "小百科（裝備）…", click: openCodex },
      { label: settings.auto.life.enabled ? "生活技能（練習中）…" : "生活技能…", click: openLife },
    ] },
    { type: "separator" },
    { label: "桌寵設定", submenu: [
      { label: "原地不走動", type: "checkbox", checked: settings.stay, click: (i) => setStay(i.checked) },
      { label: "大小", submenu: SIZE_CHOICES.map((n) => ({ label: `${n}%`, type: "radio", checked: settings.size === n, click: () => setSize(n) })) },
      { label: "專注模式（滑鼠穿過桌寵）", type: "checkbox", accelerator: CLICK_THROUGH_KEY, checked: clickThrough, click: (i) => setClickThrough(i.checked) },
      m.recall,
      ...(m.memory ? [m.memory] : []),
    ] },
    { type: "separator" },
    { label: "關閉此桌寵", click: onClose },
    { label: "回到城內掛生產後關閉", enabled: !offlineLifeClosing, click: closeAfterOfflineLife },
    ...(m.offlineAll ? [m.offlineAll] : []),
    { label: "關閉全部桌寵", click: () => app.quit() },
  ]);
}


  return {
    accountId, events, handlers,
    closeAfterOfflineLife,
    /** 組隊練功：主程式指定這隻當隊長／隊員；null＝不組隊（leave＝順便離開遊戲裡的隊伍）。 */
    setNativeTarget(mapId,mob){setNativeTarget(mapId,mob);sendAuto();},
    setTeam(t, leave = false) {
      team = t || null;
      syncTeamMap();
      if (leave) teamLeave = Date.now();
      if (team) logGame(`組隊：${team.role === "leader" ? `當隊長，帶 ${team.members.join("、")} 去「${team.mapName}」` : `當隊員，等 ${team.leader}`}`);
      else if (leave) logGame("組隊：解散");
      sendAuto();
    },
    setTeamMembers(members) { if(team?.role!=="leader")return;team={...team,members:[...members]};sendAuto(); },
    /** 組隊中隊長換房間（私人房／公開房 N／快速加入）。 */
    setTeamPriority(on) {
      if(!team)return;
      team={...team,bossFirst:on===true};
      logGame(on?"組隊：先找BOSS已開啟":"組隊：先找BOSS已關閉");
      sendAuto();
    },
    setTeamRoom(room, where = {}) {
      if (!team) return;
      team = { ...team, ...where, room, ...(team.role === "member" ? { dest: null } : {}) };
      syncTeamMap();
      logGame(`組隊：換到「${team.mapName || team.mapId}」${room.kind === "public" ? (room.no ? `公開房 ${room.no}` : room.best ? "人最多的公開房" : "公開房（快速加入）") : "私人房"}`);
      sendAuto();
    },
    /** 公開房組隊：主程式把隊長進的公開房（{mapId,no,code}）轉給隊員。 */
    setTeamDest(dest) {
      if (!team || team.role !== "member") return;
      team = { ...team, dest: dest || null };
      if (dest) logGame(`組隊：${team.leader} 在公開房 ${dest.no}，跟過去`);
      sendAuto();
    },
    /** 主程式寫一行到這隻的紀錄（game-log）。1.1.17：main.js 的 op.log?.() 原本沒有這個方法，訊息都沒寫進去。 */
    log(text) { logGame(String(text).slice(0, 300)); },
    /** 轉移隊長：叫這隻（現在的隊長）在遊戲裡把隊長交給 name。 */
    partyTransfer(name) {
      return inGame(`window.__rajaPetParty ? window.__rajaPetParty.transfer(${JSON.stringify(String(name).slice(0, 32))}) : { error: "遊戲還沒載入" }`)
        .then((r) => (r && !("ready" in r) ? r : { error: "遊戲還沒載入" }));
    },
    /** 讀公開房清單（組隊頁用，經隊長的遊戲連線讀）。 */
    async listRooms(mapId, after) {
      if (!game.win || game.win.isDestroyed() || game.loading || game.state?.status !== "ingame") return { error: "這隻桌寵還沒進到遊戲" };
      const args = [String(mapId || "").slice(0, 32), Number(after) || 0].map((v) => JSON.stringify(v)).join(",");
      return game.win.webContents.executeJavaScript(`window.__rajaPetRooms ? window.__rajaPetRooms.list(${args}) : { error: "遊戲還沒載入" }`).catch(() => ({ error: "讀不到公開房" }));
    },
    /** 不組隊自己打（組隊練功頁）：離開隊伍，練功地圖、指定怪物記進自動補給設定，馬上去那張圖開打；停止練功中也一併恢復。 */
    goSolo({ mapId, mapName, mob, mobName, bossFirst, spot, room, keepNativeTargets }) {
      team = null;
      teamLeave = Date.now();
      const sup = settings.auto.supply;
      settings.auto.supply = { ...sup, huntRoom: room?.kind === "private" ? room : { kind: "public" }, huntMap: mapId, huntMob: mob || 0, huntMobMap: mob ? mapId : "", huntBossFirst: bossFirst === true, huntBossMap: bossFirst ? mapId : "" };
      settings.auto.revive = { ...settings.auto.revive, spot: spot !== false };
      settings.auto = cleanAuto(settings.auto);
      // 自己打＝打怪練功：停止練功、練生活技能都切回來（生活技能開著會把它拉回主城）
      settings.paused = false;
      settings.trainMode = "hunt";
      if (settings.auto.life.enabled) settings.auto.life = cleanLife({ ...settings.auto.life, enabled: false });
      updateGameMenu(); updateGameTitle();
      goHunt = { id: Date.now(), mapId, room: settings.auto.supply.huntRoom };
      if(!keepNativeTargets)setNativeTarget(mapId,mob);
      saveSettings();
      logGame(`自己打：去「${mapName}」${mobName ? `，指定怪物「${mobName}」` : ""}`);
      sendAuto();
      onChange();
    },
    /** 指定交易：主程式指定這隻要給／收；null＝取消。 */
    setTrade(job) {
      trade = job || null;
      if (trade && !trade.meet && !trade.ready) logGame(`交易：${trade.role === "give" ? `交給 ${trade.to}` : `收 ${trade.from} 的`}`);
      sendAuto();
    },
    /** 全部桌寵的販售規則（主程式改了就送來）。 */
    setSellGlobal(g) { sellGlobal = g || { enabled: false, rules: [] }; sendAuto(); },
    /** 這隻自己的販售設定（物品欄視窗改的）。 */
    setSell(cfg) { settings.auto.sell = cleanSell(cfg); saveSettings(); sendAuto(); },
    invInfo() {
      const s = game.state, a = s?.auto;
      return {
        accountId, label: accountLabel(), status: s?.status || "connecting", name: s?.character?.name || "", level: s?.character?.level,
        classId: a?.char?.classId, town: !!s?.town, dead: !!s?.dead, watching: game.shown, inv: a?.inv ?? null, trade: a?.trade ?? null, job: trade, guild:a?.guild??null,
        sell: settings.auto.sell, sellNow: a?.sell ?? null, sellActive: sellRules().length,
        log: autoLog.filter((l) => / 交易/.test(l)).slice(-8),
      };
    },
    teamInfo() {
      const s = game.state, a = s?.auto;
      return {
        accountId, label: accountLabel(), status: s?.status || "connecting",
        name: s?.character?.name || "", level: s?.character?.level, classId: a?.char?.classId,
        mapId: s?.mapId, mapName:s?.roomName||(a?.huntMaps||[]).find(m=>m.id===s?.mapId)?.name||(s?.lastHuntMap?.id===s?.mapId?s?.lastHuntMap?.name:null)||s?.mapId||"", town: !!s?.town, dead: !!s?.dead, watching: game.shown,
        roomTiers: a?.roomTiers ?? null, huntRoom: settings.auto.supply.huntRoom, huntMaps: a?.huntMaps ?? [], lastHuntMap: s?.lastHuntMap ?? settings.lastHuntMap ?? null, huntMap: settings.auto.supply.huntMap || "", bossFirst: !!settings.auto.supply.huntBossFirst, spot:settings.auto.revive.spot!==false, nativeTargets:a?.nativeTargets||{available:false}, huntMob:settings.auto.supply.huntMobMap===settings.auto.supply.huntMap?settings.auto.supply.huntMob:0,
        party: a?.party ?? null, teamState: a?.teamState || "", team, teamRoom: a?.teamRoom ?? null, teamStuck: a?.teamStuck ?? null, room: a?.room ?? null,
        tower: s?.tower ?? null, breath: s?.breath ?? null, treasure: s?.treasure ?? null,
        log: autoLog.filter((l) => / 組隊|復活|倒下/.test(l)).slice(-8),
      };
    },
    /** 遊戲的維護預告 { start, end, active, text }（毫秒時間），沒有就 null。 */
    maintInfo() { const m = game.state?.status === "ingame" ? game.state.maint : null; return m && m.start > 0 ? m : null; },
    /** 組隊全滅：叫這隻立即回城（見 game-hook.js 的 __rajaPetWipe）。 */
    wipeRecall: () => inGame("window.__rajaPetWipe ? window.__rajaPetWipe() : { skip: true }"),
    /** 試煉之塔（使用者 2026-12-09，見 game-hook.js 的 TOWER-BEGIN）：start(job)／stop()／quota()。 */
    breathEnter: (diff, repeat) => inGame("window.__rajaPetBreath?.enter("+JSON.stringify(diff)+","+JSON.stringify(!!repeat)+")"),
    breathQuota: () => inGame('window.__rajaPetBreath?.quota ? window.__rajaPetBreath.quota() : { error: "遊戲還沒載入" }').then((r) => (r && !("ready" in r) ? r : { error: "遊戲還沒載入" })),
    breathStop: () => inGame("window.__rajaPetBreath?.stop ? window.__rajaPetBreath.stop() : { ok: true }"),
    /** 自動藏寶圖（見 game-hook.js 的 TREASURE-BEGIN）：start({identify})／stop()。 */
    treasureCall(method, opts) {
      if (!["start", "stop"].includes(method)) return Promise.resolve({ error: "not allowed" });
      if (method === "start") logGame("藏寶圖：自動開始" + (opts?.identify === false ? "（不鑑定）" : "") + (opts?.pick === "low" ? "（最低等先用）" : opts?.pick === "high" ? "（最高等先用）" : ""));
      const arg = method === "start" ? JSON.stringify({ identify: opts?.identify !== false, pick: ["low", "high"].includes(opts?.pick) ? opts.pick : "" }) : "";
      return inGame(`window.__rajaPetTreasure ? window.__rajaPetTreasure.${method}(${arg}) : { error: "這一版遊戲接不到藏寶圖" }`)
        .then((r) => (r && !("ready" in r) ? r : { error: "遊戲還沒載入" }));
    },
    /** 藏寶圖頁拉人進隊伍：{act:"lead",names}／{act:"join",from}。 */
    treasureParty: (op) => inGame("window.__rajaPetTreasure?.party ? window.__rajaPetTreasure.party(" + JSON.stringify(op && typeof op === "object" ? { act: String(op.act), names: Array.isArray(op.names) ? op.names.map(String) : undefined, from: op.from == null ? undefined : String(op.from) } : {}) + ") : { error: \"這一版遊戲接不到組隊\" }"),
    /** 藏寶圖：叫這隻跟隊長進藏寶圖（主程式的 treasureFollowTick）。 */
    treasureFollow: (name, place) => inGame("window.__rajaPetTreasure?.follow ? window.__rajaPetTreasure.follow(" + JSON.stringify(String(name)) + "," + JSON.stringify(String(place)) + ") : { skip: true }"),
    /** 藏寶圖：隊長把隊長轉給 name（用藏寶圖的人當隊長）。 */
    partyTransfer: (name) => inGame("(async()=>{const g=window.__rajaGame;if(!g)return {error:'遊戲還沒載入'};try{const r=await g.net.request({op:'party',act:'transfer',name:" + JSON.stringify(String(name)) + "});return r&&r.op==='ok'?{ok:true}:{error:String(r&&r.code||'轉隊長失敗')}}catch(e){return {error:String(e&&(e.code||e.message)||e)}}})()"),
    towerCall(method, job) {
      if (!["start", "stop", "quota"].includes(method)) return Promise.resolve({ error: "not allowed" });
      if (method === "start") logGame("試煉之塔：" + (job?.role === "member" ? "跟隊長進塔" : job?.role === "leader" ? "帶隊進塔" : "單人進塔"));
      const arg = method === "start" ? JSON.stringify(job || {}) : "";
      return inGame(`window.__rajaPetTower ? window.__rajaPetTower.${method}(${arg}) : { error: "這一版遊戲接不到試煉之塔" }`)
        .then((r) => (r && !("ready" in r) ? r : { error: "遊戲還沒載入" }));
    },
    settingsKind(sender) {
      return [["auto",autoWin],["idle",idleWin],["life",lifeWin],["dismantle",dismantleWin],["forge",forgeWin]].find(([,w])=>w&&!w.isDestroyed()&&w.webContents===sender)?.[0] || null;
    },
    async settingsCall(kind, method, ...args) {
      if(kind==="auto") return method==="get"?autoStatus():method==="set"?saveAuto(args[0]):null;
      if(kind==="life") return method==="get"?lifeInfo():method==="set"?saveLife(args[0]):method==="save"?saveLife(args[0],true):method==="buyTool"?buyLifeTool(args[0]):null;
      if(kind==="dismantle") return method==="get"?dismantleInfo():method==="set"?saveDismantle(args[0]):method==="run"?runDismantle(args[0]):null;
      // items＝遊戲圖示格子、卡片、立繪、樣式（跟物品欄視窗同一套，見 ui/item-grid.js）
      if(kind==="forge") return method==="get"?forgeInfo(args[0]):method==="run"?forgeRun(args[0]):method==="stop"?forgeGame("window.__rajaPetForge.stop()",{ok:false}):method==="items"?this.itemsCall(...args):method==="fuseSet"?saveFuse(args[0]):null;
      if(kind==="idle") {
        if(method==="get")return inGame("window.__rajaPetPrefs.get()");
        if(method==="set"&&PREF_KEYS.has(args[0]))return inGame(`window.__rajaPetPrefs.set(${JSON.stringify(args[0])},${JSON.stringify(args[1]??null)})`);
        if(method==="share")return inGame(`window.__rajaPetPrefs.share(${typeof args[0]==="boolean"?args[0]:"undefined"})`);
      }
      return {error:"not allowed"};
    },
    /** 找隊友：這隻現在在哪（不在練功圖回 null）、同一間房其他桌寵的位置（見 game-hook.js 的 __rajaPetGuide）。 */
    guidePos: () => inGame("window.__rajaPetGuide ? window.__rajaPetGuide.pos() : null").then((r) => (r && !("ready" in r) ? r : null)),
    guideSet: (list) => inGame(`window.__rajaPetGuide ? (window.__rajaPetGuide.set(${JSON.stringify(list)}), {}) : {}`),
    /** 物品欄視窗的遊戲圖示格子、卡片、立繪、樣式（見 game-hook.js 的 __rajaPetItems）。 */
    itemsCall(fn, ...args) {
      if (!["slots", "hover", "figure", "style"].includes(fn)) return Promise.resolve({ error: "not allowed" });
      return inGame(`window.__rajaPetItems ? window.__rajaPetItems.${fn}(${args.map((a) => JSON.stringify(a ?? null)).join(",")}) : { error: "遊戲還沒載入" }`)
        .then((r) => (r && !("ready" in r) ? r : { error: "遊戲還沒載入" }));
    },
    warehouseCall(method,req){
      if(!["get","move"].includes(method))return Promise.resolve({error:"不允許的倉庫操作"});
      return inGame(`window.__rajaPetWarehouse ? window.__rajaPetWarehouse.call(${JSON.stringify(method)},${JSON.stringify(req)}) : {ready:false,error:"倉庫介面尚未載入，請重新啟動桌寵"}`);
    },
    async nativeTargetsCall(method,mapId,monsters){
      if(!["get","set"].includes(method))return {error:"不允許的指定怪物操作"};
      const args=method==="set"?[mapId,monsters].map(v=>JSON.stringify(v)).join(","):"";
      const result=await inGame(`window.__rajaPetTargets ? window.__rajaPetTargets.${method}(${args}) : {available:false}`);
      if(result?.available&&game.state?.auto)game.state.auto.nativeTargets=result;
      if(result?.error||method==="get")return result;
      const state=await inGame("window.__rajaPetTargets ? window.__rajaPetTargets.get() : {available:false}");
      if(game.state?.auto&&state?.available)game.state.auto.nativeTargets=state;
      onChange();return state;
    },
    guildCall(method, value) {
      if(!["get","invite","answer"].includes(method))return Promise.resolve({error:"不允許的公會操作"});
      return inGame(`window.__rajaPetGuild ? window.__rajaPetGuild.call(${JSON.stringify(method)},${JSON.stringify(value??null)}) : {ready:false}`);
    },
    supportInfo() { return inGame("window.__rajaPetPrefs.support ? window.__rajaPetPrefs.support() : {ready:false}"); },
    owns(sender) { return [petWin, game.win, autoWin, idleWin, codexWin, lifeWin, chatWin, dismantleWin, forgeWin].some(w => w && !w.isDestroyed() && w.webContents === sender); },
    start() { loadSettings(); createPetWindow(); createGame(); },
    /** 桌寵畫面還有沒有在畫（main.js 巡查用）：{ win, frames, hidden }；還沒載好、不該顯示回傳 null，畫面程式沒回應 hidden＝true。 */
    async petHealth() {
      const win = petWin;
      if (quitting || !win || win.isDestroyed() || !petShown() || win.webContents.isLoading()) return null;
      const r = await Promise.race([
        win.webContents.executeJavaScript("({ frames: window.petFrames, hidden: document.visibilityState !== 'visible' })").catch(() => null),
        new Promise((done) => setTimeout(() => done({ dead: true }), 5000)),
      ]);
      if (win !== petWin || win.isDestroyed()) return null;
      if (r?.dead) return { win: win.id, frames: 0, hidden: true };
      return r && Number.isFinite(r.frames) ? { win: win.id, frames: r.frames, hidden: !!r.hidden } : null;
    },
    rebuild: rebuildPetWindow, log: logGame,
    hidden: () => petHidden, hide: hidePetWindow,
    show: showPet, showGame: () => showGame(true), toggleGame, login: startBrowserLogin, openAutoSettings, openIdleSettings, say: notice,
    finishLogin() { browserLogin?.done(); },
    menu: buildMenu,
    focusMode() { setClickThrough(!clickThrough); },
    async snapshot(dir, suffix = "") {
      if (quitting) return;
      fs.writeFileSync(path.join(dir, `snap-pet${suffix}.png`), (await petWin.webContents.capturePage()).toPNG());
      fs.writeFileSync(path.join(dir, `snap-game${suffix}.png`), (await game.win.webContents.capturePage()).toPNG());
      if (autoWin) fs.writeFileSync(path.join(dir, `snap-auto${suffix}.png`), (await autoWin.webContents.capturePage()).toPNG());
      if (idleWin) fs.writeFileSync(path.join(dir, `snap-idle${suffix}.png`), (await idleWin.webContents.capturePage()).toPNG());
      const s = game.state ? { ...game.state, bag: Object.keys(game.state.bag ?? {}).length } : null;
      fs.writeFileSync(path.join(dir, `snap-state${suffix}.json`), JSON.stringify({ accountId, shown: game.shown, state: s, describe: describe(game.state), look: lookOf(game.state) }, null, 1));
    },
    pickChar,
    info() { return { accountId, label: accountLabel(), status: game.state?.status || "connecting", character: game.state?.character?.name || "", level: game.state?.character?.level, loggingIn: !!browserLogin, hidden: petHidden, paused: !!settings.paused, trainMode: trainMode() }; },
    dispose() {
      quitting = true;
      browserLogin?.cancel();
      if (accountId) vpn.stop(accountId);
      clearInterval(loginTimer); clearTimeout(game.retryTimer); clearTimeout(eventTimer); clearTimeout(gpuRebuildTimer); clearTimeout(gpuRebuildLater);
      ++gpuGameRefreshSeq; clearTimeout(gpuGameRefreshTimer); clearTimeout(gpuGameResumeTimer);
      pendingStorage = undefined; pendingEvents = [];
      for (const w of [autoWin, idleWin, chatWin, dismantleWin, game.win, petWin]) if (w && !w.isDestroyed()) w.destroy();
    },
  };
};

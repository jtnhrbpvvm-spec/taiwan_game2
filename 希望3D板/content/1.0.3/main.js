// 放置希望3D桌寵：3D 版遊戲在一個藏起來的視窗裡照常掛機，桌面上只留一隻會走動的角色。
// 由直式版的桌寵（上一層資料夾）改來的，兩個程式各自獨立：存檔、設定、快捷鍵、更新來源都分開，可以同時開。
//
// 兩個視窗：
//   gameWin = 官方遊戲網頁，平常不顯示；Ctrl+Alt+J（或對桌寵點兩下）叫出來操作，再按一次藏回去
//   petWin  = 貼在工作區底部的透明長條，上面畫桌寵；滑鼠不在桌寵身上時整條都是穿透的
const { app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, net, powerMonitor, screen, shell } = require("electron");
const fs = require("fs");
const path = require("path");
// 外殼（boot.js）提供的功能：自動更新、回報這份內容能正常跑
const petShell = global.petShell;
const mall = require("./mall");
const income = require("./income");
const gm = require("./gm");
const { iwPetCareTick } = require("./petcare");
const verticalSave = require("./vertical-save");
const { assetRequest } = require("./game-data");
const offline = require("./offline");
const accounts = require("./accounts");
const browsers = require("./browsers");
let gameDataVersions = {};

const GAME_URL = "https://idle-seal-3d.pp771007.workers.dev/";
// 桌寵的外觀用直式版遊戲站的動畫表（3D 版只有立體模型，沒有這種圖；玩家自己的角色由 hero-look.js 現場拍）；怪物編號和名稱兩邊一樣
const SPRITE_URL = "https://idle-seal.pp771007.workers.dev/";
// 同網域的純文字檔。要動 localStorage／sessionStorage 時先開這個，不要開遊戲本身：
// 遊戲一開就會佔住「這個分頁正在玩」的鎖，接著重新整理會被自己擋在「另一個分頁正在玩」。
const STORAGE_URL = GAME_URL + "version.json";
const SAVE_KEY = "idle-seal.save";
const ENTER_KEY = "idle-seal.enter"; // 遊戲自己的「載入後直接進這個角色」記號（sessionStorage）
const TAB_LOCK_KEY = "idle-seal.tab";
const TOGGLE_KEY = "Control+Alt+J";
const CLICK_THROUGH_KEY = "Control+Alt+K";
const MAX_LOOT_SHOWN = 4; // 一次存檔之間撿到很多種東西時，桌寵頭上最多冒幾個
const POLL_MS = 3000;
const PET_STRIP_HEIGHT = 320; // 要放得下拉到最大的桌寵＋頭上的提示框
const DEFAULT_MODEL = "t_by"; // 咕咕
// 動畫表名稱：遊戲 12-26 起換色的怪物是「原名~1」這種寫法（例如 t_hn~1），還有名稱裡帶空格的
const MODEL_NAME = /^[\w~ -]+$/;
const HERO_MODEL = "_hero"; // 外觀選「目前角色造型」時 petModels 裡記的值（遊戲沒有這種名字的動畫表）
const MAX_PETS = 10; // 桌面上最多同時幾隻桌寵
const SELFTEST = process.argv.includes("--selftest");

// 遊戲的 session 物件（這次掛機的收支累計、目前位置都在裡面）沒有掛在 window 上，要從 Vue 的元件樹裡找：
// 幾乎每個畫面元件都有 props.session。做法跟書籤工具 loader.js 的 findGameRefs 一樣。
// 這段是要塞進遊戲頁面執行的程式碼片段，會定義一個 findSession()。
const FIND_SESSION = `
  const findSession = () => {
    let root = document.getElementById("app");
    if (!root?._vnode) root = [...document.querySelectorAll("*")].find((el) => el._vnode);
    let found;
    const walk = (vnode) => {
      if (!vnode || found) return;
      if (vnode.component) {
        const session = vnode.component.props?.session;
        if (session && typeof session.enhance === "function") found = session;
        else walk(vnode.component.subTree);
      } else if (Array.isArray(vnode.children)) vnode.children.forEach(walk);
    };
    walk(root?._vnode?.component?.subTree);
    return found;
  };`;

// 視窗被蓋住／藏起來時 Chromium 會把分頁當成背景分頁放慢計時器，掛機會變慢，全部關掉
// 每個帳號是一份獨立的程式，給同一個識別碼，工作列才會併成一個圖示
app.setAppUserModelId("local.hope.desktop-pet-3d");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");



let gameWin;
let petWin;
let tray;
let quitting = false;
let parked = false; // 這個帳號停止中：遊戲沒有載入、桌寵收起來，只剩系統匣圖示（只有主帳號會這樣）
let pendingSave; // 等下一次 bootGame 寫進去的存檔文字
// 從遊戲資料檔整理出來的對照表，全部是 id → 需要的那幾個欄位
const game = { monster: new Map(), map: new Map(), town: new Map(), dungeon: new Map(), item: new Map(), battlePets: [], iconIndex: {}, iconAtlas: undefined };
let lastState;
let lastRaw; // 上一次讀到的存檔摘要，用來比出「這段時間多了什麼」
let lastDamage; // 上一次讀到的累計傷害 { id, total }
let clickThrough = false; // 專注模式：桌寵完全不吃滑鼠
let helpWin;
let incomeWin;
let savesWin;
let mapInfoWin;
let pickerWin;
let pickerTarget = 0; // 選外觀視窗現在是在幫第幾隻桌寵挑
// 使用者設定。petCount＝桌面上幾隻桌寵（都顧同一個角色，只是熱鬧）；
// petModels[i]＝第 i 隻自己選的外觀，沒選（null）就跟著目前在打的怪物
let settings = { petCount: 1, petModels: [], petColors: [], helpSeen: false, verticalOffered: false, mallReminder: true, gmReminder: true, stayPets: [], bookmarkTool: true,
  // 摸桌寵時偶爾會講的特別的話：今天（day）已經講過哪幾句
  petTalk: { day: "", said: [] },
  // 桌寵喊「摸我」的那一天（一天只喊一次）
  petCall: "",
  // 遊戲視窗：畫面縮放比例、上次的位置大小（null＝預設 960×560 置中）
  gameZoom: 1, gameBounds: null,
  // 專注模式下桌寵頭上還要飄哪些字。預設全關，專注模式就是完全安靜
  focusShow: { damage: false, exp: false, loot: false },
  // 一般模式下桌寵頭上要飄哪些字。預設跟以前一樣：傷害不飄（幾秒一筆太吵），其他都飄
  normalShow: { damage: false, exp: true, loot: true },
  // 寵物自動照顧（petcare.js）。預設全關，玩家自己打開
  petCare: { evolve: false, evolveMode: "", evolveBag: false, switch: false, switchOrder: "", switchTier: "", switchStored: false, autoBuy: false, warnEmpty: false } };
let mallFormulaOk = true; // 黑店匯率公式跟遊戲畫面對不上時變 false，之後不再提醒
let lastMallKey; // 上一次講過黑店提醒的那個小時
let lastGmKey; // 上一次講過的線上GM提醒（快出現／出現中，各只講一次）
const settingsFile = () => path.join(app.getPath("userData"), "pet-settings.json");

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    settings = { ...settings, ...saved, focusShow: { ...settings.focusShow, ...saved.focusShow },
      normalShow: { ...settings.normalShow, ...saved.normalShow }, petCare: { ...settings.petCare, ...saved.petCare } };
    // 2026-11-27：寵物照顧的選項改成預設不選，存過的也重設一次（只做一次），玩家要自己看過再選
    if (settings.petCare.pickReset !== 1) {
      settings.petCare = { ...settings.petCare, evolveMode: "", switchOrder: "", switchTier: "", pickReset: 1 };
      saveSettings();
    }
    // 1.4.3 以前只有一隻，外觀記在 petModel
    if (!Array.isArray(settings.petModels)) settings.petModels = [];
    if (saved.petModel && !saved.petModels) settings.petModels = [saved.petModel];
    delete settings.petModel;
    if (!Array.isArray(settings.petColors)) settings.petColors = [];
    // 1.4.4 以前「原地不走動」是全部共用的一個開關（stayPut），現在每隻各記各的（stayPets）
    if (!Array.isArray(settings.stayPets)) settings.stayPets = [];
    if (saved.stayPut && !saved.stayPets) settings.stayPets = Array(MAX_PETS).fill(true);
    delete settings.stayPut;
    settings.petCount = Math.min(MAX_PETS, Math.max(1, Math.floor(Number(settings.petCount)) || 1));
  } catch {}
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error("設定存不進去：", e.message);
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
// 桌寵已經在跑的時候再點一次捷徑：當成「救回來」的按鈕，把桌寵叫出來、解除專注模式、打開遊戲視窗
app.on("second-instance", () => {
  if (parked) return openSaves(); // 主帳號停著，沒有桌寵可以救，改開帳號清單
  restorePet();
  showGame(true);
});

// ── 遊戲視窗 ──────────────────────────────────────────────

// 遊戲畫面縮放：Ctrl＋滾輪、Ctrl＋加減號、Ctrl＋0 還原，右鍵選單也有。比例記在設定裡，重開還在
const GAME_ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const clampZoom = (z) => Math.min(GAME_ZOOMS.at(-1), Math.max(GAME_ZOOMS[0], Number(z) || 1));

// 3D 版的畫面是照橫拿的手機排的（高 430、寬至少 780）。在瀏覽器裡視窗夠大時，遊戲會把自己包進一個 iframe 整個放大；
// 桌寵要直接讀遊戲的狀態，不能多包一層（game-preload.js 請它不要包），所以放大改由這裡做，算法跟遊戲一樣
const STAGE = { height: 430, minWidth: 780, long: 1000, short: 560 };
function autoZoom() {
  const [w, h] = gameWin.getContentSize();
  if (Math.max(w, h) < STAGE.long || Math.min(w, h) < STAGE.short) return 1;
  return Math.max(1, Math.min(h / STAGE.height, w / STAGE.minWidth));
}
function applyGameZoom() {
  if (!gameWin || gameWin.isDestroyed()) return;
  gameWin.webContents.setZoomFactor(settings.gameZoom * autoZoom());
}

function setGameZoom(z) {
  settings.gameZoom = Math.round(clampZoom(z) * 100) / 100;
  applyGameZoom();
  saveSettings();
}

/** 往大（+1）或往小（-1）跳一格 */
function stepGameZoom(dir) {
  const cur = settings.gameZoom;
  const next = dir > 0 ? GAME_ZOOMS.find((z) => z > cur + 0.001) : [...GAME_ZOOMS].reverse().find((z) => z < cur - 0.001);
  if (next) setGameZoom(next);
}

/** 上次記住的位置還在某個螢幕裡面才用（拔掉第二螢幕後不會開到看不見的地方） */
function savedGameBounds() {
  const b = settings.gameBounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return {};
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) =>
    b.x + 80 > a.x && b.x + 80 < a.x + a.width && b.y + 20 > a.y && b.y + 20 < a.y + a.height);
  return onScreen ? { x: b.x, y: b.y, width: b.width, height: b.height } : { width: b.width, height: b.height };
}

/** 有好幾個帳號時，視窗標題要看得出是哪一個。 */
const gameTitle = () => (accounts.isChild || accounts.count() > 1 ? `放置希望 3D・${accounts.name()}` : "放置希望 3D");

function createGameWindow() {
  settings.gameZoom = clampZoom(settings.gameZoom);
  gameWin = new BrowserWindow({
    width: 960,
    height: 560,
    ...savedGameBounds(),
    minWidth: 480,
    minHeight: 300,
    resizable: true,
    maximizable: true,
    show: false,
    title: gameTitle(),
    autoHideMenuBar: true,
    webPreferences: {
      backgroundThrottling: false,
      zoomFactor: settings.gameZoom,
      preload: path.join(__dirname, "game-preload.js"),
    },
  });
  gameWin.webContents.setAudioMuted(true);
  gameWin.on("page-title-updated", (e) => e.preventDefault()); // 不要被網頁的標題蓋掉
  // 每次載入頁面都套一次（換頁時 Chromium 可能把比例重設）
  gameWin.webContents.on("did-finish-load", applyGameZoom);
  // Ctrl＋滾輪
  // 滾一格有時會連發兩次 zoom-changed，0.12 秒內的當成同一格
  let lastWheelZoom = 0;
  gameWin.webContents.on("zoom-changed", (_e, dir) => {
    if (Date.now() - lastWheelZoom < 120) return;
    lastWheelZoom = Date.now();
    stepGameZoom(dir === "in" ? 1 : -1);
  });
  // Ctrl＋加減號、Ctrl＋0
  gameWin.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) return;
    const k = input.key;
    if (k === "=" || k === "+" || k === "Add") stepGameZoom(1);
    else if (k === "-" || k === "_" || k === "Subtract") stepGameZoom(-1);
    else if (k === "0" && !input.shift) setGameZoom(1);
    else return;
    e.preventDefault();
  });
  // 記住視窗位置大小（拖完停 0.5 秒才寫檔；最大化時記的是還原後的大小）
  let boundsTimer;
  const rememberBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!gameWin || gameWin.isDestroyed() || gameWin.isMinimized()) return;
      settings.gameBounds = gameWin.isMaximized() ? gameWin.getNormalBounds() : gameWin.getBounds();
      saveSettings();
    }, 500);
  };
  gameWin.on("resize", () => {
    applyGameZoom();
    rememberBounds();
  });
  gameWin.on("move", rememberBounds);
  // 關視窗＝藏起來，遊戲繼續跑；真的要關從桌寵右鍵或系統匣「結束」
  gameWin.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    showGame(false);
  });
  gameWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

function showGame(on) {
  if (!gameWin) return;
  if (on) gameWin.show();
  else gameWin.hide();
  // 藏起來時 3D 畫面不用畫滿（掛機是用計時器跑的，不受影響），省顯示卡
  inGame(`window.__petHidden = ${!on}`);
  // 遊戲以為自己一直看得見（見 game-preload.js），藏起來時背景音樂不會自己停，這裡幫它靜音
  gameWin.webContents.setAudioMuted(!on);
}

// 遊戲頁面一載入就要知道自己是不是藏著的（game-preload.js 會問）
ipcMain.on("game:is-hidden", (e) => (e.returnValue = !gameWin?.isVisible()));

const toggleGame = () => (parked ? openSaves() : showGame(!gameWin.isVisible()));

/** 從存檔管理叫出遊戲視窗：要跑到最前面，縮小的也要還原。 */
function raiseGame() {
  if (gameWin.isMinimized()) gameWin.restore();
  showGame(true);
  // 別的程式（主桌寵）叫我們出來時，Windows 不讓視窗直接搶到前面，先設成最上層再放掉
  gameWin.setAlwaysOnTop(true);
  gameWin.focus();
  gameWin.setAlwaysOnTop(false);
}

const inGame = (code) => gameWin.webContents.executeJavaScript(code).catch(() => undefined);

/** 載入遊戲並直接進上次玩的角色。有 pendingSave 的話先把它寫進去。 */
async function bootGame() {
  const wc = gameWin.webContents;
  await gameWin.loadURL(STORAGE_URL);
  const hasSave = await wc.executeJavaScript(`(() => {
    const incoming = ${JSON.stringify(pendingSave ?? null)};
    if (incoming !== null) localStorage.setItem(${JSON.stringify(SAVE_KEY)}, incoming);
    localStorage.removeItem(${JSON.stringify(TAB_LOCK_KEY)});
    try {
      const id = JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).lastPlayedId;
      if (id) sessionStorage.setItem(${JSON.stringify(ENTER_KEY)}, id);
      return true;
    } catch { return false; }
  })()`);
  if (accounts.isChild && pendingSave !== undefined) accounts.clearIncoming(); // 已經寫進遊戲裡了
  pendingSave = undefined;
  lastRaw = undefined;
  income.rebaseline();
  if (parked) return;
  await gameWin.loadURL(GAME_URL);
  if (!hasSave) showGame(true); // 還沒有存檔：把遊戲叫出來讓使用者自己建角色或匯入
}

const GAME_RETRY_MS = 30000;
let gameRetryTimer;
let gameLoadFailures = 0; // 連續失敗幾次。第一次失敗清完快取馬上再試，之後才慢慢等

/**
 * 載入遊戲，失敗（沒網路、遊戲站暫時連不上）就每隔一段時間再試，直到成功。
 * 啟動跟睡眠醒來都用這個：載入失敗不該讓桌寵其他功能跟著停擺。
 */
async function loadGame() {
  clearTimeout(gameRetryTimer);
  if (parked) return;
  try {
    await bootGame();
  } catch (e) {
    if (parked || quitting) return; // 載到一半被停止，不是失敗
    console.error(`遊戲載入失敗，${GAME_RETRY_MS / 1000} 秒後再試：`, e.message);
    // 上次不正常結束（當機、斷電、被強制關閉）有可能把遊戲的離線快取弄壞，之後每次載入都失敗。
    // 把快取清掉讓它重新下載；存檔在 localStorage，不在清除範圍內。
    // 一定要先確認遊戲站連得上才清：沒網路時清掉的話，離線就完全玩不了了
    if (await offline.siteReachable(GAME_URL)) {
      await gameWin.webContents.session.clearStorageData({ storages: ["serviceworkers", "cachestorage"] }).catch(() => {});
    }
    gameRetryTimer = setTimeout(loadGame, gameLoadFailures++ === 0 ? 1000 : GAME_RETRY_MS);
    return;
  }
  if (gameLoadFailures > 0) console.log("遊戲重新載入成功");
  gameLoadFailures = 0;
}

// ── 存檔管理：匯出、匯入、轉移碼 ──────────────────────────
// 匯入一律分兩步：先把要匯入的內容讀進來給使用者看（哪些角色），確認了才真的蓋掉。

// 轉移碼跟遊戲內建的是同一套，兩邊產生的碼可以互通：把存檔暫存到 Litterbox（catbox.moe 的臨時檔案空間），
// 它回的檔名前六碼就是轉移碼，24 小時後自動消失。知道那六碼的人都讀得到，這點要讓使用者知道。
const LITTERBOX_UPLOAD = "https://litterbox.catbox.moe/resources/internals/api.php";
const LITTERBOX_FILES = "https://litter.catbox.moe/";

// 3D 版能讀的直式版存檔最高版本（2026-12-26 的主程式：144；1000 以後是 3D 版自己的）
const VERTICAL_SAVE_MAX = 144;

let pendingImport; // 讀進來、等使用者確認的存檔文字

const readSave = () => inGame(`localStorage.getItem(${JSON.stringify(SAVE_KEY)})`);

/** 每分鐘備份一次。讀不到（遊戲正在重新載入）就等下一分鐘。 */
const BACKUP_MS = 60000;
async function backupSave(tag) {
  const text = await readSave();
  return text ? accounts.backup(text, tag) : false;
}

/** 停止這個帳號的遊戲：離開遊戲頁時遊戲會自己存檔，之後再備份一份。 */
async function parkGame() {
  if (parked) return;
  parked = true;
  clearTimeout(gameRetryTimer);
  showGame(false);
  petWin.hide();
  await gameWin.loadURL(STORAGE_URL).catch(() => {});
  await backupSave();
  lastState = lastRaw = undefined;
}

async function unparkGame() {
  if (!parked) return;
  parked = false;
  showPet();
  await loadGame();
}

/** 檢查是不是放置希望的存檔，是的話記成待確認，回傳要給使用者看的摘要。 */
async function stageImport(text, from) {
  let characters;
  let version;
  try {
    ({ characters, v: version } = JSON.parse(text));
  } catch {}
  if (!Array.isArray(characters)) return { error: "這不是放置希望的存檔。" };
  // 3D 版自己的存檔版本是 1000 以後；直式版的存檔只收到 144，更新的它會當成壞檔，要先擋下來
  if (!Number.isInteger(version)) return { error: "這不是放置希望的存檔。" };
  if (version > VERTICAL_SAVE_MAX && version < 1000) return { error: "這是直式版比較新的存檔，3D 版可能還讀不了。請在遊戲視窗用遊戲自己的匯入，它會告訴你能不能用。" };
  pendingImport = text;
  return {
    from,
    characters: characters.map((c) => `Lv.${c.level ?? "?"} ${c.name ?? "（沒有名字）"}`),
    willOverwrite: (await readSave()) != null,
  };
}

async function exportSaveToFile() {
  const text = await readSave();
  if (text == null) return { error: "桌寵裡還沒有存檔可以匯出。" };
  const picked = await dialog.showSaveDialog(savesWin, {
    title: "匯出存檔",
    defaultPath: path.join(app.getPath("downloads"), `idle-seal-3d-save-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: "存檔", extensions: ["json"] }],
  });
  if (picked.canceled) return { canceled: true };
  try {
    fs.writeFileSync(picked.filePath, text);
    return { path: picked.filePath };
  } catch (e) {
    return { error: `寫不進去：${e.message}` };
  }
}

async function pickImportFile() {
  const picked = await dialog.showOpenDialog(savesWin, {
    title: "選擇遊戲匯出的存檔",
    defaultPath: app.getPath("downloads"),
    filters: [{ name: "存檔", extensions: ["json"] }],
    properties: ["openFile"],
  });
  if (picked.canceled) return { canceled: true };
  try {
    return await stageImport(fs.readFileSync(picked.filePaths[0], "utf8"), path.basename(picked.filePaths[0]));
  } catch (e) {
    return { error: `讀不到檔案：${e.message}` };
  }
}

async function makeTransferCode() {
  const text = await readSave();
  if (text == null) return { error: "桌寵裡還沒有存檔可以轉移。" };
  try {
    const form = new FormData();
    form.append("reqtype", "fileupload");
    form.append("time", "24h");
    form.append("fileToUpload", new Blob([text], { type: "application/json" }), "save.json");
    const res = await net.fetch(LITTERBOX_UPLOAD, { method: "POST", body: form });
    if (!res.ok) return { error: `外部空間收不下（HTTP ${res.status}），改用「匯出成檔案」。` };
    const code = (await res.text()).trim().toLowerCase().match(/([a-z0-9]{6})(?:\.[a-z0-9]+)?$/)?.[1];
    return code ? { code } : { error: "外部空間回了看不懂的東西，改用「匯出成檔案」。" };
  } catch {
    return { error: "連不到外部空間，改用「匯出成檔案」。" };
  }
}

async function fetchTransferCode(input) {
  // 貼整個網址或檔名進來也行，取最後那六碼
  const code = String(input).trim().toLowerCase().match(/([a-z0-9]{6})(?:\.[a-z0-9]+)?$/)?.[1];
  if (!code || !/^[a-z0-9]{6}$/.test(code)) return { error: "轉移碼是六個英數字。" };
  try {
    const res = await net.fetch(`${LITTERBOX_FILES}${code}.json`);
    if (res.status === 404) return { error: "轉移碼只有 24 小時有效，過期或打錯了，回原本那台再產生一個。" };
    if (!res.ok) return { error: `外部空間現在回不了（HTTP ${res.status}），等一下再試。` };
    return await stageImport(await res.text(), `轉移碼 ${code}`);
  } catch {
    return { error: "連不到外部空間，換個網路再試一次。" };
  }
}

/** 從同一台電腦的直式版桌寵帶存檔過來。 */
async function pickVerticalSave(id) {
  if (!verticalSave.exists()) return { error: "這台電腦找不到原版桌寵的存檔。在瀏覽器玩的話，請用下面的檔案或轉移碼。" };
  try {
    const text = await verticalSave.read(id);
    if (text == null) return { error: "原版桌寵裡還沒有存檔。" };
    const staged = await stageImport(text, "這台電腦的原版桌寵");
    const last = staged.error ? 0 : Math.max(0, ...JSON.parse(text).characters.map((c) => Number(c.savedAt) || 0));
    if (last) staged.from += `，最後存檔 ${new Date(last).toLocaleString("zh-TW", { hour12: false })}`;
    return staged;
  } catch (e) {
    console.error("讀原版桌寵的存檔失敗：", e);
    return { error: "讀不到原版桌寵的存檔。請先把原版桌寵結束再按一次，或改用轉移碼。" };
  }
}

let offerVertical = false; // 開啟存檔管理時要不要直接去讀原版的存檔

/** 3D 版裡還沒有角色、這台電腦又有原版桌寵：第一次開的時候主動問要不要帶過來。 */
async function offerVerticalSave() {
  if (settings.verticalOffered || !verticalSave.exists()) return;
  let count = 0;
  try {
    count = JSON.parse(await readSave())?.characters?.length ?? 0;
  } catch {}
  settings.verticalOffered = true;
  saveSettings();
  if (count) return;
  offerVertical = true;
  openSaves();
}

async function confirmImport() {
  if (pendingImport === undefined) return { error: "沒有等待匯入的存檔。" };
  if (parked) return { error: "這個帳號停止中，先在上面按「開啟桌寵」再匯入。" };
  if ((await readSave()) != null) await backupSave("before-import"); // 選錯了還能從備份還原
  pendingSave = pendingImport;
  pendingImport = undefined;
  await loadGame();
  setTimeout(() => backupSave().then(() => accounts.tell("saved")), 8000); // 帳號清單馬上看得到新角色
  // 沒網路又沒有離線快取：存檔還留著，載得進遊戲時（loadGame 會自己重試）就會寫進去
  if (gameLoadFailures > 0) return { error: "遊戲現在載入不了，連上網路後會自動完成匯入。" };
  return { done: true };
}

ipcMain.handle("saves:export", exportSaveToFile);
ipcMain.handle("saves:pick-file", pickImportFile);
ipcMain.handle("saves:pick-vertical", (_e, id) => pickVerticalSave(id));
ipcMain.handle("saves:list-vertical", () => verticalSave.list().map(({ id, name }) => ({ id, name })));
ipcMain.handle("saves:offer-vertical", () => {
  const offer = offerVertical;
  offerVertical = false;
  return offer;
});
ipcMain.handle("saves:make-code", makeTransferCode);
ipcMain.handle("saves:info", () => ({ child: accounts.isChild, name: accounts.name(), backups: accounts.listBackups() }));
// 網頁匯入：在玩家選的瀏覽器打開遊戲，讓他在那邊產生轉移碼或匯出存檔
const WEB_SITES = [{ id: "3d", name: "3D 版網頁", url: GAME_URL }, { id: "vertical", name: "原版（直式）網頁", url: SPRITE_URL }];
ipcMain.handle("saves:web-info", async () => ({ sites: WEB_SITES.map(({ id, name }) => ({ id, name })), browsers: await browsers.list() }));
ipcMain.handle("saves:web-open", (_e, browser, site) => browsers.open(browser, (WEB_SITES.find((s) => s.id === site) ?? WEB_SITES[0]).url));
ipcMain.handle("saves:pick-backup", async (_e, key) => {
  try {
    const picked = accounts.listBackups().find((b) => b.key === key);
    return await stageImport(accounts.readBackup(key), `備份・${picked?.label}`);
  } catch (e) {
    return { error: `讀不到這份備份：${e.message}` };
  }
});
// 帳號清單只有主程式管；子帳號的存檔管理沒有這一區
if (!accounts.isChild) {
  ipcMain.handle("accounts:list", () => accounts.list());
  ipcMain.handle("accounts:check-name", (_e, name) => accounts.checkName(name));
  // withSave＝把剛剛選好、使用者確認過的存檔放進新帳號
  ipcMain.handle("accounts:add", (_e, name, withSave) => {
    if (withSave && pendingImport === undefined) return { error: "沒有等待匯入的存檔，請重新選一次。" };
    const r = accounts.add(name, withSave ? pendingImport : undefined);
    if (r.done) pendingImport = undefined;
    return r;
  });
  ipcMain.handle("accounts:pick-copy", async (_e, id) => {
    try {
      return await stageImport(accounts.readLatest(id), `帳號「${accounts.list().find((a) => a.id === id)?.name}」`);
    } catch {
      return { error: "這個帳號還沒有存檔可以複製。" };
    }
  });
  ipcMain.handle("accounts:rename", (_e, id, name) => accounts.rename(id, name));
  ipcMain.handle("accounts:remove", (_e, id) => accounts.remove(id, (dir) => shell.trashItem(dir)));
  ipcMain.handle("accounts:start", (_e, id, force) => accounts.start(id, force));
  ipcMain.handle("accounts:stop", (_e, id) => accounts.stop(id));
  ipcMain.handle("accounts:solo", (_e, id) => accounts.solo(id));
  ipcMain.handle("accounts:open", (_e, id, what, force) => accounts.open(id, what === "saves" ? "saves" : "show", force));
}
ipcMain.handle("saves:fetch-code", (_e, code) => fetchTransferCode(code));
ipcMain.handle("saves:confirm-import", confirmImport);
ipcMain.on("saves:cancel-import", () => (pendingImport = undefined));

function openSaves() {
  savesWin = openPanel(savesWin, "saves.html", {
    width: accounts.isChild ? 480 : 700,
    height: Math.min(780, screen.getPrimaryDisplay().workArea.height - 40),
    title: accounts.isChild ? `存檔管理・${accounts.name()}` : "存檔管理",
    webPreferences: { preload: path.join(__dirname, "saves-preload.js") },
  });
}
// ── 桌寵視窗 ──────────────────────────────────────────────

function createPetWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  petWin = new BrowserWindow({
    x: area.x,
    y: area.y + area.height - PET_STRIP_HEIGHT,
    width: area.width,
    height: PET_STRIP_HEIGHT,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, "pet-preload.js") },
  });
  petWin.setAlwaysOnTop(true, "screen-saver");
  // 「顯示桌面」（工作列最右下角、Win+D）有時會把桌寵也一起縮小。桌寵沒有工作列按鈕，縮小了就點不回來，
  // 所以一被縮小就馬上放回去
  petWin.on("minimize", () => {
    petWin.restore();
    petWin.setAlwaysOnTop(true, "screen-saver");
  });
  petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadFile(path.join(__dirname, "pet", "index.html"));
  petWin.webContents.on("did-finish-load", () => {
    sendPets();
    sendStay();
    petWin.webContents.send("pet:focus-show", settings.focusShow);
    petWin.webContents.send("pet:normal-show", settings.normalShow);
    if (lastState) petWin.webContents.send("pet:state", lastState);
  });
}

/** petIndex＝對第幾隻桌寵按的右鍵。 */
function popupMenu(petIndex) {
  buildMenu(petIndex).popup({ window: petWin });
}

function setClickThrough(on) {
  clickThrough = on;
  if (on) petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.webContents.send("pet:click-through", on);
}

/** 桌寵現在看不看得到（被「顯示桌寵」藏起來、或被系統縮小都算看不到）。 */
const petShown = () => !!petWin && petWin.isVisible() && !petWin.isMinimized();

/** 把桌寵叫出來，但不搶走使用者正在用的視窗的焦點。 */
function showPet() {
  if (petWin.isMinimized()) petWin.restore();
  petWin.showInactive();
  petWin.setAlwaysOnTop(true, "screen-saver");
}

/** 桌寵被藏起來或開著專注模式時，一律恢復成看得到、點得到。 */
function restorePet() {
  if (parked) return openSaves();
  if (!petShown()) showPet();
  if (clickThrough) setClickThrough(false);
}

/** 專注模式的快捷鍵。桌寵被藏起來時按它是先把桌寵叫回來，不然會變成怎麼按都看不到效果。 */
function toggleClickThrough() {
  if (parked || !petShown()) restorePet();
  else setClickThrough(!clickThrough);
}

/** 大小是全部桌寵共用的；拉條開在被按右鍵的那一隻頭上。 */
function openSizer(petIndex = 0) {
  // 拉條要用滑鼠操作，專注模式開著的話先關掉；桌寵被藏起來的話先叫出來
  if (clickThrough) setClickThrough(false);
  if (!petShown()) showPet();
  petWin.webContents.send("pet:open-sizer", petIndex);
}

/** 說明、選外觀這種一般的小視窗：同一種只開一個，已經開著就拉到前面。 */
function openPanel(current, file, options) {
  if (current && !current.isDestroyed()) {
    current.show();
    current.focus();
    return current;
  }
  const win = new BrowserWindow({ autoHideMenuBar: true, resizable: false, minimizable: false, maximizable: false, ...options });
  win.removeMenu();
  win.loadFile(path.join(__dirname, "ui", file));
  return win;
}

function openHelp() {
  helpWin = openPanel(helpWin, "help.html", { width: 460, height: 620, title: "放置希望3D桌寵・操作說明" });
}

/** tab："hours"＝每小時明細，"items"＝這段時間拿到的東西。 */
function openIncome(tab = "hours") {
  const alreadyOpen = incomeWin && !incomeWin.isDestroyed();
  incomeWin = openPanel(incomeWin, "income.html", {
    width: 760,
    height: 560,
    resizable: true,
    title: "每小時收益",
    webPreferences: { preload: path.join(__dirname, "income-preload.js") },
  });
  if (alreadyOpen) incomeWin.webContents.send("income:tab", tab);
  else incomeWin.webContents.once("did-finish-load", () => incomeWin.webContents.send("income:tab", tab));
}

/**
 * 查得到名稱跟圖示的一般物品才回傳。箱子、石頭那一類不在物品資料／物品圖集裡，
 * 顯示出來只會是沒名字、沒圖的一列，所以清單跟飄字都直接略過。
 */
function knownItem(itemId) {
  const item = game.item.get(Number(itemId));
  const icon = game.iconIndex[item?.icon];
  return item && icon !== undefined ? { name: item.name, icon, sell: item.sell } : undefined;
}

/** 把收益紀錄裡的物品 id 換成名稱、圖示、單價，照價值高到低排好，給明細視窗用。 */
function describeItems(items) {
  return Object.entries(items)
    .flatMap(([itemId, { got, sold }]) => {
      const item = knownItem(itemId);
      return item ? [{ ...item, got, sold }] : [];
    })
    .sort((a, b) => b.sell * b.got - a.sell * a.got || b.got - a.got || a.name.localeCompare(b.name, "zh-Hant"));
}

function incomeDetail() {
  const s = income.summary();
  return {
    ...s,
    hours: s.hours.map((h) => ({ ...h, items: describeItems(h.items) })),
    total: { ...s.total, items: describeItems(s.total.items) },
    current: undefined,
  };
}

// ── 書籤工具 ──────────────────────────────────────────────
// 把書籤工具（loader.js）載進遊戲視窗，做的事跟玩家在瀏覽器點那顆書籤完全一樣：
// 鑲嵌石畫面多出「🧮 試算」「🎯 自動洗」和「次數用完自動 +50」，另外還有一鍵強化、自動煉金等書籤工具原本的功能。
// 優先用線上最新的一份（書籤工具更新，桌寵重新載入遊戲就會跟著更新），每次都存一份在本機；
// 連不上就用本機那份，從來沒連上過就用隨桌寵附的那份（見 offline.js），所以沒網路也能自動煉金。
const BOOKMARK_TOOL_URL = process.env.HOPE_PET_TOOL_URL || "https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E5%B8%8C%E6%9C%9B/loader.js";
const BOOKMARK_RETRY_MS = 60000;

// 書籤工具要等進了角色（找得到 session）才能載，不然它會跳「找不到 session」的警告；
// 遊戲重新載入或換角色後 session 是新的，要再載一次（跟玩家再點一次書籤一樣）。載入失敗隔一陣子再試。
const NEEDS_BOOKMARK_TOOL = `(() => {
  ${FIND_SESSION}
  const session = findSession();
  return !!session && window.__petToolSession !== session && Date.now() >= (window.__petToolRetryAt ?? 0);
})()`;

const runBookmarkTool = (text, from) => `(() => {
  ${FIND_SESSION}
  const session = findSession();
  if (!session || window.__petToolSession === session) return false;
  window.__petToolSession = session;
  window.__petToolFrom = ${JSON.stringify(from)};
  // 書籤工具的按鈕是照直式版手機畫面排的，3D 版畫面矮，縮小一點靠邊放才不會擋住太多
  if (!document.getElementById("pet-tool-style")) {
    const css = document.createElement("style");
    css.id = "pet-tool-style";
    css.textContent = "#iw-alchemy-fab-wrap { zoom: 0.6; }";
    document.head.append(css);
  }
  try {
    (function () {
${text}
    })();
  } catch (e) {
    console.error("書籤工具載入失敗", e);
    window.__petToolSession = undefined;
    window.__petToolRetryAt = Date.now() + ${BOOKMARK_RETRY_MS};
  }
  return true;
})()`;

let loadingBookmarkTool = false;
async function loadBookmarkTool() {
  if (loadingBookmarkTool) return;
  loadingBookmarkTool = true;
  try {
    if (!(await inGame(NEEDS_BOOKMARK_TOOL))) return;
    const { text, from } = await offline.loadToolText(BOOKMARK_TOOL_URL);
    if (settings.bookmarkTool) await inGame(runBookmarkTool(text, from));
  } catch (e) {
    console.error("書籤工具載入失敗：", e.message);
  } finally {
    loadingBookmarkTool = false;
  }
}

// ── 寵物自動照顧 ──────────────────────────────────────────
// 規則和書籤工具的「🐾 寵物照顧」同一份（petcare.js），每次讀狀態時順便在遊戲裡跑一次，做了什麼就讓桌寵講出來。
// 桌寵這邊有開的話會在遊戲頁面留 window.__iwPetCareOwner，書籤工具看到就不自己跑，避免兩邊各換各的寵物。

const petCareOn = () => !!(settings.petCare.evolve || settings.petCare.switch || settings.petCare.warnEmpty);

const petCareScript = () => `(() => {
  ${FIND_SESSION}
  const session = findSession();
  if (!session) return null;
  window.__iwPetCareOwner = Date.now();
  if (window.__iwPetCareSession !== session) { window.__iwPetCareSession = session; window.__iwPetCareState = {}; }
  try {
    // 進化路線（分支／最終目標）選項太多放不進右鍵選單，在遊戲視窗書籤工具的「🐾 寵物照顧」設定，存在遊戲頁的 localStorage
    let route = {};
    try {
      const s = JSON.parse(localStorage.getItem("iw-petcare-v1") || "{}") || {};
      for (const k of ["routeMode", "branch", "goals", "offRoute"]) if (s[k] !== undefined) route[k] = s[k];
    } catch (e) { route = {}; }
    return (${iwPetCareTick.toString()})(session, { ...route, ...${JSON.stringify(settings.petCare)} }, window.__iwPetCareState);
  } catch (e) { console.error("寵物自動照顧失敗", e); return null; }
})()`;

async function petCareTick() {
  if (!petCareOn()) return;
  const done = await inGame(petCareScript());
  if (Array.isArray(done)) for (const d of done) say(d.text);
}

function setPetCare(key, value) {
  settings.petCare = { ...settings.petCare, [key]: value };
  saveSettings();
  petCareTick();
}

function petCareMenu() {
  const c = settings.petCare;
  const check = (key, label) => ({ label, type: "checkbox", checked: !!c[key], click: (item) => setPetCare(key, item.checked) });
  const radio = (key, value, label) => ({ label, type: "radio", checked: c[key] === value, click: () => setPetCare(key, value) });
  return {
    label: "寵物自動照顧 V1",
    submenu: [
      check("evolve", "養滿自動進化"),
      { label: "進化條件", submenu: [
        radio("evolveMode", "safe", "成功率 100% 才進化"),
        radio("evolveMode", "noloss", "失敗不會倒退的也進化（1～3 階寵物）"),
        radio("evolveMode", "any", "不管成功率都進化（4 階以上失敗會倒退）"),
      ] },
      check("evolveBag", "背包裡其他養滿的寵物也一起進化"),
      check("autoBuy", "進化材料不夠時自動到商店買（要在村莊）"),
      { type: "separator" },
      check("switch", "自動更換出戰（養滿就換下一隻，有開自動進化會先試進化）"),
      { label: "換哪一隻", submenu: [
        radio("switchOrder", "fast", "最快養滿的先"),
        radio("switchOrder", "order", "照寵物欄順序"),
      ] },
      { label: "換哪一階", submenu: [
        radio("switchTier", "any", "不限"),
        radio("switchTier", "same", "只換跟出戰中同一階的"),
      ] },
      { type: "separator" },
      { label: "進化路線／最終目標、倉庫存取…（在遊戲視窗設定；換寵物要用倉庫的，打開遊戲寵物欄「含倉庫」）", click: () => {
        showGame(true);
        inGame(`(() => { const b = document.getElementById("iw-petcare-fab"); if (b) b.click(); return !!b; })()`);
      } },
      { type: "separator" },
      check("warnEmpty", "便當盒空了提醒我"),
    ],
  };
}

// ── 目前地圖資訊 ──────────────────────────────────────────
// 跟書籤工具的「📊 掉落查詢」是同一個功能：讀角色目前的等級、是不是鐵匠系、〔乞討〕等級、所在地圖、正在打的怪，
// 帶在網址參數上打開掉落查詢網站，網站就會直接顯示這張地圖的資料。

const DROP_SITE_URL = "https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E5%B8%8C%E6%9C%9B/%E5%B8%8C%E6%9C%9B%E7%89%A9%E5%93%81%E6%9F%A5%E8%A9%A2.html";

// 在遊戲頁面裡組出網址參數，判斷方式照抄書籤工具的 dropQueryUrl()：
//   鐵匠系＝一轉是鐵匠、而且二轉不是爆破士（跟遊戲 dropMultiplier() 一樣，這種角色不受等級差衰減）
//   〔乞討〕是技能 230，每級掉落率 +3%
//   在副本裡帶副本編號；野外狩獵帶正在打的怪；村莊、釣魚只帶地圖
const READ_MAP_QUERY = `(() => {
  ${FIND_SESSION}
  const session = findSession();
  if (!session) return null;
  const params = ["from=game"];
  const read = [];
  const p = session.player;
  if (typeof p?.level === "number") { params.push("lv=" + p.level); read.push("Lv" + p.level); }
  try {
    if (session.isBlacksmith && session.secondJob?.id !== "bomber") { params.push("smith=1"); read.push("鐵匠系"); }
  } catch {}
  try {
    const beg = session.skills?.get?.(230) || 0;
    if (beg > 0) { params.push("beg=" + beg); read.push("乞討Lv" + beg); }
  } catch {}
  let mapId;
  try { mapId = session.currentMapId; } catch {}
  if (typeof mapId !== "number") mapId = session.snapshot?.value?.mapId;
  if (typeof mapId === "number") {
    params.push("map=" + mapId);
    read.push(session.data?.mapById?.get(mapId)?.name ?? "地圖 #" + mapId);
  }
  try {
    const run = session.dungeon?.run;
    const target = session.placement?.target;
    if (typeof run?.dungeonId === "number") {
      params.push("dg=" + run.dungeonId);
      read.push("副本 " + (session.data?.dungeonById?.get(run.dungeonId)?.name ?? "#" + run.dungeonId));
    } else if (session.onHuntingGround && typeof target?.id === "number") {
      params.push("mon=" + target.id);
      read.push("打 " + (session.data?.monsterById?.get(target.id)?.name ?? target.name ?? "怪物"));
    }
  } catch {}
  return { query: params.join("&"), read: read.join("・"), hasMap: typeof mapId === "number" };
})()`;

/** 選單每按一次就照角色現在的位置重新讀一次；視窗已經開著的話直接換成新位置的資料。 */
async function openMapInfo() {
  const info = await inGame(READ_MAP_QUERY);
  if (!info?.hasMap) {
    say("還讀不到角色的位置，先進遊戲選好角色再試一次");
    return;
  }
  if (!mapInfoWin || mapInfoWin.isDestroyed()) {
    mapInfoWin = new BrowserWindow({ width: 1100, height: 820, autoHideMenuBar: true, title: "目前地圖資訊" });
    mapInfoWin.removeMenu();
    // 網站自己會改 <title>，蓋回來才看得到這次讀到的是哪裡
    mapInfoWin.on("page-title-updated", (e) => e.preventDefault());
    mapInfoWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
  }
  mapInfoWin.setTitle(`目前地圖資訊　${info.read}`);
  const win = mapInfoWin;
  // 查詢網站一定要有網路。連不上就只在這個視窗顯示「需要連線」，桌寵和遊戲不受影響
  win.loadURL(`${DROP_SITE_URL}?${info.query}`).catch((e) => {
    if (e.code === "ERR_ABORTED" || win.isDestroyed()) return; // 又按了一次，換成載新的位置
    console.log("掉落查詢網站連不上：", e.message);
    win.loadFile(path.join(__dirname, "ui", "offline.html")).catch(() => {});
  });
  mapInfoWin.show();
  mapInfoWin.focus();
  return info;
}

/** 選單項目前面的小色點：綠＝收入、紅＝支出（Windows 的選單沒辦法把字變色，用這個代替）。 */
function dot(r, g, b) {
  const size = 12;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - 5.5, y - 5.5) > 4.6) continue;
      pixels.set([b, g, r, 255], (y * size + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}
const GREEN_DOT = dot(46, 125, 50);
const RED_DOT = dot(192, 57, 43);

/** 右鍵選單裡的「每小時收益」：直接列出這個小時到目前為止的五項數字。 */
function incomeMenu() {
  const s = income.summary();
  const h = s.current;
  const num = (n) => Math.round(n).toLocaleString("zh-TW");
  const hourLabel = (ms) => `${String(new Date(ms).getHours()).padStart(2, "0")}:00`;
  const line = (label, value, icon, sign = "") => ({ label: `${label}　${value ? sign : ""}${num(value)}`, icon, enabled: false });
  const lines = h
    ? [
        { label: `${hourLabel(h.start)}～${hourLabel(h.start + 36e5)}（這個小時到目前為止）`, enabled: false },
        line("打怪收入", h.hunt, GREEN_DOT),
        line("自動販售收入", h.sales, GREEN_DOT),
        line("自動喝水支出", h.potions, RED_DOT, "−"),
        line("寵物支出", h.pets, RED_DOT, "−"),
        line("雜項支出", h.misc, RED_DOT, "−"),
        { type: "separator" },
        { label: `淨收入　${h.net > 0 ? "+" : h.net < 0 ? "−" : ""}${num(Math.abs(h.net))}`, enabled: false },
        { label: `平均每小時淨收入　${s.average.net < 0 ? "−" : ""}${num(Math.abs(s.average.net))}`, enabled: false },
      ]
    : [{ label: "還沒有資料（角色出發掛機後才會開始記）", enabled: false }];
  return {
    label: "每小時收益",
    submenu: [
      ...lines,
      { type: "separator" },
      { label: "查看每小時明細…", click: () => openIncome("hours") },
      { label: "這段時間拿到的東西…", click: () => openIncome("items") },
    ],
  };
}

/** 幫第 petIndex 隻桌寵挑外觀。視窗已經開著、這次換了一隻的話，重新載入讓它標出那一隻目前選的。 */
function openPicker(petIndex = 0) {
  const retarget = pickerWin && !pickerWin.isDestroyed() && pickerTarget !== petIndex;
  pickerTarget = petIndex;
  pickerWin = openPanel(pickerWin, "picker.html", {
    width: 440,
    height: 760,
    title: "選擇桌寵外觀",
    webPreferences: { preload: path.join(__dirname, "picker-preload.js") },
  });
  if (retarget) pickerWin.webContents.reload();
}

/**
 * 每一隻桌寵現在該長什麼樣（陣列長度＝桌寵數量）：
 * 使用者幫那一隻選的優先，沒選就跟著目前蹲點在打的那隻怪。
 */
function resolveModels() {
  const following = game.monster.get(lastRaw?.targetId)?.model ?? DEFAULT_MODEL;
  // 角色造型還沒拍到的話先跟著怪物；名稱後面接編號，換了裝桌寵才知道要重載
  const hero = heroLook ? `${HERO_MODEL}-${heroLook.rev}` : following;
  return Array.from({ length: settings.petCount }, (_, i) => (settings.petModels[i] === HERO_MODEL ? hero : settings.petModels[i] ?? following));
}

// ── 目前角色造型 ──
// hero-look.js 在遊戲頁面裡把玩家的角色拍成動畫表；存一份在使用者資料夾，下次啟動不用等遊戲載好就有
let heroLook; // { sig, rev, meta, image }；sig＝這次載入的遊戲裡是哪一套穿著，rev＝圖的雜湊
let heroBusy = false;
const heroFile = () => path.join(app.getPath("userData"), "hero-look.json");
const wantsHero = () => settings.petModels.slice(0, settings.petCount).includes(HERO_MODEL);

function loadHeroLook() {
  try {
    const saved = JSON.parse(fs.readFileSync(heroFile(), "utf8"));
    heroLook = { rev: saved.rev, meta: saved.meta, image: Buffer.from(saved.image, "base64") };
  } catch {}
}

/** 角色換了穿著就重拍一張。沒有桌寵選角色造型時什麼都不做。 */
async function heroTick() {
  if (heroBusy || parked || !wantsHero()) return;
  heroBusy = true;
  try {
    const code = fs.readFileSync(path.join(__dirname, "hero-look.js"), "utf8");
    const got = await inGame(`(window.__heroLook || (0, eval)(${JSON.stringify(code)}), window.__heroLook.bake(${JSON.stringify(heroLook?.sig ?? null)}))`);
    if (!got || !petWin || petWin.isDestroyed()) return;
    const rev = require("crypto").createHash("sha256").update(got.image).digest("hex").slice(0, 12);
    heroLook = { sig: got.sig, rev, meta: got.meta, image: Buffer.from(got.image, "base64") };
    fs.writeFile(heroFile(), JSON.stringify({ rev, meta: got.meta, image: got.image }), () => {});
    sendPets();
  } finally {
    heroBusy = false;
  }
}

// 每隻桌寵可以整隻調色：hue＝色相轉幾度、sat＝鮮豔度 %、light＝亮度 %。[最小, 最大, 預設]
const COLOR_RANGE = { hue: [0, 360, 0], sat: [0, 200, 100], light: [50, 150, 100] };

/** 把選外觀視窗送來的顏色整理成合法的數字；全部都是預設值就回傳 null（＝不調色）。 */
function cleanColor(color) {
  const out = {};
  let changed = false;
  for (const [key, [min, max, normal]] of Object.entries(COLOR_RANGE)) {
    const value = Number(color?.[key]);
    out[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : normal;
    if (out[key] !== normal) changed = true;
  }
  return changed ? out : null;
}

const sendColors = () => petWin?.webContents.send("pet:colors", Array.from({ length: settings.petCount }, (_, i) => settings.petColors[i] ?? null));

function sendPets() {
  sendColors(); // 先送，新加進來的桌寵一出現就是調好的顏色
  petWin?.webContents.send("pet:pets", resolveModels());
}

function setPetCount(count) {
  settings.petCount = count;
  saveSettings();
  sendStay(); // 先送，新加進來的桌寵一出現就套上牠的設定
  sendPets();
  // 正在幫牠挑外觀的那一隻被收掉了，視窗跟著關
  if (pickerTarget >= count && pickerWin && !pickerWin.isDestroyed()) pickerWin.close();
}

/**
 * 選外觀視窗的清單：同一張動畫表只列一次（很多怪共用同一張，例如各種前綴的咕咕），
 * 其他共用的名字放進 search 讓搜尋找得到。
 */
function pickerEntries() {
  const byModel = new Map();
  const add = (model, name, group) => {
    if (!model) return;
    const entry = byModel.get(model);
    if (!entry) byModel.set(model, { model, name, group, search: name });
    else {
      entry.search += ` ${name}`;
      // 有前綴的（[幼幼的]咕咕）讓位給沒前綴的本名
      if (entry.name.startsWith("[") && !name.startsWith("[")) entry.name = name;
    }
  };
  for (const kind of game.battlePets) kind.models.forEach((model, i) => add(model, `${kind.name}・${kind.stages[i] ?? ""}`, "戰寵"));
  for (const m of game.monster.values()) add(m.model, m.name, "怪物");
  return [...byModel.values()];
}

const SAY_GAP_MS = 15500; // 一句話在桌寵頭上停 15 秒，下一句等它消失再講
const sayQueue = []; // { text, onShow }
let sayBusy = false;
let sayTimer;

function sayNext() {
  const next = sayQueue.shift();
  if (next === undefined) {
    sayBusy = false;
    return;
  }
  sayBusy = true;
  // 桌寵被藏起來的話改用系統通知，不然提醒就白講了
  if (petShown()) {
    petWin.webContents.send("pet:say", next.text);
    next.onShow?.();
  } else if (Notification.isSupported()) new Notification({ title: "放置希望3D桌寵", body: next.text }).show();
  sayTimer = setTimeout(sayNext, SAY_GAP_MS);
}

/**
 * 桌寵開口說一句話。同時有好幾句要講（例如整點時黑店跟線上GM都要提醒）就排隊一句一句來，不會互相蓋掉。
 * onShow：真的出現在桌寵頭上的那一刻要做的事（排隊等很久、或桌寵藏起來改發通知的話，等到出現才算／不算）。
 */
function say(text, onShow) {
  sayQueue.push({ text, onShow });
  if (!sayBusy) sayNext();
}

/** 插隊：馬上講，把桌寵頭上現在那句換掉。排隊中的照樣接在後面。 */
function sayNow(text) {
  clearTimeout(sayTimer);
  sayQueue.unshift({ text });
  sayNext();
}

let askSeq = 0;
const askWaiting = new Map(); // 問題編號 → 收到回答時要呼叫的函式

/**
 * 桌寵問一個是非題，頭上跳出帶兩顆按鈕的對話框。回傳 Promise<boolean>；一段時間沒人理就當作「不要」。
 * 桌寵被使用者藏起來的時候不硬叫出來，直接當作「不要」。
 */
function ask(text, yes, no) {
  if (!petShown()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const id = ++askSeq;
    askWaiting.set(id, resolve);
    petWin.webContents.send("pet:ask", { id, text, yes, no });
  });
}
ipcMain.on("pet:answer", (_e, { id, ok }) => {
  askWaiting.get(id)?.(!!ok);
  askWaiting.delete(id);
});

/** 黑店優惠提醒：優惠前 3 小時起每個整點講一次今天幾點優惠，同一個小時只講一次。 */
function mallTick() {
  if (!settings.mallReminder || !mallFormulaOk) return;
  const r = mall.reminder();
  if (!r || r.key === lastMallKey) return;
  lastMallKey = r.key;
  say(r.text);
}

/**
 * 線上GM提醒：出現前一小時講一次、出現的那一小時講一次（這次已經跟他擲過就不講）。
 * 他的出現時間都在整點，所以跟黑店共用整點的檢查。
 */
function gmTick() {
  if (!settings.gmReminder) return;
  const r = gm.reminder(Date.now(), lastRaw?.gmDuelWindow);
  if (!r || r.key === lastGmKey) return;
  lastGmKey = r.key;
  say(r.text);
}

// ── 摸桌寵時的特別對話 ────────────────────────────────────
// 每摸出一顆愛心有一成機率講一句，四句各自一天只講一次：
// 今天線上GM第一次、第二次各幾點出現、今天黑店最低價是哪幾個小時、今天黑店最低價是多少。
const PET_TALK_CHANCE = 0.1;
const hourList = (hours) => hours.map((h) => `${h}～${h + 1} 點`).join("、");
const PET_TALKS = {
  gm1: () => `今天線上GM第一次會在 ${hourList([gm.todayHours()[0]])}出現在${gm.TOWN}`,
  gm2: () => `今天線上GM第二次會在 ${hourList([gm.todayHours()[1]])}出現在${gm.TOWN}`,
  mallHours: () => `今天黑店最低價的時段是 ${hourList(mall.todayLowest().hours)}`,
  mallPrice: () => {
    const lowest = mall.todayLowest();
    return `今天黑店最低價是 ${lowest.rate.toLocaleString("zh-TW")}${lowest.superSale ? "，是超絕特惠價！" : ""}`;
  },
};

const today = (now = new Date()) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;

/** 桌寵被摸出一顆愛心。chance 是自我測試用的，平常不用給。 */
function petted(chance = PET_TALK_CHANCE) {
  // 桌寵剛喊完「摸我」：這一下一定講，而且馬上講
  const called = Date.now() < petCallUntil;
  if (called) petCallUntil = 0;
  else if (Math.random() >= chance) return undefined;
  const day = today();
  const said = settings.petTalk?.day === day ? settings.petTalk.said : [];
  // 黑店公式跟遊戲對不上的時候，黑店那兩句會報錯，就不講
  const usable = Object.keys(PET_TALKS).filter((key) => mallFormulaOk || key.startsWith("gm"));
  let left = usable.filter((key) => !said.includes(key));
  if (left.length === 0) {
    if (!called) return undefined;
    left = usable; // 是它叫人來摸的，今天四句都講過了也要回一句
  }
  const key = left[Math.floor(Math.random() * left.length)];
  settings.petTalk = { day, said: [...new Set([...said, key])] };
  saveSettings();
  const text = PET_TALKS[key]();
  if (called) sayNow(text);
  else say(text);
  return text;
}
ipcMain.on("pet:petted", () => petted());

// ── 桌寵喊「摸我」────────────────────────────────────────
// 啟動後隨機 1～30 分鐘喊一次，一天只喊一次（跨重啟也算，記在設定的 petCall）。喊出來 30 秒內摸到，
// 就馬上講一句上面的特別對話。一直開著跨過半夜的話，隔天再隨機倒數一次
const PET_CALL_TEXT = "現在！摸我！立刻！！";
const PET_CALL_MIN_MS = 60 * 1000;
const PET_CALL_MAX_MS = 30 * 60 * 1000;
const PET_CALL_WINDOW_MS = 30 * 1000;
const PET_CALL_RETRY_MS = 5 * 60 * 1000; // 該喊的時候摸不到（桌寵藏起來、專注模式），過一陣子再看
let petCallTimer;
let petCallUntil = 0; // 這個時間之前摸到就算數

const petCallDelay = () => PET_CALL_MIN_MS + Math.random() * (PET_CALL_MAX_MS - PET_CALL_MIN_MS);

function schedulePetCall(delay = petCallDelay()) {
  clearTimeout(petCallTimer);
  petCallTimer = setTimeout(petCall, delay);
}

/** 隔天半夜過後再隨機倒數一次 */
function schedulePetCallTomorrow() {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  schedulePetCall(midnight - Date.now() + petCallDelay());
}

function petCall() {
  if (settings.petCall === today()) return schedulePetCallTomorrow();
  if (!petShown() || clickThrough) return schedulePetCall(PET_CALL_RETRY_MS);
  settings.petCall = today();
  saveSettings();
  say(PET_CALL_TEXT, () => (petCallUntil = Date.now() + PET_CALL_WINDOW_MS));
  schedulePetCallTomorrow();
}

/** 每個整點（多等 2 秒，確定已經跨過去）檢查一次。 */
function scheduleHourlyTick() {
  setTimeout(() => {
    mallTick();
    gmTick();
    scheduleHourlyTick();
  }, mall.msToNextHour() + 2000);
}

/** 使用者剛好開著黑店面板時，拿畫面上的匯率跟公式對帳；對不上代表遊戲改了算法，提醒會報錯時段，直接關掉。 */
function checkMallFormula(shownRate) {
  if (!mallFormulaOk || !Number.isFinite(shownRate)) return;
  if (shownRate === mall.rate(mall.periodOf(new Date()))) return;
  mallFormulaOk = false;
  console.error(`黑店匯率公式跟遊戲對不上（遊戲顯示 ${shownRate}），提醒先關掉`);
}

/** 飄字子選單裡的一個勾選項。group＝"focusShow"（專注模式）或 "normalShow"（一般模式），key＝哪一類飄字。 */
function showItem(group, key, label) {
  return {
    label,
    type: "checkbox",
    checked: !!settings[group][key],
    click: (item) => {
      settings[group] = { ...settings[group], [key]: item.checked };
      saveSettings();
      petWin.webContents.send(group === "focusShow" ? "pet:focus-show" : "pet:normal-show", settings[group]);
    },
  };
}

const stays = (petIndex) => !!settings.stayPets[petIndex];
const allStay = () => Array.from({ length: settings.petCount }, (_, i) => stays(i)).every(Boolean);
const sendStay = () => petWin?.webContents.send("pet:stay", Array.from({ length: settings.petCount }, (_, i) => stays(i)));

/** 原地不走動。有給 petIndex 就只改那一隻；沒給就是全部（連之後才加進來的也一起）。 */
function setStay(on, petIndex) {
  const flags = Array.from({ length: MAX_PETS }, (_, i) => (petIndex === undefined || i === petIndex ? on : stays(i)));
  settings.stayPets = flags;
  saveSettings();
  sendStay();
}

/** 有好幾個帳號時，選單最上面可以直接叫出每個帳號的遊戲視窗。 */
function accountsMenu() {
  if (accounts.isChild) {
    return [
      { label: `帳號：${accounts.name()}`, enabled: false },
      { label: "全部帳號…", click: () => accounts.tell("accounts") },
      { type: "separator" },
    ];
  }
  if (accounts.count() < 2) return [];
  return [
    {
      label: "帳號",
      submenu: [
        ...accounts.list().map((a) => ({
          label: a.open ? `${a.name}：開啟遊戲視窗` : `${a.name}（停止中）`,
          enabled: a.open,
          click: () => accounts.open(a.id, "show"),
        })),
        { type: "separator" },
        { label: "管理帳號…", click: openSaves },
      ],
    },
    { type: "separator" },
  ];
}

/** 主帳號停止時沒有遊戲也沒有桌寵，選單只留還有意義的。 */
function parkedMenu() {
  return Menu.buildFromTemplate([
    ...accountsMenu(),
    { label: `開始「${accounts.name()}」`, click: () => accounts.start(accounts.MAIN, true) },
    { label: "存檔管理…", click: openSaves },
    { label: "操作說明", click: openHelp },
    petShell.updates.menuItem(),
    { type: "separator" },
    { label: "結束", click: () => app.quit() },
  ]);
}

/** petIndex＝這次是對第幾隻桌寵按的右鍵（從系統匣開的話當作第一隻）。 */
function buildMenu(petIndex = 0) {
  if (!(petIndex >= 0 && petIndex < settings.petCount)) petIndex = 0;
  const many = settings.petCount > 1;
  if (parked) return parkedMenu();
  return Menu.buildFromTemplate([
    ...accountsMenu(),
    { label: gameWin.isVisible() ? "隱藏遊戲視窗" : "顯示遊戲視窗", accelerator: TOGGLE_KEY, click: toggleGame },
    {
      label: `遊戲畫面縮放（${Math.round(settings.gameZoom * 100)}%）`,
      submenu: [
        { label: "放大", accelerator: "Control+=", registerAccelerator: false, click: () => stepGameZoom(1) },
        { label: "縮小", accelerator: "Control+-", registerAccelerator: false, click: () => stepGameZoom(-1) },
        { label: "還原 100%", accelerator: "Control+0", registerAccelerator: false, click: () => setGameZoom(1) },
        { type: "separator" },
        ...GAME_ZOOMS.map((z) => ({ label: `${Math.round(z * 100)}%`, type: "radio", checked: Math.abs(settings.gameZoom - z) < 0.001, click: () => setGameZoom(z) })),
        { type: "separator" },
        { label: "視窗大小還原預設", click: () => {
          if (gameWin.isMaximized()) gameWin.unmaximize();
          gameWin.setSize(960, 560);
          gameWin.center();
        } },
      ],
    },
    { type: "separator" },
    {
      label: "專注模式",
      submenu: [
        { label: "開啟專注模式（桌寵不擋滑鼠）", type: "checkbox", checked: clickThrough, accelerator: CLICK_THROUGH_KEY, click: toggleClickThrough },
        { type: "separator" },
        { label: "專注模式下，桌寵頭上還要顯示（可複選）：", enabled: false },
        showItem("focusShow", "damage", "顯示傷害"),
        showItem("focusShow", "exp", "顯示經驗值"),
        showItem("focusShow", "loot", "顯示物品取得"),
      ],
    },
    {
      label: "一般模式飄字",
      submenu: [
        { label: "一般模式下，桌寵頭上要顯示（可複選）：", enabled: false },
        showItem("normalShow", "damage", "顯示傷害"),
        showItem("normalShow", "exp", "顯示經驗值"),
        showItem("normalShow", "loot", "顯示物品取得"),
      ],
    },
    { label: "顯示桌寵", type: "checkbox", checked: petShown(), click: () => (petShown() ? petWin.hide() : showPet()) },
    // 只有一隻時是單純的開關；有好幾隻時展開成「這一隻」和「全部」
    many
      ? {
          label: "原地不走動",
          submenu: [
            { label: `這一隻（第 ${petIndex + 1} 隻）`, type: "checkbox", checked: stays(petIndex), click: (item) => setStay(item.checked, petIndex) },
            { label: "全部桌寵", type: "checkbox", checked: allStay(), click: (item) => setStay(item.checked) },
          ],
        }
      : { label: "原地不走動", type: "checkbox", checked: stays(0), click: (item) => setStay(item.checked) },
    {
      label: "桌寵數量",
      submenu: Array.from({ length: MAX_PETS }, (_, i) => ({
        label: `${i + 1} 隻`,
        type: "radio",
        checked: settings.petCount === i + 1,
        click: () => setPetCount(i + 1),
      })),
    },
    incomeMenu(),
    { label: "目前地圖資訊…", click: openMapInfo },
    petCareMenu(),
    { type: "separator" },
    {
      label: "書籤工具（自動煉金、掉落查詢…）",
      type: "checkbox",
      checked: settings.bookmarkTool,
      click: (item) => {
        settings.bookmarkTool = item.checked;
        saveSettings();
        // 關掉的話要重新載入遊戲，才能把已經載進去的書籤工具拿掉；打開則下一次讀狀態時就會載
        if (!item.checked) loadGame();
      },
    },
    { label: many ? "調整大小…（全部一起）" : "調整大小…", click: () => openSizer(petIndex) },
    { label: many ? `選擇這隻桌寵的外觀…（第 ${petIndex + 1} 隻）` : "選擇桌寵外觀…", click: () => openPicker(petIndex) },
    // 整點提醒、開機啟動、更新都由主程式做一次就好，子帳號不重複
    ...(accounts.isChild ? [] : [{
      label: mallFormulaOk ? "黑店優惠提醒" : "黑店優惠提醒（遊戲改版，暫時停用）",
      type: "checkbox",
      checked: settings.mallReminder && mallFormulaOk,
      enabled: mallFormulaOk,
      click: (item) => {
        settings.mallReminder = item.checked;
        saveSettings();
        lastMallKey = undefined; // 重新打開時，正好在提醒時段就馬上講一次
        mallTick();
      },
    },
    {
      label: "線上GM提醒",
      type: "checkbox",
      checked: settings.gmReminder,
      click: (item) => {
        settings.gmReminder = item.checked;
        saveSettings();
        lastGmKey = undefined;
        gmTick();
      },
    }]),
    // 開機自動啟動只有安裝版有意義（開發版登記的會是 electron.exe 本身）
    ...(app.isPackaged && !accounts.isChild
      ? [{ label: "開機自動啟動", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) }]
      : []),
    { type: "separator" },
    { label: "存檔管理…", click: openSaves },
    { label: "重新載入遊戲", click: loadGame },
    { label: "操作說明", click: openHelp },
    ...(accounts.isChild ? [] : [petShell.updates.menuItem()]),
    { type: "separator" },
    accounts.isChild
      ? { label: "停止這個帳號", click: closeChild }
      : { label: accounts.hasOthers() ? "結束（全部帳號）" : "結束", click: () => app.quit() },
  ]);
}

/** 子帳號結束：先讓遊戲存檔、備份，再關掉。 */
let closing = false;
async function quitChild() {
  if (closing) return;
  closing = true;
  await Promise.race([parkGame(), new Promise((r) => setTimeout(r, 6000))]).catch(() => {});
  app.quit();
}
function closeChild() {
  accounts.tell("closing");
  quitChild();
}

// ── 遊戲資料：動畫表、怪物對照 ──────────────────────────────

async function fetchBytes(relPath, timeoutMs) {
  const res = await net.fetch((relPath.startsWith("sprites/") ? SPRITE_URL : GAME_URL) + assetRequest(relPath, gameDataVersions).url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${relPath} → HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (relPath.endsWith(".json")) JSON.parse(bytes.toString("utf8"));
  if (relPath.endsWith(".webp") && (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP")) {
    throw new Error(`${relPath} 不是有效的 WebP 圖片`);
  }
  return bytes;
}

const SPRITE_KEEP_MS = 7 * 24 * 60 * 60 * 1000; // 圖檔在本機留 7 天，過了才重新下載一次

/**
 * 抓遊戲站上的檔案，存一份在本機；之後斷網也拿得到上次那份。
 * keepMs 有給的話：本機那份還沒超過這麼久就直接用，不再連網路下載（圖檔很少改，看過的就留在本機）。
 * 有版本號的資料檔內容不會變，本機有就直接用。
 */
async function cachedBytes(relPath, keepMs = 0) {
  const root = path.join(app.getPath("userData"), "game-cache");
  const { cachePath } = assetRequest(relPath, gameDataVersions);
  const file = path.join(root, cachePath);
  if (cachePath.startsWith("versions/")) {
    try {
      const bytes = fs.readFileSync(file);
      if (relPath.endsWith(".json")) JSON.parse(bytes.toString("utf8")); // 壞掉的話往下走，重新下載
      if (bytes.length > 0) return bytes;
    } catch {}
  }
  if (keepMs > 0) {
    try {
      if (Date.now() - fs.statSync(file).mtimeMs < keepMs) return fs.readFileSync(file);
    } catch {}
  }
  try {
    // 本機有舊的可以頂著用，就不用為了等網路等太久
    const bytes = await fetchBytes(relPath, fs.existsSync(file) ? 10000 : 60000);
    try {
      offline.writeSafely(file, bytes);
    } catch (e) {
      console.error(`${relPath} 存不進這台電腦：`, e.message);
    }
    return bytes;
  } catch (e) {
    if (fs.existsSync(file)) return fs.readFileSync(file);
    // 版本清單更新了，但新版還沒下載到就斷網：先用之前的版本（圖集不行，格子位置會對不上）
    const old = relPath.endsWith(".json") && newestOldVersion(root, relPath);
    if (old) return fs.readFileSync(old);
    throw e;
  }
}

/** 本機存過的各個版本裡最新的那一份；都沒有就是 undefined。 */
function newestOldVersion(root, relPath) {
  try {
    return fs.readdirSync(path.join(root, "versions"))
      .map((version) => path.join(root, "versions", version, relPath))
      .filter((file) => fs.existsSync(file))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  } catch {
    return undefined;
  }
}

const GAME_DATA_RETRY_MS = 60000;

/** 載入桌寵用得到的遊戲資料。哪一份失敗就少那一塊功能（顯示不出名字／圖示），其他照常。 */
async function loadGameData() {
  let failed = false;
  try {
    const versions = JSON.parse((await cachedBytes("data-manifest.json")).toString("utf8"));
    if (!versions || typeof versions !== "object" || typeof versions["items.json"] !== "string" || typeof versions["icons.json"] !== "string") throw new Error("資料版本清單格式錯誤");
    gameDataVersions = versions;
  } catch (error) {
    console.error("資料版本清單載入失敗，沿用舊版下載方式：", error.message);
  }
  const load = async (relPath, apply) => {
    try {
      apply(JSON.parse((await cachedBytes(relPath)).toString("utf8")));
    } catch (e) {
      failed = true;
      console.error(`${relPath} 載入失敗：`, e.message);
    }
  };
  const byId = (list, pick) => new Map(list.map((x) => [x.id, pick(x)]));
  await Promise.all([
    load("data/monsters.json", (d) => (game.monster = byId(d.monsters, (m) => ({ name: m.name, model: m.model })))),
    load("data/battle-pets.json", (d) => (game.battlePets = d.kinds.map((k) => ({ name: k.name, models: k.models ?? [], stages: k.stages ?? [] })))),
    load("data/maps.json", (d) => (game.map = byId(d.maps, (m) => m.name))),
    load("data/towns.json", (d) => (game.town = byId(d.towns, (t) => t.name))),
    load("data/dungeons.json", (d) => (game.dungeon = byId(d.dungeons, (x) => x.name))),
    load("data/items.json", (d) => (game.item = byId(d.items, (i) => ({ name: i.name, icon: i.icon, sell: i.noSell ? 0 : i.sell ?? 0 })))),
    load("data/icons.json", (d) => {
      game.iconIndex = d.index;
      game.iconAtlas = { cell: d.cell, cols: d.cols };
    }),
  ]);
  // 物品圖示要等第一次撿到東西才會用到，那時可能已經沒網路了，先存好
  await cachedBytes("icons/items.webp").catch(() => (failed = true));
  // 有缺的（第一次用就沒網路）晚點再試，連上網就會補齊
  if (failed) setTimeout(loadGameData, GAME_DATA_RETRY_MS);
}

// 還沒看過的外觀沒網路就載不到；桌寵至少要有咕咕可以用（pet.js 載不到別的就用牠），這一張隨桌寵附著
const bundledSprite = (file) => fs.readFileSync(path.join(__dirname, "pet", "default", file));

ipcMain.handle("pet:sprite", async (_e, model) => {
  if (!MODEL_NAME.test(model)) return null;
  if (model.startsWith(HERO_MODEL)) return heroLook ? { meta: heroLook.meta, image: heroLook.image } : null;
  try {
    const [meta, image] = await Promise.all([cachedBytes(`sprites/${model}.json`, SPRITE_KEEP_MS), cachedBytes(`sprites/${model}.webp`, SPRITE_KEEP_MS)]);
    return { meta: JSON.parse(meta.toString("utf8")), image };
  } catch (e) {
    console.error(`動畫表 ${model} 載入失敗：`, e.message);
    if (model !== DEFAULT_MODEL) return null;
    return { meta: JSON.parse(bundledSprite(`${model}.json`).toString("utf8")), image: bundledSprite(`${model}.webp`) };
  }
});
// 物品圖示圖集：一張大圖切成 cell×cell 的格子，掉寶冒出來的小圖示從這裡切
ipcMain.handle("pet:item-atlas", async () => {
  if (!game.iconAtlas) return null;
  try {
    return { ...game.iconAtlas, image: await cachedBytes("icons/items.webp") };
  } catch (e) {
    console.error("物品圖示載入失敗：", e.message);
    return null;
  }
});
ipcMain.on("pet:interactive", (_e, on) => petWin?.setIgnoreMouseEvents(!on, { forward: true }));
ipcMain.handle("income:get", incomeDetail);
ipcMain.handle("picker:list", () => ({
  entries: pickerEntries(),
  current: settings.petModels[pickerTarget] ?? null,
  color: settings.petColors[pickerTarget] ?? null,
  colorRange: COLOR_RANGE,
  title: settings.petCount > 1 ? `選擇桌寵外觀（第 ${pickerTarget + 1} 隻）` : "選擇桌寵外觀",
}));
ipcMain.on("picker:choose", (_e, model) => {
  const models = Array.from({ length: MAX_PETS }, (_, i) => settings.petModels[i] ?? null);
  models[pickerTarget] = typeof model === "string" && MODEL_NAME.test(model) ? model : null;
  settings.petModels = models;
  saveSettings();
  sendPets();
  // 要連續兩次看到同一套穿著才會拍，選了之後馬上看兩次，不用等下一輪
  heroTick().then(() => setTimeout(heroTick, 800));
});
// 拉條拖動的過程一直送過來，桌寵馬上跟著變；放開（save）才寫進設定檔
ipcMain.on("picker:color", (_e, color, save) => {
  const colors = Array.from({ length: MAX_PETS }, (_, i) => settings.petColors[i] ?? null);
  colors[pickerTarget] = cleanColor(color);
  settings.petColors = colors;
  if (save) saveSettings();
  sendColors();
});
ipcMain.on("pet:toggle-game", toggleGame);
ipcMain.on("pet:menu", (_e, index) => popupMenu(index));

// ── 讀遊戲狀態 ────────────────────────────────────────────

const READ_STATE = `(() => {
  ${FIND_SESSION}
  // 收支累計（欄位意義見 income.js）。遊戲改版找不到的話回傳 null，收益功能就停在那裡，其他照常
  const readIncome = () => {
    try {
      const session = findSession();
      const p = session?.player;
      if (!p || typeof p.goldFromSales !== "number") return null;
      const n = (v) => Number(v) || 0;
      let hunt = 0;
      for (const [itemId, count] of session.drops ?? []) {
        const item = session.data?.itemById?.get(itemId);
        if (item && !item.noSell) hunt += n(item.sell) * n(count);
      }
      // 遊戲只記「總共賣了幾件」，沒記賣的是什麼。所以在它每 10 秒一次的自動販售（sellSweep）前面插一手，
      // 把它準備賣的清單（plannedSales）記到 session.__petSold。遊戲重新載入後 session 是新的，要重掛一次。
      if (!session.__petSold && typeof session.sellSweep === "function" && typeof session.plannedSales === "function") {
        const sold = (session.__petSold = new Map());
        const sellSweep = session.sellSweep;
        session.sellSweep = function (...args) {
          session.__petSweeps = (session.__petSweeps ?? 0) + 1; // 自我測試用：確認這個掛勾真的有被遊戲呼叫到
          try {
            for (const sale of this.plannedSales()) sold.set(sale.itemId, (sold.get(sale.itemId) ?? 0) + sale.count);
          } catch {}
          return sellSweep.apply(this, args);
        };
      }
      return { hunt, sales: n(p.goldFromSales), potions: n(p.goldSpentOnPotions) + n(p.goldSpentOnApPotions),
        pets: n(p.goldSpentOnPets) + n(p.goldSpentOnBpetPotions), misc: n(p.goldSpentOnThrowables) + n(p.goldSpentOnHolyWater),
        drops: [...(session.drops ?? [])], sold: [...(session.__petSold ?? [])],
        // 這趟打出去的總傷害（自己＋戰寵＋隊友），桌寵「顯示傷害」用
        damage: [...(session.damageBy ?? [])].reduce((sum, [, dealt]) => sum + n(dealt), 0) };
    } catch { return null; }
  };
  try {
    const file = JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)}));
    const c = file.characters.find((x) => x.id === file.lastPlayedId);
    if (!c) return null;
    const bag = {};
    // 遊戲 10-27 起存檔會壓縮（packed）：一般物品存成 [id, itemId, count(, refine)]，
    // 連號、內容一樣的好幾件存成一筆加 run（件數），要乘回去（遊戲 tk()）
    for (const s of c.stacks ?? []) {
      const itemId = Array.isArray(s) ? s[1] : s.itemId;
      const count = Array.isArray(s) ? s[2] : (s.count ?? 1) * (typeof s.run === "number" ? s.run : 1);
      bag[itemId] = (bag[itemId] ?? 0) + count;
    }
    return { id: c.id, name: c.name, level: c.level, exp: c.exp, gold: c.gold, elapsedMs: c.elapsedMs, savedAt: c.savedAt,
      inVillage: !!c.inVillage, townId: c.townId, mapId: c.spot?.mapId, targetId: c.spot?.targetId, gmDuelWindow: c.gmDuelWindow,
      fishingMapId: c.fishing?.mapId, dungeonId: c.dungeon?.run?.dungeonId, bag, hidden: document.hidden, income: readIncome(),
      // 黑店面板開著的時候畫面上的匯率（沒開就是 null），給黑店提醒對帳用
      mallRate: Number((document.querySelector(".mall > .rate")?.textContent.match(/\\d[\\d,]{4,}/)?.[0] ?? "").replace(/,/g, "")) || null };
  } catch { return null; }
})()`;

/** 角色現在人在哪、在做什麼（判斷順序跟遊戲自己的標題列一樣：副本 → 釣魚 → 村莊 → 野外）。 */
function describePlace(s) {
  if (s.dungeonId != null) return { place: game.dungeon.get(s.dungeonId) ?? "副本", doing: "副本中" };
  if (s.fishingMapId != null) return { place: game.map.get(s.fishingMapId) ?? "未知的地方", doing: "釣魚中" };
  if (s.inVillage) return { place: game.town.get(s.townId) ?? "村莊", doing: "休息中" };
  const target = game.monster.get(s.targetId)?.name;
  return { place: game.map.get(s.mapId) ?? "未知的地方", doing: target ? `打 ${target}` : "掛機中" };
}

/**
 * 比對前後兩次存檔，整理成桌寵要演出來的事件。
 * 遊戲大約 10 秒自動存一次，所以事件是一批一批來的，不是每一刀都有。
 */
function diffEvents(prev, next) {
  const events = [];
  if (next.level > prev.level) events.push({ kind: "levelup", level: next.level });
  else if (next.exp > prev.exp) events.push({ kind: "exp", n: next.exp - prev.exp });
  if (next.gold > prev.gold) events.push({ kind: "gold", n: next.gold - prev.gold });
  const loot = [];
  for (const [itemId, count] of Object.entries(next.bag)) {
    const gained = count - (prev.bag[itemId] ?? 0);
    if (gained <= 0) continue;
    const item = knownItem(itemId);
    if (item) loot.push({ kind: "loot", n: gained, name: item.name, icon: item.icon });
  }
  return events.concat(loot.slice(0, MAX_LOOT_SHOWN));
}

async function pollState() {
  if (parked) return;
  const s = await inGame(READ_STATE);
  if (!s || parked) return;
  // 換角色、匯入存檔之後第一筆只當基準，不然整個背包都會被當成「剛撿到」
  if (lastRaw && lastRaw.id === s.id && lastRaw.savedAt !== s.savedAt) {
    const events = diffEvents(lastRaw, s);
    if (events.length) petWin?.webContents.send("pet:events", events);
  }
  lastRaw = s;
  if (settings.bookmarkTool) loadBookmarkTool();
  petCareTick();
  heroTick();
  if (s.mallRate) checkMallFormula(s.mallRate);
  if (s.income) {
    income.record(s.id, s.income);
    // 傷害是遊戲裡即時累計的，每次讀狀態（幾秒一次）都比得出差額，不用等 10 秒一次的存檔。
    // 變小＝重新出發、統計歸零了，那次不算
    const dealt = lastDamage?.id === s.id ? s.income.damage - lastDamage.total : 0;
    lastDamage = { id: s.id, total: s.income.damage };
    if (dealt > 0) petWin?.webContents.send("pet:events", [{ kind: "damage", n: dealt }]);
  }
  const { bag, mallRate, income: _income, ...rest } = s;
  // 有好幾個帳號時，提示框要看得出這隻是哪個帳號的
  lastState = { ...rest, ...describePlace(s), account: accounts.isChild || accounts.count() > 1 ? accounts.name() : undefined };
  petWin?.webContents.send("pet:state", lastState);
  sendPets();
}

// ── 啟動 ──────────────────────────────────────────────────

async function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, "pet", "tray.png")).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip("放置希望3D桌寵");
    tray.on("click", toggleGame);
    tray.on("right-click", () => tray.popUpContextMenu(buildMenu()));
  } catch (e) {
    console.error("系統匣圖示建立失敗（不影響使用）：", e.message);
  }
}

function registerKeys() {
  if (!globalShortcut.register(TOGGLE_KEY, toggleGame)) console.error(`快捷鍵 ${TOGGLE_KEY} 被別的程式佔用了`);
  if (!globalShortcut.register(CLICK_THROUGH_KEY, toggleClickThrough)) console.error(`快捷鍵 ${CLICK_THROUGH_KEY} 被別的程式佔用了`);
}

app.whenReady().then(async () => {
  loadSettings();
  loadHeroLook();
  if (accounts.isChild) {
    accounts.initChild({
      show: raiseGame,
      saves: openSaves,
      quit: quitChild,
      name: () => gameWin?.setTitle(gameTitle()),
    });
  } else {
    accounts.initMain({
      start: unparkGame,
      stop: parkGame,
      show: raiseGame,
      openAccounts: openSaves,
      changed: () => {
        if (savesWin && !savesWin.isDestroyed()) savesWin.webContents.send("accounts:changed");
        if (gameWin && !gameWin.isDestroyed()) gameWin.setTitle(gameTitle());
      },
    });
    parked = !accounts.isOpen(accounts.MAIN);
  }
  income.start(path.join(app.getPath("userData"), "income-log.json")); // 每次啟動從空白開始，蓋掉上一次的
  if (accounts.isChild) pendingSave = accounts.incoming();
  createGameWindow();
  createPetWindow();
  if (parked) {
    petWin.hide();
    gameWin.loadURL(STORAGE_URL).catch(() => {}); // 停著也能匯出存檔
  }
  // 圖示和快捷鍵只有主程式有：全部帳號共用右下角那一個圖示
  if (!accounts.isChild) {
    createTray();
    registerKeys();
  }
  // 第一次開：先告訴使用者怎麼操作（之後從右鍵選單「操作說明」再看）
  if (!settings.helpSeen && !SELFTEST && !accounts.isChild) {
    openHelp();
    settings.helpSeen = true;
    saveSettings();
  }
  loadGameData(); // 不等它：網路慢或沒網路時，桌寵照樣要先動起來
  accounts.tell("ready");
  await loadGame();
  setInterval(pollState, POLL_MS);
  setTimeout(() => backupSave().then(() => accounts.tell("saved")), 8000);
  setInterval(() => parked || backupSave(), BACKUP_MS);
  if (!accounts.isChild) accounts.resume();
  verticalSave.clean();
  if (!SELFTEST && !parked && !accounts.isChild && gameLoadFailures === 0) offerVerticalSave().catch((e) => console.error("詢問帶入原版存檔失敗：", e));
  // 電腦睡眠時計時器整個停掉，醒來後重新載入，讓遊戲照自己的離線規則把這段時間補回來
  powerMonitor.on("resume", loadGame);
  if (!accounts.isChild) {
    // 電腦睡著時整點的計時器不會響，醒來補檢查一次
    powerMonitor.on("resume", mallTick);
    powerMonitor.on("resume", gmTick);
    // 每次打開桌寵先報一次今天的黑店特價：已經在倒數時段裡（前 3 小時內）就直接講幾點，
    // 還早的話只講落在清晨／上午／下午／晚間哪一段。等桌寵畫出來再講，所以延後幾秒
    setTimeout(() => {
      if (settings.mallReminder && mallFormulaOk) {
        if (mall.reminder()) mallTick();
        else say(mall.dailyHint());
      }
      // 線上GM快出現或正在歡喜城的話也講一聲
      gmTick();
    }, 6000);
    scheduleHourlyTick();
  }
  if (!SELFTEST) schedulePetCall();
  if (!accounts.isChild) petShell.updates.start({ notify: (text) => petWin?.webContents.send("pet:notice", text), say, ask });
  // 走到這裡代表視窗都開好、遊戲也載入了：告訴外殼這份內容是能跑的（新下載的內容靠這個通過試用）
  petShell.markHealthy();
  if (SELFTEST) require("./selftest").run({ gameWin, petWin, showGame, inGame, READ_STATE, getState: () => lastState, diffEvents, openPicker, getPicker: () => pickerWin, openHelp, getHelp: () => helpWin, say, ask, income, openIncome, getIncomeWin: () => incomeWin, buildMenu, openSaves, getSavesWin: () => savesWin, openMapInfo, getMapInfoWin: () => mapInfoWin, READ_MAP_QUERY, saves: { stageImport, makeTransferCode, fetchTransferCode, readSave, confirmImport, pickVerticalSave, offerVerticalSave }, FIND_SESSION, setPetCount, setStay, petted, petCall, settings: () => settings, petCareScript, setPetCare, quit: () => app.quit() });
});

app.on("before-quit", () => {
  quitting = true;
  if (!accounts.isChild) accounts.shutdown();
  income.flush();
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => app.quit());

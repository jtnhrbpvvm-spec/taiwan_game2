// 多帳號：一個帳號＝一份獨立的桌寵程式（自己的資料夾、自己的存檔），同時開幾個就是幾隻桌寵。
// 直式版和 3D 版共用這個檔案，改這裡要兩邊一起改。
//
//   主程式  平常點捷徑開的那一份，玩「主帳號」。系統匣圖示、快捷鍵、自動更新、整點提醒都只有它有。
//   子程式  其他帳號。由主程式開起來，用環境變數告訴它自己是誰，兩邊用 process.send 傳訊息。
//           主程式結束（或當掉）時跟著結束，不會留下沒有圖示、關不掉的桌寵。
//
// 存檔從頭到尾待在各自的資料夾，切換帳號＝關一份、開另一份，不搬存檔，所以不會寫錯帳號。
//
// 主程式的使用者資料夾/accounts/
//   accounts.json     { list: [{ id, name, open }] }，只有主程式會寫。open＝下次啟動要不要一起開
//   profiles/<id>/    子帳號的使用者資料夾
//   backups/<id>/     latest.json（每分鐘）、2026-12-26.json（那一天的第一份）、before-import.json（匯入前）
const { app } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const MAIN = "main";
const MAX_OPEN = 5; // 同時最多開幾個帳號
const MAX_ACCOUNTS = 20;
const KEEP_DAYS = 7;
const NEED_FREE_MB = 1500; // 每多開一份大約用 0.8～0.9 GB
const STOP_TIMEOUT_MS = 12000;
const MAX_RETRY = 3;

const id = process.env.HOPE_ACCOUNT_ID || MAIN;
const isChild = id !== MAIN;
const home = isChild ? process.env.HOPE_ACCOUNT_HOME : path.join(app.getPath("userData"), "accounts");
let childName = process.env.HOPE_ACCOUNT_NAME || "";

const registryFile = path.join(home, "accounts.json");
const profileDir = (who) => path.join(home, "profiles", who);
const incomingFile = (who) => path.join(home, "incoming", `${who}.json`);
const backupDir = (who) => path.join(home, "backups", who);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 先寫到旁邊再換名字：寫到一半斷電也不會留下半個檔案。 */
function writeSafely(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// ── 備份 ──────────────────────────────────────────────────

let lastBackup;

function parseSave(text) {
  try {
    const save = JSON.parse(text);
    if (Array.isArray(save?.characters) && save.characters.length) return save;
  } catch {}
  return undefined;
}

const dayName = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 備份自己這個帳號。讀不懂的或沒有角色的不存，免得壞掉的存檔把好的備份蓋掉。 */
function backup(text, tag) {
  if (!parseSave(text)) return false;
  try {
    const dir = backupDir(id);
    if (tag) writeSafely(path.join(dir, `${tag}.json`), text);
    const today = path.join(dir, `${dayName()}.json`);
    if (!fs.existsSync(today)) {
      writeSafely(today, text);
      const days = fs.readdirSync(dir).filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort();
      for (const old of days.slice(0, -KEEP_DAYS)) fs.rmSync(path.join(dir, old), { force: true });
    }
    if (text !== lastBackup) writeSafely(path.join(dir, "latest.json"), text);
    lastBackup = text;
    return true;
  } catch (e) {
    console.error("存檔備份失敗：", e.message);
    return false;
  }
}

const describe = (save) => ({
  characters: save.characters.map((c) => `Lv.${c.level ?? "?"} ${c.name ?? "（沒有名字）"}`),
  savedAt: Math.max(0, ...save.characters.map((c) => Number(c.savedAt) || 0)) || undefined,
});

/** 自己這個帳號的備份，給「從備份還原」選。 */
function listBackups() {
  let names = [];
  try {
    names = fs.readdirSync(backupDir(id));
  } catch {}
  const label = (key) => (key === "latest" ? "最近一次（每分鐘）" : key === "before-import" ? "上次匯入之前" : `${key} 當天第一份`);
  return names
    .filter((n) => /^(latest|before-import|\d{4}-\d\d-\d\d)\.json$/.test(n))
    .map((n) => n.slice(0, -5))
    .sort((a, b) => (/^\d/.test(a) ? 1 : 0) - (/^\d/.test(b) ? 1 : 0) || (/^\d/.test(a) ? b.localeCompare(a) : b.localeCompare(a)))
    .map((key) => ({ key, label: label(key) }));
}

function readBackup(key) {
  if (!listBackups().some((b) => b.key === key)) throw new Error("找不到這份備份");
  return fs.readFileSync(path.join(backupDir(id), `${key}.json`), "utf8");
}

// ── 子程式這一邊 ──────────────────────────────────────────

/** handlers：show（叫出遊戲視窗）、saves（開存檔管理）、quit（存好後結束）、rename */
function initChild(handlers) {
  // 沒有主程式帶著（例如內容更新失敗後自己重開）就不要單獨跑
  if (!process.send) {
    app.exit(0);
    return;
  }
  process.on("message", (m) => {
    if (m?.type === "name") childName = String(m.name);
    handlers[m?.type]?.(m);
  });
  process.on("disconnect", () => handlers.quit());
}

/** 新增帳號時選好的存檔：主程式先放在這裡，子程式第一次開遊戲時寫進去。 */
function incoming() {
  try {
    return fs.readFileSync(incomingFile(id), "utf8");
  } catch {
    return undefined;
  }
}
const clearIncoming = () => fs.rmSync(incomingFile(id), { force: true });

/** 告訴主程式一件事。主程式已經不在的話就算了。 */
function tell(type, extra) {
  try {
    if (process.connected) process.send({ type, ...extra }, () => {});
  } catch {}
}

// ── 主程式這一邊 ──────────────────────────────────────────

let registry = { list: [{ id: MAIN, name: "主帳號", open: true }] };
let main; // { start, stop, show, visible }：主帳號自己的遊戲怎麼開關
let onChange = () => {};
let shuttingDown = false;
const running = new Map(); // id → { child, ready, visible, stopping, exited }
const retries = new Map();

function loadRegistry() {
  try {
    const saved = JSON.parse(fs.readFileSync(registryFile, "utf8"));
    const list = (Array.isArray(saved.list) ? saved.list : [])
      .filter((a) => a && /^[a-z0-9]+$/.test(a.id))
      .map((a) => ({ id: a.id, name: String(a.name || a.id).slice(0, 20), open: !!a.open }));
    if (!list.some((a) => a.id === MAIN)) list.unshift({ id: MAIN, name: "主帳號", open: true });
    registry = { list };
  } catch {}
}

function saveRegistry() {
  try {
    writeSafely(registryFile, JSON.stringify(registry, null, 2));
  } catch (e) {
    console.error("帳號清單存不進去：", e.message);
  }
  onChange();
}

const find = (who) => registry.list.find((a) => a.id === who);
const isOpen = (who) => (who === MAIN ? !!find(MAIN).open : running.has(who));
const openCount = () => registry.list.filter((a) => isOpen(a.id)).length;
const name = () => (isChild ? childName : find(MAIN).name);
const count = () => registry.list.length;

function cleanName(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 20);
}

function list() {
  return registry.list.map((a) => {
    let info = { characters: [] };
    try {
      const save = parseSave(fs.readFileSync(path.join(backupDir(a.id), "latest.json"), "utf8"));
      if (save) info = describe(save);
    } catch {}
    const r = running.get(a.id);
    return { id: a.id, name: a.name, main: a.id === MAIN, open: isOpen(a.id), busy: !!r && (!r.ready || r.stopping), ...info };
  });
}

/** 子帳號跟主程式跑同一版內容：把主程式正在用的那份複製過去，不用各自下載。 */
function shareContent(dir) {
  const to = path.join(dir, "content");
  const { contentVersion, shellVersion } = global.petShell;
  // __dirname 在下載回來的內容裡，才需要複製；跑的是安裝檔內建的那份就把舊的複本清掉
  const downloaded = contentVersion !== shellVersion && fs.existsSync(path.join(__dirname, "content.json"));
  if (!downloaded) {
    fs.rmSync(to, { recursive: true, force: true });
    return;
  }
  if (!fs.existsSync(path.join(to, contentVersion, "content.json"))) {
    const tmp = path.join(to, `${contentVersion}.tmp`);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(__dirname, tmp, { recursive: true });
    fs.renameSync(tmp, path.join(to, contentVersion));
  }
  writeSafely(path.join(to, "state.json"), JSON.stringify({ bad: [], trying: { version: contentVersion, boots: 1, healthy: true } }));
}

function launch(a) {
  const dir = profileDir(a.id);
  fs.mkdirSync(dir, { recursive: true });
  shareContent(dir);
  const env = { ...process.env, HOPE_PET_PROFILE: dir, HOPE_ACCOUNT_ID: a.id, HOPE_ACCOUNT_NAME: a.name, HOPE_ACCOUNT_HOME: home };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_CHANNEL_FD;
  const child = spawn(process.execPath, app.isPackaged ? [] : [app.getAppPath()], { env, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: false });
  const entry = { child, ready: false, visible: false, stopping: false };
  entry.exited = new Promise((resolve) => {
    let done = false;
    const gone = (code) => {
      if (done) return;
      done = true;
      if (running.get(a.id) === entry) running.delete(a.id);
      resolve();
      if (shuttingDown) return;
      onChange();
      // 不是自己要關的：可能當掉，或上一份還沒完全關掉。等一下再開，連續幾次都不行就停住
      if (entry.stopping || !find(a.id)?.open) return;
      const tried = (retries.get(a.id) ?? 0) + 1;
      retries.set(a.id, tried);
      console.error(`帳號 ${a.id} 意外結束（${code}），第 ${tried} 次`);
      if (tried > MAX_RETRY) return;
      setTimeout(() => {
        if (!shuttingDown && find(a.id)?.open && !running.has(a.id)) launch(find(a.id));
      }, 3000);
    };
    child.once("exit", gone);
    child.once("error", (e) => gone(e.message));
  });
  child.on("message", (m) => {
    if (m?.type === "ready") {
      entry.ready = true;
      setTimeout(() => running.get(a.id) === entry && retries.delete(a.id), 60000);
      if (entry.pending) send(entry, entry.pending);
      entry.pending = undefined;
    } else if (m?.type === "closing") {
      // 使用者從那隻桌寵的選單關掉的：下次不用自己開
      entry.stopping = true;
      const account = find(a.id);
      if (account) account.open = false;
      saveRegistry();
      return;
    } else if (m?.type === "accounts") main.openAccounts();
    onChange();
  });
  running.set(a.id, entry);
  onChange();
}

const send = (entry, type, extra) => {
  try {
    if (entry.child.connected) entry.child.send({ type, ...extra }, () => {});
  } catch {}
};

/** 開始一個帳號。force＝記憶體不夠也照開。 */
async function start(who, force = false) {
  const a = find(who);
  if (!a) return { error: "找不到這個帳號。" };
  if (isOpen(who)) return { done: true };
  if (openCount() >= MAX_OPEN) return { error: `最多同時開 ${MAX_OPEN} 個帳號，先停止一個再開。` };
  const free = Math.round(os.freemem() / 1024 / 1024);
  if (!force && openCount() > 0 && free < NEED_FREE_MB) {
    return { warn: `電腦的記憶體只剩約 ${(free / 1024).toFixed(1)} GB，每多開一個帳號大約要用 1 GB，可能會變慢。` };
  }
  a.open = true;
  retries.delete(who);
  saveRegistry();
  if (who === MAIN) await main.start();
  else {
    try {
      launch(a);
    } catch (e) {
      a.open = false;
      saveRegistry();
      return { error: `開不起來：${e.message}` };
    }
  }
  return { done: true };
}

/** 停止一個帳號：先讓它把存檔存好、備份好，再關掉。 */
async function stop(who) {
  const a = find(who);
  if (!a) return { error: "找不到這個帳號。" };
  a.open = false;
  const entry = running.get(who);
  if (entry) entry.stopping = true;
  saveRegistry();
  if (who === MAIN) await main.stop();
  else if (entry) {
    send(entry, "quit");
    const closed = await Promise.race([entry.exited.then(() => true), wait(STOP_TIMEOUT_MS).then(() => false)]);
    if (!closed) {
      entry.child.kill();
      await Promise.race([entry.exited, wait(3000)]);
    }
  }
  onChange();
  return { done: true };
}

/** 只玩這一個：其他的都停掉，再開這個。 */
async function solo(who) {
  if (!find(who)) return { error: "找不到這個帳號。" };
  await Promise.all(registry.list.filter((a) => a.id !== who && isOpen(a.id)).map((a) => stop(a.id)));
  return start(who, true);
}

/** what："show"＝遊戲視窗、"saves"＝那個帳號的存檔管理。還沒開的話先開起來。 */
async function open(who, what, force) {
  if (!isOpen(who)) {
    const r = await start(who, force);
    if (!r.done) return r;
  }
  if (who === MAIN) main.show();
  else {
    const entry = running.get(who);
    if (!entry) return { error: "這個帳號沒有開起來，再試一次。" };
    if (entry.ready) send(entry, what);
    else entry.pending = what;
  }
  return { done: true };
}

/** 新帳號的名稱能不能用。可以的話回傳 { name }。 */
function checkName(text) {
  const label = cleanName(text);
  if (!label) return { error: "先輸入帳號名稱。" };
  if (registry.list.length >= MAX_ACCOUNTS) return { error: `最多 ${MAX_ACCOUNTS} 個帳號。` };
  if (registry.list.some((a) => a.name === label)) return { error: "已經有同名的帳號。" };
  return { name: label };
}

/** 新增帳號。saveText＝一開始就要有的存檔；沒有就是從頭開始。 */
function add(text, saveText) {
  const checked = checkName(text);
  if (checked.error) return checked;
  const label = checked.name;
  registry.list.push({ id: `a${Date.now().toString(36)}`, name: label, open: false });
  const { id: created } = registry.list.at(-1);
  try {
    if (saveText !== undefined) writeSafely(incomingFile(created), saveText);
  } catch (e) {
    registry.list.pop();
    return { error: `存檔放不進去：${e.message}` };
  }
  saveRegistry();
  return { done: true, id: created };
}

function rename(who, text) {
  const a = find(who);
  const label = cleanName(text);
  if (!a || !label) return { error: "名稱不能空白。" };
  if (registry.list.some((x) => x.id !== who && x.name === label)) return { error: "已經有同名的帳號。" };
  a.name = label;
  saveRegistry();
  const entry = running.get(who);
  if (entry) send(entry, "name", { name: label });
  return { done: true };
}

/** 某個帳號最近一次的備份內容（複製成新帳號用）。 */
function readLatest(who) {
  if (!find(who)) throw new Error("找不到這個帳號");
  return fs.readFileSync(path.join(backupDir(who), "latest.json"), "utf8");
}

/** 刪除帳號：資料夾和備份丟進資源回收筒，後悔還撿得回來。 */
async function remove(who, trash) {
  if (who === MAIN || !/^a[a-z0-9]+$/.test(who) || !find(who)) return { error: "這個帳號不能刪除。" };
  await stop(who);
  try {
    for (const dir of [profileDir(who), backupDir(who)]) {
      // 剛關掉的程式可能還佔著檔案，隔一下再試
      for (let tries = 0; fs.existsSync(dir); tries++) {
        try {
          await trash(path.normalize(dir));
          break;
        } catch (e) {
          if (tries >= 4) throw e;
          await wait(1000);
        }
      }
    }
  } catch (e) {
    return { error: `刪不掉，帳號還留著：${e.message}` };
  }
  fs.rmSync(incomingFile(who), { force: true });
  registry.list = registry.list.filter((a) => a.id !== who);
  saveRegistry();
  return { done: true };
}

function initMain(handlers) {
  main = handlers;
  onChange = handlers.changed;
  loadRegistry();
}

/** 啟動時把上次開著的帳號一個一個開回來，隔幾秒一個，不要同時搶。 */
async function resume() {
  for (const a of registry.list.filter((x) => x.id !== MAIN && x.open)) {
    await wait(3000);
    if (shuttingDown) return;
    if (find(a.id)?.open && !running.has(a.id)) {
      try {
        launch(a);
      } catch (e) {
        console.error(`帳號 ${a.id} 開不起來：`, e.message);
      }
    }
  }
}

/** 主程式要結束：叫子程式也結束，但記得它們是開著的，下次一起開回來。 */
function shutdown() {
  shuttingDown = true;
  for (const entry of running.values()) send(entry, "quit");
}

module.exports = {
  MAIN, id, isChild, name, count, backup, listBackups, readBackup, initChild, tell,
  initMain, resume, shutdown, list, start, stop, solo, open, checkName, add, incoming, clearIncoming, readLatest, rename, remove, isOpen,
  hasOthers: () => running.size > 0,
};

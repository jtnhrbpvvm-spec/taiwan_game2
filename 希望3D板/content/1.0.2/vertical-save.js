// 從同一台電腦的「放置希望桌寵」（直式版）把存檔讀過來，不用匯出檔案或打轉移碼。
// 只讀不寫：先把它的 Local Storage 複製一份到自己的資料夾，再開一個看不見的頁面讀那份複本，原版桌寵開著或關著都可以。
const { app, BrowserWindow, session } = require("electron");
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://idle-seal.pp771007.workers.dev/";
const SAVE_KEY = "idle-seal.save";
const TIMEOUT_MS = 10000;

/** 直式版桌寵的資料夾（名稱寫死在它的 boot.js）。測試時改讀測試設定檔，不碰正在玩的存檔。 */
function profileDir() {
  if (process.env.HOPE_VERTICAL_PROFILE) return process.env.HOPE_VERTICAL_PROFILE;
  if (process.argv.includes("--selftest")) return path.join(__dirname, "..", ".profile-verify");
  return path.join(app.getPath("appData"), "hope-desktop-pet");
}
const storageDir = (dir = profileDir()) => path.join(dir, "Local Storage", "leveldb");

/** 原版桌寵裡有哪些帳號可以帶（原版 1.4.15 起有多帳號；以前的只有一個）。 */
function list() {
  let accounts = [];
  try {
    accounts = JSON.parse(fs.readFileSync(path.join(profileDir(), "accounts", "accounts.json"), "utf8")).list;
  } catch {}
  const main = accounts.find?.((a) => a?.id === "main");
  const others = Array.isArray(accounts) ? accounts.filter((a) => /^[a-z0-9]+$/.test(a?.id) && a.id !== "main") : [];
  return [
    { id: "main", name: String(main?.name || "主帳號"), dir: profileDir() },
    ...others.map((a) => ({ id: a.id, name: String(a.name || a.id), dir: path.join(profileDir(), "accounts", "profiles", a.id) })),
  ].filter((a) => fs.existsSync(path.join(storageDir(a.dir), "CURRENT")));
}
const copyRoot = () => path.join(app.getPath("userData"), "from-vertical");

const exists = () => list().length > 0;

/** 清掉以前的複本。這次開著的那份檔案還被佔用，刪不掉就等下次。 */
function clean() {
  try {
    fs.rmSync(copyRoot(), { recursive: true, force: true });
  } catch {}
}

async function readOnce(from) {
  const dir = path.join(copyRoot(), String(Date.now()));
  const to = path.join(dir, "Local Storage", "leveldb");
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(storageDir(from))) {
    if (name === "LOCK" || name.startsWith("LOG")) continue; // LOCK 被原版桌寵鎖著，也用不到
    fs.copyFileSync(path.join(storageDir(from), name), path.join(to, name));
  }
  const ses = session.fromPath(dir);
  // 不連網路：這個網址只是用來讀屬於它的 localStorage，內容給一張空白頁
  ses.protocol.handle("https", () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
  const win = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true } });
  let timer;
  try {
    return await Promise.race([
      win.loadURL(ORIGIN).then(() => win.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(SAVE_KEY)})`)),
      new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("等太久沒有回應")), TIMEOUT_MS))),
    ]);
  } finally {
    clearTimeout(timer);
    win.destroy();
  }
}

/** 回傳存檔文字；沒有存檔是 null。原版桌寵剛好在寫檔時複本可能不完整，所以多試一次。 */
async function read(id) {
  const all = list();
  const from = (all.find((a) => a.id === id) ?? all[0]).dir;
  clean();
  try {
    const text = await readOnce(from);
    if (text != null) return text;
  } catch (e) {
    console.error("讀原版桌寵的存檔失敗，再試一次：", e.message);
  }
  await new Promise((r) => setTimeout(r, 1500));
  return readOnce(from);
}

module.exports = { exists, list, read, clean };

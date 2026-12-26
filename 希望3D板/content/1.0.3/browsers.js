// 找出這台電腦裝了哪些瀏覽器，並用指定的那一個打開網頁（網頁匯入用）。
// 清單來自 Windows 自己登記的「預設瀏覽器」候選名單，跟設定裡看到的是同一份。只開網頁，不讀瀏覽器裡的任何資料。
// 直式版和 3D 版共用這個檔案。
const { app, shell } = require("electron");
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const KEYS = ["HKLM\\SOFTWARE\\Clients\\StartMenuInternet", "HKCU\\SOFTWARE\\Clients\\StartMenuInternet"];
let found = []; // [{ id, name, exe }]

const run = (file, args) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout: 8000 }, (e) => resolve(!e)));
const unescape = (s) => s.replace(/\\(["\\])/g, "$1");

/** 用 reg export 讀登錄檔：它輸出 UTF-16，瀏覽器名稱是中文也不會變亂碼。 */
async function readKey(key, i) {
  const file = path.join(app.getPath("temp"), `hope-pet-browsers-${process.pid}-${i}.reg`);
  try {
    if (!(await run(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe"), ["export", key, file, "/y"]))) return [];
    const out = new Map();
    let section;
    for (const line of fs.readFileSync(file, "utf16le").split(/\r?\n/)) {
      const head = line.match(/^\[.*\\StartMenuInternet\\([^\\\]]+)(\\[^\]]*)?\]$/i);
      if (line.startsWith("[")) section = head && { id: head[1], sub: (head[2] || "").toLowerCase() };
      const value = section && line.match(/^@="(.*)"$/);
      if (!value) continue;
      const entry = out.get(section.id) ?? {};
      if (section.sub === "") entry.name = unescape(value[1]);
      if (section.sub === "\\shell\\open\\command") entry.exe = unescape(value[1]).match(/^"([^"]+\.exe)"|^(.+?\.exe)/i)?.slice(1).find(Boolean);
      out.set(section.id, entry);
    }
    return [...out.values()];
  } catch {
    return [];
  } finally {
    fs.rmSync(file, { force: true });
  }
}

async function list() {
  const all = (await Promise.all(KEYS.map(readKey))).flat();
  const seen = new Set();
  found = all
    .filter((b) => b.exe && !/iexplore\.exe$/i.test(b.exe) && fs.existsSync(b.exe))
    .filter((b) => !seen.has(b.exe.toLowerCase()) && seen.add(b.exe.toLowerCase()))
    .map((b) => ({ id: b.exe.toLowerCase(), name: b.name && !b.name.startsWith("@") ? b.name : path.basename(b.exe, ".exe"), exe: b.exe }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
  return [{ id: "default", name: "電腦預設的瀏覽器" }, ...found.map(({ id, name }) => ({ id, name }))];
}

/** 只開清單裡有的瀏覽器。 */
async function open(id, url) {
  if (id === "default") {
    await shell.openExternal(url);
    return { done: true };
  }
  const browser = found.find((b) => b.id === id);
  if (!browser) return { error: "找不到這個瀏覽器，換一個試試。" };
  return new Promise((resolve) => {
    const child = spawn(browser.exe, [url], { detached: true, stdio: "ignore" });
    child.once("error", (e) => resolve({ error: `${browser.name} 打不開：${e.message}` }));
    child.once("spawn", () => {
      child.unref();
      resolve({ done: true });
    });
  });
}

module.exports = { list, open };

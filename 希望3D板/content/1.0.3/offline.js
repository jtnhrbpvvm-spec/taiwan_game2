// 網路不穩時需要的東西（3D 版遊戲自己沒有離線快取，沒網路時打不開遊戲；已經開著的可以繼續掛機）：
//   loadToolText   書籤工具（自動煉金、一鍵強化、寵物照顧…）：線上最新版 → 上次存在這台電腦的 → 隨桌寵附的那一份
//   siteReachable  遊戲站現在到底連不連得上（分清楚「沒網路」跟「離線快取壞掉」）
const { app, net } = require("electron");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const TOOL_TIMEOUT_MS = 8000;
const bundledTool = path.join(__dirname, "bookmark-tool.js");
const savedTool = () => path.join(app.getPath("userData"), "game-cache", "bookmark-tool.js");

/** 先寫到暫存檔再換上去，寫到一半斷電也不會留下壞掉的檔案。 */
function writeSafely(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, bytes);
  fs.renameSync(`${file}.tmp`, file);
}

/** 真的是書籤工具、而且完整才收。連到要登入的公用 Wi-Fi 時，抓回來的會是一頁網頁。 */
function checkTool(text) {
  if (!text.includes("iw-enhance-style")) throw new Error("內容不是書籤工具");
  new vm.Script(text); // 只檢查語法，不會執行
  return text;
}

async function loadToolText(url) {
  try {
    const res = await net.fetch(`${url}?v=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(TOOL_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = checkTool(await res.text());
    try {
      writeSafely(savedTool(), text);
    } catch (e) {
      console.error("書籤工具存不進這台電腦：", e.message);
    }
    return { text, from: "線上" };
  } catch (e) {
    console.log("書籤工具改用本機的：", e.message);
  }
  try {
    return { text: checkTool(fs.readFileSync(savedTool(), "utf8")), from: "上次存的" };
  } catch {}
  return { text: checkTool(fs.readFileSync(bundledTool, "utf8")), from: "內建" };
}

async function siteReachable(gameUrl) {
  try {
    const res = await net.fetch(`${gameUrl}data-manifest.json`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return res.ok && typeof (await res.json())["items.json"] === "string";
  } catch {
    return false;
  }
}

module.exports = { loadToolText, siteReachable, writeSafely };

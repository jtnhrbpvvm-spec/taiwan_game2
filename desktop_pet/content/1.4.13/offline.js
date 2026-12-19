// 沒有網路也能正常掛機需要的東西：
//   loadToolText   書籤工具（自動煉金、一鍵強化、寵物照顧…）：線上最新版 → 上次存在這台電腦的 → 隨桌寵附的那一份
//   siteReachable  遊戲站現在到底連不連得上（分清楚「沒網路」跟「離線快取壞掉」）
//   WARM_GAME      在遊戲頁面裡跑：把遊戲離線時要用的檔案先全部存好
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

// 遊戲自己有離線快取（sw.js），但只存「它接手之後」載過的檔案：第一次打開時載的主程式、桌寵寫存檔用的那一頁、
// 還沒用到的程式分塊都不在裡面，那時斷網重開就進不去。這裡等它接手後，把缺的補抓一次（它會自己存起來）。
// 安卓版 agent.js 有一份相同的 warmGame()，要一起改。
const WARM_GAME = `(() => {
  if (window.__petWarm) return;
  window.__petWarm = { done: false, added: 0 };
  const run = async () => {
    try {
      if (!navigator.serviceWorker || !navigator.serviceWorker.controller) throw new Error("離線快取還沒接手");
      const list = await (await fetch("./code-assets.json", { cache: "no-store" })).json();
      const urls = new Set(["./", "./manifest.webmanifest", "./pwa-icon-rabbit-192.png", ...list].map((u) => new URL(u, location.href).href));
      for (const { name } of performance.getEntriesByType("resource")) {
        const u = new URL(name);
        if (u.origin === location.origin && !/\\/bgm\\/|\\/sw\\.js$|manifest\\.json$|code-assets\\.json$/.test(u.pathname)) urls.add(u.href);
      }
      for (const url of urls) {
        if (await caches.match(url)) continue;
        const res = await fetch(url);
        await res.arrayBuffer();
        if (res.ok) window.__petWarm.added++;
      }
      window.__petWarm.done = true;
    } catch (e) {
      setTimeout(run, 60000);
    }
  };
  setTimeout(run, 10000);
})()`;

module.exports = { loadToolText, siteReachable, writeSafely, WARM_GAME };

// 安卓版：在遊戲程式之前放進遊戲網頁（WebViewCompat.addDocumentStartJavaScript），跟電腦版 game-preload.js 做一樣的事。
// 後面接著 potion-supply.js、game-hook.js（GameService 串在一起放進去）。
//   1. 不裝遊戲的 Service Worker（它會把主程式存起來直接用，載入時加的補丁就不見了）
//   2. 自動「接手上次登入」、接著上次的房間（見電腦版 game-preload.js 的說明）
//   3. 遊戲以為自己一直被看著；藏起來時畫面每秒只畫 5 格；螢幕關掉時用計時器補畫面更新
//   4. game-hook.js 送出來的狀態、自動功能紀錄轉給 Kotlin（RajaPetNative）；Kotlin 用 __rajaPetApply 送設定進來
(() => {
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = () => Promise.reject(new Error("disabled in desktop pet"));
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
    }
  } catch {}
  try {
    const rem = JSON.parse(localStorage.getItem("idle:rememberedSession") || "null");
    const prof = JSON.parse(localStorage.getItem("idle:profileLogin") || "null");
    if (rem && /^[a-f0-9]{24}$/.test(rem.scope) && !sessionStorage.getItem("idle:token")) {
      sessionStorage.setItem("idle:token", "@cookie");
      sessionStorage.setItem("idle:sessionScope", rem.scope);
      if (typeof rem.characterId === "string") sessionStorage.setItem("idle:lastCharacter", rem.characterId);
      if (prof && typeof prof.id === "string") sessionStorage.setItem("idle:profileLogin", prof.id);
      if (prof && typeof prof.username === "string") sessionStorage.setItem("idle:profileAccount", prof.username);
    }
  } catch {}
  try {
    const KEY = "idle:resumeRoom", COPY = "rajaPet:resumeRoom";
    const saved = localStorage.getItem(COPY);
    if (saved && !sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, saved);
    setInterval(() => {
      const v = sessionStorage.getItem(KEY);
      if (v) localStorage.setItem(COPY, v);
    }, 10000);
  } catch {}
})();
(() => {
  Object.defineProperty(Document.prototype, "hidden", { get: () => false, configurable: true });
  Object.defineProperty(Document.prototype, "visibilityState", { get: () => "visible", configurable: true });
  document.addEventListener("visibilitychange", (e) => e.stopImmediatePropagation(), true);
  const PARKED_FPS = 5;
  const realRaf = window.requestAnimationFrame.bind(window), realCancel = window.cancelAnimationFrame.bind(window);
  let parked = false, nextId = 1;
  const pending = new Map();
  Object.defineProperty(window, "__rajaPetParked", { value: (on) => (parked = !!on) });
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    const run = (t) => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      realCancel(p.raf);
      clearTimeout(p.timer);
      cb(t);
    };
    pending.set(id, parked
      ? { raf: 0, timer: setTimeout(() => run(performance.now()), 1000 / PARKED_FPS) }
      : { raf: realRaf(run), timer: setTimeout(() => run(performance.now()), 100) });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    realCancel(p.raf);
    clearTimeout(p.timer);
  };
})();
(() => {
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || typeof e.data !== "object" || !window.RajaPetNative) return;
    if (e.data.__rajaPet) RajaPetNative.state(JSON.stringify(e.data.__rajaPet));
    if (e.data.__rajaPetLog) RajaPetNative.log(JSON.stringify(e.data.__rajaPetLog));
  });
  // Kotlin 送設定進來：settings＝自動補給／合成／復活設定（跟電腦版同一個格式），watching＝遊戲畫面叫出來了沒
  Object.defineProperty(window, "__rajaPetApply", {
    value: (settings, watching, lastHuntMap) =>
      window.postMessage({ __rajaPetCmd: { type: "settings", settings, watching, lastHuntMap } }, location.origin),
  });
})();

// APK 1.1.6 起由原生對 boot 與 session 模組一併接線，保留同一份遊戲狀態及連線。

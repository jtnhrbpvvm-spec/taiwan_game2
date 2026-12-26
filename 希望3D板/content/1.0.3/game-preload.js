// 遊戲視窗的 preload，在遊戲自己的程式之前先做三件事：
//   1. 讓遊戲永遠以為自己「看得見」。遊戲偵測到分頁被隱藏（document.hidden）會主動把掛機停掉，桌寵要的是藏起來也即時在跑
//   2. 請遊戲不要把自己包進 iframe（視窗夠大時它會這樣做來放大畫面），不然外面讀不到遊戲狀態。放大改由 main.js 的 autoZoom 做
//   3. 視窗藏起來時，3D 畫面一秒只畫兩次。掛機是用計時器跑的，不靠畫面更新，所以進度不受影響
const { ipcRenderer, webFrame } = require("electron");

const hidden = ipcRenderer.sendSync("game:is-hidden") === true;

webFrame.executeJavaScript(`(() => {
  Object.defineProperty(Document.prototype, "hidden", { get: () => false, configurable: true });
  Object.defineProperty(Document.prototype, "visibilityState", { get: () => "visible", configurable: true });
  document.addEventListener("visibilitychange", (e) => e.stopImmediatePropagation(), true);
  window.__noFrame = true;

  // 桌寵「目前角色造型」用：3D 引擎建立場景、動作播放器、繪圖器時會來這裡報到（hero-look.js 會用）。只記弱參照，不會佔住記憶體
  if (!window.__THREE_DEVTOOLS__) {
    const three = (window.__petThree = { scenes: [], mixers: [], renderers: [] });
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener("observe", ({ detail }) => {
      const list = detail?.isScene ? three.scenes : detail?.isWebGLRenderer ? three.renderers : typeof detail?.clipAction === "function" ? three.mixers : undefined;
      if (!list) return;
      if (list.length > 200) list.splice(0, list.length, ...list.filter((ref) => ref.deref()));
      list.push(new WeakRef(detail));
    });
  }

  // 網頁的提示改成遊戲畫面裡的紅字，不跳 Windows 視窗（跳出來時整個遊戲會停住）
  window.alert = function (message) {
    // 不跳系統視窗：在遊戲畫面上方用紅字顯示，過幾秒自己消失，點一下也會關
    var old = document.getElementById("iw-red-note");
    if (old) old.remove();
    var note = document.createElement("div");
    note.id = "iw-red-note";
    note.textContent = String(message);
    note.style.cssText = "position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(90vw,460px);" +
      "padding:10px 16px;border:2px solid #c0392b;border-radius:10px;background:#fff8e6;color:#c0392b;font:bold 14px/1.6 'Microsoft JhengHei',sans-serif;white-space:pre-line;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);";
    note.addEventListener("click", function () { note.remove(); });
    (document.body || document.documentElement).appendChild(note);
    setTimeout(function () { note.remove(); }, 8000);
  };

  window.__petHidden = ${hidden};
  const SLOW_MS = 500;
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  // 慢速時用計時器代替，編號用負的，跟瀏覽器自己給的分開
  window.requestAnimationFrame = (cb) => (window.__petHidden ? -setTimeout(() => cb(performance.now()), SLOW_MS) : raf(cb));
  window.cancelAnimationFrame = (id) => (id < 0 ? clearTimeout(-id) : cancel(id));
})()`);

// 在遊戲自己的程式之前先跑的一段（電腦版 game-preload.js 的同一套）：讓遊戲以為自己一直看得見、不要包進 iframe、
// 藏起來時一秒只畫兩次、網頁的提示改成遊戲畫面裡的紅字。這個檔案屬於內容，可以用小檔更新發。
(() => {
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

  // 網頁的提示改成遊戲畫面裡的紅字，不跳系統視窗（跑在背景服務裡的網頁本來就跳不出來，會完全沒反應）
  window.alert = function (message) {
    // 不跳系統視窗：在遊戲畫面上方用紅字顯示，過幾秒自己消失，點一下也會關
    var old = document.getElementById("iw-red-note");
    if (old) old.remove();
    var note = document.createElement("div");
    note.id = "iw-red-note";
    note.textContent = String(message);
    note.style.cssText = "position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(90vw,460px);" +
      "padding:10px 16px;border:2px solid #c0392b;border-radius:10px;background:#fff8e6;color:#c0392b;font:bold 14px/1.6 'Microsoft JhengHei',sans-serif;white-space:pre-line;max-height:75vh;overflow-y:auto;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);";
    note.addEventListener("click", function () { note.remove(); });
    (document.body || document.documentElement).appendChild(note);
    setTimeout(function () { note.remove(); }, 8000);
  };

  // 確認視窗在懸浮視窗裡跳不出來（系統會直接當成「取消」）：改成先用紅字顯示，8 秒內同一個按鈕再按一次就是確定
  let asked;
  window.confirm = (message) => {
    const text = String(message);
    if (asked && asked.text === text && Date.now() - asked.at < 8000) {
      asked = undefined;
      const note = document.getElementById("iw-red-note");
      if (note) note.remove();
      return true;
    }
    asked = { text, at: Date.now() };
    window.alert(text + "\n\n確定的話，8 秒內再按一次剛才的按鈕");
    return false;
  };

  if (window.__petHidden === undefined) window.__petHidden = true; // 顯示、藏起來時由 GameService 改
  const SLOW_MS = 500;
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  // 慢速時用計時器代替，編號用負的，跟瀏覽器自己給的分開
  window.requestAnimationFrame = (cb) => (window.__petHidden ? -setTimeout(() => cb(performance.now()), SLOW_MS) : raf(cb));
  window.cancelAnimationFrame = (id) => (id < 0 ? clearTimeout(-id) : cancel(id));
})();

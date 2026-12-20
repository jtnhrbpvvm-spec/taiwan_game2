// 第 298 項（站長 2026-10-26「三項都做」：前端錯誤回報）：玩家瀏覽器出 JS 錯誤就回報給網頁伺服器（server/clientlog.mjs 寫 logs/clientlog-日期.log）。
//   一般 script、放在 index.html 最前面：main.js 這些 module 載入就壞也收得到。
//   同一個錯誤（訊息＋位置）一頁只報一次、一頁最多 15 筆；別人網站的、瀏覽器外掛的錯誤（看不到內容的 "Script error."、不是本站檔案）不報。
//   只帶帳號、角色、地圖編號，不帶任何輸入框內容
(function () {
    var seen = {}, sent = 0, MAX = 15;
    function who() {
        try { var G = real && real.G; return G ? { a: G.acct || '', c: (G.curChar && G.curChar.name) || '', map: G.mapId } : {}; } catch (e) { return {}; }   // webobf1209：真資料由 main.js 交（下面 L1WEB_RX），window.L1WEB 是誘餌
    }
    function report(m, s, st) {
        try {
            m = String(m || '').slice(0, 300); s = String(s || '');
            if (!m || /^Script error\.?$/i.test(m) || sent >= MAX) return;
            if (s && s.indexOf(location.origin) !== 0 && !/^\/|^js\//.test(s)) return;   // 不是本站的檔（外掛、翻譯工具注入的）
            var k = m + '|' + s; if (seen[k]) return; seen[k] = 1; sent++;
            var w = who(), d = JSON.stringify({ m: m, s: s.replace(location.origin, ''), st: String(st || '').replace(new RegExp(location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '').slice(0, 1500),
                p: location.pathname, a: w.a, c: w.c, map: w.map, n: sent });
            if (navigator.sendBeacon && navigator.sendBeacon('/api/clientlog', new Blob([d], { type: 'application/json' }))) return;
            fetch('/api/clientlog', { method: 'POST', body: d, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(function () { });
        } catch (e) { /* 回報本身壞了就算了 */ }
    }
    // webobf1209（站長 2026-12-09「網頁遊戲內部資料混淆」）：main.js 的遊戲資料（G、conn、world…）不再掛 window.L1WEB（那個改成誘餌，diag.js 照樣記誰在讀）。
    //   本站要真資料的一般 script／獨立 module（這支的 who()、perfbeacon.js、homeapp.js）載入時叫 window.L1WEB_RX(收的函式) 登記，
    //   main.js 跑完叫 L1WEB_RX(真資料) 交一次；DOMContentLoaded 之後入口關掉（之後誰叫都不理）。登記、交資料都只認本站 /js/ 的檔直接呼叫（看呼叫堆疊）。
    //   入口不可改、不可刪（之後才跑的外掛換不掉）；被搶先佔用＝回報一筆、照舊往下（拿不到真資料的只是這幾支診斷、提示）
    var real = null, rxq = [], rxOff = false, E = Error, ORG = location.origin;
    function rxSite() {
        try {
            if (Object.getOwnPropertyDescriptor(E, 'prepareStackTrace')) return false;   // 堆疊可以被偽造＝不認
            var ls = String(new E().stack || '').split('\n');
            for (var i = 0; i < ls.length; i++) {
                var l = ls[i].trim();
                if (!l || /^Error\b/.test(l) || l.indexOf('/js/errlog.js') >= 0) continue;   // 自己
                if (/\(<anonymous>\)$|\(native\)$|\[native code\]/.test(l)) continue;   // 內建函式
                return l.indexOf(ORG + '/js/') >= 0;
            }
        } catch (e) { /* 看不出來＝不認 */ }
        return false;
    }
    function rxHand(f) { try { f(real); } catch (e) { /* 收的那邊壞了不影響別人 */ } }
    function rx(x) {
        if (rxOff || !rxSite()) return false;
        if (typeof x === 'function') { if (real) rxHand(x); else rxq.push(x); return true; }
        if (real || !x || typeof x !== 'object') return false;
        real = x;
        var q = rxq; rxq = [];
        for (var i = 0; i < q.length; i++) rxHand(q[i]);
        var shut = function () { setTimeout(function () { rxOff = true; rxq = []; }, 0); };   // homeapp.js（main.js 後面的 module）也登記得到
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', shut, { once: true }); else shut();
        return true;
    }
    try {
        if (Object.getOwnPropertyDescriptor(window, 'L1WEB_RX')) report('webobf：L1WEB_RX 在 errlog.js 之前就有了', '/js/errlog.js', '');
        Object.defineProperty(window, 'L1WEB_RX', { value: rx });   // 不可寫、不可刪、不列舉
    } catch (e) { report('webobf：L1WEB_RX 定義不了（被搶先佔用）', '/js/errlog.js', String((e && e.message) || e)); }
    window.L1WEB_REPORT = report;   // 站長 2026-11-03「有時候會跳出重新連線中」診斷：link.js 斷線時回報原因（同一個訊息一頁只報一次，所以訊息帶編號）
    window.addEventListener('error', function (e) {
        if (!e || e.target !== window && e.target && e.target !== document && !e.error && !e.message) return;   // 圖片、音檔載入失敗不算
        report(e.message || (e.error && e.error.message), e.filename ? e.filename + ':' + e.lineno + ':' + e.colno : '', e.error && e.error.stack);
    });
    window.addEventListener('unhandledrejection', function (e) {
        var r = e && e.reason;
        if (!r || r.name === 'AbortError') return;
        report('(promise) ' + (r.message || r), '', r.stack);
    });
})();

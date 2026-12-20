// 站長 2026-11-03「首頁輸入帳密頁彈出視窗：說明測試服啟動中、會刪檔測試、加一些基本說明、正式開服時間 11/14」
//   每次開登入頁都跳（刪檔這件事每個人每次都要看到），只有按「我知道了」會關。正式開服那天把這支從 index.html 拿掉就好
//   站長 2026-11-08（伺服器第 710 項推廣系統）：按鈕列左邊放「🎁 推文、拉人拿獎勵」——這時還沒登入，先記在 sessionStorage l1web_promo_want，
//     進世界收到推廣狀態（promo.js）就自己打開推廣視窗；存不了（無痕、關掉儲存）＝只關掉公告
(function () {
    // 站長 2026-11-09「推廣鈕沒有華麗尊貴感」：三種樣式，start.css #test-notice.tn-s-a / tn-s-b / tn-s-c；輪流換（tnStyle），網址加 ?tn=a 指定
    //   a 金箔御牌（整片金、深色刻字）  b 黑金漆盒（黑底金字雙線框、角落雕花、紅色限時印）  c 緋金紋章（紅底金框、左邊金圈禮物、右邊限時書籤）
    // 站長 2026-11-09「Abc 都不錯，可以輪流替換」：每次打開登入頁換下一種（記在 localStorage，第一次是 c；存不了就隨機）；網址 ?tn=a 指定
    var TN_PICK = '';
    function tnStyle() {
        try { var q = /[?&]tn=([abc])(?:&|$)/.exec(location.search); if (q) return q[1]; } catch (e) { /* 沒差 */ }
        var all = ['a', 'b', 'c'];
        try { var n = (parseInt(localStorage.getItem('l1web_tn_style'), 10) + 1) % 3; if (!(n >= 0)) n = 2; localStorage.setItem('l1web_tn_style', String(n)); return all[n]; } catch (e) { return all[Math.floor(Math.random() * 3)]; }
    }
    // 禮物盒（顏色由各樣式的 --gb1..3 盒身、--gr1/2 緞帶、--gs 描邊、--gsp 星光決定）
    var GIFT = '<svg class="tn-gsvg" viewBox="0 0 32 32" aria-hidden="true"><defs>' +
        '<linearGradient id="tng-bx" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s1"/><stop offset=".55" class="s2"/><stop offset="1" class="s3"/></linearGradient>' +
        '<linearGradient id="tng-rb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="r1"/><stop offset=".5" class="r2"/><stop offset="1" class="r1"/></linearGradient></defs>' +
        '<path class="rb" d="M16 10.6C13.1 6.1 8.5 4.5 7.5 7.4c-.9 2.7 3.5 3.7 8.5 3.2zM16 10.6c2.9-4.5 7.5-6.1 8.5-3.2.9 2.7-3.5 3.7-8.5 3.2z"/>' +
        '<rect class="bx" x="6" y="15.8" width="20" height="12.7" rx="1"/><rect class="sh" x="6.6" y="16.2" width="18.8" height="1.6"/>' +
        '<rect class="bx" x="4.5" y="10.6" width="23" height="5.6" rx="1"/>' +
        '<rect class="rb" x="14" y="16.2" width="4" height="12.3"/><rect class="rb" x="13.6" y="10.6" width="4.8" height="5.6"/>' +
        '<rect class="rb" x="14.4" y="9" width="3.2" height="3" rx="1"/><path class="hl" d="M5.8 11.7h6.8M19.4 11.7h6.8"/>' +
        '<path class="sp" d="M27.4 2.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7zM4.2 3.6l.45 1.2 1.2.45-1.2.45-.45 1.2-.45-1.2-1.2-.45 1.2-.45z"/></svg>';
    function promoBtn() {   // 光暈（tn-glow）放在 face 外面才不會被裁；光澤（tn-shine）、限時標籤在 face 裡面；四角雕花 tn-c1..4 只有 b、c 顯示
        return '<button type="button" class="tn-promo tn-big" data-a="promo" aria-label="開服前推文，獎勵翻倍"><span class="tn-glow" aria-hidden="true"></span>' +
            '<span class="tn-face"><i class="tn-c tn-c1"></i><i class="tn-c tn-c2"></i><i class="tn-c tn-c3"></i><i class="tn-c tn-c4"></i>' +
            '<span class="tn-gift">' + GIFT + '</span><span class="tn-t"><span class="tn-t1">開服前推文</span><span class="tn-t2">獎勵翻倍</span></span>' +
            '<i class="tn-tag" aria-hidden="true">限時</i><span class="tn-shine" aria-hidden="true"></span></span></button>';
    }
    // 站長 2026-11-14「12:00 之後寫維修公開準備 20:00 準備開服，寫的聳動一點」「可以引導預先儲值介面…可以讓他準備開服要買什麼」：
    //   12:00 以前＝上面那份舊公告；12:00～20:00＝維修中公告（倒數＋「商城搶先看」目錄）；20:00 以後整個不跳（之後再從 index.html 拿掉）
    //   測試：網址加 ?tnnow=2026-11-14T13:00（台灣時間；沒寫時區當 +08:00）從那個時間起算往下走，只有帶這個參數時生效
    var MAINT_FROM = Date.parse('2026-11-14T12:00:00+08:00'), OPEN_AT = Date.parse('2026-11-14T20:00:00+08:00');
    var T0 = Date.now(), FAKE = 0;
    try {
        var tq = /[?&]tnnow=([^&]+)/.exec(location.search);
        if (tq) { var ts = decodeURIComponent(tq[1]), tt = Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(ts) ? ts : ts + '+08:00'); if (tt > 0) FAKE = tt; }
    } catch (e) { /* 沒差 */ }
    function now() { return FAKE ? FAKE + (Date.now() - T0) : Date.now(); }
    // 維修中公告、商城目錄自己的樣式（不動 start.css，少換一個 ?v=）；沿用 start.css 的 #test-notice 骨架與 tn-s-a/b/c
    var MT_CSS =
        '#test-notice .tn-card.tn-mt{max-width:540px;width:100%;font-size:17px}' +
        '#test-notice .tn-mt .tn-h{display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;margin:2px 0 4px;font-size:min(42px,calc((100vw - 74px) / 7.6));font-weight:900;line-height:1.2;letter-spacing:.04em;text-align:center;color:#ffd76a;' +
        'background:linear-gradient(180deg,#fffbe6 0%,#ffe08a 40%,#f0a830 62%,#ffdf86 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 10px rgba(255,90,50,.55)) drop-shadow(0 2px 0 #000)}' +
        '#test-notice .tn-mt .tn-h>span{white-space:nowrap}' +
        '#test-notice .tn-mt .tn-hsep{padding:0 .12em}' +
        '@media (max-width:599px){#test-notice .tn-mt .tn-h{flex-direction:column;align-items:center}#test-notice .tn-mt .tn-hsep{display:none}}' +
        '#test-notice .tn-cdw{display:flex;flex-direction:column;align-items:center;gap:4px;margin:6px 0 12px}' +
        '#test-notice .tn-cdl{font-size:17px;letter-spacing:.3em;margin-right:-.3em;color:#ff9d6b;font-weight:700;white-space:nowrap}' +
        '#test-notice .tn-cd{display:flex;align-items:center;gap:6px;font-size:34px;font-weight:900;line-height:1;color:#ffe3a3;font-variant-numeric:tabular-nums;white-space:nowrap}' +
        '#test-notice .tn-cd i{font-style:normal;min-width:1.5em;padding:8px 6px 7px;text-align:center;background:linear-gradient(180deg,#3b0d08,#170403);border:1px solid #d8a24a;border-radius:6px;box-shadow:inset 0 0 10px rgba(255,80,40,.35),0 0 10px rgba(255,90,50,.3);text-shadow:0 0 8px rgba(255,200,90,.7)}' +
        '#test-notice .tn-cd u{text-decoration:none;color:#d8a24a}' +
        '#test-notice .tn-cdok{font-size:24px;font-weight:900;color:#a7f3c0;white-space:nowrap}' +
        '#test-notice .tn-mt ul{margin:0 0 14px}' +
        '#test-notice .tn-mt li{margin:6px 0}' +
        '#test-notice .tn-mt li em{white-space:nowrap}' +
        '#test-notice button.tn-shopgo{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:center;gap:14px;width:100%;margin:2px 0 18px;padding:13px 18px 14px;font-size:26px;font-weight:900;line-height:1.2;letter-spacing:.25em;text-indent:.25em;white-space:nowrap;color:#fff;' +
        'background:linear-gradient(180deg,#a8dcff 0%,#62b8ff 20%,#2f80d8 52%,#1d5aa8 78%,#173f7c 100%);border:1px solid #0b2a52;border-radius:999px;' +
        'box-shadow:0 6px 0 #0f3566,0 10px 16px rgba(0,0,0,.6),0 0 0 3px rgba(185,227,255,.28),inset 0 2px 0 rgba(255,255,255,.7),inset 0 -4px 8px rgba(0,25,70,.5);' +
        'text-shadow:0 2px 0 #0f3566,0 0 10px rgba(170,220,255,.65);overflow:hidden;animation:tnShopPulse 2.4s ease-in-out infinite;transition:transform .08s,box-shadow .08s}' +
        '#test-notice button.tn-shopgo::before{content:"";position:absolute;z-index:-1;left:6%;right:6%;top:3px;height:46%;border-radius:999px;background:linear-gradient(180deg,rgba(255,255,255,.75),rgba(255,255,255,.08));pointer-events:none}' +
        '#test-notice button.tn-shopgo::after{content:"";position:absolute;z-index:-1;top:-20%;bottom:-20%;left:-40%;width:28%;transform:skewX(-22deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:tnShopShine 3.2s ease-in-out infinite;pointer-events:none}' +
        '#test-notice button.tn-shopgo svg{flex:none;width:44px;height:44px;padding:7px;box-sizing:border-box;border-radius:50%;background:radial-gradient(circle at 35% 28%,#ffffff 0%,#e3f3ff 45%,#9fcaf2 100%);box-shadow:0 3px 0 #0f3566,0 0 0 2px rgba(255,255,255,.55),inset 0 -3px 4px rgba(0,50,120,.35)}' +
        '#test-notice button.tn-shopgo:active{transform:translateY(5px);box-shadow:0 1px 0 #0f3566,0 3px 6px rgba(0,0,0,.6),0 0 0 3px rgba(185,227,255,.28),inset 0 2px 0 rgba(255,255,255,.6),inset 0 -2px 6px rgba(0,25,70,.5)}' +
        '@keyframes tnShopPulse{0%,100%{filter:drop-shadow(0 0 6px rgba(92,178,255,.35))}50%{filter:drop-shadow(0 0 16px rgba(120,195,255,.85))}}' +
        '@keyframes tnShopShine{0%,55%{left:-40%}100%{left:130%}}' +
        // 站長 2026-11-14「不是給他儲值的連結點就好了嗎」：「先儲值」（→ /pay.html 網頁儲值，不用登入遊戲）沿用 tn-shopgo 的鈕，換金色
        '#test-notice button.tn-shopgo.tn-paygo{color:#3a1f00;text-shadow:0 1px 0 rgba(255,240,200,.8);background:linear-gradient(180deg,#fff3c4 0%,#ffd76a 22%,#f0a830 55%,#c9781a 80%,#9a5510 100%);border-color:#5a3205;box-shadow:0 6px 0 #6b3d08,0 10px 16px rgba(0,0,0,.6),0 0 0 3px rgba(255,220,140,.3),inset 0 2px 0 rgba(255,255,255,.75),inset 0 -4px 8px rgba(90,40,0,.45)}' +
        '#test-notice button.tn-shopgo.tn-paygo:active{box-shadow:0 1px 0 #6b3d08,0 3px 6px rgba(0,0,0,.6),inset 0 2px 0 rgba(255,255,255,.6)}' +
        '#test-notice .tn-cat button.tn-shopgo.tn-paygo{margin:10px 0 14px}' +
        // 站長 2026-11-14「新增註冊放這裡」：維修中公告「商城搶先看」下面放「註冊新帳號」（→ /pay.html#reg，刪檔被刪的、新玩家自己建帳號），同款立體鈕換綠色
        '#test-notice button.tn-shopgo.tn-reggo{color:#fff;text-shadow:0 1px 0 #0c3d14;background:linear-gradient(180deg,#c8f7b8 0%,#6fd96a 20%,#35a83d 52%,#23802c 78%,#175c1f 100%);border-color:#0b3a12;box-shadow:0 6px 0 #124a19,0 10px 16px rgba(0,0,0,.6),0 0 0 3px rgba(170,240,160,.25),inset 0 2px 0 rgba(255,255,255,.7),inset 0 -4px 8px rgba(0,50,10,.45)}' +
        '#test-notice button.tn-shopgo.tn-reggo svg{background:radial-gradient(circle at 35% 28%,#ffffff 0%,#e6ffe0 45%,#a6e59c 100%);box-shadow:0 3px 0 #124a19,0 0 0 2px rgba(255,255,255,.55),inset 0 -3px 4px rgba(0,70,10,.35)}' +
        '#test-notice button.tn-shopgo.tn-reggo:active{box-shadow:0 1px 0 #124a19,0 3px 6px rgba(0,0,0,.6),inset 0 2px 0 rgba(255,255,255,.6)}' +
        // 站長 2026-11-14「電腦有點多吃到了，改成一頁不要滑動」：寬螢幕三顆鈕排一列；矮螢幕標題、倒數、間距縮小
        '@media (min-width:700px){html #test-notice .tn-card.tn-mt{max-width:720px}#test-notice .tn-mt .tn-mtb{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:4px 0 14px}' +
        '#test-notice .tn-mt .tn-mtb button.tn-shopgo{margin:0;padding:10px 6px 11px;gap:8px;font-size:21px;letter-spacing:.08em;text-indent:.08em}#test-notice .tn-mt .tn-mtb button.tn-shopgo svg{width:36px;height:36px;padding:6px}}' +
        '@media (max-height:760px){#test-notice .tn-mt .tn-h{font-size:min(34px,calc((100vw - 74px) / 7.6))}#test-notice .tn-cdw{margin:2px 0 8px}#test-notice .tn-cd{font-size:28px}#test-notice .tn-cd i{padding:6px 5px 5px}#test-notice .tn-mt ul{margin:0 0 8px}#test-notice .tn-mt li{margin:3px 0}#test-notice button.tn-shopgo{margin-bottom:10px;padding-top:9px;padding-bottom:10px;font-size:22px}}' +
        '@media (prefers-reduced-motion: reduce){#test-notice button.tn-shopgo,#test-notice button.tn-shopgo::after{animation:none}}' +
        // 商城目錄：標題、送禮那句、按鈕固定，中間捲動
        '#test-notice .tn-card.tn-cat{display:flex;flex-direction:column;max-width:640px;width:100%;overflow:hidden;font-size:17px}' +
        '#test-notice .tn-cat>b{font-size:24px;text-align:center;letter-spacing:.2em;margin-right:-.2em;margin-bottom:4px}' +
        '#test-notice .tn-gift1>span{display:block;white-space:nowrap}#test-notice .tn-gift1>span+span{font-weight:400;color:#d9cba6}' +
        '#test-notice .tn-gift1{margin:0 0 8px;padding:7px 10px;text-align:center;font-weight:700;color:#ffe3a3;background:rgba(255,120,60,.14);border:1px solid rgba(255,140,80,.55);border-radius:6px}' +
        '#test-notice .tn-catb{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;margin:0 -8px 10px;padding:0 8px}' +
        '#test-notice .tn-sec{margin:14px 0 6px;padding-bottom:3px;font-size:20px;font-weight:900;letter-spacing:.2em;color:#ffd76a;border-bottom:1px solid rgba(168,137,79,.6);white-space:nowrap}' +
        '#test-notice .tn-sec:first-child{margin-top:4px}' +
        '#test-notice .tn-it{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid rgba(168,137,79,.22)}' +
        '#test-notice .tn-it:last-child{border-bottom:0}' +
        '#test-notice .tn-ic{flex:none;display:flex;align-items:center;justify-content:center;width:46px;height:46px;border:1px solid #8a6a32;border-radius:8px;background:radial-gradient(circle at 50% 35%,#3a2a10,#140e06)}' +
        '#test-notice .tn-ic svg{width:34px;height:34px}' +
        '#test-notice .tn-ic .f{fill:#c8902c;stroke:#ffe9a8;stroke-width:1;stroke-linejoin:round}' +
        '#test-notice .tn-ic .s{fill:none;stroke:#f2c14e;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
        '#test-notice .tn-ic .d{fill:#2a1804;stroke:#ffe9a8;stroke-width:1}' +
        '#test-notice .tn-ic .t{fill:#ffe38f;font:900 10px sans-serif}' +
        '#test-notice .tn-ib{flex:1;min-width:0}' +
        '#test-notice .tn-inm{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;font-size:18px;font-weight:700;color:#ffe3a3}' +
        '#test-notice .tn-inm>span{white-space:nowrap}' +
        '#test-notice .tn-ids{color:#d9cba6;line-height:1.5}' +
        '#test-notice .tn-irow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px;margin-top:3px}' +
        '#test-notice .tn-tg{font-style:normal;padding:0 7px;font-size:15px;color:#cdbf9c;border:1px solid rgba(205,191,156,.45);border-radius:4px;white-space:nowrap}' +
        '#test-notice .tn-tg.alt{color:#ffb38a;border-color:rgba(255,157,107,.6)}' +
        '#test-notice .tn-tg.once{color:#ffe3a3;background:#7a1a12;border-color:#d8a24a}' +
        '#test-notice .tn-pr{margin-left:auto;display:flex;align-items:center;gap:6px;font-size:20px;font-weight:900;color:#ffe3a3;white-space:nowrap}' +
        '#test-notice .tn-pr s{font-size:16px;font-weight:400;color:#9a8d70}' +
        '#test-notice .tn-pr small{font-size:16px;font-weight:700;color:#d9cba6}' +
        '#test-notice .tn-coin{flex:none;display:inline-block;width:20px;height:20px;background:url(/icons/diamond.png) center / contain no-repeat;filter:drop-shadow(0 0 2px rgba(150,190,255,.6))}' +
        '#test-notice .tn-perks{display:grid;grid-template-columns:repeat(auto-fit,minmax(11.5em,1fr));gap:0 10px;margin:2px 0 0;padding:0;list-style:none;color:#d9cba6}' +
        '#test-notice .tn-perks li{margin:0;white-space:nowrap}' +
        '#test-notice .tn-perks li::before{content:"✔ ";color:#7ee08f}' +
        
        '#test-notice .tn-pays{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0}' +
        '@media (max-width:520px){#test-notice .tn-pays{grid-template-columns:1fr 1fr}}' +
        '#test-notice .tn-pk{position:relative;display:flex;flex-direction:column;align-items:center;padding:10px 4px 8px;border:1px solid #8a6a32;border-radius:8px;background:linear-gradient(180deg,#241a0b,#110c05)}' +
        '#test-notice .tn-pk .tn-nt{font-size:21px;font-weight:900;color:#ffe3a3;white-space:nowrap}' +
        '#test-notice .tn-pk .tn-dia{display:flex;align-items:center;gap:4px;color:#bfe3ff;font-weight:700;white-space:nowrap}' +
        '#test-notice .tn-pk .tn-bon{position:absolute;top:-10px;right:-4px;padding:0 6px;font-size:14px;font-style:normal;font-weight:700;color:#fff6d6;background:#b3261a;border-radius:4px;white-space:nowrap}' +
        '#test-notice .tn-payway{margin:4px 0 6px;color:#d9cba6}' +
        '#test-notice .tn-ids>span{white-space:nowrap}' +
        '#test-notice .tn-cat .tn-btns{flex-direction:row;justify-content:space-between;align-items:center}' +
        '#test-notice .tn-cat .tn-btns button{padding:8px 22px;font-size:17px}' +
        '@media (min-width:600px){#test-notice .tn-ib{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:14px}#test-notice .tn-ib>*{grid-column:1}' +
        '#test-notice .tn-ib>.tn-irow{grid-column:2;grid-row:1 / span 3;flex-direction:column;align-items:flex-end;justify-content:center;margin:0}}';
    function opCss() {
        if (document.getElementById('tn-op-css')) return;
        var st = document.createElement('style'); st.id = 'tn-op-css'; st.textContent = OP_CSS; document.head.appendChild(st);
    }
    function css() {
        if (document.getElementById('tn-mt-css')) return;
        var st = document.createElement('style'); st.id = 'tn-mt-css'; st.textContent = MT_CSS; document.head.appendChild(st);
    }
    // 商城目錄的內容：照 12:00 要上的 js/shop.js（TABS、BUNDLE、月卡權益），售價、原價照正式機 config（web-bundle、web-horn luxPrice=50、web-pay pkg.*、web-month-card bag.card=180）
    //   那邊改了這裡要一起改；開服後這支就拿掉
    var IC = {
        card: '<svg viewBox="0 0 40 40"><path d="M20 3l4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L20 26.6l-9.3 4.9 1.8-10.3L5 13.9l10.4-1.5z" class="f"/><circle cx="20" cy="18" r="4.2" class="d"/></svg>',
        cart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16l-1.6 11.2a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8z" fill="#2f80d8" stroke="#0f3566" stroke-width="1.2" stroke-linejoin="round"/><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="#0f3566" stroke-width="1.8" stroke-linecap="round"/></svg>',
        title: '<svg viewBox="0 0 40 40"><rect x="4" y="12" width="32" height="16" rx="3" class="s"/><text x="20" y="24.5" text-anchor="middle" class="t">稱號</text></svg>',
        halo: '<svg viewBox="0 0 40 40"><ellipse cx="20" cy="11" rx="11" ry="4" class="s"/><circle cx="20" cy="22" r="5" class="f"/><path d="M11 36c0-6 4-9 9-9s9 3 9 9" class="f"/></svg>',
        scale: '<svg viewBox="0 0 40 40"><path d="M20 6v26M12 33h16M7 11h26" class="s"/><path d="M7 11l-4 9h8zM33 11l-4 9h8z" class="s"/><path d="M3 20a4 2.5 0 0 0 8 0M29 20a4 2.5 0 0 0 8 0" class="f"/><path d="M30 26v8M26 30h8" class="s"/></svg>',
        rename: '<svg viewBox="0 0 40 40"><path d="M6 32l3-9L27 5l6 6-18 18z" class="f"/><path d="M24 8l6 6" class="d"/><path d="M6 35h28" class="s"/></svg>',
        horn: '<svg viewBox="0 0 40 40"><path d="M6 16h7l15-9v26l-15-9H6z" class="f"/><path d="M10 24l3 9h4l-2-9" class="f"/><path d="M32 14q4 6 0 12" class="s"/></svg>',
        candle: '<svg viewBox="0 0 40 40"><rect x="14" y="16" width="12" height="19" rx="2" class="f"/><path d="M20 4c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" class="d"/><path d="M20 12v4M10 35h20" class="s"/></svg>',
        key: '<svg viewBox="0 0 40 40"><circle cx="13" cy="20" r="8" class="f"/><circle cx="13" cy="20" r="3" class="d"/><path d="M21 20h15M30 20v6M35 20v4" class="s"/></svg>',
        eye: '<svg viewBox="0 0 40 40"><path d="M3 20q17-18 34 0-17 18-34 0z" class="f"/><circle cx="20" cy="20" r="6" class="d"/><circle cx="22" cy="18" r="1.6" class="t"/></svg>',
        arrow: '<svg viewBox="0 0 40 40"><path d="M8 32L30 10" class="s"/><path d="M31 5l4 4-6 6-4-4z" class="f"/><path d="M6 26l3 3-4 4-1-4zM12 32l-3-3" class="s"/><path d="M32 22l2 4 4 1-4 1-2 4-2-4-4-1 4-1z" class="d"/></svg>',
        book: '<svg viewBox="0 0 40 40"><path d="M8 6h20a4 4 0 0 1 4 4v24H12a4 4 0 0 1-4-4z" class="f"/><path d="M20 11v14M15 16h10" class="d"/><path d="M8 30a4 4 0 0 1 4-4h20" class="s"/></svg>',
        hornLux: '<svg viewBox="0 0 40 40"><path d="M5 18h6l13-8v22l-13-8H5z" class="f"/><path d="M8 24l3 8h4l-2-8" class="f"/><path d="M27 16q3 4 0 8" class="s"/><path d="M33 3l1.6 4.4L39 9l-4.4 1.6L33 15l-1.6-4.4L27 9l4.4-1.6z" class="d"/><path d="M34 22l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" class="d"/></svg>',
        gift: '<svg viewBox="0 0 40 40"><rect x="7" y="18" width="26" height="17" rx="1.5" class="f"/><rect x="5" y="12" width="30" height="7" rx="1.5" class="f"/><rect x="18" y="12" width="4" height="23" class="d"/><path d="M20 12c-2-6-9-7-9-2.5 0 3 5 2.5 9 2.5zM20 12c2-6 9-7 9-2.5 0 3-5 2.5-9 2.5z" class="s"/></svg>'
    };
    var LOOK = '只改外觀', NOSTAT = '不影響能力', GACHA = '機率型商品', BOX_ODDS = '高級 80%｜稀有 18%｜英雄 2%';
    var CARD_PERKS = ['交易所上架販賣', 'AUTO 自動賣出換金幣', '背包隨地賣給商店', '背包擴充到 180 格'];
    var BUNDLES = [   // 售價、原價（含豪華喇叭×5 × 50）、限購照正式機 WebBundle＋web-bundle.properties（新手開服禮 newbie.days=7）
        { name: '新手開服禮', items: ['高級魔法娃娃的盒子×2', '月卡30天', '喇叭×10', '豪華喇叭×5', '贖罪聖書×2'], price: 399, orig: 1047, once: 1, days: 7 },
        { name: '月卡超值包', items: ['高級魔法娃娃的盒子×2', '月卡30天', '喇叭×10', '豪華喇叭×5'], price: 449, orig: 947 },
        { name: '豪華月卡包', items: ['高級魔法娃娃的盒子×3', '月卡30天', '閃亮封號', '名字光環', '喇叭×10', '豪華喇叭×5', '回憶蠟燭'], price: 999, orig: 2245 },
        { name: '娃娃狂歡包', items: ['高級魔法娃娃的盒子×22', '月卡30天'], price: 2499, orig: 3577, once: 1 }
    ];
    var TABS = [
        ['外觀', [
            { ic: 'title', name: '閃亮封號', desc: '封號會閃閃發亮，30 天', tag: LOOK, price: 300 },
            { ic: 'halo', name: '名字光環', desc: '名字外面多一圈光，30 天', tag: LOOK, price: 350 }]],
        ['便利', [
            { ic: 'scale', name: '交易所上架格 +5', desc: '同時能多上架 5 件，永久', tag: NOSTAT, price: 300 },
            { ic: 'rename', name: '更名卡', desc: '更改角色名字', tag: NOSTAT, price: 300 },
            { ic: 'key', name: '密碼修改卷', desc: '更改帳號密碼', tag: NOSTAT, price: 50 },
            { ic: 'book', name: '贖罪聖書', desc: '使用後正義值 +3000', tag: NOSTAT, price: 50 },
            { ic: 'candle', name: '回憶蠟燭', desc: '重新分配能力值・只能在村莊使用', tag: '能力總和不變', price: 499 }]],
        ['社交', [
            { ic: 'horn', name: '全服喇叭 ×10', desc: '對全服說一句話，10 次', tag: NOSTAT, price: 100 },
            { ic: 'hornLux', name: '豪華喇叭', desc: '全服放煙火、金框，1 次', tag: NOSTAT, price: 50 },
            { ic: 'eye', name: '偷窺卡', desc: '查看一名玩家身上的裝備', tag: NOSTAT, price: 50 },
            { ic: 'arrow', name: '血盟穿雲箭', desc: '召集線上盟友到你身邊・附近有其他人不能用', tag: NOSTAT, price: 30 },
            { ic: 'arrow', name: '隊伍穿雲箭', desc: '召集隊友到你身邊・附近有其他人不能用', tag: NOSTAT, price: 30 }]],
        ['娃娃', [
            { ic: 'gift', name: '高級魔法娃娃的盒子', desc: '打開隨機獲得一隻魔法娃娃：' + BOX_ODDS, tag: GACHA, price: 149 },
            { ic: 'gift', name: '高級魔法娃娃的盒子×11', desc: '10 個再送 1 個。每盒：' + BOX_ODDS, tag: GACHA, price: 1490 }]]
    ];
    var PAYS = [[1000, 1060], [3000, 3250], [5000, 5500], [10000, 11200]];   // web-pay.properties pkg.*：新台幣,藍鑽
    function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
    var COIN = '<i class="tn-coin" aria-hidden="true"></i>';
    function pr(n) { return '<span class="tn-pr">' + COIN + num(n) + '</span>'; }
    function catHtml() {
        var h = '<b>商城搶先看</b><p class="tn-gift1"><span>開服後所有商品都能送給好友</span><span>（限購禮盒除外）</span></p><div class="tn-catb">';
        h += '<div class="tn-sec">月卡</div><div class="tn-it"><span class="tn-ic">' + IC.card + '</span><div class="tn-ib"><div class="tn-inm"><span>月卡</span></div>' +
            '<ul class="tn-perks">' + CARD_PERKS.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
            '<div class="tn-irow"><span class="tn-pr">' + COIN + '299<small>／30 天</small></span></div></div></div>';
        h += '<div class="tn-sec">禮盒</div>';
        BUNDLES.forEach(function (b) {
            h += '<div class="tn-it"><span class="tn-ic">' + IC.gift + '</span><div class="tn-ib"><div class="tn-inm"><span>' + b.name + '</span>' +
                (b.once ? '<i class="tn-tg once">限購 1 次</i>' : '') + (b.days ? '<i class="tn-tg alt">開服 ' + b.days + ' 天內</i>' : '') + '</div>' +
                '<div class="tn-ids">' + b.items.map(function (x) { return '<span>' + x + '</span>'; }).join('、') + '</div>' +
                '<div class="tn-irow"><span class="tn-pr"><s>' + num(b.orig) + '</s>' + COIN + num(b.price) + '</span></div></div></div>';
        });
        TABS.forEach(function (t) {
            h += '<div class="tn-sec">' + t[0] + '</div>';
            t[1].forEach(function (it) {
                h += '<div class="tn-it"><span class="tn-ic">' + IC[it.ic] + '</span><div class="tn-ib"><div class="tn-inm"><span>' + it.name + '</span></div>' +
                    '<div class="tn-ids">' + it.desc + '</div>' +
                    '<div class="tn-irow"><i class="tn-tg' + (it.tag === GACHA ? ' alt' : '') + '">' + it.tag + '</i>' + pr(it.price) + '</div></div></div>';
            });
        });
        h += '<div class="tn-sec">儲值藍鑽</div><div class="tn-pays">' + PAYS.map(function (p) {
            return '<div class="tn-pk">' + (p[1] > p[0] ? '<i class="tn-bon">送 ' + num(p[1] - p[0]) + '</i>' : '') +
                '<span class="tn-nt">NT$ ' + num(p[0]) + '</span><span class="tn-dia">' + COIN + num(p[1]) + ' 藍鑽</span></div>';
        }).join('') + '</div>' +
            '<p class="tn-payway">現在就能先儲值，不用登入遊戲；付款方式有行動支付（街口、全支付、銀行 App 都能掃）、信用卡、ATM、超商。</p>' + payBtn();
        return h + '</div><div class="tn-btns"><button type="button" class="tn-promo" data-a="catback">返回</button><button type="button" data-a="close">我知道了</button></div>';
    }
    function payBtn() { return '<button type="button" class="tn-shopgo tn-paygo" data-a="pay">' + GEM + '<span>先儲值</span></button>'; }
    function two(n) { return (n < 10 ? '0' : '') + n; }
    function cdHtml() {
        var left = Math.max(0, Math.floor((OPEN_AT - now()) / 1000));
        if (!left) return '<span class="tn-cdok">已開服，可以登入了！</span>';
        return '<span class="tn-cd" role="timer"><i>' + two(Math.floor(left / 3600)) + '</i><u>:</u><i>' + two(Math.floor(left / 60) % 60) + '</i><u>:</u><i>' + two(left % 60) + '</i></span>';
    }
    function mtHtml() {
        return '<div class="tn-card tn-mt" role="dialog" aria-modal="true" aria-label="維修中，20:00 準備開服">' +
            '<b class="tn-h"><span>維修中</span><span class="tn-hsep">-</span><span>20:00準備開服</span></b>' +
            '<div class="tn-cdw"><span class="tn-cdl">距離開服</span><span class="tn-cdv">' + cdHtml() + '</span></div>' +
            '<ul>' +
            '<li>伺服器正在做<em>開服前最後準備</em>，晚上 8:00 前還不能進遊戲。</li>' +
            '<li>晚上 8:00 一到，<em>所有人同一時間從零起跑</em>！</li>' +
            '<li class="tn-warn">‼️ 有儲值、有推廣幣、用邀請連結註冊的帳號都保留；開服用原本的帳號登入，帳號密碼務必記好。</li>' +
            '</ul>' +
            '<div class="tn-mtb">' + payBtn() +
            '<button type="button" class="tn-shopgo" data-a="shop">' + IC.cart + '<span>商城搶先看</span></button>' +
            '<button type="button" class="tn-shopgo tn-reggo" data-a="reg"><svg viewBox="0 0 24 24" fill="none" stroke="#1d6b25" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3.1-6.5 7-6.5s7 2.5 7 6.5"/><path d="M19 8v6M16 11h6"/></svg><span>註冊新帳號</span></button></div>' +
            '<div class="tn-btns"><button type="button" data-a="close">我知道了</button></div></div>';   // 站長 2026-11-14「推文沒有了」：維修中不放推廣鈕
    }
    // 站長 2026-11-14「這個介面幫我做一張隆重開服的公告…門面做好看一點精緻 2D3D 畫面」「看不出來有設計感」「字重疊了」「介紹沒有區分出來」：
    //   20:00～11/16 00:00（全服推文獎勵 barLv20Until 11/15 23:59 為止）每次開登入頁跳開服公告；之後整個不跳。測試：?tnnow=2026-11-14T20:05
    //   上面用登入圖（start-land/login-p.webp）的 logo＋城堡；「正式開服」、紅緞帶畫成 SVG（iPhone 大字 text-shadow 會糊成一片黑影蓋到下面）；
    //   羊皮紙上分兩層：兩張大卡（經驗、推文獎勵）＋三行小項；字用自帶思源宋體子集 fonts/open-900.woff2（只含這張用到的字）
    var OPEN_UNTIL = Date.parse('2026-11-16T00:00:00+08:00');
    var OP_CN = 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 20 20\'%3E%3Cg fill=\'none\' stroke=\'%23f2c14e\' stroke-linecap=\'round\'%3E%3Cpath d=\'M1.5 18.5V7Q1.5 1.5 7 1.5H18.5\' stroke-width=\'1.3\'/%3E%3Cpath d=\'M4.5 14V8.5Q4.5 4.5 8.5 4.5H14\' stroke-width=\'.8\' opacity=\'.75\'/%3E%3Cpath d=\'M8 9.2q2.6-.4 2.6 2.2 0 1.8-1.8 1.6\' stroke-width=\'.9\'/%3E%3C/g%3E%3Ccircle cx=\'1.5\' cy=\'18.5\' r=\'1.3\' fill=\'%23f2c14e\'/%3E%3Ccircle cx=\'18.5\' cy=\'1.5\' r=\'1.3\' fill=\'%23f2c14e\'/%3E%3C/svg%3E")';
    var OP_SERIF = '"OpenSerif","Noto Serif TC","Songti TC","PMingLiU",serif';
    var OP_SANS = '"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
    var OP_CSS =
        '@font-face{font-family:"OpenSerif";src:url(/fonts/open-900.woff2) format("woff2");font-weight:100 900;font-display:swap}' +
        '#test-notice .tn-card.tn-op{position:relative;overflow-x:hidden;max-width:460px;width:100%;padding:0 16px 12px;font-family:' + OP_SERIF + ';color:#ecdcb6;' +
            'background:radial-gradient(ellipse at 50% 30%,#2a1a0c 0%,#140c06 60%,#0a0603 100%);border:1px solid #c9973e;border-radius:6px;' +
            'box-shadow:0 0 0 1px #000,0 0 0 5px #2a1a0a,0 0 0 6px #b98a35,0 0 0 7px #000,0 20px 44px rgba(0,0,0,.85);animation:opIn .28s ease-out both,opShake .42s ease-out .5s}' +
        '#test-notice .tn-op .op-cn{position:absolute;z-index:3;width:28px;height:28px;background:' + OP_CN + ' center/contain no-repeat;pointer-events:none}' +
        '#test-notice .tn-op .op-c1{left:5px;top:5px}#test-notice .tn-op .op-c2{right:5px;top:5px;transform:scaleX(-1)}' +
        '#test-notice .tn-op .op-c3{left:5px;bottom:5px;transform:scaleY(-1)}#test-notice .tn-op .op-c4{right:5px;bottom:5px;transform:scale(-1)}' +
        '#test-notice .tn-op .op-hero{position:relative;margin:0 -16px;aspect-ratio:941/310;overflow:hidden;border-radius:5px 5px 0 0;background:#0a0603 url(/start-land/login-p.webp) center 6.6%/100% auto no-repeat}' +
        '#test-notice .tn-op .op-hero::after{content:"";position:absolute;left:0;right:0;bottom:0;height:36%;background:linear-gradient(rgba(20,12,6,0),#140c06)}' +
        '#test-notice .tn-op .op-emb{position:absolute;inset:0;z-index:1;pointer-events:none}' +
        '#test-notice .tn-op .op-emb i{position:absolute;bottom:-6px;width:4px;height:4px;border-radius:50%;background:#ffcf6a;box-shadow:0 0 6px 2px rgba(255,150,40,.85);opacity:0;animation:opEmb 5s linear infinite}' +
        '#test-notice .tn-op svg.op-tsvg{display:block;width:100%;max-width:340px;height:auto;margin:2px auto 0;overflow:hidden}' +
        '#test-notice .tn-op svg.op-rsvg{display:block;width:100%;max-width:330px;height:auto;margin:0 auto 8px;overflow:hidden}' +
        '#test-notice .tn-op .op-scroll{position:relative;margin:8px 4px 16px;padding:10px 10px 4px;color:#3a2412;border-radius:3px;' +
            'background:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27160%27 height=%27160%27%3E%3Cfilter id=%27n%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%27.85%27 numOctaves=%272%27 stitchTiles=%27stitch%27/%3E%3CfeColorMatrix values=%270 0 0 0 .35 0 0 0 0 .22 0 0 0 0 .08 0 0 0 .16 0%27/%3E%3C/filter%3E%3Crect width=%27160%27 height=%27160%27 filter=%27url(%23n)%27/%3E%3C/svg%3E"),radial-gradient(ellipse at 50% 45%,#f4e7c6 0%,#e8d5a8 55%,#cfb27a 100%);box-shadow:inset 0 0 26px rgba(110,70,20,.6),inset 0 0 3px rgba(60,30,0,.7),0 8px 16px rgba(0,0,0,.65)}' +
        '#test-notice .tn-op .op-scroll::before,#test-notice .tn-op .op-scroll::after{content:"";position:absolute;left:-8px;right:-8px;height:12px;border-radius:6px;' +
            'background:radial-gradient(circle at 6px 50%,#f2c14e 0 3px,transparent 4px),radial-gradient(circle at calc(100% - 6px) 50%,#f2c14e 0 3px,transparent 4px),linear-gradient(#8a5a24,#4a2c10 55%,#24150a);box-shadow:0 2px 4px rgba(0,0,0,.6)}' +
        '#test-notice .tn-op .op-scroll::before{top:-7px}#test-notice .tn-op .op-scroll::after{bottom:-7px}' +
        '#test-notice .tn-op .op-sh{display:flex;align-items:center;gap:10px;margin:2px 0 10px;font-size:20px;font-weight:900;line-height:1.3;letter-spacing:.3em;text-indent:.3em;color:#8e1a12;white-space:nowrap}' +
        '#test-notice .tn-op .op-sh::before,#test-notice .tn-op .op-sh::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,transparent,#8a5a24)}#test-notice .tn-op .op-sh::after{background:linear-gradient(90deg,#8a5a24,transparent)}' +
        '#test-notice .tn-op .op-feat{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:0 2px 12px}' +
        '#test-notice .tn-op .op-f{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:98px;padding:8px 4px 7px;text-align:center;border-radius:6px;' +
            'background:linear-gradient(180deg,#fffaea 0%,#f3e3ba 100%);box-shadow:0 0 0 1px #9a6d28,0 0 0 3px #f1d791,0 0 0 4px #7a5420,0 5px 8px rgba(80,40,0,.4)}' +
        '#test-notice .tn-op .op-fl{font-size:17px;font-weight:900;line-height:1.2;color:#5a3a18;white-space:nowrap}' +
        '#test-notice .tn-op .op-fb{display:block;margin:2px 0;font-size:44px;font-weight:900;line-height:1;color:#b0201a;white-space:nowrap;text-shadow:0 1px 0 #fff6dc,0 -1px 0 rgba(90,10,5,.35)}' +
        '#test-notice .tn-op .op-fs{position:absolute;inset:0;border-radius:6px;overflow:hidden;pointer-events:none}' +
        '#test-notice .tn-op .op-fs::before{content:"";position:absolute;top:-20%;bottom:-20%;left:-60%;width:40%;transform:skewX(-20deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.75),transparent);animation:opFoil 5s ease-in-out infinite}' +
        '#test-notice .tn-op .op-f+.op-f .op-fs::before{animation-delay:.35s}' +
        '#test-notice .tn-op .op-fb small{font-size:24px;margin-left:2px}' +
        '#test-notice .tn-op .op-fb.op-fbt{margin:4px 0 5px;font-size:44px;line-height:1;letter-spacing:0;color:#b0201a}' +
        '#test-notice .tn-op .op-fv{font-family:' + OP_SANS + ';font-size:14px;font-weight:700;line-height:1.3;color:#6a4a26;white-space:nowrap}' +
        '#test-notice .tn-op .op-seal{position:absolute;top:-9px;right:-5px;padding:2px 5px;font-size:14px;font-weight:900;line-height:1.15;color:#fff1dc;background:#b0201a;border-radius:4px;' +
            'box-shadow:inset 0 0 0 1.5px rgba(255,225,190,.65),0 1px 2px rgba(0,0,0,.35);transform:rotate(8deg);white-space:nowrap;animation:opStamp .4s cubic-bezier(.3,1.4,.5,1) 1.15s both}' +
        '#test-notice .tn-op .op-f+.op-f .op-seal{animation-delay:1.3s}' +
        '#test-notice .tn-op .op-r{display:flex;align-items:center;gap:16px;padding:5px 4px;background:linear-gradient(90deg,transparent,rgba(90,54,8,.4),transparent) top/100% 1px no-repeat}' +
        '#test-notice .tn-op .op-md{flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;margin-left:4px;border-radius:50%;' +
            'background:radial-gradient(circle at 35% 30%,#fff5d6 0%,#ecc66c 45%,#a46c1c 100%);box-shadow:0 0 0 2px #5a3608,0 0 0 4px #e3b95e,0 0 0 5px #5a3608,0 3px 5px rgba(0,0,0,.4)}' +
        '#test-notice .tn-op .op-md svg{width:21px;height:21px}' +
        '#test-notice .tn-op .op-tx{flex:1;min-width:0;display:flex;flex-direction:column}' +
        '#test-notice .tn-op .op-k{font-size:19px;font-weight:900;line-height:1.3;color:#2a1708;white-space:nowrap}' +
        '#test-notice .tn-op .op-k em{font-style:normal;color:#b0201a}' +
        '#test-notice .tn-op .op-v{font-family:' + OP_SANS + ';font-size:14px;font-weight:700;line-height:1.3;color:#6a4a26;white-space:nowrap}' +
        '#test-notice .tn-op button.op-ok{display:block;width:100%;height:54px;margin:0 0 10px;padding:0;font-family:inherit;font-size:24px;font-weight:900;letter-spacing:.4em;text-indent:.4em;color:#ffe3a3;white-space:nowrap;cursor:pointer;' +
            'background:linear-gradient(180deg,#3a2610,#1c1108 60%,#120a05);border:1px solid #d9a441;border-radius:6px;box-shadow:0 0 0 1px #000,0 0 0 3px rgba(217,164,65,.25),0 4px 10px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,225,150,.3)}' +
        '#test-notice .tn-op button.op-ok:active{transform:translateY(2px)}' +
        '#test-notice .tn-op .op-foot{margin:0 0 2px;font-family:' + OP_SANS + ';font-size:15px;color:#bfa978;text-align:center;white-space:nowrap}' +
        // 電腦（寬、矮）：左右兩欄（左 logo＋正式開服＋緞帶，右 卷軸＋我知道了），一頁看完不用捲（站長 2026-11-14「電腦改成一頁不要滑動」）
        '@media (min-width:760px){html #test-notice .tn-card.tn-op{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 22px;align-items:center;max-width:860px;padding:14px 18px 12px 0}' +
        '#test-notice .tn-op .op-l{align-self:stretch;display:flex;flex-direction:column;justify-content:center;margin:-14px 0 -12px;padding-bottom:10px;border-radius:5px 0 0 5px;overflow:hidden}' +
        '#test-notice .tn-op .op-hero{margin:0;aspect-ratio:941/310;background-position:center 6.6%;border-radius:0}' +
        '#test-notice .tn-op svg.op-tsvg,#test-notice .tn-op svg.op-rsvg{width:92%}#test-notice .tn-op .op-scroll{margin-top:10px}#test-notice .tn-op .op-foot{font-size:14px}}' +
        // 開場 1.3 秒（站長「一秒特效、震撼點」）：閃光 → 「正式開服」砸下來（整張震一下）＋金光炸開＋火花 → 緞帶展開 → 卷軸落下 → 印章蓋下；只動 transform／opacity
        '#test-notice .tn-op .op-flash{position:absolute;inset:0;z-index:5;pointer-events:none;border-radius:6px;background:radial-gradient(circle at 50% 38%,#fff 0%,rgba(255,236,170,.95) 22%,rgba(255,180,60,.55) 48%,rgba(255,150,40,0) 75%);opacity:0;animation:opFlash .7s ease-out both}' +
        '#test-notice .tn-op .op-tw{position:relative;z-index:2}' +
        '#test-notice .tn-op svg.op-tsvg{position:relative;z-index:2;animation:opSlam .48s cubic-bezier(.55,0,.6,1.4) .12s both}' +
        '#test-notice .tn-op .op-burst{position:absolute;z-index:1;left:50%;top:50%;width:420px;height:420px;margin:-210px 0 0 -210px;border-radius:50%;pointer-events:none;' +
            'background:repeating-conic-gradient(from 0deg,rgba(255,215,120,.85) 0deg 4deg,transparent 4deg 15deg);-webkit-mask:radial-gradient(circle,#000 8%,rgba(0,0,0,.6) 30%,transparent 60%);mask:radial-gradient(circle,#000 8%,rgba(0,0,0,.6) 30%,transparent 60%);opacity:0;animation:opBurst .9s ease-out .5s both}' +
        '#test-notice .tn-op .op-ring{position:absolute;z-index:1;left:50%;top:50%;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:3px solid rgba(255,225,140,.95);box-shadow:0 0 18px rgba(255,190,70,.9);opacity:0;pointer-events:none;animation:opRing .6s ease-out .55s both}' +
        '#test-notice .tn-op .op-spk{position:absolute;z-index:3;left:50%;top:50%;width:0;height:0;pointer-events:none}' +
        '#test-notice .tn-op .op-spk i{position:absolute;left:-3px;top:-3px;width:6px;height:6px;border-radius:50%;background:#fff3c0;box-shadow:0 0 8px 3px rgba(255,170,50,.95);opacity:0;transform:rotate(var(--a)) translateX(0);animation:opSpk .75s cubic-bezier(.2,.7,.3,1) .56s both}' +
        '#test-notice .tn-op svg.op-rsvg{animation:opUnfurl .35s cubic-bezier(.2,.8,.3,1.2) .78s both}' +
        '#test-notice .tn-op .op-scroll{animation:opDrop .4s cubic-bezier(.2,.8,.3,1.15) .9s both}#test-notice .tn-op .op-ok,#test-notice .tn-op .op-foot{animation:opFade .3s ease-out 1.1s both}' +
        '@keyframes opFlash{0%{opacity:0}12%{opacity:1}100%{opacity:0}}@keyframes opSlam{0%{opacity:0;transform:scale(2.8)}60%{opacity:1;transform:scale(.9)}80%{transform:scale(1.04)}100%{opacity:1;transform:scale(1)}}' +
        '@keyframes opShake{0%,100%{transform:none}15%{transform:translate(-6px,3px)}30%{transform:translate(5px,-3px)}45%{transform:translate(-4px,2px)}60%{transform:translate(3px,-1px)}80%{transform:translate(-1px,1px)}}' +
        '@keyframes opBurst{0%{opacity:0;transform:scale(.2) rotate(0)}25%{opacity:1}100%{opacity:0;transform:scale(1.5) rotate(25deg)}}@keyframes opRing{0%{opacity:1;transform:scale(.3)}100%{opacity:0;transform:scale(3.2)}}' +
        '@keyframes opSpk{0%{opacity:0;transform:rotate(var(--a)) translateX(10px) scale(1)}15%{opacity:1}100%{opacity:0;transform:rotate(var(--a)) translateX(var(--d,130px)) scale(.3)}}' +
        '@keyframes opUnfurl{0%{opacity:0;transform:scaleX(.05)}100%{opacity:1;transform:none}}@keyframes opDrop{0%{opacity:0;transform:translateY(-22px)}100%{opacity:1;transform:none}}@keyframes opFade{from{opacity:0}to{opacity:1}}' +
        '@keyframes opIn{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}@keyframes opStamp{0%{opacity:0;transform:rotate(8deg) scale(2.4)}70%{opacity:1;transform:rotate(8deg) scale(.88)}100%{opacity:1;transform:rotate(8deg) scale(1)}}@keyframes opFoil{0%,55%{left:-60%}85%,100%{left:130%}}@keyframes opEmb{0%{transform:translate(0,0);opacity:0}12%{opacity:1}80%{opacity:.8}100%{transform:translate(var(--dx,10px),-150px);opacity:0}}' +
        '@media (prefers-reduced-motion: reduce){#test-notice .tn-op .op-emb,#test-notice .tn-op .op-fs,#test-notice .tn-op .op-flash,#test-notice .tn-op .op-burst,#test-notice .tn-op .op-ring,#test-notice .tn-op .op-spk{display:none}#test-notice .tn-card.tn-op,#test-notice .tn-op .op-seal,#test-notice .tn-op svg.op-tsvg,#test-notice .tn-op svg.op-rsvg,#test-notice .tn-op .op-scroll,#test-notice .tn-op .op-ok,#test-notice .tn-op .op-foot{animation:none}}';
    // 「正式開服」：深色粗描邊＋暗影（濾鏡範圍限在這張 SVG 裡）→ 金屬漸層字 → 一道光掃過（SMIL，不支援就只是沒有光）
    var OP_TITLE = '<svg class="op-tsvg" viewBox="0 0 320 80" role="img" aria-label="正式開服"><defs>' +
        '<linearGradient id="opTg" x1="0" y1="12" x2="0" y2="70" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fffbe8"/><stop offset=".34" stop-color="#f5d888"/><stop offset=".54" stop-color="#b47c22"/><stop offset=".7" stop-color="#f8df92"/><stop offset="1" stop-color="#8c5c16"/></linearGradient>' +
        '<linearGradient id="opTs" x1="-90" y1="0" x2="-30" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
        '<animateTransform attributeName="gradientTransform" type="translate" values="0 0;0 0;440 0;440 0" keyTimes="0;.3;.75;1" dur="4.5s" repeatCount="indefinite"/></linearGradient>' +
        '<filter id="opTf" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="2.2"/><feOffset dy="2.5" result="b"/><feFlood flood-color="#000" flood-opacity=".85"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
        '<g font-family=\'' + OP_SERIF.replace(/"/g, '') + '\' font-weight="900" font-size="62" text-anchor="middle">' +
        '<text x="163" y="64" letter-spacing="9" fill="#24170a" stroke="#24170a" stroke-width="8" stroke-linejoin="round" filter="url(#opTf)">正式開服</text>' +
        '<text x="163" y="64" letter-spacing="9" fill="url(#opTg)">正式開服</text>' +
        '<text x="163" y="64" letter-spacing="9" fill="url(#opTs)">正式開服</text></g></svg>';
    var OP_RIB = '<svg class="op-rsvg" viewBox="0 0 320 42" role="img" aria-label="伺服器已開放，立即登入"><defs>' +
        '<linearGradient id="opRg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c22e22"/><stop offset=".6" stop-color="#7a110d"/><stop offset="1" stop-color="#560a07"/></linearGradient></defs>' +
        '<path d="M0 2H320L306 21L320 40H0L14 21Z" fill="url(#opRg)"/><path d="M6 5H314M6 37H314" stroke="#e0a94a" stroke-width="1.2"/>' +
        '<circle cx="50" cy="21" r="4.5" fill="#6dff9e"><animate attributeName="opacity" values="1;.3;1" dur="1.4s" repeatCount="indefinite"/></circle>' +
        '<text x="170" y="27.5" text-anchor="middle" font-family=\'' + OP_SERIF.replace(/"/g, '') + '\' font-weight="900" font-size="17" letter-spacing="2" fill="#ffe6a8">伺服器已開放　立即登入</text></svg>';
    var OPI = {
        gift: '<rect x="3.5" y="9" width="17" height="11" rx="1"/><path d="M2.5 9h19M12 9v11M12 9C10 5 6 4.5 6 7s4 2 6 2c2 0 6 .5 6-2s-4-2-6 2"/>',
        potion: '<path d="M9.5 3h5M10 3v5.2L5.6 16.4A2.5 2.5 0 0 0 7.8 20h8.4a2.5 2.5 0 0 0 2.2-3.6L14 8.2V3"/><path d="M7.3 14h9.4"/>',
        doll: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
        shop: '<path d="M4 9h16l-1.4 10.2a1.5 1.5 0 0 1-1.5 1.3H6.9a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2"/><path d="M12 12.5v5M9.5 15H14.5"/>'
    };
    function opIco(k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="#3a2412" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + OPI[k] + '</svg>'; }
    function opRow(ic, k, v) {
        return '<div class="op-r"><span class="op-md">' + opIco(ic) + '</span><span class="op-tx"><span class="op-k">' + k + '</span><span class="op-v">' + v + '</span></span></div>';
    }
    function opHtml() {
        var emb = '', e = [[8, 0, 14], [19, 1.6, -8], [31, 3.1, 10], [44, .7, -12], [57, 2.3, 9], [69, 4, -10], [81, 1.1, 12], [92, 2.8, -6]];
        for (var i = 0; i < e.length; i++) emb += '<i style="left:' + e[i][0] + '%;animation-delay:' + e[i][1] + 's;--dx:' + e[i][2] + 'px"></i>';
        var spk = '';
        for (var j = 0; j < 16; j++) spk += '<i style="--a:' + (j * 22.5 + (j % 2 ? 8 : 0)) + 'deg;--d:' + (j % 3 === 0 ? 150 : j % 3 === 1 ? 115 : 90) + 'px"></i>';
        return '<div class="tn-card tn-op" role="dialog" aria-modal="true" aria-label="網頁奇岩城正式開服">' +
            '<i class="op-flash" aria-hidden="true"></i><i class="op-cn op-c1"></i><i class="op-cn op-c2"></i><i class="op-cn op-c3"></i><i class="op-cn op-c4"></i>' +
            '<div class="op-l"><div class="op-hero" aria-hidden="true"><span class="op-emb">' + emb + '</span></div>' +
            '<div class="op-tw"><span class="op-burst" aria-hidden="true"></span><span class="op-ring" aria-hidden="true"></span><span class="op-spk" aria-hidden="true">' + spk + '</span>' + OP_TITLE + '</div>' + OP_RIB + '</div><div class="op-rt">' +
            '<div class="op-scroll"><div class="op-sh">開服好禮</div>' +
            '<div class="op-feat">' +
            '<div class="op-f"><span class="op-fs" aria-hidden="true"></span><i class="op-seal">開服</i><span class="op-fl">經驗加倍</span><b class="op-fb">2<small>倍</small></b></div>' +
            '<div class="op-f"><span class="op-fs" aria-hidden="true"></span><i class="op-seal">限時</i><span class="op-fl">全服推文</span><b class="op-fb op-fbt">20<small>級送</small></b><span class="op-fv">自動寄到信箱</span></div>' +
            '</div>' +
            opRow('potion', '紅水 <em>半價</em>', 'AUTO 自動買，到 ' + (/^s2./.test(location.hostname) ? '11/30' : '11/23')) +
            opRow('doll', '魔法娃娃帳號共用', '換角色也能用') +
            opRow('shop', '商城開放可送禮', '打對方角色名字就能送') +
            '</div>' +
            '<button type="button" class="op-ok" data-a="close">我知道了</button>' +
            '<p class="op-foot">推文獎勵要在 11/15（日）23:59 前到 20 級</p>' +
            '</div></div>';
    }
    // 開場音效（站長「搭配震撼音效」）：WebAudio 現場合成，不用音檔——咻（大字飛進來）→ 重低音＋鈸（砸下、整張震）→ 鈴聲（金光炸開）→ 兩下悶響（蓋印章）
    //   瀏覽器不准「沒點過畫面就出聲」：AudioContext 一建好就是 running（電腦上常玩、允許自動播放）→ 直接播；
    //   被擋（suspended，大部分手機）→ 卡片動畫先停在第 0 格（看不到），中間放一顆「點擊開服」，點了才同時開聲音、開動畫
    var OP_GATE_CSS =
        '#test-notice .tn-op.op-hold,#test-notice .tn-op.op-hold *,#test-notice .tn-op.op-hold *::before,#test-notice .tn-op.op-hold *::after{animation-play-state:paused!important}' +
        '#test-notice button.op-gate{position:absolute;z-index:6;left:50%;top:50%;display:block;width:min(340px,86vw);margin:0;padding:0;transform:translate(-50%,-50%);background:none;border:0;cursor:pointer;font-family:' + OP_SERIF + ';letter-spacing:0;color:#ecdcb6;animation:ogIn .5s ease-out both}' +
        '#test-notice .op-gate .og-card{position:relative;display:flex;flex-direction:column;align-items:center;padding:0 0 18px;overflow:hidden;border-radius:6px;background:radial-gradient(ellipse at 50% 35%,#2a1a0c 0%,#140c06 65%,#0a0603 100%);border:1px solid #c9973e;' +
            'box-shadow:0 0 0 1px #000,0 0 0 5px #2a1a0a,0 0 0 6px #b98a35,0 0 0 7px #000,0 18px 40px rgba(0,0,0,.85),0 0 46px rgba(255,170,60,.22)}' +
        '#test-notice .op-gate .og-cn{position:absolute;z-index:2;width:26px;height:26px;background:' + OP_CN + ' center/contain no-repeat}' +
        '#test-notice .op-gate .og-c1{left:5px;top:5px}#test-notice .op-gate .og-c2{right:5px;top:5px;transform:scaleX(-1)}#test-notice .op-gate .og-c3{left:5px;bottom:5px;transform:scaleY(-1)}#test-notice .op-gate .og-c4{right:5px;bottom:5px;transform:scale(-1)}' +
        '#test-notice .op-gate .og-logo{position:relative;align-self:stretch;aspect-ratio:941/300;background:#0a0603 url(/start-land/login-p.webp) center 6.6%/100% auto no-repeat}' +
        '#test-notice .op-gate .og-logo::after{content:"";position:absolute;left:0;right:0;bottom:0;height:40%;background:linear-gradient(rgba(20,12,6,0),#140c06)}' +
        '#test-notice .op-gate .og-k{margin:4px 0 0;font-size:16px;font-weight:900;letter-spacing:.5em;text-indent:.5em;color:#cfae6a;white-space:nowrap}' +
        '#test-notice .op-gate .og-h{display:block;margin:2px 0 4px;font-size:46px;font-weight:900;line-height:1.15;letter-spacing:.2em;text-indent:.2em;white-space:nowrap;color:#f5d888;background:linear-gradient(#fffbe8 0%,#f5d888 38%,#b47c22 60%,#f8df92 78%,#8c5c16 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}' +
        '#test-notice .op-gate .og-s{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:900;letter-spacing:.2em;text-indent:.2em;color:#e8d3a2;white-space:nowrap}' +
        '#test-notice .op-gate .og-s::before,#test-notice .op-gate .og-s::after{content:"";width:34px;height:1px;background:linear-gradient(90deg,transparent,#c9973e)}#test-notice .op-gate .og-s::after{background:linear-gradient(90deg,#c9973e,transparent)}' +
        '#test-notice .op-gate .og-b{position:relative;display:block;margin:18px 0 0;padding:11px 36px 12px;overflow:hidden;font-size:22px;font-weight:900;letter-spacing:.5em;text-indent:.5em;color:#3a1f00;white-space:nowrap;border-radius:3px;' +
            'background:linear-gradient(180deg,#fff3c4 0%,#f3cd6a 30%,#d79a32 62%,#a8681a 100%);box-shadow:0 0 0 1px #5a3205,0 0 0 3px rgba(243,205,106,.35),0 4px 10px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.8);animation:ogGlow 2.2s ease-in-out infinite}' +
        '#test-notice .op-gate .og-b::after{content:"";position:absolute;top:-30%;bottom:-30%;left:-40%;width:30%;transform:skewX(-22deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.8),transparent);animation:ogShine 2.6s ease-in-out infinite}' +
        '#test-notice button.op-gate:active .og-b{transform:translateY(2px)}' +
        '@keyframes ogIn{from{opacity:0;transform:translate(-50%,-46%)}to{opacity:1;transform:translate(-50%,-50%)}}@keyframes ogGlow{50%{box-shadow:0 0 0 1px #5a3205,0 0 0 3px rgba(243,205,106,.5),0 0 22px rgba(255,190,80,.6),inset 0 1px 0 rgba(255,255,255,.8)}}@keyframes ogShine{0%,50%{left:-40%}90%,100%{left:120%}}';
    var opAudio = null;
    function opPrep(box) {
        try { if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { return; }
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { opAudio = new AC(); } catch (e) { opAudio = null; return; }
        var forceGate = /[?&]tngate=1(?:&|$)/.test(location.search);   // 測試用：當作被擋，看「點擊開服」
        if (opAudio.state === 'running' && !forceGate) { opSfx(opAudio); return; }
        var st = document.createElement('style'); st.textContent = OP_GATE_CSS; document.head.appendChild(st);
        box.querySelector('.tn-op').classList.add('op-hold');
        var g = document.createElement('button');
        g.type = 'button'; g.className = 'op-gate'; g.setAttribute('data-a', 'opgo');
        g.setAttribute('aria-label', '敬請入城');
        g.innerHTML = '<span class="og-card"><i class="og-cn og-c1"></i><i class="og-cn og-c2"></i><i class="og-cn og-c3"></i><i class="og-cn og-c4"></i><span class="og-logo"></span>' +
            '<span class="og-k">尊貴的勇士</span><span class="og-h">歡迎蒞臨</span><span class="og-s">網頁奇岩城・正式開服</span><span class="og-b">敬請入城</span></span>';
        box.appendChild(g);
    }
    function opGo(box) {
        var g = box.querySelector('.op-gate'); if (g) g.remove();
        var c = box.querySelector('.tn-op');
        if (opAudio) {
            try { var r = opAudio.resume(); if (r && r.then) r.then(function () { opSfx(opAudio); }, function () { /* 還是不給出聲：只播動畫 */ }); else opSfx(opAudio); } catch (e) { /* 只播動畫 */ }
        }
        if (c) c.classList.remove('op-hold');
    }
    function opSfx(ctx) {
        try {
            var t0 = ctx.currentTime + .03, sr = ctx.sampleRate;
            var out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 4;
            var master = ctx.createGain(); master.gain.value = .42; master.connect(out); out.connect(ctx.destination);
            var nb = ctx.createBuffer(1, sr * 2, sr), d = nb.getChannelData(0);
            for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            var env = function (g, at, peak, a, dec) { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + dec); };
            var noise = function (at, dur, type, f0, f1, q, peak, a, dec) {
                var s = ctx.createBufferSource(); s.buffer = nb;
                var f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); if (f1) f.frequency.exponentialRampToValueAtTime(f1, at + dur);
                var g = ctx.createGain(); env(g, at, peak, a, dec);
                s.connect(f); f.connect(g); g.connect(master); s.start(at); s.stop(at + a + dec + .05);
            };
            var tone = function (at, type, f0, f1, glide, peak, a, dec) {
                var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, at); if (f1) o.frequency.exponentialRampToValueAtTime(f1, at + glide);
                var g = ctx.createGain(); env(g, at, peak, a, dec);
                o.connect(g); g.connect(master); o.start(at); o.stop(at + a + dec + .05);
            };
            noise(t0, .42, 'bandpass', 260, 3200, 1.1, .35, .32, .12);
            var hit = t0 + .42;
            tone(hit, 'sine', 140, 36, .75, .95, .008, 1.25);
            tone(hit, 'triangle', 72, 30, .6, .55, .008, .8);
            noise(hit, .3, 'lowpass', 520, 0, .8, .7, .004, .3);
            noise(hit, 1.4, 'highpass', 4200, 0, .7, .22, .006, 1.4);
            [1046.5, 1318.5, 1568, 2093].forEach(function (f, k) { tone(t0 + .6 + k * .06, 'sine', f, 0, 0, .1, .006, .9); });
            [1.17, 1.32].forEach(function (s) { noise(t0 + s, .1, 'lowpass', 900, 0, .7, .5, .003, .1); tone(t0 + s, 'sine', 190, 85, .12, .5, .003, .14); });
        } catch (e) { /* 音效壞了不影響公告 */ }
    }
    var cdTimer = 0;
    function tick(box) {
        clearInterval(cdTimer);
        cdTimer = setInterval(function () {
            if (!box.isConnected) { clearInterval(cdTimer); return; }
            var el = box.querySelector('.tn-cdv'); if (el) el.innerHTML = cdHtml();
        }, 1000);
    }
    function show() {
        if (document.getElementById('test-notice')) return;
        var t = now();
        if (t >= OPEN_UNTIL) return;   // 11/16 起不跳
        var open = t >= OPEN_AT;
        var maint = !open && t >= MAINT_FROM;
        var box = document.createElement('div');
        box.id = 'test-notice';
        box.className = 'tn-s-' + (TN_PICK || (TN_PICK = tnStyle()));   // 一頁只選一次：「返回」重開說明不換
        if (open) { css(); opCss(); box.innerHTML = opHtml(); opPrep(box); }
        else if (maint) { css(); box.innerHTML = mtHtml(); tick(box); }
        // 站長 2026-11-13：換成明天的行程和正式服跟測試服不一樣的地方（原本的測試服說明拿掉）；差異清單每行一行不斷行（start.css .tn-diff）
        else box.innerHTML = '<div class="tn-card" role="dialog" aria-modal="true" aria-label="開服說明">' +
            '<b>明天 11/14（六）正式開服</b>' +
            '<ul>' +
            '<li><em>中午 12:00 停機</em>，做開服前最後確認；<em>晚上 8:00 開服</em>。</li>' +
            '<li>停機時<em>刪除所有資料</em>：角色、等級、道具、金幣全部清掉。<em>有儲值、有推廣幣，或是用邀請連結註冊的帳號會保留</em>，其他帳號開服要重新註冊。</li>' +
            '<li class="tn-warn">‼️ 儲值的藍鑽和推廣幣都綁在原本的帳號，開服請用同一個帳號登入，帳號密碼務必記好。</li>' +
            '<li>正式服跟測試服不一樣：' +
            '<div class="tn-diff">' +
            '<span>經驗</span><span><s>10 倍</s> → <em>2 倍</em></span>' +
            '<span>同一個網路、同一台裝置</span><span><s>10 開</s> → <em>3 開</em></span>' +
            '<span>一鍵學魔法</span><span><em>結束</em></span>' +
            '<span>新角色送 5,000 萬金幣</span><span><em>結束</em></span>' +
            '<span>全員免費月卡</span><span><em>結束</em></span>' +
            '<span class="tn-wide">商城：<em>開服晚上 8 點起可以購買</em></span>' +
            '</div></li>' +
            '<li>發現問題或有建議，到 LINE 群說一聲（首頁右上角「加入群組」）。</li>' +
            '<li>第一次玩先看左上角「遊戲指南」。</li>' +
            '</ul>' +
            '<div class="tn-btns">' + promoBtn() + '<button type="button" data-a="close">我知道了</button></div></div>';
        box.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('[data-a]'), k = a && a.dataset.a;
            if (k === 'close') { box.remove(); if (!maint && !open) prepay(); }
            else if (k === 'opgo') opGo(box);   // 點旁邊不關，免得誤點沒看到；站長 2026-11-13：接著跳「開服前可以先儲值」（維修中登不進去開不了單，不跳）
            else if (k === 'pay') location.href = '/pay.html';
            else if (k === 'reg') location.href = '/pay.html#reg';   // 站長 2026-11-14：網頁儲值頁
            else if (k === 'shop') { var c = box.querySelector('.tn-card'); c.className = 'tn-card tn-cat'; c.setAttribute('aria-label', '商城搶先看'); c.innerHTML = catHtml(); }
            else if (k === 'catback') { box.remove(); show(); }
            else if (k === 'promo') {
                // 站長 2026-11-08「點了沒引導我推文」：原本只記一下就關掉，登入畫面看起來沒反應 → 先換成怎麼拿獎勵的三步，按「去登入」才關
                try { sessionStorage.setItem('l1web_promo_want', '1'); } catch (er) { /* 存不了：進遊戲後從 設定 → 系統 → 推廣獎勵 打開 */ }
                box.querySelector('.tn-card').innerHTML = '<b>開服前推文，獎勵翻倍</b>' +
                    '<ol class="tn-steps">' +
                    '<li>登入遊戲，推廣視窗會自動打開；關掉了找主城的「推廣大使」。</li>' +
                    '<li>按「分享」把分享卡發到 LINE、FB、IG…，貼文、群組、私訊朋友都可以。</li>' +
                    '<li>每個新朋友點你的連結拿 1 枚推廣幣（開服前活動拿 2 枚、每天最多 40 枚，開服後恢復 1 枚、每天最多 20 枚），換 250% 經驗藥水、高級魔法娃娃的盒子、回憶蠟燭等，還能升級號角勳章；朋友用你的連結註冊、練到 30 級又簽到滿 7 天，再拿 100 枚。</li>' +
                    '</ol>' +
                    '<p class="tn-note">推廣幣記在帳號上，11/14 開服帳號保留，用同一個帳號登入就還在。</p>' +
                    '<div class="tn-btns"><button type="button" class="tn-promo" data-a="back">返回</button><button type="button" data-a="login">去登入</button></div>';
            } else if (k === 'login') {   // 選角色、建角色畫面上方一直提示到進世界（promo.js 打開推廣視窗時拿掉）
                box.remove();
                if (!document.getElementById('promo-want-tip')) { var tip = document.createElement('div'); tip.id = 'promo-want-tip'; tip.textContent = '🎁 進遊戲後會幫你打開推廣視窗'; tip.addEventListener('click', function () { tip.remove(); }); document.body.appendChild(tip); }
            } else if (k === 'back') { box.remove(); try { sessionStorage.removeItem('l1web_promo_want'); } catch (er) { /* 沒差 */ } show(); }
        });
        document.body.appendChild(box);
    }
    // 站長 2026-11-13「按我知道了之後跳開服前可以先儲值」：每次按完上面那個視窗的「我知道了」就跳，11/14 20:00（台灣）開服後不再跳
    //   按「前往儲值」＝記在 sessionStorage l1web_pay_want，進世界後 main.js 打開儲值開單（shop.js openPay，只開儲值、不開商城）；存不了＝只關掉
    var PREPAY_UNTIL = Date.parse('2026-11-14T20:00:00+08:00');
    var GEM = '<svg class="pp-gsvg" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="ppg-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf8ff"/><stop offset=".45" stop-color="#7fd0ff"/><stop offset="1" stop-color="#2a7fd6"/></linearGradient></defs>' +
        '<path d="M10 6h20l7 9-17 21L3 15z" fill="url(#ppg-f)" stroke="#0b3566" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 15h34M14 6l-3 9 9 21 9-21-3-9" fill="none" stroke="rgba(11,53,102,.7)" stroke-width="1.1" stroke-linejoin="round"/>' +
        '<path d="M12.5 9.5h5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
    function prepay() {
        if (!(now() < PREPAY_UNTIL) || document.getElementById('prepay-notice')) return;
        var box = document.createElement('div');
        box.id = 'prepay-notice';
        box.innerHTML = '<div class="pp-card" role="dialog" aria-modal="true" aria-label="開服前可以先儲值">' +
            '<b>開服前可以先儲值</b>' +
            '<ul>' +
            '<li>現在儲值，<em>藍鑽馬上入帳</em>；<em>11/14（六）晚上 8 點開服</em>就能直接到商城買。</li>' +
            '<li>開服當天人多，付款和客服可能塞車，建議先儲值，開服直接買。</li>' +
            '<li>已儲值的藍鑽，開服刪檔<em>保留</em>。</li>' +
            '</ul>' +
            '<div class="pp-btns"><button type="button" class="pp-go" data-a="pay"><span class="pp-glow" aria-hidden="true"></span><span class="pp-face">' +
            '<span class="pp-gem">' + GEM + '</span><span class="pp-t">前往儲值</span><span class="pp-shine" aria-hidden="true"></span></span><i class="pp-tag" aria-hidden="true">免排隊</i></button>' +
            '<button type="button" class="pp-close" data-a="close">我知道了</button></div></div>';
        box.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('[data-a]'), k = a && a.dataset.a;
            if (k === 'close') box.remove();
            else if (k === 'pay') {
                box.remove();
                var ok = false;
                try { sessionStorage.setItem('l1web_pay_want', '1'); ok = true; } catch (er) { /* 存不了：只關掉 */ }
                if (ok && !document.getElementById('pay-want-tip')) { var tip = document.createElement('div'); tip.id = 'pay-want-tip'; tip.textContent = '進遊戲後會幫你打開儲值'; document.body.appendChild(tip); }
            }
        });
        document.body.appendChild(box);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();

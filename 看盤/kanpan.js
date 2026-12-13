// 台股輪播看盤書籤（兩排跑馬燈）
// 用法：書籤網址 javascript:import('https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/kanpan.js?v='+Date.now())
// 再點一次書籤會關閉。自選股可在 ⚙ 設定；沒設定時顯示上市成交量前 10 名。
// 報價來源：先用 ⚙ 裡貼上的 Worker 轉接站（手機也能用），抓不到再退回電腦上的 start.bat 小程式。
(function () {
  "use strict";
  const ID = "kanpan-ticker-host";
  const old = document.getElementById(ID);
  if (old) { old.__kanpanStop && old.__kanpanStop(); old.remove(); return; }

  const LOCAL = "http://localhost:8787";
  const MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("kanpan." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("kanpan." + k, JSON.stringify(v)); } catch (e) {} },
  };
  // 專屬書籤可以帶自選股：javascript:(window.KANPAN={codes:'2330,2317'},import(...))
  const preset = (window.KANPAN && window.KANPAN.codes) || "";
  const presetWorker = (window.KANPAN && window.KANPAN.worker) || "";
  const presetKey = (window.KANPAN && window.KANPAN.key) || "";
  try { delete window.KANPAN; } catch (e) {}
  let cfg = {
    codes: preset ? String(preset) : LS.get("codes", ""),
    sec: LS.get("sec", 5),
    pos: LS.get("pos", "bottom"),
    speed: LS.get("speed", 50),
    worker: cleanWorker(presetWorker) || LS.get("worker", ""),
    key: cleanKey(presetKey) || LS.get("key", ""),
  };
  if (cleanWorker(presetWorker)) LS.set("worker", cfg.worker);
  if (cleanKey(presetKey)) LS.set("key", cfg.key);
  let keyBad = false;       // 轉接站回 401（通行碼不對或沒填）
  let workerErr = "";       // 轉接站回的錯誤說明（例如富果金鑰無效）
  let src = "";             // "fugle"：轉接站改用富果行情
  let minSec = 0;           // 富果免費方案有次數上限，轉接站會告訴書籤最快幾秒更新一次
  let hot = false;          // 抓不到成交量排行時，改用內建熱門股
  let mode = null;          // "worker" | "local" | "direct"
  let timer = null, top20 = null, top20At = 0;
  let items = [];           // 目前顯示的股票資料
  let listKey = "";

  // ---------- 資料 ----------
  // Worker 網址只接受 https，存成 https://主機名稱（去掉後面的路徑和斜線）
  function cleanWorker(v) {
    v = String(v || "").trim();
    if (!v) return "";
    if (!/^https?:\/\//i.test(v)) v = "https://" + v;
    try { const u = new URL(v); return u.protocol === "https:" ? u.origin : ""; } catch (e) { return ""; }
  }
  // 通行碼只留英數字和 - _ . ~，前後空白去掉
  function cleanKey(v) {
    v = String(v || "").trim();
    return /^[A-Za-z0-9._~-]{1,64}$/.test(v) ? v : "";
  }
  async function getJSON(direct, path) {
    // 證交所網站不允許其他網站直接讀取：先問 Worker 轉接站，再問本機小程式，直連留著當最後備用
    const all = [];
    if (cfg.worker) all.push(["worker", cfg.worker + path]);
    all.push(["local", LOCAL + path], ["direct", direct]);
    const i = all.findIndex(t => t[0] === mode);
    const tries = i > 0 ? [all[i], ...all.filter((_, k) => k !== i)] : all;
    let lastErr;
    for (const [m, url] of tries) {
      try {
        const opt = { cache: "no-store", credentials: "omit" };
        if (m === "worker" && cfg.key) opt.headers = { "X-Kanpan-Key": cfg.key };
        const r = await fetch(url, opt);
        if (m === "worker") {
          keyBad = r.status === 401;
          workerErr = "";
          if (!r.ok) { try { workerErr = String((await r.json()).error || "").slice(0, 120); } catch (e) {} }
        }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j = await r.json();
        mode = m;
        if (j && j.msgArray) { src = j.src === "fugle" ? "fugle" : ""; setMinSec(+j.minSec || 0); }
        return j;
      } catch (e) { lastErr = e; }
    }
    mode = null;
    throw lastErr || new Error("連線失敗");
  }
  function mis(exch) {
    const q = "ex_ch=" + encodeURIComponent(exch);
    return getJSON(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?${q}&json=1&delay=0&_=${Date.now()}`,
                   `/api/twse?${q}`);
  }
  // 富果免費方案沒有成交量排行，證交所又擋轉接站時，改用這些熱門股
  const HOT = ["2330", "2317", "2454", "2303", "2603", "2409", "3481", "2891", "2882", "0050"];
  let top20Fail = 0;
  async function getTop20() {
    if (top20 && Date.now() - top20At < 30 * 60 * 1000) return top20;
    if (top20Fail && Date.now() - top20Fail < 10 * 60 * 1000) throw new Error("排行暫時抓不到");
    const j = await getJSON("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX20?response=json", "/api/top20");
    top20 = (j.data || []).map(r => String(r[1]).trim()).filter(Boolean);
    top20At = Date.now();
    return top20;
  }
  const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : NaN; };
  function quote(r) {
    let last = num(r.z);
    if (!Number.isFinite(last)) last = num(r.pz);
    if (!Number.isFinite(last)) { const b = num(String(r.b || "").split("_")[0]); if (b > 0) last = b; }
    const prev = num(r.y);
    const chg = last - prev;
    return { code: r.c, name: r.n, last, chg, pct: prev ? chg / prev * 100 : NaN, vol: num(r.v) };
  }
  function parseCodes(s) {
    return String(s || "").toUpperCase().split(/[\s,，、;；]+/).filter(c => /^[0-9A-Z]{4,6}$/.test(c));
  }
  async function loadAll() {
    if (window.KANPAN_DEMO) return demoData();
    const codes = parseCodes(cfg.codes);
    let idx = null, list = [];
    if (codes.length) {
      const j = await mis(["tse_t00.tw", ...codes.map(c => `tse_${c}.tw|otc_${c}.tw`)].join("|"));
      const map = {};
      for (const r of j.msgArray || []) { if (r.c === "t00") idx = quote(r); else map[r.c] = quote(r); }
      list = codes.map(c => map[c] || { code: c, name: c, last: NaN, chg: NaN, pct: NaN, missing: true });
    } else {
      let t;
      try { t = await getTop20(); hot = false; top20Fail = 0; } catch (e) { if (keyBad) throw e; t = HOT; hot = true; top20Fail = Date.now(); }
      const j = await mis(["tse_t00.tw", ...t.map(c => `tse_${c}.tw`)].join("|"));
      const map = {};
      for (const r of j.msgArray || []) { if (r.c === "t00") idx = quote(r); else map[r.c] = quote(r); }
      list = t.map((c, i) => map[c] ? Object.assign(map[c], { rank: i }) : null).filter(Boolean);
      list.sort((a, b) => (Number.isFinite(b.vol) ? b.vol : -1) - (Number.isFinite(a.vol) ? a.vol : -1) || a.rank - b.rank);
      list = list.slice(0, 10);
    }
    return { idx, list };
  }

  // 試用頁加 ?demo=1 時用的示範資料（不是真實報價）
  function demoData() {
    const base = [["2330","台積電",2010,2110],["2317","鴻海",232,240],["0050","元大台灣50",86.15,91.1],["2454","聯發科",1450,1490],
      ["2303","聯電",83.4,88.1],["2891","中信金",57,60.3],["00878","國泰永續高股息",27.5,28.45],["2409","友達",22.65,24.05],
      ["3481","群創",30.95,33.75],["1802","台玻",59.9,64.6]];
    const list = base.map(([code, name, last, prev]) => {
      const l = +(last * (1 + (Math.random() - 0.5) * 0.004)).toFixed(2);
      return { code, name, last: l, chg: l - prev, pct: (l - prev) / prev * 100 };
    });
    return { idx: { last: 36814.39, chg: -2065.73 }, list, demo: true };
  }

  // ---------- 畫面 ----------
  const host = document.createElement("div");
  host.id = ID;
  host.style.cssText = "all:initial;position:fixed;left:0;right:0;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    .bar { pointer-events: auto; display: flex; align-items: stretch; background: rgba(12,16,22,.94); color: #e6edf3;
      font: 15px/1.2 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif; border-top: 1px solid #333;
      border-bottom: 1px solid #333; box-shadow: 0 0 12px rgba(0,0,0,.5); user-select: none; }
    .left { flex: 0 0 auto; display: flex; flex-direction: column; justify-content: center; padding: 4px 12px;
      border-right: 1px solid #333; min-width: 150px; }
    .left .t { font-size: 12px; color: #8b98a5; }
    .left .v { font-size: 16px; font-weight: bold; font-variant-numeric: tabular-nums; }
    .rows { flex: 1 1 auto; overflow: hidden; display: flex; flex-direction: column; position: relative; }
    .wrap { display: flex; flex-direction: column; }
    .wrap.bottom { flex-direction: column-reverse; }
    .msgbox { pointer-events: auto; display: none; align-items: flex-start; gap: 8px; padding: 8px 12px; background: rgba(24,32,41,.98);
      color: #f5a524; font: 14px/1.55 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif;
      border-top: 1px solid #3a4654; border-bottom: 1px solid #3a4654; white-space: normal; word-break: break-word; }
    .msgbox.show { display: flex; }
    .msgbox .mt { flex: 1 1 auto; }
    .msgbox .ml { flex: 0 0 auto; color: #c7a45f; font-size: 13px; text-decoration: underline; display: none; }
    .msgbox .ml.show { display: inline; }
    .msgbox .mx { flex: 0 0 auto; color: #8b98a5; font-size: 13px; padding: 2px 8px; border: 1px solid #3a4654; }
    @media (max-width: 640px) {
      .left { min-width: 0; padding: 4px 8px; }
      .left .t { font-size: 11px; } .left .v { font-size: 14px; }
      .bar { font-size: 14px; }
      .btns { padding: 0 2px; gap: 0; }
      button { padding: 3px 4px; font-size: 14px; }
      .panel { left: 8px; right: 8px; width: auto; }
    }
    .row { overflow: hidden; white-space: nowrap; height: 26px; display: flex; align-items: center; }
    .row + .row { border-top: 1px solid #222; }
    .track { display: inline-flex; animation: scroll linear infinite; will-change: transform; }
    .rows:hover .track, .paused .track { animation-play-state: paused; }
    @keyframes scroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    .it { display: inline-flex; gap: 6px; padding: 0 22px 0 0; font-variant-numeric: tabular-nums; }
    .it .n { color: #e6edf3; } .it .p { font-weight: bold; }
    .up { color: #ff4d4f; } .down { color: #26c281; } .flat { color: #c9d1d9; }
    .btns { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; padding: 0 6px; border-left: 1px solid #333; }
    button { all: unset; cursor: pointer; padding: 3px 6px; border-radius: 4px; color: #8b98a5; font-size: 15px; }
    button:hover { background: #26303b; color: #fff; }
    .dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; margin-right: 5px; background: #666; }
    .dot.ok { background: #26c281; } .dot.err { background: #f5a524; }
    .msg { padding: 0 14px; color: #f5a524; font-size: 13px; white-space: normal; line-height: 1.5; }
    .panel { pointer-events: auto; position: absolute; right: 8px; background: #182029; color: #e6edf3; border: 1px solid #3a4654;
      border-radius: 8px; padding: 12px 14px; width: 320px; font: 14px/1.6 "Microsoft JhengHei",system-ui,sans-serif;
      box-shadow: 0 4px 18px rgba(0,0,0,.5); display: none; }
    .panel.show { display: block; }
    .panel label { display: block; margin-top: 8px; color: #8b98a5; font-size: 13px; }
    .panel input, .panel select { box-sizing: border-box; width: 100%; padding: 5px 8px; background: #0f1419; color: #e6edf3;
      border: 1px solid #3a4654; border-radius: 5px; font: inherit; }
    .panel .act { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
    .panel .act button { background: #26303b; color: #e6edf3; padding: 4px 12px; }
    .panel .act button.pri { background: #c7a45f; color: #111; }
    .hint { font-size: 12px; color: #8b98a5; }
  </style>
  <div class="wrap">
  <div class="msgbox"><span class="mt"></span><a class="ml" target="_blank" rel="noopener" href="https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/%E6%9E%B6%E8%A8%AD%E8%BD%89%E6%8E%A5%E7%AB%99.html">架設自己的轉接站 →</a><button class="mx" title="收起訊息">收起</button></div>
  <div class="bar">
    <div class="left"><span class="t"><span class="dot"></span><span class="src">連線中…</span></span><span class="v idx">加權 --</span></div>
    <div class="rows"><div class="row"><div class="track"></div></div><div class="row"><div class="track"></div></div></div>
    <div class="btns">
      <button class="b-pause" title="暫停／繼續輪播">⏸</button>
      <button class="b-pos" title="移到畫面上方／下方">⇅</button>
      <button class="b-set" title="設定">⚙</button>
      <button class="b-close" title="關閉（再點一次書籤也會關閉）">✕</button>
    </div>
  </div>
  </div>
  <div class="panel">
    <b>看盤設定</b>
    <label>自選股代號（用逗號或空白分開，留空＝上市成交量前 10 名）</label>
    <input class="f-codes" placeholder="例如：2330, 2317, 0050">
    <label>更新頻率</label>
    <select class="f-sec"><option value="5">5 秒</option><option value="10">10 秒</option><option value="30">30 秒</option></select>
    <label>報價轉接站 Worker 網址（手機用；留空＝只用電腦的 start.bat）</label>
    <input class="f-worker" placeholder="https://xxxx.workers.dev" autocomplete="off" autocapitalize="off" spellcheck="false">
    <label>通行碼（轉接站有設才要填，沒有就留空）</label>
    <input class="f-key" placeholder="轉接站主人給你的通行碼" autocomplete="off" autocapitalize="off" spellcheck="false">
    <label>輪播速度</label>
    <select class="f-speed"><option value="30">慢</option><option value="50">中</option><option value="80">快</option></select>
    <div class="hint" style="margin-top:8px">設定會記在目前這個網站；換到別的網站要重新設定一次。</div>
    <div class="act"><button class="b-cancel">取消</button><button class="pri b-save">儲存</button></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const tracks = [...root.querySelectorAll(".track")];

  function place() {
    host.style.top = cfg.pos === "top" ? "0" : "";
    host.style.bottom = cfg.pos === "bottom" ? "0" : "";
    $(".wrap").classList.toggle("bottom", cfg.pos === "bottom");
    const p = $(".panel");
    p.style.top = cfg.pos === "top" ? "62px" : "";
    p.style.bottom = cfg.pos === "bottom" ? "62px" : "";
  }
  const fmt = (n, dp) => Number.isFinite(n) ? n.toLocaleString("zh-TW", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : "--";
  const cls = c => !Number.isFinite(c) || c === 0 ? "flat" : c > 0 ? "up" : "down";
  const arrow = c => !Number.isFinite(c) || c === 0 ? "" : c > 0 ? "▲" : "▼";
  const dpOf = v => !Number.isFinite(v) ? 2 : v >= 1000 ? 0 : v >= 100 ? 1 : 2;
  function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }

  function itemHTML(q) {
    if (q.missing) return `<span class="it" data-c="${esc(q.code)}"><span class="n">${esc(q.code)}</span><span class="flat">查無此代號</span></span>`;
    return `<span class="it" data-c="${esc(q.code)}"><span class="n">${esc(q.name)}</span><span class="p"></span><span class="d"></span></span>`;
  }
  function fill(el, q) {
    if (q.missing) return;
    const c = cls(q.chg), dp = dpOf(q.last);
    const p = el.querySelector(".p"), d = el.querySelector(".d");
    p.className = "p " + c; p.textContent = fmt(q.last, dp);
    d.className = "d " + c;
    d.textContent = Number.isFinite(q.chg) ? `${arrow(q.chg)}${fmt(Math.abs(q.chg), dp)} ${q.chg > 0 ? "+" : q.chg < 0 ? "-" : ""}${fmt(Math.abs(q.pct), 2)}%` : "";
  }
  function render() {
    const key = items.map(q => q.code).join(",");
    const halves = [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)];
    if (key !== listKey) {
      listKey = key;
      halves.forEach((h, i) => {
        const html = h.map(itemHTML).join("");
        tracks[i].innerHTML = html + html; // 兩份接起來做無縫輪播
      });
      requestAnimationFrame(setSpeed);
    }
    const byCode = {};
    for (const q of items) byCode[q.code] = q;
    root.querySelectorAll(".it").forEach(el => { const q = byCode[el.dataset.c]; if (q) fill(el, q); });
  }
  function setSpeed() {
    tracks.forEach(t => {
      const w = t.scrollWidth / 2;
      t.style.animationDuration = Math.max(8, w / cfg.speed) + "s";
    });
  }
  function setStatus(ok, text) {
    $(".dot").className = "dot " + (ok ? "ok" : "err");
    $(".src").textContent = text;
  }
  function showMsg(text, setupLink) {
    const m = $(".msgbox");
    $(".mt").textContent = text;
    $(".ml").classList.toggle("show", !!setupLink);
    m.classList.add("show");
    tracks.forEach(t => { t.innerHTML = ""; t.style.animation = "none"; });
    listKey = "";
  }

  async function refresh() {
    try {
      const { idx, list, demo } = await loadAll();
      if (!listKey) tracks.forEach(t => (t.style.animation = ""));
      $(".msgbox").classList.remove("show");
      items = list;
      if (!items.length) showMsg("目前沒有可顯示的股票，請按 ⚙ 檢查代號。");
      else render();
      if (idx) {
        const v = $(".idx");
        v.className = "v idx " + cls(idx.chg);
        v.textContent = `加權 ${fmt(idx.last, 2)} ${arrow(idx.chg)}${fmt(Math.abs(idx.chg), 2)}`;
      }
      const t = new Date().toLocaleTimeString("zh-TW", { hour12: false, timeZone: "Asia/Taipei" });
      const via = mode === "worker" ? (src === "fugle" ? "富果" : "雲端") : mode === "local" ? "本機" : "";
      const what = parseCodes(cfg.codes).length ? "自選股" : hot ? "熱門股" : "成交量前10";
      setStatus(true, demo ? "示範資料（非真實報價）" : `${what}・${via ? via + "・" : ""}${t}`);
    } catch (e) {
      if (keyBad) {
        setStatus(false, cfg.key ? "通行碼不對" : "需要通行碼");
        showMsg(cfg.key
          ? "抓不到報價：通行碼不對，轉接站拒絕了這組通行碼。請按 ⚙ 確認「通行碼」有沒有打錯（大小寫要一樣），或向轉接站主人確認這組碼還能不能用。"
          : "抓不到報價：這個轉接站需要通行碼。請按 ⚙ 在「通行碼」欄填入轉接站主人給你的通行碼，再按儲存。");
        return;
      }
      setStatus(false, "抓不到報價");
      if (!items.length && workerErr && mode === null && cfg.worker) {
        showMsg("抓不到報價：轉接站回報「" + workerErr + "」。" + (/富果/.test(workerErr) ? "請確認在 Cloudflare 設定的 FUGLE_API_KEY 是富果行情 API 的金鑰，而且沒有過期。" : "請稍後再試。"));
      } else if (!items.length) {
        showMsg(cfg.worker
          ? (MOBILE
            ? "抓不到報價：Worker 轉接站沒有回應。請按 ⚙ 確認 Worker 網址貼得正確，或稍後再試。少數網站會擋書籤，換個網站試試。"
            : "抓不到報價：Worker 轉接站沒有回應，本機 start.bat 也沒開。請按 ⚙ 確認 Worker 網址，或點兩下「看盤」資料夾裡的 start.bat。少數網站（例如 GitHub）會擋書籤，換個網站試試。")
          : (MOBILE
            ? "抓不到報價：手機需要一個報價轉接站。已經有的話，按 ⚙ 貼上轉接站網址再儲存；還沒有的話，按右邊連結照教學架一個（免費，約 5 分鐘）。"
            : "抓不到報價：請按 ⚙ 貼上轉接站網址，或點兩下「看盤」資料夾裡的 start.bat 並保持黑色視窗開著（Chrome 問是否允許存取這部裝置上的服務時請按「允許」）。還沒有轉接站的話，按右邊連結照教學架一個。少數網站（例如 GitHub）會擋書籤，換個網站試試。"), !cfg.worker);
      }
    }
  }
  function every() { return Math.max(5, +cfg.sec || 5, minSec); }
  function schedule() { clearInterval(timer); timer = setInterval(refresh, every() * 1000); }
  // 轉接站說要放慢時，重排更新時間
  function setMinSec(v) {
    v = Math.min(120, Math.max(0, v || 0));
    if (v === minSec) return;
    const before = every();
    minSec = v;
    if (timer && every() !== before) schedule();
  }

  // ---------- 按鈕 ----------
  $(".mx").onclick = () => $(".msgbox").classList.remove("show");
  $(".b-close").onclick = () => { stop(); host.remove(); };
  $(".b-pause").onclick = () => { const b = $(".bar").classList.toggle("paused"); $(".b-pause").textContent = b ? "▶" : "⏸"; };
  $(".b-pos").onclick = () => { cfg.pos = cfg.pos === "top" ? "bottom" : "top"; LS.set("pos", cfg.pos); place(); };
  $(".b-set").onclick = () => {
    $(".f-codes").value = cfg.codes || ""; $(".f-sec").value = String(cfg.sec); $(".f-speed").value = String(cfg.speed);
    $(".f-worker").value = cfg.worker || "";
    $(".f-key").value = cfg.key || "";
    $(".panel").classList.toggle("show");
  };
  $(".b-cancel").onclick = () => $(".panel").classList.remove("show");
  $(".b-save").onclick = () => {
    cfg.codes = parseCodes($(".f-codes").value).join(", ");
    cfg.sec = +$(".f-sec").value; cfg.speed = +$(".f-speed").value;
    cfg.worker = cleanWorker($(".f-worker").value); mode = null;
    cfg.key = cleanKey($(".f-key").value); LS.set("key", cfg.key); keyBad = false;
    LS.set("codes", cfg.codes); LS.set("sec", cfg.sec); LS.set("speed", cfg.speed); LS.set("worker", cfg.worker);
    $(".panel").classList.remove("show");
    listKey = ""; items = [];
    schedule(); refresh();
  };
  // 輸入框的按鍵不要被網頁本身的快捷鍵接走
  root.querySelectorAll("input,select").forEach(el => ["keydown", "keyup", "keypress"].forEach(ev => el.addEventListener(ev, e => e.stopPropagation())));

  function stop() { clearInterval(timer); }
  host.__kanpanStop = stop;
  document.documentElement.appendChild(host);
  place();
  showMsg("讀取報價中…");
  refresh();
  schedule();
})();

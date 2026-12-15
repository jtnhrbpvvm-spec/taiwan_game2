// 台股輪播看盤書籤（電腦兩排跑馬燈，手機單排翻頁）
// 用法：書籤網址 javascript:import('https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/kanpan.js?v='+Date.now())
// 點輪播的股票或左邊的加權指數會跳出 K 線圖（要有設富果金鑰的轉接站）。
// 再點一次書籤會關閉。自選股可在 ⚙ 設定；沒設定時顯示上市成交量前 10 名。
// 報價來源在 ⚙ 二選一：用網址（內建的轉接站，手機電腦都能用）或用電腦程式（start.bat）。專屬書籤可以帶自己的轉接站網址。
(function () {
  "use strict";
  const ID = "kanpan-ticker-host";
  const old = document.getElementById(ID);
  if (old) { old.__kanpanStop && old.__kanpanStop(); old.remove(); return; }

  const LOCAL = "http://localhost:8787";
  const WORKER = "https://kanpan-quote.s8gh6n2fyj.workers.dev";   // 內建的轉接站，要有通行碼才能用；設定畫面不顯示
  const MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("kanpan." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("kanpan." + k, JSON.stringify(v)); } catch (e) {} },
  };
  // 專屬書籤可以帶自選股：javascript:(window.KANPAN={codes:'2330,2317'},import(...))
  const preset = (window.KANPAN && window.KANPAN.codes) || "";
  const presetWorker = (window.KANPAN && window.KANPAN.worker) || "";
  const presetKey = (window.KANPAN && window.KANPAN.key) || "";
  const presetUse = (window.KANPAN && window.KANPAN.use) || "";   // use:'local'＝電腦版書籤，直接用 start.bat
  try { delete window.KANPAN; } catch (e) {}
  let cfg = {
    codes: preset ? String(preset) : LS.get("codes", ""),
    sec: LS.get("sec", 5),
    pos: LS.get("pos", "bottom"),
    speed: LS.get("speed", 50),
    stay: Math.min(10, Math.max(5, +LS.get("stay", 5) || 5)),   // 手機翻頁：每頁停幾秒
    worker: cleanWorker(presetWorker) || cleanWorker(LS.get("worker", "")) || WORKER,
    fut: LS.get("fut", false) === true,      // 用網址時，另外用電腦程式抓台指期
    use: !MOBILE && (presetUse === "local" || LS.get("use", "web") === "local") ? "local" : "web",
    key: cleanKey(presetKey) || LS.get("key", ""),
  };
  if (cleanWorker(presetWorker)) LS.set("worker", cfg.worker);
  if (cleanKey(presetKey)) LS.set("key", cfg.key);
  if (presetUse === "local" && !MOBILE) LS.set("use", "local");
  let keyBad = false;       // 轉接站回 401（通行碼不對或沒填）
  let workerErr = "";       // 轉接站回的錯誤說明（例如富果金鑰無效）
  let src = "";             // "fugle"：轉接站改用富果行情
  let minSec = 0;           // 富果免費方案有次數上限，轉接站會告訴書籤最快幾秒更新一次
  let hot = false;          // 抓不到成交量排行時，改用內建熱門股
  let mode = null;          // "worker" | "local" | "direct"
  let timer = null, top20 = null, top20At = 0;
  let items = [];           // 目前顯示的股票資料
  let listKey = "";

  let alerts = LS.get("alerts", []);   // 到價提醒，格式見下面「到價提醒」
  if (!Array.isArray(alerts)) alerts = [];
  let names = {};           // 代號 -> 名稱
  const MAX_PICK = 24;      // 轉接站一次最多查 25 檔（含加權指數）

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
    // 證交所網站不允許其他網站直接讀取：問轉接站或本機小程式（看設定勾哪個），直連留著當最後備用
    const all = [];
    all.push(cfg.use === "web" ? ["worker", cfg.worker + path] : ["local", LOCAL + path], ["direct", direct]);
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
        if (j && j.msgArray) src = j.src === "fugle" ? "fugle" : "";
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
  // 期貨、單檔報價用：失敗不影響主畫面的狀態
  async function getAux(path, web = cfg.use === "web") {
    const opt = { cache: "no-store", credentials: "omit" };
    if (web && cfg.key) opt.headers = { "X-Kanpan-Key": cfg.key };
    const r = await fetch((web ? cfg.worker : LOCAL) + path, opt);
    let j = null;
    try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j) throw new Error(String((j && j.error) || "HTTP " + r.status).slice(0, 120));
    return j;
  }
  // 富果免費方案沒有成交量排行，證交所又擋轉接站時，改用這些熱門股
  const HOT = ["2330", "2317", "2454", "2303", "2603", "2409", "3481", "2891", "2882", "0050"];
  let top20Fail = 0;
  async function getTop20() {
    if (top20 && Date.now() - top20At < 30 * 60 * 1000) return top20;
    if (top20Fail && Date.now() - top20Fail < 10 * 60 * 1000) throw new Error("排行暫時抓不到");
    const j = await getJSON("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX20?response=json", "/api/top20");
    top20 = (j.data || []).map(r => String(r[1]).trim()).filter(Boolean);
    for (const r of j.data || []) names[String(r[1]).trim()] = String(r[2] || "").trim();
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
    // 提醒只看真的成交價，不看委買價
    const deal = Number.isFinite(num(r.z)) ? num(r.z) : num(r.pz);
    return { code: r.c, name: r.n, last, deal, chg, pct: prev ? chg / prev * 100 : NaN, vol: num(r.v) };
  }
  function parseCodes(s) {
    return String(s || "").toUpperCase().split(/[\s,，、;；]+/).filter(c => /^[0-9A-Z]{4,6}$/.test(c));
  }
  const px = {};            // 代號 -> 最新報價（含沒顯示在跑馬燈、只為了提醒而抓的）
  const isStock = c => c !== "t00" && c !== "TXF";
  // 有設提醒但不在跑馬燈清單的股票也要一起抓；一次最多 24 檔
  function watchExtra(codes) {
    return alerts.filter(a => isStock(a.code) && ((a.hi && !a.hiDone) || (a.lo && !a.loDone)) && !codes.includes(a.code))
      .map(a => a.code).slice(0, Math.max(0, MAX_PICK - codes.length));
  }
  async function quotes(codes) {
    const j = await mis(["tse_t00.tw", ...codes.map(c => `tse_${c}.tw|otc_${c}.tw`)].join("|"));
    setMinSec(+j.minSec || 0);
    const map = {};
    for (const r of j.msgArray || []) map[r.c] = px[r.c] = quote(r);
    return map;
  }
  async function loadAll() {
    if (window.KANPAN_DEMO) { const d = demoData(); for (const q of d.list) px[q.code] = q; px.t00 = d.idx; return d; }
    const codes = parseCodes(cfg.codes);
    let idx = null, list = [];
    if (codes.length) {
      const map = await quotes([...codes, ...watchExtra(codes)]);
      idx = map.t00 || null;
      list = codes.map(c => map[c] || { code: c, name: c, last: NaN, chg: NaN, pct: NaN, missing: true });
    } else {
      let t;
      try { t = await getTop20(); hot = false; top20Fail = 0; } catch (e) { if (keyBad) throw e; t = HOT; hot = true; top20Fail = Date.now(); }
      const ex = watchExtra([]);      // 提醒優先，排行放後面
      const map = await quotes([...new Set([...ex, ...t])].slice(0, MAX_PICK));
      idx = map.t00 || null;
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
      return { code, name, last: l, deal: l, chg: l - prev, pct: (l - prev) / prev * 100 };
    });
    return { idx: { code: "t00", name: "加權指數", last: 36814.39, deal: 36814.39, chg: -2065.73, pct: -5.31 }, list, demo: true };
  }

  // ---------- 台指期（日盤 08:45～13:45、夜盤 15:00～隔天 05:00） ----------
  // 期交所行情網站不接受 Cloudflare 的連線，所以期貨只能靠電腦上的 start.bat 抓，手機不能用
  const futOn = () => !!window.KANPAN_DEMO || (!MOBILE && (cfg.use === "local" || cfg.fut));
  let fut = null;           // { sym: 近月合約（例如 TXFL6）, night }
  let futAt = 0, futBusy = false;
  function taipeiNow() {
    const d = new Date(Date.now() + 8 * 3600000);
    return { wd: d.getUTCDay(), m: d.getUTCHours() * 60 + d.getUTCMinutes(), y: d.getUTCFullYear() };
  }
  function futSession() {
    const { wd, m } = taipeiNow(), week = wd >= 1 && wd <= 5;
    const day = week && m >= 525 && m < 900;    // 08:45 起看日盤，15:00 起看夜盤
    return { night: !day, open: (week && ((m >= 525 && m <= 826) || m >= 900)) || (wd >= 2 && wd <= 6 && m <= 301) };
  }
  // 近月合約：TXF + 月份 A～L + 年尾數 + -F（日盤）或 -M（夜盤）
  function nearMonth(list) {
    const y = taipeiNow().y % 10;
    return (list || []).map(r => ({ r, m: /^TXF([A-L])(\d)-[FM]$/.exec(r.SymbolID || "") })).filter(x => x.m)
      .map(x => ({ r: x.r, o: (+x.m[2] - y + 10) % 10 * 12 + x.m[1].charCodeAt(0) })).sort((a, b) => a.o - b.o).map(x => x.r)[0];
  }
  async function loadFut(force) {
    const s = futSession(), on = futOn();
    $(".fut").style.display = on ? "" : "none";
    if (!on) { fut = null; delete px.TXF; return; }
    // 收盤後一分鐘看一次就好
    if (futBusy || (!force && fut && fut.night === s.night && !s.open && Date.now() - futAt < 60000)) return;
    futBusy = true;
    try {
      let last, ref, sym;
      if (window.KANPAN_DEMO) { sym = "TXFL6"; ref = 36522; last = Math.round(37301 + (Math.random() - 0.5) * 60); }
      else {
        const j = await getAux(`/api/taifex?market=${s.night ? 1 : 0}&cid=TXF`, false), r = nearMonth(j.RtData && j.RtData.QuoteList);
        if (!r) throw new Error("沒有報價");
        sym = r.SymbolID.split("-")[0]; last = num(r.CLastPrice); ref = num(r.CRefPrice);
      }
      const chg = last - ref;
      fut = { sym, night: s.night };
      futAt = Date.now();
      px.TXF = { code: "TXF", name: s.night ? "台指夜盤" : "台指日盤", last, deal: last, chg, pct: ref ? chg / ref * 100 : NaN };
      const v = $(".fut");
      v.className = "v fut " + cls(chg);
      v.textContent = `${s.night ? "台指夜" : "台指日"} ${fmt(last, 0)} ${arrow(chg)}${fmt(Math.abs(chg), 0)}`;
      checkAlerts();
    } catch (e) {
      // 超過一分鐘都抓不到才清掉，避免舊價格被當成現價
      if (Date.now() - futAt > 60000) { $(".fut").className = "v fut flat"; $(".fut").textContent = (s.night ? "台指夜" : "台指日") + " --"; delete px.TXF; }
    } finally { futBusy = false; }
  }
  // 期貨 K 線：把期交所的 1 分線併成 5 分
  async function fetchFutK(tf) {
    if (window.KANPAN_DEMO) return Object.assign(demoK("TXF", "5"), { unit: "口", ref: 36522 });
    if (!fut) await loadFut(true);
    if (!fut) throw new Error("期貨資料抓不到。請確認 start.bat 的黑色視窗開著，再試一次。");
    const j = await getAux(`/api/futchart?sym=${fut.sym}-${tf === "N" ? "M" : "F"}`, false).catch(e => {
      throw new Error(e.message === "not found" ? "電腦程式是舊版，請用最新的「看盤」資料夾，關掉黑色視窗再重新點 start.bat。" : "期貨資料抓不到：" + e.message);
    });
    const d = j.RtData || {}, start = tf === "N" ? 900 : 525, len = tf === "N" ? 840 : 300, bars = [];
    const date = String((d.Quote && d.Quote.CDate) || "").replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
    for (const [t, o, h, l, c, v] of d.Ticks || []) {
      // 時間是那一分鐘的結束點；最後一筆可能寫成 046000
      const off = Math.min(len, Math.max(1, (+t.slice(0, 2) * 60 + +t.slice(2, 4) - start + 1440) % 1440)), b = Math.floor((off - 1) / 5);
      const at = (start + b * 5) % 1440, last = bars[bars.length - 1], hi = num(h), lo = num(l), cl = num(c), op = num(o), vol = num(v) || 0;
      if (![op, hi, lo, cl].every(Number.isFinite)) continue;
      if (last && last.b === b) { last.r[2] = Math.max(last.r[2], hi); last.r[3] = Math.min(last.r[3], lo); last.r[4] = cl; last.r[5] += vol; }
      else bars.push({ b, r: [`${date}T${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}:00`, op, hi, lo, cl, vol] });
    }
    if (!bars.length) throw new Error(tf === "N" ? "夜盤還沒有成交資料" : "日盤還沒有成交資料");
    return { code: "TXF", tf, unit: "口", ref: num(d.Quote && d.Quote.CRefPrice), rows: bars.map(x => x.r) };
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
    .left { flex: 0 0 auto; display: flex; flex-direction: column; justify-content: center; padding: 2px 12px;
      border-right: 1px solid #333; min-width: 150px; white-space: nowrap; }
    .left .t { font-size: 12px; color: #8b98a5; }
    .left .v { font-size: 14px; font-weight: bold; font-variant-numeric: tabular-nums; }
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
      .bar .left { min-width: 0; padding: 2px 8px; }
      .bar .left .t { font-size: 11px; } .bar .left .v { font-size: 13px; }
      .bar { font-size: 14px; }
      .bar .btns { padding: 0 2px; gap: 0; display: grid; grid-template-rows: 1fr 1fr; grid-auto-flow: column; justify-items: center; }
      .bar .btns button { padding: 3px 4px; font-size: 14px; }
      .panel { left: 8px; right: 8px; width: auto; }
      .kw .box .tabs { gap: 5px; } .kw .box .tabs button { padding: 5px 9px; }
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
    .use { display: flex; gap: 20px; }
    .panel .use label { display: inline-flex; align-items: center; gap: 6px; margin: 2px 0; padding: 4px 0; color: #e6edf3; font-size: 14px; cursor: pointer; }
    .panel .use input { width: 18px; height: 18px; margin: 0; padding: 0; accent-color: #c7a45f; cursor: pointer; }
    .panel .use label:has(:disabled) { color: #66727e; cursor: default; }
    .f-key { -webkit-text-security: disc; }
    .pick { pointer-events: auto; position: fixed; inset: 0; display: none; align-items: center; justify-content: center;
      background: rgba(0,0,0,.6); font: 15px/1.5 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif; color: #e6edf3; }
    .pick.show { display: flex; }
    .pick .box { box-sizing: border-box; display: flex; flex-direction: column; width: min(520px, calc(100vw - 16px));
      height: min(640px, calc(100vh - 24px)); height: min(640px, calc(100dvh - 24px)); background: #182029;
      border: 1px solid #3a4654; border-radius: 10px; overflow: hidden; }
    .pick .hd { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #2c3744; }
    .pick .hd b { flex: 1 1 auto; } .pick .hd button { padding: 6px 10px; } .pick .back { color: #c7a45f; }
    .pick .q { box-sizing: border-box; margin: 10px 12px 0; padding: 8px 10px; background: #0f1419; color: #e6edf3;
      border: 1px solid #3a4654; border-radius: 6px; font: inherit; font-size: 16px; }
    .pick .ls { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: grid;
      grid-template-columns: repeat(auto-fill, minmax(145px, 1fr)); gap: 8px; align-content: start; grid-auto-rows: max-content; color-scheme: dark; }
    .pick .ls button { box-sizing: border-box; min-height: 44px; line-height: 1.35; padding: 6px 10px; background: #26303b; color: #e6edf3;
      border: 1px solid transparent; border-radius: 6px; font-size: 15px; display: flex; align-items: center; gap: 6px; }
    .pick .ls button:hover { border-color: #c7a45f; }
    .pick .ls button .nm { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; } .pick .ls small { color: #8b98a5; font-size: 12px; }
    .pick .ls button.on { background: #3a3220; border-color: #c7a45f; } .pick .ls button.on::after { content: "✓"; color: #c7a45f; }
    .pick .ls .none { grid-column: 1 / -1; color: #8b98a5; }
    .pick .ft { border-top: 1px solid #2c3744; padding: 8px 12px; display: flex; align-items: flex-end; gap: 10px; }
    .pick .sel { flex: 1 1 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; max-height: 92px; overflow-y: auto; font-size: 13px; color: #8b98a5; }
    .pick .sel button { background: #26303b; color: #e6edf3; font-size: 13px; padding: 4px 8px; }
    .pick .sel .warn { color: #f5a524; flex: 1 0 100%; }
    .pick .done { flex: 0 0 auto; background: #c7a45f; color: #111; padding: 8px 16px; }
    .pick button:focus-visible, .kw button:focus-visible { outline: 2px solid #c7a45f; outline-offset: -2px; }
    .left, .it[data-c] { cursor: pointer; }
    .dlg { pointer-events: auto; position: fixed; inset: 0; z-index: 6; display: none; align-items: center; justify-content: center; padding: 16px;
      background: rgba(0,0,0,.6); font: 16px/1.6 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif; color: #e6edf3; }
    .dlg.show { display: flex; }
    .dlg .box { box-sizing: border-box; width: min(340px, 100%); padding: 18px 20px 16px; background: #182029; border: 1px solid #3a4654; border-radius: 10px; }
    .dlg small { color: #8b98a5; font-size: 13px; }
    .dlg .act { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }
    .dlg .act > * { padding: 7px 18px; border-radius: 5px; font-size: 15px; text-decoration: none; cursor: pointer; }
    .dlg .n-no { background: #26303b; color: #e6edf3; } .dlg .n-go { background: #c7a45f; color: #111; }
    .dlg .act > :focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .ring { flex: 1 1 auto; min-width: 0; display: none; align-items: center; gap: 12px; min-height: 53px; padding: 0 12px; color: #fff; }
    .ring .rt { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 12px;
      cursor: pointer; font-variant-numeric: tabular-nums; }
    .ring .rt b { font-size: 20px; } .ring .rt span { font-size: 15px; }
    .ring button { flex: 0 0 auto; background: #fff; color: #111; padding: 6px 14px; font-size: 15px; }
    .ring button:hover { background: #e6edf3; color: #111; }
    /* 手機：只有一排，停幾秒後往上翻到下一頁 */
    .bar.flip .rows { perspective: 500px; min-height: 42px; touch-action: none; }
    .bar.flip .row { display: none; }
    .pg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: space-around; gap: 10px; padding: 0 10px;
      white-space: nowrap; backface-visibility: hidden; }
    /* 直拿手機寬度不夠：名稱在上、價格在下，名稱才不會被切掉 */
    .pg .it { padding: 0; min-width: 0; max-width: 100%; display: grid; grid-template-columns: auto auto; justify-content: center; column-gap: 6px; line-height: 1.35; font-size: 14px; }
    .pg .it .n { grid-column: 1 / -1; text-align: center; overflow: hidden; text-overflow: ellipsis; }
    .pg.in-up { animation: pgin .5s ease-out; } .pg.out-up { animation: pgout .5s ease-in forwards; }
    .pg.in-down { animation: pgout .5s ease-out reverse; } .pg.out-down { animation: pgin .5s ease-in reverse forwards; }
    @keyframes pgin { from { transform: translateY(100%) rotateX(-85deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @keyframes pgout { from { transform: none; opacity: 1; } to { transform: translateY(-100%) rotateX(85deg); opacity: .2; } }
    @media (prefers-reduced-motion: reduce) { .pg { animation: none !important; } .pg.out-up, .pg.out-down { display: none; } }
    .bar.flip .left { min-width: 0; padding: 2px 8px; }
    .bar.ringing .left, .bar.ringing .rows { display: none; }
    .bar.ringing .ring { display: flex; }
    .wrap.ringing { position: relative; z-index: 5; }
    .ring.hi { background: #c81e1e; animation: fhi 1s steps(1) infinite; } .ring.lo { background: #0b7a43; animation: flo 1s steps(1) infinite; }
    @keyframes fhi { 0% { background: #c81e1e; } 50% { background: #5c0c0c; } }
    @keyframes flo { 0% { background: #0b7a43; } 50% { background: #053d21; } }
    @media (prefers-reduced-motion: reduce) { .ring.hi, .ring.lo { animation: none; } }
    .b-bell.on { color: #c7a45f; }
    .al .two { display: flex; gap: 10px; } .al .two > div { flex: 1 1 0; min-width: 0; }
    .al .err { color: #f5a524; font-size: 13px; margin-top: 8px; } .al .err:empty { display: none; }
    .al .lst { margin-top: 10px; border-top: 1px solid #2c3744; max-height: 180px; overflow-y: auto; }
    .al .lst > div { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #25303b; }
    .al .lst .w { flex: 1 1 auto; min-width: 0; line-height: 1.45; cursor: pointer; } .al .lst small { color: #8b98a5; font-size: 12px; display: block; }
    .al .lst button { background: #26303b; color: #e6edf3; font-size: 13px; padding: 4px 8px; }
    .al .empty { padding: 8px 0; color: #8b98a5; font-size: 13px; }
    .it:hover .n, .left .v:hover { text-decoration: underline; }
    .kw { pointer-events: auto; position: fixed; inset: 0; display: none; align-items: center; justify-content: center;
      background: rgba(0,0,0,.6); font: 14px/1.5 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif; color: #e6edf3; }
    .kw.show { display: flex; }
    .kw .box { box-sizing: border-box; display: flex; flex-direction: column; width: min(960px, calc(100vw - 16px));
      height: min(600px, calc(100vh - 24px)); height: min(600px, calc(100dvh - 24px)); background: #182029;
      border: 1px solid #3a4654; border-radius: 10px; overflow: hidden; }
    .kw .hd { display: flex; align-items: center; gap: 10px; padding: 8px 12px 4px; }
    .kw .kt { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; font-variant-numeric: tabular-nums; }
    .kw .kt b { font-size: 17px; } .kw .kt small { color: #8b98a5; font-size: 13px; } .kw .kt .pr { font-size: 17px; font-weight: bold; }
    .kw .hd button { padding: 6px 10px; }
    .kw .tabs { display: flex; gap: 6px; padding: 4px 12px; }
    .kw .tabs button { white-space: nowrap; background: #26303b; color: #e6edf3; padding: 5px 12px; font-size: 14px; border: 1px solid transparent; }
    .kw .tabs button.on { border-color: #c7a45f; color: #f0d9a8; } .kw .tabs .z { margin-left: auto; } .kw .tabs .z ~ .z { margin-left: 0; }
    .kw .rd, .kw .ma { display: flex; flex-wrap: wrap; gap: 0 12px; padding: 2px 12px; font-size: 13px; color: #b4bec9; font-variant-numeric: tabular-nums; min-height: 20px; }
    .kw .ma i { display: inline-block; width: 12px; height: 3px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
    .kw .cv { position: relative; flex: 1 1 auto; min-height: 0; margin: 4px 0 0; }
    .kw canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: crosshair; outline: none; }
    .kw .km { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; padding: 20px; text-align: center; color: #f5a524; pointer-events: none; }
    .kw .km.show { display: flex; }
    .kw .kf { padding: 4px 12px 8px; font-size: 12px; color: #8b98a5; }
  </style>
  <div class="wrap">
  <div class="msgbox"><span class="mt"></span><a class="ml" target="_blank" rel="noopener" href="https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/%E6%9E%B6%E8%A8%AD%E8%BD%89%E6%8E%A5%E7%AB%99.html">架設自己的轉接站 →</a><button class="mx" title="收起訊息">收起</button></div>
  <div class="bar">
    <div class="left" title="點加權或台指期看 K 線圖"><span class="t"><span class="dot"></span><span class="src">連線中…</span></span><span class="v idx">加權 --</span><span class="v fut" style="display:none">台指 --</span></div>
    <div class="rows"><div class="row"><div class="track"></div></div><div class="row"><div class="track"></div></div></div>
    <div class="ring" role="alert"><div class="rt" title="看 K 線圖"></div><button class="ack">知道了</button></div>
    <div class="btns">
      <button class="b-bell" title="到價提醒">🔔</button>
      <button class="b-pause" title="暫停／繼續輪播">⏸</button>
      <button class="b-pos" title="移到畫面上方／下方">⇅</button>
      <button class="b-set" title="設定">⚙</button>
      <button class="b-close" title="關閉（再點一次書籤也會關閉）">✕</button>
    </div>
  </div>
  </div>
  <div class="panel">
    <b>看盤設定</b>
    <label>自選股代號（點一下欄位可依類型挑選；留空＝上市成交量前 10 名）</label>
    <input class="f-codes" placeholder="點這裡挑選，例如：2330, 2317, 0050" autocomplete="off">
    <label>更新頻率</label>
    <select class="f-sec"><option value="5">5 秒</option><option value="10">10 秒</option><option value="30">30 秒</option></select>
    <label>報價來源（勾一個）</label>
    <div class="use"><label><input type="checkbox" class="u-web"> 用網址</label><label><input type="checkbox" class="u-local"> 用電腦程式</label></div>
    <div class="hint u-hint"></div>
    <div class="use f-futbox"><label><input type="checkbox" class="f-fut"> 加看台指期日夜盤（要開 start.bat）</label></div>
    <div class="f-keybox"><label>通行碼</label>
    <input class="f-key" placeholder="請輸入通行碼" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="f-speedbox"><label>輪播速度</label>
    <select class="f-speed"><option value="30">慢</option><option value="50">中</option><option value="80">快</option></select></div>
    <div class="f-staybox"><label>每頁停留（往上翻到下一頁）</label>
    <select class="f-stay">${[5, 6, 7, 8, 9, 10].map(n => `<option value="${n}">${n} 秒</option>`).join("")}</select></div>
    <div class="hint" style="margin-top:8px">設定會記在目前這個網站；換到別的網站要重新設定一次。</div>
    <div class="act"><button class="b-cancel">取消</button><button class="pri b-save">儲存</button></div>
  </div>
  <div class="panel al">
    <b>到價提醒</b>
    <label>股票</label>
    <select class="a-code"></select>
    <div class="hint a-now"></div>
    <div class="two"><div><label>上限（漲到就提醒）</label><input class="a-hi" inputmode="decimal" autocomplete="off" placeholder="不設就留空"></div>
      <div><label>下限（跌到就提醒）</label><input class="a-lo" inputmode="decimal" autocomplete="off" placeholder="不設就留空"></div></div>
    <div class="err"></div>
    <div class="act"><button class="a-close">關閉</button><button class="pri a-save">儲存提醒</button></div>
    <div class="lst"></div>
    <div class="hint" style="margin-top:8px">要開著這個網頁和輪播才會提醒。提醒只記在目前這個網站。</div>
  </div>
  <div class="pick" role="dialog" aria-label="挑選自選股"><div class="box">
    <div class="hd"><button class="back">← 類型</button><b class="ti"></b><button class="px" title="關閉">✕</button></div>
    <input class="q" placeholder="搜尋代號或名稱" autocomplete="off" autocapitalize="off" spellcheck="false">
    <div class="ls"></div>
    <div class="ft"><div class="sel"></div><button class="done">完成</button></div>
  </div></div>
  <div class="dlg" role="alertdialog" aria-label="看夜盤"><div class="box">
    <div>即將連結到雅虎股票觀看夜盤</div><small>會開新分頁，這個網頁和輪播會留著。</small>
    <div class="act"><button class="n-no">取消</button><a class="n-go" target="_blank" rel="noopener noreferrer" href="https://tw.stock.yahoo.com/future/WTX%26">前往</a></div>
  </div></div>
  <div class="kw" role="dialog" aria-label="K 線圖"><div class="box">
    <div class="hd"><div class="kt"></div><button class="kx" title="關閉">✕</button></div>
    <div class="tabs"><button data-tf="N">夜盤</button><button data-tf="F">日盤</button><button data-tf="5">當日</button><button data-tf="D">日</button><button data-tf="W">週</button><button data-tf="M">月</button><button class="b-night" title="到雅虎股市看台指期夜盤">夜盤 ↗</button>
      <button class="z" data-z="0.7" title="放大">＋</button><button class="z" data-z="1.43" title="縮小">－</button></div>
    <div class="rd"></div><div class="ma"></div>
    <div class="cv"><canvas tabindex="0" aria-label="K 線圖，左右鍵可移動查看每一根"></canvas><div class="km"></div></div>
    <div class="kf"></div>
  </div></div>`;
  const $ = s => root.querySelector(s);
  const tracks = [...root.querySelectorAll(".track")];

  function place() {
    host.style.top = cfg.pos === "top" ? "0" : "";
    host.style.bottom = cfg.pos === "bottom" ? "0" : "";
    $(".wrap").classList.toggle("bottom", cfg.pos === "bottom");
    root.querySelectorAll(".panel").forEach(p => {
      p.style.top = cfg.pos === "top" ? "62px" : "";
      p.style.bottom = cfg.pos === "bottom" ? "62px" : "";
    });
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
  // ---------- 手機單排翻頁 ----------
  const FLIP = MOBILE;
  let pages = [], pageAt = 0, flipTimer = null;
  function pageHTML(i) { return (pages[i] || []).map(itemHTML).join(""); }
  function fillAll() {
    const byCode = {};
    for (const q of items) byCode[q.code] = q;
    root.querySelectorAll(".it").forEach(el => { const q = byCode[el.dataset.c]; if (q) fill(el, q); });
  }
  // 依寬度決定一頁放幾檔：直拿手機通常一檔，橫拿會多幾檔
  function paginate() {
    const per = Math.max(1, Math.floor(($(".rows").clientWidth - 10) / 200)), keep = pages[pageAt] && pages[pageAt][0].code;
    pages = [];
    for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
    pageAt = Math.max(0, pages.findIndex(p => p.some(q => q.code === keep)));
    root.querySelectorAll(".pg").forEach(el => el.remove());
    if (!pages.length) return;
    const el = document.createElement("div");
    el.className = "pg"; el.innerHTML = pageHTML(pageAt);
    $(".rows").appendChild(el);
    fillAll(); startFlip();
  }
  function flipTo(step) {
    if (pages.length < 2) return;
    pageAt = (pageAt + step + pages.length) % pages.length;
    const dir = step > 0 ? "up" : "down";
    root.querySelectorAll(".pg").forEach(old => {
      if (/out-/.test(old.className)) return old.remove();   // 連續滑動時，上一張還沒翻完就直接拿掉
      old.className = "pg out-" + dir;
      setTimeout(() => old.remove(), 480);
    });
    const el = document.createElement("div");
    el.className = "pg in-" + dir; el.innerHTML = pageHTML(pageAt);
    $(".rows").appendChild(el);
    fillAll();
  }
  function startFlip() {
    clearInterval(flipTimer);
    flipTimer = setInterval(() => { if (!document.hidden && !$(".bar").classList.contains("paused")) flipTo(1); }, cfg.stay * 1000);
  }
  function render() {
    const key = items.map(q => q.code).join(",");
    if (FLIP) {
      if (key !== listKey) { listKey = key; paginate(); } else fillAll();
      return;
    }
    const halves = [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)];
    if (key !== listKey) {
      listKey = key;
      halves.forEach((h, i) => {
        const html = h.map(itemHTML).join("");
        tracks[i].innerHTML = html + html; // 兩份接起來做無縫輪播
      });
      requestAnimationFrame(setSpeed);
    }
    fillAll();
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
    root.querySelectorAll(".pg").forEach(el => el.remove()); pages = [];
    listKey = "";
  }

  async function refresh() {
    try {
      const { idx, list, demo } = await loadAll();
      if (!listKey) tracks.forEach(t => (t.style.animation = ""));
      $(".msgbox").classList.remove("show");
      items = list;
      checkAlerts();
      if (!items.length) showMsg("目前沒有可顯示的股票，請按 ⚙ 檢查代號。");
      else render();
      if (idx) {
        const v = $(".idx");
        v.className = "v idx " + cls(idx.chg);
        const dp = FLIP ? 0 : 2;       // 手機空間小，不顯示小數
        v.textContent = `${FLIP ? "" : "加權 "}${fmt(idx.last, dp)} ${arrow(idx.chg)}${fmt(Math.abs(idx.chg), dp)}`;
      }
      const t = new Date().toLocaleTimeString("zh-TW", { hour12: false, timeZone: "Asia/Taipei" });
      const via = mode === "worker" ? (src === "fugle" ? "富果" : "雲端") : mode === "local" ? "本機" : "";
      const what = parseCodes(cfg.codes).length ? "自選股" : hot ? "熱門股" : "成交量前10";
      if (FLIP) setStatus(true, "加權 " + (demo ? "示範" : t));
      else setStatus(true, demo ? "示範資料（非真實報價）" : `${what}・${via ? via + "・" : ""}${t}`);
    } catch (e) {
      if (keyBad) {
        setStatus(false, cfg.key ? "通行碼不對" : "需要通行碼");
        showMsg(cfg.key
          ? "抓不到報價：通行碼不對，轉接站拒絕了這組通行碼。請按 ⚙ 確認「通行碼」有沒有打錯（大小寫要一樣），或向轉接站主人確認這組碼還能不能用。"
          : "抓不到報價：這個轉接站需要通行碼。請按 ⚙ 在「通行碼」欄填入通行碼，再按儲存。", !cfg.key);
        return;
      }
      setStatus(false, "抓不到報價");
      if (!items.length && workerErr && mode === null && cfg.use === "web") {
        showMsg("抓不到報價：轉接站回報「" + workerErr + "」。" + (/富果/.test(workerErr) ? "請確認在 Cloudflare 設定的 FUGLE_API_KEY 是富果行情 API 的金鑰，而且沒有過期。" : "請稍後再試。"));
      } else if (!items.length) {
        showMsg(cfg.use === "web"
          ? "抓不到報價：轉接站沒有回應，請稍後再試。少數網站（例如 GitHub）會擋書籤，換個網站試試。" + (MOBILE ? "" : "也可以按 ⚙ 改勾「用電腦程式」。")
          : "抓不到報價：請點兩下「看盤」資料夾裡的 start.bat 並保持黑色視窗開著（Chrome 問是否允許存取這部裝置上的服務時請按「允許」），或按 ⚙ 改勾「用網址」。");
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

  $(".bar").classList.toggle("flip", FLIP);
  $(".f-speedbox").style.display = FLIP ? "none" : "";
  $(".f-staybox").style.display = FLIP ? "" : "none";

  // ---------- 按鈕 ----------
  // 兩個來源只能勾一個
  function setUse(u) {
    $(".u-web").checked = u === "web"; $(".u-local").checked = u === "local";
    $(".u-local").disabled = MOBILE;
    $(".f-keybox").style.display = u === "web" ? "" : "none";
    $(".f-futbox").style.display = u === "web" && !MOBILE ? "" : "none";
    $(".u-hint").textContent = u === "local" ? "要先點兩下「看盤」資料夾裡的 start.bat，並保持黑色視窗開著。股票 K 線圖還是用網址抓。" : MOBILE ? "手機不能用電腦程式。看夜盤請點「加權」，再按「夜盤」。" : "";
  }
  $(".u-web").onchange = () => setUse("web");
  $(".u-local").onchange = () => setUse("local");
  // 用遮蔽樣式而不是密碼欄，瀏覽器才不會在別人的網站問要不要存密碼；不支援的瀏覽器才改用密碼欄
  if (!(window.CSS && CSS.supports("-webkit-text-security", "disc"))) $(".f-key").type = "password";
  $(".mx").onclick = () => $(".msgbox").classList.remove("show");
  $(".b-close").onclick = () => { stop(); host.remove(); };
  $(".b-pause").onclick = () => { const b = $(".bar").classList.toggle("paused"); $(".b-pause").textContent = b ? "▶" : "⏸"; };
  $(".b-pos").onclick = () => { cfg.pos = cfg.pos === "top" ? "bottom" : "top"; LS.set("pos", cfg.pos); place(); };
  $(".b-set").onclick = () => {
    $(".al").classList.remove("show");
    noList = false;
    $(".f-codes").value = cfg.codes || ""; $(".f-sec").value = String(cfg.sec); $(".f-speed").value = String(cfg.speed);
    $(".f-stay").value = String(cfg.stay);
    setUse(cfg.use); $(".f-fut").checked = cfg.fut;
    $(".f-key").value = cfg.key || "";
    $(".panel").classList.toggle("show");
  };
  $(".b-cancel").onclick = () => $(".panel").classList.remove("show");
  $(".b-save").onclick = () => {
    cfg.codes = parseCodes($(".f-codes").value).join(", ");
    cfg.sec = +$(".f-sec").value; cfg.speed = +$(".f-speed").value;
    cfg.stay = +$(".f-stay").value; LS.set("stay", cfg.stay);
    cfg.use = $(".u-local").checked ? "local" : "web"; LS.set("use", cfg.use); cfg.fut = $(".f-fut").checked; LS.set("fut", cfg.fut); mode = null; workerErr = "";
    cfg.key = cleanKey($(".f-key").value); LS.set("key", cfg.key); keyBad = false;
    LS.set("codes", cfg.codes); LS.set("sec", cfg.sec); LS.set("speed", cfg.speed);
    $(".panel").classList.remove("show");
    listKey = ""; items = [];
    schedule(); refresh(); futAt = 0; loadFut(true);
  };
  // ---------- 依類型挑選自選股 ----------
  let stocks = null;        // [{ name: 類型, list: [{ code, name, otc }] }]
  let cat = null;           // 目前點進去的類型，null＝類型清單
  let noList = false;       // 清單讀不到，改成直接打字
  let full = false;         // 剛剛因為超過上限而沒加進去
  async function loadStocks() {
    if (stocks) return;
    // 清單和 kanpan.js 放在同一個資料夾；網址帶日期，每天最多重抓一次
    const m = await import(new URL("stocks.js?d=" + new Date().toISOString().slice(0, 10), import.meta.url).href);
    stocks = m.cats.map(([name, s]) => ({ name, list: s.split("|").map(x => {
      const otc = x.endsWith(" 櫃"), i = x.indexOf(" ");
      return { code: x.slice(0, i), name: x.slice(i + 1, otc ? -2 : undefined), otc };
    }) }));
    for (const c of stocks) for (const s of c.list) names[s.code] = s.name;
  }
  const picked = () => [...new Set(parseCodes($(".f-codes").value))];
  function drawSel() {
    const p = picked();
    $(".sel").innerHTML = (full || p.length > MAX_PICK ? `<span class="warn">最多選 ${MAX_PICK} 檔，請先移除幾檔。</span>` : "")
      + (p.length ? `<span>已選 ${p.length} 檔（點一下移除）</span>` + p.map(c => `<button data-c="${esc(c)}">${esc(names[c] || c)} ✕</button>`).join("") : "<span>還沒選股票</span>");
    root.querySelectorAll(".ls button[data-c]").forEach(b => {
      const on = p.includes(b.dataset.c);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
  }
  function drawList() {
    const q = $(".q").value.trim().toUpperCase(), ls = $(".ls");
    $(".back").style.display = cat || q ? "" : "none";
    $(".ti").textContent = q ? "搜尋結果" : cat ? cat.name : "選擇股票類型";
    ls.scrollTop = 0;
    if (!stocks) return;
    if (!cat && !q) {
      ls.innerHTML = stocks.map((c, i) => `<button data-i="${i}"><span class="nm">${esc(c.name)}</span><small>${c.list.length}</small></button>`).join("");
    } else {
      // 搜尋時找全部類型，代號開頭符合的排前面
      const all = q ? stocks.flatMap(c => c.list).filter(s => s.code.includes(q) || s.name.toUpperCase().includes(q))
        .sort((a, b) => b.code.startsWith(q) - a.code.startsWith(q)) : cat.list;
      ls.innerHTML = all.slice(0, 300).map(s => `<button data-c="${esc(s.code)}"><span class="nm">${esc(s.name)}<br><small>${esc(s.code)}${s.otc ? "・上櫃" : ""}</small></span></button>`).join("")
        || '<div class="none">找不到符合的股票</div>';
    }
    drawSel();
  }
  function toggle(code) {
    let p = picked();
    full = false;
    if (p.includes(code)) p = p.filter(c => c !== code);
    else if (p.length >= MAX_PICK) full = true;
    else p.push(code);
    $(".f-codes").value = p.join(", ");
    drawSel();
  }
  async function openPick() {
    cat = null; full = false; $(".q").value = "";
    $(".f-codes").blur();
    $(".pick").classList.add("show");
    if (!stocks) $(".ls").innerHTML = '<div class="none">讀取股票清單中…</div>';
    drawList(); drawSel();
    try { await loadStocks(); drawList(); }
    catch (e) { noList = true; $(".ls").innerHTML = '<div class="none">股票清單讀不到，請關掉這個視窗，直接在欄位輸入代號。</div>'; }
  }
  function closePick() {
    $(".pick").classList.remove("show");
    if (!MOBILE || noList) $(".f-codes").focus();   // 電腦可以接著直接打字；手機不跳出鍵盤
  }
  $(".f-codes").onclick = () => { if (!noList) openPick(); };
  $(".q").oninput = drawList;
  $(".back").onclick = () => { if ($(".q").value) $(".q").value = ""; else cat = null; drawList(); };
  $(".px").onclick = $(".done").onclick = closePick;
  $(".pick").onclick = e => { if (e.target === $(".pick")) closePick(); };
  $(".q").onkeydown = $(".pick").onkeydown = e => { if (e.key === "Escape") closePick(); };
  $(".ls").onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.i) { cat = stocks[+b.dataset.i]; drawList(); } else toggle(b.dataset.c);
  };
  $(".sel").onclick = e => { const b = e.target.closest("button"); if (b) toggle(b.dataset.c); };

  // ---------- 到價提醒 ----------
  // [{ code, name, hi, lo, hiDone, loDone }]，Done＝已經提醒過，要按「重新啟用」才會再提醒
  let ring = [];            // 正在響的提醒 [{ code, side }]
  const priceOf = code => px[code];
  const codeTag = code => isStock(code) ? " " + code : "";
  const pf = v => fmt(v, v >= 1000 && v % 1 === 0 ? 0 : 2);
  function saveAlerts() {
    LS.set("alerts", alerts);
    $(".b-bell").classList.toggle("on", alerts.some(a => (a.hi && !a.hiDone) || (a.lo && !a.loDone)));
  }
  function checkAlerts() {
    // 8:30～9:00 是試撮，價格不算數
    const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Taipei", hour12: false }).split(":").map(Number);
    const trial = h === 8 && m >= 30 && !window.KANPAN_DEMO;
    for (const a of alerts) {
      const q = priceOf(a.code);
      if (!q) continue;
      if (isStock(a.code)) a.name = q.name;
      if ((trial && a.code !== "TXF") || !(q.deal > 0)) continue;
      const add = side => { if (!ring.some(r => r.code === a.code && r.side === side)) ring.push({ code: a.code, side }); };
      if (a.hi && !a.hiDone && q.deal >= a.hi) add("hi");
      if (a.lo && !a.loDone && q.deal <= a.lo) add("lo");
    }
    drawRing(); drawNow();
  }
  function drawRing() {
    ring = ring.filter(r => alerts.some(a => a.code === r.code && a[r.side]));
    const r = ring[0], was = $(".bar").classList.contains("ringing");
    $(".bar").classList.toggle("ringing", !!r);
    $(".wrap").classList.toggle("ringing", !!r);
    if (!r) { if (was) { if (FLIP) paginate(); else setSpeed(); } return; }
    const a = alerts.find(x => x.code === r.code), q = priceOf(r.code), up = r.side === "hi";
    const cn = "ring " + r.side;
    if ($(".ring").className !== cn) $(".ring").className = cn;
    const html = `<b>${esc(a.name + codeTag(a.code))}</b>` + (q ? `<b>${fmt(q.last, dpOf(q.last))}</b><span>${arrow(q.chg)}${fmt(Math.abs(q.chg), dpOf(q.last))}（${fmt(Math.abs(q.pct), 2)}%）</span>` : "")
      + `<span>${up ? "▲ 到上限" : "▼ 到下限"} ${pf(a[r.side])}</span>` + (ring.length > 1 ? `<span>還有 ${ring.length - 1} 則</span>` : "");
    if ($(".rt").innerHTML !== html) $(".rt").innerHTML = html;
  }
  function drawNow() {
    if (!$(".al").classList.contains("show")) return;
    const q = priceOf($(".a-code").value);
    $(".a-now").textContent = q && Number.isFinite(q.last) ? `現在 ${fmt(q.last, dpOf(q.last))}` : "";
  }
  function fillAlert() {
    const a = alerts.find(x => x.code === $(".a-code").value);
    $(".a-hi").value = (a && a.hi) || ""; $(".a-lo").value = (a && a.lo) || "";
    $(".al .err").textContent = "";
    drawNow();
  }
  function drawAlerts() {
    const extra = watchExtra(parseCodes(cfg.codes)), codes = parseCodes(cfg.codes);
    const off = a => isStock(a.code) && !codes.includes(a.code) && !extra.includes(a.code) && ((a.hi && !a.hiDone) || (a.lo && !a.loDone));
    $(".al .lst").innerHTML = alerts.map(a => {
      const part = (v, done, t) => v ? `${t} ${pf(v)}${done ? "（已提醒）" : ""}` : "";
      return `<div data-c="${esc(a.code)}"><span class="w">${esc(a.name + codeTag(a.code))}<small>${[part(a.hi, a.hiDone, "上限"), part(a.lo, a.loDone, "下限")].filter(Boolean).join("・")}`
        + `${a.code === "TXF" && !futOn() ? "<br>沒有開台指期，不會提醒" : off(a) ? `<br>一次最多抓 ${MAX_PICK} 檔，這檔排不進去，請減少自選股` : ""}</small></span>${a.hiDone || a.loDone ? '<button data-a="re">重新啟用</button>' : ""}<button data-a="del">刪除</button></div>`;
    }).join("") || '<div class="empty">還沒有設定提醒</div>';
  }
  let hotList = [];         // 有設自選股時，另外列出的成交量前 10 名
  function fillOptions(keep) {
    const mine = [...new Set(parseCodes(cfg.codes))];
    const top = (mine.length ? hotList : items.filter(q => !q.missing).map(q => q.code)).filter(c => !mine.includes(c));
    // 設過提醒、但現在不在上面任何一組的，也要能選到
    const rest = alerts.map(a => a.code).filter(c => isStock(c) && !mine.includes(c) && !top.includes(c));
    const opt = c => {
      const q = priceOf(c), a = alerts.find(x => x.code === c), n = (q && q.name) || names[c] || (a && a.name) || "";
      return `<option value="${esc(c)}">${esc(c)}${n ? " " + esc(n) : ""}</option>`;
    };
    const group = (t, list) => list.length ? `<optgroup label="${t}">${list.map(opt).join("")}</optgroup>` : "";
    const sel = $(".a-code");
    sel.innerHTML = group("自選股", mine) + group(hot ? "熱門股" : "成交量前 10 名", top) + group("其他已設提醒", rest)
      + '<optgroup label="大盤"><option value="t00">加權指數</option>' + (futOn() ? '<option value="TXF">台指期（日盤、夜盤）</option>' : "") + '</optgroup>';
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
  }
  async function openAlerts() {
    $(".panel").classList.remove("show");
    $(".al").classList.add("show");
    fillOptions($(".a-code").value); fillAlert(); drawAlerts();
    if (!parseCodes(cfg.codes).length || hotList.length) return;
    // 排行抓不到就用內建熱門股；使用者已經在填了就不要動到輸入內容
    let list, fallback = false;
    if (window.KANPAN_DEMO) list = HOT;
    else try { list = (await getTop20()).slice(0, 10); } catch (e) { list = HOT; fallback = true; }
    try { await loadStocks(); } catch (e) {}
    hotList = list; hot = fallback;
    fillOptions($(".a-code").value);
  }
  // 選到還沒有報價的股票時，先抓一次現價
  async function pickAlert() {
    fillAlert();
    const code = $(".a-code").value;
    if (px[code] || !isStock(code) || window.KANPAN_DEMO) return;
    try {
      const j = await getAux("/api/twse?ex_ch=" + encodeURIComponent(`tse_${code}.tw|otc_${code}.tw`));
      for (const r of j.msgArray || []) if (r.c === code) px[code] = quote(r);
      drawNow();
    } catch (e) {}
  }
  $(".b-bell").onclick = () => $(".al").classList.contains("show") ? $(".al").classList.remove("show") : openAlerts();
  $(".a-close").onclick = () => $(".al").classList.remove("show");
  $(".a-code").onchange = pickAlert;
  $(".a-save").onclick = () => {
    const code = $(".a-code").value, err = t => { $(".al .err").textContent = t; };
    const read = s => { const t = $(s).value.trim().replace(/,/g, ""); return t === "" ? 0 : /^\d+(\.\d+)?$/.test(t) && +t > 0 ? +t : NaN; };
    const hi = read(".a-hi"), lo = read(".a-lo"), q = priceOf(code), now = q ? q.last : NaN;
    if (!code) return;
    if (Number.isNaN(hi) || Number.isNaN(lo)) return err("價格請填大於 0 的數字。");
    if (!hi && !lo) return err("上限和下限至少填一個。要取消提醒請按下面的「刪除」。");
    if (hi && lo && hi <= lo) return err("上限要比下限高。");
    if (hi && now >= hi) return err(`現在已經是 ${pf(now)}，上限要填比現價高的價格。`);
    if (lo && now <= lo) return err(`現在已經是 ${pf(now)}，下限要填比現價低的價格。`);
    const a = { code, name: code === "t00" ? "加權指數" : code === "TXF" ? "台指期" : (q && q.name) || names[code] || code, hi, lo };
    const i = alerts.findIndex(x => x.code === code);
    if (i >= 0) alerts[i] = a; else alerts.push(a);
    ring = ring.filter(r => r.code !== code);
    err(""); saveAlerts(); drawAlerts(); drawRing();
  };
  $(".al .lst").onclick = e => {
    const row = e.target.closest("[data-c]"), b = e.target.closest("button");
    if (!row) return;
    const code = row.dataset.c;
    if (!b) { fillOptions(code); pickAlert(); return; }
    if (b.dataset.a === "del") { alerts = alerts.filter(a => a.code !== code); fillAlert(); }
    else { const a = alerts.find(x => x.code === code); delete a.hiDone; delete a.loDone; }
    saveAlerts(); drawAlerts(); checkAlerts();
  };
  $(".ack").onclick = () => {
    const r = ring.shift(), a = r && alerts.find(x => x.code === r.code);
    if (a) a[r.side + "Done"] = true;
    saveAlerts(); drawRing();
    if ($(".al").classList.contains("show")) drawAlerts();
  };
  $(".rt").onclick = () => { const r = ring[0], a = r && alerts.find(x => x.code === r.code); if (a) openK(a.code, a.name); };
  saveAlerts();

  // ---------- K 線圖 ----------
  const UP = "#ff4d4f", DOWN = "#26c281", FLAT = "#c9d1d9";
  const MAS = [[5, "#00a5c8"], [20, "#c98500"], [60, "#8f5be8"]];   // 在深色底、色覺差異下都分得開的三色
  const TF_NAME = { 5: "5 分", D: "日", W: "週", M: "月" };
  const cv = $(".kw canvas"), ctx = cv.getContext("2d");
  let k = null;             // { code, name, tf, rows, unit, ma, n: 顯示幾根, end: 最右邊的位置, sel: 指到哪一根 }
  let kTimer = null, kSeq = 0;

  const intraday = tf => tf === "5" || tf === "N" || tf === "F";
  async function fetchK(code, tf) {
    if (code === "TXF") return fetchFutK(tf);
    if (window.KANPAN_DEMO) return demoK(code, tf);
    if (cfg.use === "local" && cfg.worker === WORKER && !cfg.key) throw new Error("電腦程式沒有股票和大盤的 K 線資料，要自己架轉接站並設定富果金鑰才看得到。");
    const opt = { cache: "no-store", credentials: "omit" };
    if (cfg.key) opt.headers = { "X-Kanpan-Key": cfg.key };
    let r, j = null;
    try { r = await fetch(`${cfg.worker}/api/kline?code=${encodeURIComponent(code)}&tf=${tf}`, opt); }
    catch (e) { throw new Error("連不上轉接站，請稍後再試。"); }
    try { j = await r.json(); } catch (e) {}
    if (r.ok && j && Array.isArray(j.rows) && j.rows.length) return j;
    const err = String((j && j.error) || "");
    throw new Error(err === "not found" ? "轉接站是舊版，還沒有 K 線功能。請到「架設轉接站」頁複製最新程式，貼到 Cloudflare 重新部署。"
      : err ? err.slice(0, 120) : "K 線資料抓不到，請稍後再試。");
  }
  // ?demo=1 用的假 K 線（不是真實報價）
  function demoK(code, tf) {
    let seed = [...code + tf].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const n = { 5: 54, D: 245, W: 156, M: 72 }[tf], step = { 5: 0.002, D: 0.016, W: 0.035, M: 0.06 }[tf], rows = [];
    let p = code === "t00" ? 30000 : code === "TXF" ? 37000 : 100;
    for (let i = 0; i < n; i++) {
      const o = p * (1 + (rnd() - 0.5) * step * 0.5), c = o * (1 + (rnd() - 0.48) * step * 2);
      const d = new Date(Date.UTC(2026, 11, 11) - (n - 1 - i) * 86400000 * { 5: 0, D: 1.45, W: 7, M: 30.44 }[tf]).toISOString().slice(0, 10);
      const m = 540 + i * 5;
      rows.push([tf === "5" ? `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00.000+08:00` : d,
        o, Math.max(o, c) * (1 + rnd() * step * 0.5), Math.min(o, c) * (1 - rnd() * step * 0.5), c, 1000 + rnd() * 9000]);
      p = c;
    }
    return { code, tf, unit: "張", rows };
  }
  function average(rows, n) {
    let sum = 0;
    return rows.map((r, i) => { sum += r[4]; if (i >= n) sum -= rows[i - n][4]; return i >= n - 1 ? sum / n : NaN; });
  }
  function kMsg(t) { $(".km").textContent = t || ""; $(".km").classList.toggle("show", !!t); }
  function openK(code, name) {
    k = { code, name, tf: LS.get("ktf", "D"), rows: [], ma: [], n: 0, end: 0, sel: -1 };
    if (!TF_NAME[k.tf]) k.tf = "D";
    if (code === "TXF") k.tf = futSession().night ? "N" : "F";
    root.querySelectorAll(".tabs [data-tf]").forEach(b => { b.style.display = /[NF]/.test(b.dataset.tf) === (code === "TXF") ? "" : "none"; });
    $(".b-night").style.display = code === "t00" ? "" : "none";
    root.querySelectorAll(".panel").forEach(p => p.classList.remove("show"));
    $(".kw").classList.add("show");
    cv.focus({ preventScroll: true });
    loadK(true);
    clearInterval(kTimer);
    kTimer = setInterval(() => { if (!document.hidden) loadK(false); }, 60000);
  }
  function closeK() { $(".kw").classList.remove("show"); clearInterval(kTimer); kSeq++; k = null; }
  async function loadK(reset) {
    const me = ++kSeq;
    if (reset) { k.rows = []; k.ma = []; k.sel = -1; kMsg("讀取 K 線中…"); drawK(); }
    root.querySelectorAll(".tabs [data-tf]").forEach(b => b.classList.toggle("on", b.dataset.tf === k.tf));
    try {
      const j = await fetchK(k.code, k.tf);
      if (me !== kSeq) return;
      const atEnd = k.end >= k.rows.length;
      k.rows = j.rows; k.unit = j.unit || "張"; k.ref = j.ref;
      k.ma = MAS.map(([n]) => average(k.rows, n));
      if (reset) k.n = Math.min(k.rows.length, cv.clientWidth < 600 ? 60 : 110);
      if (reset || atEnd) k.end = k.rows.length;
      kMsg(""); drawK();
    } catch (e) { if (me === kSeq && (reset || !k.rows.length)) kMsg(e.message); }
  }
  // 頁首、讀數列：沒指到任何一根時顯示最新一根
  function drawHead() {
    const R = k.rows, i = k.sel >= 0 && k.sel < R.length ? k.sel : R.length - 1, r = R[i];
    const isIdx = k.code === "t00", isFut = k.code === "TXF", f = v => fmt(v, isFut ? 0 : isIdx ? 2 : dpOf(v));
    let head = `<b>${esc(k.name)}</b>${isIdx ? "" : isFut ? `<small>${fut ? "近月 " + esc(fut.sym) : ""}</small>` : `<small>${esc(k.code)}</small>`}`;
    $(".rd").innerHTML = $(".ma").innerHTML = $(".kf").textContent = "";
    if (r) {
      const diff = j => j > 0 ? R[j][4] - R[j - 1][4] : NaN;
      const tag = j => { const d = diff(j); return Number.isFinite(d) ? `${arrow(d)}${f(Math.abs(d))}（${fmt(Math.abs(d) / R[j - 1][4] * 100, 2)}%）` : ""; };
      const L = R.length - 1;
      // 當日圖的漲跌要和昨收比，這裡沒有昨收，所以只顯示價格
      const dr = isFut && Number.isFinite(k.ref) ? R[L][4] - k.ref : NaN;
      const c = isFut ? cls(dr) : k.tf === "5" ? "flat" : cls(diff(L));
      head += `<span class="pr ${c}">${f(R[L][4])}</span>` + (k.tf === "D" ? `<span class="${c}">${tag(L)}</span>` : Number.isFinite(dr) ? `<span class="${c}">${arrow(dr)}${f(Math.abs(dr))}（${fmt(Math.abs(dr) / k.ref * 100, 2)}%）</span>` : "");
      const when = isFut ? r[0].slice(11, 16) : k.tf === "5" ? r[0].slice(5, 10).replace("-", "/") + " " + r[0].slice(11, 16) : r[0].replace(/-/g, "/").slice(0, k.tf === "M" ? 7 : 10);
      const vol = Number.isFinite(r[5]) && r[5] !== null ? fmt(r[5], k.unit === "億元" ? 1 : 0) + (isIdx && k.unit === "張" ? " 千股" : " " + k.unit) : "--";
      $(".rd").innerHTML = `<span>${when}</span><span>開 ${f(r[1])}</span><span>高 ${f(r[2])}</span><span>低 ${f(r[3])}</span><span>收 ${f(r[4])}</span>`
        + `<span class="${cls(diff(i))}">${tag(i)}</span><span>量 ${vol}</span>`;
      $(".ma").innerHTML = MAS.map(([n, col], m) => `<span><i style="background:${col}"></i>均 ${n}：${f(k.ma[m][i])}</span>`).join("");
      $(".kf").textContent = (window.KANPAN_DEMO ? "示範資料（非真實報價）。" : isFut ? "期交所行情，5 分 K。" : "富果行情，股價未還原權息。") + (MOBILE ? "點一下看單根，左右拖曳、兩指縮放。" : "移動滑鼠看單根，拖曳平移、滾輪縮放。");
    }
    $(".kt").innerHTML = head;
  }
  const AX = 58, BOT = 20;  // 右邊價格軸寬、下面日期軸高
  function drawK() {
    if (!k) return;
    drawHead();
    const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = k.rows;
    if (!R.length || W < 120 || H < 100) return;
    k.n = Math.max(Math.min(15, R.length), Math.min(R.length, k.n));
    k.end = Math.max(k.n, Math.min(R.length, k.end));
    const start = k.end - k.n, i0 = Math.max(0, Math.floor(start)), i1 = Math.min(R.length, Math.ceil(k.end));
    const pw = W - AX, bw = pw / k.n, x = i => (i - start + 0.5) * bw;
    const plotH = H - BOT, volH = Math.round(plotH * 0.2), top = 16, priceB = plotH - volH - 14;
    let hi = -Infinity, lo = Infinity, vm = 0, hiI = i0, loI = i0;
    for (let i = i0; i < i1; i++) {
      if (R[i][2] > hi) { hi = R[i][2]; hiI = i; }
      if (R[i][3] < lo) { lo = R[i][3]; loI = i; }
      vm = Math.max(vm, R[i][5] || 0);
    }
    const pad = (hi - lo) * 0.04 || hi * 0.01 || 1, y1 = hi + pad, y0 = lo - pad;
    const y = v => top + (y1 - v) / (y1 - y0) * (priceB - top);
    ctx.font = '12px "Microsoft JhengHei","PingFang TC",system-ui,sans-serif';
    ctx.textBaseline = "middle"; ctx.lineWidth = 1;
    // 價格格線
    const rough = (y1 - y0) / Math.max(2, Math.floor((priceB - top) / 50)), mag = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map(m => m * mag).find(v => v >= rough), dp = Math.max(0, Math.min(2, -Math.floor(Math.log10(step) + 1e-9)));
    ctx.textAlign = "left";
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
      const py = Math.round(y(v)) + 0.5;
      ctx.strokeStyle = "#25303b"; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(pw, py); ctx.stroke();
      ctx.fillStyle = "#8b98a5"; ctx.fillText(fmt(v, dp), pw + 6, py);
    }
    // 日期軸：換月／換季／換年／換小時才標
    const hour = d => d.slice(11, 13) + ":00";
    const mark = { 5: hour, N: hour, F: hour, D: d => d.slice(0, 7).replace("-", "/"), W: d => d.slice(0, 4) + "/" + String(Math.floor((+d.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, "0"), M: d => d.slice(0, 4) }[k.tf];
    ctx.textAlign = "center";
    let lastX = -99;
    for (let i = Math.max(1, i0); i < i1; i++) {
      if (mark(R[i][0]) === mark(R[i - 1][0])) continue;
      const px = x(i);
      if (px - lastX < 62 || px < 26 || px > pw - 26) continue;
      lastX = px;
      ctx.strokeStyle = "#25303b"; ctx.beginPath(); ctx.moveTo(Math.round(px) + 0.5, top); ctx.lineTo(Math.round(px) + 0.5, plotH); ctx.stroke();
      ctx.fillStyle = "#8b98a5"; ctx.fillText(mark(R[i][0]), px, plotH + BOT / 2);
    }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, plotH); ctx.clip();
    // K 棒與量
    const body = Math.max(1, Math.min(14, bw - Math.min(2, bw * 0.3)));
    for (let i = i0; i < i1; i++) {
      const [, o, h, l, c, v] = R[i], px = x(i), col = c > o ? UP : c < o ? DOWN : FLAT;
      ctx.fillStyle = col;
      ctx.fillRect(px - 0.5, y(h), 1, Math.max(1, y(l) - y(h)));
      ctx.fillRect(px - body / 2, Math.min(y(o), y(c)), body, Math.max(1, Math.abs(y(o) - y(c))));
      if (v && vm) { const vh = v / vm * volH; ctx.globalAlpha = 0.65; ctx.fillRect(px - body / 2, plotH - vh, body, vh); ctx.globalAlpha = 1; }
    }
    // 均線
    ctx.lineWidth = 2; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.rect(0, 0, pw, priceB + 4); ctx.clip();
    k.ma.forEach((a, m) => {
      ctx.strokeStyle = MAS[m][1]; ctx.beginPath();
      let on = false;
      for (let i = Math.max(0, i0 - 1); i < Math.min(R.length, i1 + 1); i++) if (Number.isFinite(a[i])) { on ? ctx.lineTo(x(i), y(a[i])) : ctx.moveTo(x(i), y(a[i])); on = true; }
      ctx.stroke();
    });
    ctx.restore();
    // 畫面內最高、最低價
    ctx.lineWidth = 1; ctx.fillStyle = "#e6edf3";
    const isIdx = k.code === "t00" || k.code === "TXF", f = v => fmt(v, k.code === "TXF" ? 0 : isIdx ? 2 : dpOf(v));
    const lab = (i, v, dy) => { const right = x(i) > pw / 2; ctx.textAlign = right ? "right" : "left"; ctx.fillText(right ? f(v) + " →" : "← " + f(v), x(i) + (right ? -3 : 3), y(v) + dy); };
    lab(hiI, hi, -4); lab(loI, lo, 6);
    const tagY = (py, text, bg, fg) => { ctx.fillStyle = bg; ctx.fillRect(pw, py - 9, AX, 18); ctx.fillStyle = fg; ctx.textAlign = "left"; ctx.fillText(text, pw + 6, py); };
    // 最新價
    const last = R[R.length - 1][4];
    if (last <= y1 && last >= y0) {
      const py = Math.round(y(last)) + 0.5;
      ctx.setLineDash([3, 3]); ctx.strokeStyle = "#c7a45f"; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(pw, py); ctx.stroke(); ctx.setLineDash([]);
      tagY(py, fmt(last, isIdx ? 0 : dpOf(last)), "#c7a45f", "#111");
    }
    // 十字線
    if (k.sel >= i0 && k.sel < i1) {
      const px = Math.round(x(k.sel)) + 0.5, cl = R[k.sel][4], py = Math.round(y(cl)) + 0.5;
      ctx.strokeStyle = "#8b98a5"; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, plotH); ctx.moveTo(0, py); ctx.lineTo(pw, py); ctx.stroke();
      tagY(py, fmt(cl, isIdx ? 0 : dpOf(cl)), "#3a4654", "#e6edf3");
    }
  }
  const barAt = px => Math.max(0, Math.min(k.rows.length - 1, Math.floor(k.end - k.n + px / (cv.clientWidth - AX) * k.n)));
  // 以畫面上某個位置為中心縮放
  function zoomK(f, frac) {
    if (!k || !k.rows.length) return;
    const at = k.end - k.n + frac * k.n, n = Math.max(Math.min(15, k.rows.length), Math.min(k.rows.length, k.n * f));
    k.n = n; k.end = at + (1 - frac) * n;
    drawK();
  }
  const pts = new Map();    // 按著的手指／滑鼠
  let moved = 0, pinch = 0;
  const posX = e => e.clientX - cv.getBoundingClientRect().left;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.max(10, Math.abs(a - b)); };
  cv.onpointerdown = e => {
    if (!k) return;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    pts.set(e.pointerId, posX(e)); if (pts.size === 1) moved = 0; if (pts.size === 2) { pinch = spread(); moved = 99; }
  };
  cv.onpointermove = e => {
    if (!k || !k.rows.length) return;
    const px = posX(e);
    if (!pts.has(e.pointerId)) { if (e.pointerType === "mouse") { k.sel = barAt(px); drawK(); } return; }
    const dx = px - pts.get(e.pointerId);
    pts.set(e.pointerId, px);
    if (pts.size === 2) { const s = spread(), mid = [...pts.values()].reduce((a, b) => a + b) / 2; zoomK(pinch / s, Math.max(0, Math.min(1, mid / (cv.clientWidth - AX)))); pinch = s; return; }
    moved += Math.abs(dx);
    if (moved < 6) return;
    k.sel = -1; k.end -= dx / (cv.clientWidth - AX) * k.n;
    drawK();
  };
  cv.onpointerup = cv.onpointercancel = e => {
    const had = pts.delete(e.pointerId);
    if (had && k && k.rows.length && e.type === "pointerup" && moved < 6) { k.sel = barAt(posX(e)); drawK(); }
  };
  cv.onpointerleave = e => { if (k && e.pointerType === "mouse" && !pts.size) { k.sel = -1; drawK(); } };
  cv.addEventListener("wheel", e => { e.preventDefault(); zoomK(e.deltaY > 0 ? 1.15 : 0.87, Math.max(0, Math.min(1, posX(e) / (cv.clientWidth - AX)))); }, { passive: false });
  $(".kw").onkeydown = e => {
    e.stopPropagation();
    if (e.key === "Escape") return closeK();
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!d || !k || !k.rows.length) return;
    e.preventDefault();
    k.sel = Math.max(0, Math.min(k.rows.length - 1, (k.sel < 0 ? Math.ceil(k.end) - 1 : k.sel + d)));
    if (k.sel < k.end - k.n) k.end = k.sel + k.n; else if (k.sel >= k.end) k.end = k.sel + 1;
    drawK();
  };
  $(".kw .tabs").onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.z) return zoomK(+b.dataset.z, 1);
    k.tf = b.dataset.tf; if (k.code !== "TXF") LS.set("ktf", k.tf); loadK(true);
  };
  $(".kx").onclick = closeK;
  $(".kw").onclick = e => { if (e.target === $(".kw")) closeK(); };
  let pageW = innerWidth;
  // 手機捲動時網址列伸縮也會觸發 resize，只有寬度變了（轉橫、轉直）才重新分頁
  const onResize = () => { drawK(); if (FLIP && pages.length && innerWidth !== pageW) paginate(); pageW = innerWidth; };
  window.addEventListener("resize", onResize);
  // 跑馬燈會移動，放開時可能已經滑到隔壁，所以以按下時那檔為準
  let downIt = null, downY = 0, swiped = false;
  $(".rows").onpointerdown = e => { downIt = e.target.closest(".it"); downY = e.clientY; swiped = false; };
  // 手機可以自己往上、往下滑來翻頁
  $(".rows").onpointerup = e => {
    const dy = e.clientY - downY;
    if (!FLIP || Math.abs(dy) < 18) return;
    swiped = true; flipTo(dy < 0 ? 1 : -1); startFlip();
  };
  $(".rows").onclick = e => {
    if (swiped) { swiped = false; downIt = null; return; }
    const el = downIt || e.target.closest(".it"), q = el && items.find(v => v.code === el.dataset.c);
    downIt = null;
    if (q && !q.missing) openK(q.code, q.name);
  };
  const closeDlg = () => $(".dlg").classList.remove("show");
  $(".b-night").onclick = e => { e.stopPropagation(); $(".dlg").classList.add("show"); $(".n-go").focus({ preventScroll: true }); };
  $(".n-no").onclick = $(".n-go").onclick = closeDlg;
  $(".dlg").onclick = e => { if (e.target === $(".dlg")) closeDlg(); };
  $(".dlg").onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") closeDlg(); };
  $(".left").onclick = e => e.target.closest(".fut") ? openK("TXF", "台指期") : openK("t00", "加權指數");

  // 輸入框的按鍵不要被網頁本身的快捷鍵接走
  root.querySelectorAll("input,select").forEach(el => ["keydown", "keyup", "keypress"].forEach(ev => el.addEventListener(ev, e => e.stopPropagation())));

  function stop() { clearInterval(timer); clearInterval(futTimer); clearInterval(flipTimer); clearInterval(kTimer); window.removeEventListener("resize", onResize); }
  host.__kanpanStop = stop;
  document.documentElement.appendChild(host);
  place();
  showMsg("讀取報價中…");
  refresh();
  schedule();
  loadFut();
  const futTimer = setInterval(loadFut, 5000);
})();

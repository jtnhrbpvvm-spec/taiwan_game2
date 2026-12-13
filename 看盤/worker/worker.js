// 台股看盤報價轉接站（Cloudflare Worker）
// 只轉接下面幾個固定的行情網址，不接受任意網址，不是開放代理。
//   GET /api/twse?ex_ch=tse_t00.tw|tse_2330.tw   -> 證交所 mis 即時報價（上市＋上櫃）
//   GET /api/top20                               -> 證交所 成交量前 20 名
//   GET /api/taifex?market=0|1&cid=TXF|MXF|TMF   -> 期交所 期貨報價
//   GET /api/kline?code=2330|t00|o00&tf=5|D|W|M   -> K 線（5 分、日、週、月），要設 FUGLE_API_KEY 才有
//
// 通行碼（選用）：在 Cloudflare 設一個名為 KANPAN_KEYS 的密鑰（Secret），內容是通行碼，
// 多組用逗號分開，例如 abc123,def456。設了以後，請求要帶 X-Kanpan-Key 標頭且碼正確才會回報價，
// 否則回 401。沒設 KANPAN_KEYS 就不檢查，任何人都能用。
//
// 富果行情（選用）：證交所常擋 Cloudflare 的連線。在 Cloudflare 設一個名為 FUGLE_API_KEY 的密鑰（Secret），
// 內容是你在富果開發者網站申請的行情 API 金鑰。設了以後，/api/twse 改向富果抓報價，
// 回傳格式和證交所一樣（msgArray），書籤和看盤頁不用改。金鑰只存在 Cloudflare，不會出現在回應或程式碼裡。
// 富果免費方案每分鐘 60 次，每檔股票算一次，所以轉接站會暫存報價，並回傳 minSec 告訴書籤最快多久更新一次。
const TWSE = "https://mis.twse.com.tw";
const TWSE_WWW = "https://www.twse.com.tw";
const TAIFEX = "https://mis.taifex.com.tw";
const FUGLE_STOCK = "https://api.fugle.tw/marketdata/v1.0/stock/";
const FUGLE = FUGLE_STOCK + "intraday/quote/";
const FUGLE_PER_MIN = 50;              // 免費方案上限 60，留一點餘裕
const FUGLE_MAX_SYMBOLS = 25;
const SYMBOL_RE = /^[0-9A-Z]{2,8}$/;
// 證交所指數代號 -> 富果代號
const INDEX_MAP = { t00: "IX0001", o00: "IX0043" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const EX_CH_RE = /^[A-Za-z0-9_.|]{1,800}$/;
const CID_RE = /^[A-Z]{2,4}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "X-Kanpan-Key, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(status, body, type = "application/json; charset=utf-8") {
  return new Response(body, { status, headers: { ...CORS, "Content-Type": type, "Cache-Control": "no-store" } });
}
const fail = (status, msg) => reply(status, JSON.stringify({ error: msg }));

let twseCookie = "";
let twseCookieAt = 0;

async function upstream(url, { body, referer, cookie } = {}) {
  const headers = { "User-Agent": UA, Accept: "application/json, text/plain, */*" };
  if (referer) headers.Referer = referer;
  if (cookie) headers.Cookie = cookie;
  if (body) headers["Content-Type"] = "application/json";
  const r = await fetch(url, { method: body ? "POST" : "GET", headers, body, redirect: "follow" });
  return r;
}

async function warmTwse() {
  if (twseCookie && Date.now() - twseCookieAt < 10 * 60 * 1000) return twseCookie;
  try {
    const r = await upstream(`${TWSE}/stock/index.jsp`);
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie") || ""];
    twseCookie = sc.filter(Boolean).map(s => s.split(";")[0]).join("; ");
    twseCookieAt = Date.now();
  } catch (e) {}
  return twseCookie;
}

// 從 KANPAN_KEYS 讀出通行碼清單（逗號分隔，前後空白去掉）
function keyList(env) {
  return String((env && env.KANPAN_KEYS) || "").split(",").map(s => s.trim()).filter(Boolean);
}
// 逐字比對時不提早結束，避免從回應時間猜出通行碼
function sameKey(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function keyOk(req, env) {
  const keys = keyList(env);
  if (!keys.length) return true;
  const got = (req.headers.get("X-Kanpan-Key") || "").trim();
  if (!got) return false;
  let ok = false;
  for (const k of keys) if (sameKey(got, k)) ok = true;
  return ok;
}

// ---------- 富果 ----------
const fugleCache = new Map();          // 富果代號 -> { at, row }
const fugleCalls = [];                 // 最近一分鐘呼叫富果日內行情的時間
const histCalls = [];                  // 最近一分鐘呼叫富果歷史行情的時間（和日內行情分開計算次數）

function fugleBudget(calls = fugleCalls) {
  const now = Date.now();
  while (calls.length && now - calls[0] > 60000) calls.shift();
  return FUGLE_PER_MIN - calls.length;
}

// 把 ex_ch（tse_2330.tw|otc_2330.tw|tse_t00.tw）換成不重複的代號清單
function exchToSymbols(exch) {
  const out = [];
  for (const part of exch.split("|")) {
    const m = /^(tse|otc)_([0-9A-Za-z]+)\.tw$/i.exec(part.trim());
    if (!m) continue;
    const code = m[2].toLowerCase() in INDEX_MAP ? m[2].toLowerCase() : m[2].toUpperCase();
    if (!out.includes(code)) out.push(code);
  }
  return out.slice(0, FUGLE_MAX_SYMBOLS);
}

const n2s = v => (typeof v === "number" && Number.isFinite(v) ? String(v) : "-");

// 微秒時間 -> 台北時間 HH:MM:SS
function tpeTime(us) {
  if (!us) return "";
  const d = new Date(Math.floor(us / 1000) + 8 * 3600 * 1000);
  return d.toISOString().slice(11, 19);
}

// 富果 intraday/quote 換成證交所 msgArray 的一列
function fugleToMis(code, f) {
  const isIdx = code in INDEX_MAP;
  const last = typeof f.closePrice === "number" ? f.closePrice : f.lastPrice;
  const prev = typeof f.referencePrice === "number" ? f.referencePrice : f.previousClose;
  const t = f.total || {};
  const lvl = a => (Array.isArray(a) ? a.map(x => n2s(x.price)).join("_") + "_" : "");
  return {
    c: code,
    n: f.name || code,
    ex: isIdx ? (code === "o00" ? "otc" : "tse") : (f.market === "OTC" ? "otc" : "tse"),
    z: n2s(last),
    y: n2s(prev),
    o: n2s(f.openPrice),
    h: n2s(f.highPrice),
    l: n2s(f.lowPrice),
    v: n2s(t.tradeVolume),
    b: lvl(f.bids),
    a: lvl(f.asks),
    d: String(f.date || "").replace(/-/g, ""),
    t: tpeTime(f.lastUpdated),
  };
}

async function fugleQuotes(exch, key) {
  const codes = exchToSymbols(exch);
  if (!codes.length) return fail(400, "bad ex_ch");
  // 每檔各算一次，依檔數決定最快多久更新一次
  const minSec = Math.max(5, Math.ceil(codes.length * 60 / FUGLE_PER_MIN));
  const fresh = (minSec - 1) * 1000;
  const now = Date.now();
  let authErr = "";
  const rows = await Promise.all(codes.map(async code => {
    const sym = INDEX_MAP[code] || code;
    if (!SYMBOL_RE.test(sym)) return null;
    const hit = fugleCache.get(sym);
    if (hit && now - hit.at < fresh) return hit.row;
    if (fugleBudget() <= 0) return hit ? hit.row : null;
    fugleCalls.push(Date.now());
    try {
      const r = await fetch(FUGLE + encodeURIComponent(sym), { headers: { "X-API-KEY": key, Accept: "application/json" } });
      if (r.status === 401 || r.status === 403) { authErr = "富果金鑰無效或沒有權限"; return hit ? hit.row : null; }
      if (!r.ok) return hit ? hit.row : null;   // 404 查無代號、429 超過次數：用舊資料
      const row = fugleToMis(code, await r.json());
      fugleCache.set(sym, { at: Date.now(), row });
      return row;
    } catch (e) {
      return hit ? hit.row : null;
    }
  }));
  const msgArray = rows.filter(Boolean);
  if (!msgArray.length && authErr) return fail(502, authErr);
  if (fugleCache.size > 500) fugleCache.clear();
  return reply(200, JSON.stringify({ msgArray, src: "fugle", minSec, rtcode: "0000" }));
}

// ---------- K 線（富果） ----------
const klineCache = new Map();          // "代號:週期" -> { at, body }
const KLINE_YEARS = { D: 1, W: 3, M: 6 };   // 富果一次最多查不到一年，週線、月線分幾次抓
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
class KlineError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// 查無資料（富果回 404）時回傳 null
async function fugleGet(path, key, calls) {
  if (fugleBudget(calls) <= 0) throw new KlineError(429, "查詢太頻繁，請等一分鐘再試");
  calls.push(Date.now());
  const r = await fetch(FUGLE_STOCK + path, { headers: { "X-API-KEY": key, Accept: "application/json" } });
  if (r.status === 404) return null;
  if (r.status === 401 || r.status === 403) throw new KlineError(502, "富果金鑰無效或沒有權限");
  if (r.status === 429) throw new KlineError(429, "富果查詢次數已滿，請等一分鐘再試");
  if (!r.ok) throw new KlineError(502, "富果回應 HTTP " + r.status);
  return r.json();
}

// 同一根 K 線的代表值：日＝日期、週＝那週的星期一、月＝年月
function periodOf(date, tf) {
  if (tf === "M") return date.slice(0, 7);
  if (tf !== "W") return date;
  const t = Date.parse(date + "T00:00:00Z");
  return ymd(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000);
}

// 歷史資料收盤後才更新，盤中用即時報價補上今天
function mergeToday(rows, q, tf, isIdx) {
  const o = q.openPrice, h = q.highPrice, l = q.lowPrice;
  const c = typeof q.closePrice === "number" ? q.closePrice : q.lastPrice;
  if (!q.date || ![o, h, l, c].every(v => typeof v === "number" && v > 0)) return;
  const last = rows[rows.length - 1];
  if (last && last[0] > q.date) return;
  if (last && periodOf(last[0], tf) === periodOf(q.date, tf)) {
    last[2] = Math.max(last[2], h); last[3] = Math.min(last[3], l); last[4] = c;
  } else {
    const v = q.total && q.total.tradeVolume;
    rows.push([q.date, o, h, l, c, !isIdx && typeof v === "number" ? v : null]);
  }
}

// 回傳 { code, tf, unit: 量的單位, rows: [[日期, 開, 高, 低, 收, 量], …] }，由舊到新
async function fugleKline(code, tf, key) {
  const isIdx = code in INDEX_MAP;
  const sym = encodeURIComponent(INDEX_MAP[code] || code);
  const id = code + ":" + tf, hit = klineCache.get(id);
  if (hit && Date.now() - hit.at < 30000) return reply(200, hit.body);
  let rows = [], unit = "張";
  if (tf === "5") {
    const j = await fugleGet(`intraday/candles/${sym}?timeframe=5`, key, fugleCalls);
    if (isIdx) unit = "億元";            // 指數的分線量是成交金額
    rows = ((j && j.data) || []).map(r => [r.date, r.open, r.high, r.low, r.close, isIdx ? r.volume / 1e8 : r.volume]);
  } else {
    const DAY = 86400000, now = Date.now() + 8 * 3600000;   // 台北時間
    const spans = [];
    for (let i = 0; i < KLINE_YEARS[tf]; i++) spans.push([ymd(now - (i * 364 + 363) * DAY), ymd(now - i * 364 * DAY)]);
    const [quote, ...parts] = await Promise.all([
      fugleGet(`intraday/quote/${sym}`, key, fugleCalls).catch(() => null),
      ...spans.map(([from, to]) => fugleGet(`historical/candles/${sym}?from=${from}&to=${to}&timeframe=${tf}&fields=open,high,low,close,volume&sort=asc`, key, histCalls)),
    ]);
    // 兩段交界的那一週／那個月可能各回一根，合成一根
    for (const r of parts.reverse().flatMap(j => (j && j.data) || [])) {
      const last = rows[rows.length - 1], v = r.volume / 1000;   // 股 -> 張
      if (last && periodOf(last[0], tf) === periodOf(r.date, tf)) {
        if (last[0] === r.date) { rows[rows.length - 1] = [r.date, r.open, r.high, r.low, r.close, Math.max(v, last[5])]; continue; }
        last[2] = Math.max(last[2], r.high); last[3] = Math.min(last[3], r.low); last[4] = r.close; last[5] += v;
      } else rows.push([r.date, r.open, r.high, r.low, r.close, v]);
    }
    if (quote) mergeToday(rows, quote, tf, isIdx);
  }
  if (!rows.length) return fail(404, tf === "5" ? "今天還沒有成交資料" : "查不到這檔的 K 線資料");
  const body = JSON.stringify({ code, tf, unit, rows });
  if (klineCache.size > 200) klineCache.clear();
  klineCache.set(id, { at: Date.now(), body });
  return reply(200, body);
}

async function pass(r) {
  const text = await r.text();
  if (!r.ok) return fail(502, `上游回應 HTTP ${r.status}：${text.slice(0, 200)}`);
  return reply(200, text);
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "GET") return fail(405, "method not allowed");
    const u = new URL(req.url);
    const q = u.searchParams;
    if (u.pathname.startsWith("/api/") && !keyOk(req, env)) {
      return fail(401, req.headers.get("X-Kanpan-Key") ? "通行碼不對" : "這個轉接站需要通行碼");
    }
    try {
      if (u.pathname === "/api/twse") {
        const exch = q.get("ex_ch") || "";
        if (!EX_CH_RE.test(exch)) return fail(400, "bad ex_ch");
        if (env && env.FUGLE_API_KEY) return fugleQuotes(exch, String(env.FUGLE_API_KEY).trim());
        const cookie = await warmTwse();
        const qs = new URLSearchParams({ ex_ch: exch, json: "1", delay: "0", _: String(Date.now()) });
        return pass(await upstream(`${TWSE}/stock/api/getStockInfo.jsp?${qs}`, { referer: `${TWSE}/stock/index.jsp`, cookie }));
      }
      if (u.pathname === "/api/kline") {
        const code = q.get("code") || "", tf = q.get("tf") || "D";
        if (!(Object.hasOwn(INDEX_MAP, code) || SYMBOL_RE.test(code)) || !/^(5|D|W|M)$/.test(tf)) return fail(400, "bad params");
        if (!(env && env.FUGLE_API_KEY)) return fail(501, "K 線圖要先在轉接站設定富果金鑰（FUGLE_API_KEY）");
        try { return await fugleKline(code, tf, String(env.FUGLE_API_KEY).trim()); }
        catch (e) { if (e instanceof KlineError) return fail(e.status, e.message); throw e; }
      }
      if (u.pathname === "/api/top20") {
        return pass(await upstream(`${TWSE_WWW}/rwd/zh/afterTrading/MI_INDEX20?response=json`, { referer: `${TWSE_WWW}/` }));
      }
      if (u.pathname === "/api/taifex") {
        const market = q.get("market") || "0";
        const cid = q.get("cid") || "TXF";
        if (!/^[01]$/.test(market) || !CID_RE.test(cid)) return fail(400, "bad params");
        const body = JSON.stringify({ MarketType: market, SymbolType: "F", KindID: "1", CID: cid });
        return pass(await upstream(`${TAIFEX}/futures/api/getQuoteList`, { body, referer: `${TAIFEX}/futures/` }));
      }
      if (u.pathname === "/") return reply(200, JSON.stringify({ ok: true, name: "kanpan-quote", source: env && env.FUGLE_API_KEY ? "fugle" : "twse", kline: !!(env && env.FUGLE_API_KEY) }));
      return fail(404, "not found");
    } catch (e) {
      return fail(502, "上游連線失敗：" + (e && e.message || e));
    }
  },
};

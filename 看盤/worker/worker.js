// 台股看盤報價轉接站（Cloudflare Worker）
// 只轉接下面三個固定的公開行情網址，不接受任意網址，不是開放代理。
//   GET /api/twse?ex_ch=tse_t00.tw|tse_2330.tw   -> 證交所 mis 即時報價（上市＋上櫃）
//   GET /api/top20                               -> 證交所 成交量前 20 名
//   GET /api/taifex?market=0|1&cid=TXF|MXF|TMF   -> 期交所 期貨報價
//
// 通行碼（選用）：在 Cloudflare 設一個名為 KANPAN_KEYS 的密鑰（Secret），內容是通行碼，
// 多組用逗號分開，例如 abc123,def456。設了以後，請求要帶 X-Kanpan-Key 標頭且碼正確才會回報價，
// 否則回 401。沒設 KANPAN_KEYS 就不檢查，任何人都能用。
const TWSE = "https://mis.twse.com.tw";
const TWSE_WWW = "https://www.twse.com.tw";
const TAIFEX = "https://mis.taifex.com.tw";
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
        const cookie = await warmTwse();
        const qs = new URLSearchParams({ ex_ch: exch, json: "1", delay: "0", _: String(Date.now()) });
        return pass(await upstream(`${TWSE}/stock/api/getStockInfo.jsp?${qs}`, { referer: `${TWSE}/stock/index.jsp`, cookie }));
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
      if (u.pathname === "/") return reply(200, JSON.stringify({ ok: true, name: "kanpan-quote" }));
      return fail(404, "not found");
    } catch (e) {
      return fail(502, "上游連線失敗：" + (e && e.message || e));
    }
  },
};

// 台股看盤報價轉接站（Cloudflare Worker）
// 只轉接下面三個固定的公開行情網址，不接受任意網址，不是開放代理。
//   GET /api/twse?ex_ch=tse_t00.tw|tse_2330.tw   -> 證交所 mis 即時報價（上市＋上櫃）
//   GET /api/top20                               -> 證交所 成交量前 20 名
//   GET /api/taifex?market=0|1&cid=TXF|MXF|TMF   -> 期交所 期貨報價
const TWSE = "https://mis.twse.com.tw";
const TWSE_WWW = "https://www.twse.com.tw";
const TAIFEX = "https://mis.taifex.com.tw";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const EX_CH_RE = /^[A-Za-z0-9_.|]{1,800}$/;
const CID_RE = /^[A-Z]{2,4}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "*",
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

async function pass(r) {
  const text = await r.text();
  if (!r.ok) return fail(502, `上游回應 HTTP ${r.status}：${text.slice(0, 200)}`);
  return reply(200, text);
}

export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "GET") return fail(405, "method not allowed");
    const u = new URL(req.url);
    const q = u.searchParams;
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

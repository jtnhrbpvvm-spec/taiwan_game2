// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: chart-line;

// 台股看盤（Scriptable 小工具）
// 直接從手機的網路連證交所、期交所抓報價，不需要轉接站。
// 自選股只存在這支 iPhone 的鑰匙圈（Keychain）裡；小工具的「參數」欄也可以填代號，例如 2330,2317,0050。
// 沒有自選股時顯示上市成交量前 10 名。
// 說明頁：https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/scriptable/

const KC = "kanpan.codes";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const UP = new Color("#ff5a5f"), DOWN = new Color("#2ecc71"), FLAT = new Color("#c9d1d9");
const DIM = new Color("#8b98a5"), FG = new Color("#e6edf3"), BG = new Color("#0c1016");
const MONTH_CODES = "ABCDEFGHIJKL";

// ---------- 小工具 ----------
const num = v => { const n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isFinite(n) ? n : NaN; };
function fmt(v, dp) {
  if (!isFinite(v)) return "-";
  const s = Math.abs(v).toFixed(dp), i = s.indexOf(".");
  const int = (i < 0 ? s : s.slice(0, i)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (v < 0 ? "-" : "") + int + (i < 0 ? "" : s.slice(i));
}
const dpOf = v => (!isFinite(v) ? 2 : v >= 1000 ? 0 : v >= 100 ? 1 : 2);
const arrow = c => (c > 0 ? "▲" : c < 0 ? "▼" : "");
const colorOf = c => (c > 0 ? UP : c < 0 ? DOWN : FLAT);
function parseCodes(s) {
  return String(s || "").toUpperCase().split(/[\s,，、;；]+/).filter(c => /^[0-9A-Z]{4,6}$/.test(c)).slice(0, 30);
}
// 台北時間（不靠手機的時區設定）
function taipei(d) {
  const t = new Date((d || new Date()).getTime() + 8 * 3600 * 1000);
  return { y: t.getUTCFullYear(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(), wd: t.getUTCDay() };
}
const two = n => String(n).padStart(2, "0");
function session(d) {
  const p = taipei(d), m = p.h * 60 + p.mi, weekday = p.wd >= 1 && p.wd <= 5;
  const stock = weekday && m >= 9 * 60 && m <= 13 * 60 + 30;
  const day = weekday && m >= 8 * 60 + 45 && m <= 13 * 60 + 45;
  const night = (weekday && m >= 15 * 60) || (p.wd >= 2 && p.wd <= 6 && m < 5 * 60);
  // 都沒開時，看最近收盤的那一盤：平日 13:45～15:00 是日盤，其他時間是夜盤
  const useNight = night || (!day && !(weekday && m > 13 * 60 + 45 && m < 15 * 60));
  return { stock, day, night, live: day || night, useNight, p };
}

// ---------- 抓資料 ----------
async function load(url, opt) {
  opt = opt || {};
  const r = new Request(url);
  r.method = opt.method || "GET";
  r.timeoutInterval = 15;
  r.headers = Object.assign({ "User-Agent": UA, Accept: "application/json, text/plain, */*" }, opt.headers || {});
  if (opt.body) { r.body = opt.body; r.headers["Content-Type"] = "application/json"; }
  const text = await r.loadString();
  const code = r.response && r.response.statusCode;
  if (code >= 400) throw new Error("HTTP " + code);
  return { text, r };
}
async function getJSON(url, opt) {
  const { text } = await load(url, opt);
  try { return JSON.parse(text); } catch (e) { throw new Error("回應不是報價資料"); }
}

let cookie = "";
async function warm() {
  try {
    const { r } = await load("https://mis.twse.com.tw/stock/index.jsp");
    cookie = (r.response.cookies || []).map(c => c.name + "=" + c.value).join("; ");
  } catch (e) {}
}
async function mis(exList) {
  const url = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=" + encodeURIComponent(exList.join("|")) +
    "&json=1&delay=0&_=" + Date.now();
  const headers = { Referer: "https://mis.twse.com.tw/stock/index.jsp" };
  if (cookie) headers.Cookie = cookie;
  const j = await getJSON(url, { headers });
  if (!j || !Array.isArray(j.msgArray)) throw new Error("證交所沒有回傳報價");
  return j.msgArray;
}
async function top10Codes() {
  const j = await getJSON("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX20?response=json",
    { headers: { Referer: "https://www.twse.com.tw/" } });
  return (j.data || []).map(r => String(r[1]).trim()).filter(Boolean);
}
function quote(r) {
  let last = num(r.z);
  if (!isFinite(last)) last = num(r.pz);
  if (!isFinite(last)) { const b = num(String(r.b || "").split("_")[0]); if (b > 0) last = b; }
  const prev = num(r.y), chg = last - prev;
  return { code: r.c, name: r.n || r.c, last, chg, pct: prev ? chg / prev * 100 : NaN, vol: num(r.v) };
}

// 期貨：近月合約
function parseFut(id, cid) {
  const m = new RegExp("^" + cid + "([A-L])(\\d)-(F|M)$").exec(String(id || ""));
  return m ? { month: MONTH_CODES.indexOf(m[1]) + 1, yearDigit: +m[2] } : null;
}
async function futures(ss, cid) {
  const body = JSON.stringify({ MarketType: ss.useNight ? "1" : "0", SymbolType: "F", KindID: "1", CID: cid });
  const j = await getJSON("https://mis.taifex.com.tw/futures/api/getQuoteList",
    { method: "POST", body, headers: { Referer: "https://mis.taifex.com.tw/futures/" } });
  if (!j || j.RtCode !== "0") throw new Error("期交所回應異常");
  const cy = ss.p.y % 10;
  const rows = ((j.RtData && j.RtData.QuoteList) || [])
    .map(r => ({ r, info: parseFut(r.SymbolID, cid) })).filter(x => x.info)
    .sort((a, b) => (((a.info.yearDigit - cy + 10) % 10) * 12 + a.info.month) - (((b.info.yearDigit - cy + 10) % 10) * 12 + b.info.month));
  if (!rows.length) return null;
  const r = rows[0].r, last = num(r.CLastPrice), ref = num(r.CRefPrice);
  let chg = num(r.CDiff);
  if (!isFinite(chg)) chg = last - ref;
  return { last, chg, pct: ref ? chg / ref * 100 : NaN, month: rows[0].info.month, night: ss.useNight };
}

async function fetchAll(codes) {
  const ss = session();
  await warm();
  let list = [], idx = null, fut = null, label = "自選股";
  const futP = futures(ss, "TXF").catch(() => null);
  if (codes.length) {
    const rows = await mis(["tse_t00.tw", ...codes.map(c => "tse_" + c + ".tw|otc_" + c + ".tw")]);
    const map = {};
    for (const r of rows) { if (r.c === "t00") idx = quote(r); else map[r.c] = quote(r); }
    list = codes.map(c => map[c] || { code: c, name: c, last: NaN, chg: NaN, pct: NaN });
  } else {
    label = "成交量前10";
    const t = await top10Codes();
    const rows = await mis(["tse_t00.tw", ...t.map(c => "tse_" + c + ".tw")]);
    for (const r of rows) { if (r.c === "t00") idx = quote(r); else list.push(quote(r)); }
    list.sort((a, b) => (isFinite(b.vol) ? b.vol : -1) - (isFinite(a.vol) ? a.vol : -1));
    list = list.slice(0, 10);
  }
  fut = await futP;
  const p = taipei();
  return { idx, fut, list, label, time: two(p.h) + ":" + two(p.mi) + ":" + two(p.s), live: ss.stock || ss.live };
}

// 上次成功的報價存在手機裡，網路不通時先顯示舊的
const fm = FileManager.local();
// 每組股票各存一份，才不會在斷網時顯示成別的小工具的股票
const cacheFile = codes => fm.joinPath(fm.documentsDirectory(), "kanpan-cache-" + (codes.join("-") || "top10") + ".json");
function saveCache(codes, d) { try { fm.writeString(cacheFile(codes), JSON.stringify(d)); } catch (e) {} }
function readCache(codes) { try { const f = cacheFile(codes); return fm.fileExists(f) ? JSON.parse(fm.readString(f)) : null; } catch (e) { return null; } }

// ---------- 小工具畫面 ----------
function addText(stack, s, size, color, bold) {
  const t = stack.addText(s);
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color || FG;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
function stockRow(parent, q, size) {
  const row = parent.addStack();
  row.centerAlignContent();
  // 名稱太長放不下，切掉會分不出是哪一檔（例如好幾檔都叫「元大台灣…」），改顯示代號
  const name = String(q.name);
  addText(row, name.length > 4 ? q.code : name, size, FG);
  row.addSpacer();
  addText(row, fmt(q.last, dpOf(q.last)), size, colorOf(q.chg), true);
  row.addSpacer(4);
  const pt = addText(row, isFinite(q.pct) ? (q.pct > 0 ? "+" : "") + q.pct.toFixed(2) + "%" : "-", size - 2, colorOf(q.chg));
  pt.rightAlignText();
}
function buildWidget(d, family, err) {
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(10, 12, 10, 12);
  const small = family === "small", large = family === "large";
  const fs = small ? 11 : 12;
  if (!d) {
    addText(w, "抓不到報價", 14, FG, true);
    w.addSpacer(4);
    addText(w, String(err || "請稍後再試"), 11, DIM);
    return w;
  }
  const head = w.addStack();
  head.centerAlignContent();
  addText(head, "加權", fs, DIM);
  head.addSpacer(4);
  if (d.idx) {
    addText(head, fmt(d.idx.last, 2), fs + 2, colorOf(d.idx.chg), true);
    if (!small) { head.addSpacer(4); addText(head, arrow(d.idx.chg) + fmt(Math.abs(d.idx.chg), 2), fs, colorOf(d.idx.chg)); }
  }
  if (d.fut) {
    const f = w.addStack();
    f.centerAlignContent();
    addText(f, "台指" + (d.fut.night ? "夜" : "日"), fs, DIM);
    f.addSpacer(4);
    addText(f, fmt(d.fut.last, 0), fs + 1, colorOf(d.fut.chg), true);
    f.addSpacer(4);
    addText(f, arrow(d.fut.chg) + fmt(Math.abs(d.fut.chg), 0), fs, colorOf(d.fut.chg));
  }
  w.addSpacer(4);
  const perCol = small ? 3 : large ? Math.min(12, Math.ceil(d.list.length / 2)) : 4;
  const cols = small ? 1 : 2;
  const body = w.addStack();
  body.topAlignContent();
  for (let c = 0; c < cols; c++) {
    const part = d.list.slice(c * perCol, (c + 1) * perCol);
    if (!part.length) break;
    if (c) body.addSpacer(10);
    const col = body.addStack();
    col.layoutVertically();
    col.spacing = 2;
    for (const q of part) stockRow(col, q, fs);
  }
  w.addSpacer();
  addText(w, (err ? "舊資料・" : "") + d.label + "・" + d.time, 9, DIM);
  // iOS 會自己決定實際更新時間，這裡只是建議
  w.refreshAfterDate = new Date(Date.now() + (d.live ? 5 : 30) * 60 * 1000);
  return w;
}

// ---------- App 內畫面 ----------
async function showTable(d, err) {
  const t = new UITable();
  t.showSeparators = true;
  const add = (a, b, c, color, bold) => {
    const r = new UITableRow();
    const x = r.addText(a); x.widthWeight = 40; x.titleFont = bold ? Font.boldSystemFont(16) : Font.systemFont(16);
    const y = r.addText(b); y.widthWeight = 30; y.rightAligned(); if (color) y.titleColor = color;
    const z = r.addText(c); z.widthWeight = 30; z.rightAligned(); if (color) z.titleColor = color;
    t.addRow(r);
  };
  if (err) add("抓不到最新報價", "", "", null, true);
  if (d) {
    if (d.idx) add("加權指數", fmt(d.idx.last, 2), arrow(d.idx.chg) + fmt(Math.abs(d.idx.chg), 2), colorOf(d.idx.chg), true);
    if (d.fut) add("台指期 " + d.fut.month + "月" + (d.fut.night ? " 夜盤" : " 日盤"), fmt(d.fut.last, 0), arrow(d.fut.chg) + fmt(Math.abs(d.fut.chg), 0), colorOf(d.fut.chg), true);
    for (const q of d.list) add(q.code + " " + q.name, fmt(q.last, dpOf(q.last)), isFinite(q.pct) ? (q.pct > 0 ? "+" : "") + q.pct.toFixed(2) + "%" : "-", colorOf(q.chg));
    add(d.label + "・" + d.time, "", "", DIM);
  }
  await t.present();
}
async function editCodes() {
  const a = new Alert();
  a.title = "自選股";
  a.message = "輸入股票代號，用逗號或空白分開。留空＝上市成交量前 10 名。只存在這支手機。";
  a.addTextField("例如 2330,2317,0050", Keychain.contains(KC) ? Keychain.get(KC) : "");
  a.addAction("儲存");
  a.addCancelAction("取消");
  if ((await a.present()) !== 0) return;
  const codes = parseCodes(a.textFieldValue(0));
  if (codes.length) Keychain.set(KC, codes.join(",")); else if (Keychain.contains(KC)) Keychain.remove(KC);
}

// ---------- 主程式 ----------
async function main() {
  const param = typeof args !== "undefined" && args.widgetParameter;
  const saved = Keychain.contains(KC) ? Keychain.get(KC) : "";
  const codes = parseCodes(param || saved);
  async function get() {
    try { const d = await fetchAll(codes); saveCache(codes, d); return { d }; }
    catch (e) { return { d: readCache(codes), err: (e && e.message) || String(e) }; }
  }
  if (config.runsInWidget) {
    const { d, err } = await get();
    Script.setWidget(buildWidget(d, config.widgetFamily, err));
    return;
  }
  const menu = new Alert();
  menu.title = "台股看盤";
  menu.message = codes.length ? "自選股：" + codes.join("、") : "目前顯示成交量前 10 名";
  menu.addAction("看報價");
  menu.addAction("設定自選股");
  menu.addAction("預覽小工具");
  menu.addCancelAction("關閉");
  const pick = await menu.present();
  if (pick === 1) { await editCodes(); return; }
  if (pick < 0) return;
  const { d, err } = await get();
  if (pick === 0) await showTable(d, err);
  if (pick === 2) await buildWidget(d, "medium", err).presentMedium();
}

await main();
Script.complete();

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
台股即時看盤 - 本機小程式（Mac / Linux / 已裝 Python 的 Windows 都可用）

作用：在你自己的電腦上開一個只有本機能連的小伺服器 (http://localhost:8787)，
替網頁去證交所、期交所的公開行情網站拿報價，再交給網頁顯示。
只用 Python 內建功能，不需要另外安裝套件。關掉這個視窗（或按 Ctrl+C）就會停止。
"""
import http.cookiejar
import json
import os
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
# 測試時可用環境變數改掉上游網址；平常不用設定
TWSE_BASE = os.environ.get("TWSE_BASE", "https://mis.twse.com.tw")
TAIFEX_BASE = os.environ.get("TAIFEX_BASE", "https://mis.taifex.com.tw")
TWSE_WWW = os.environ.get("TWSE_WWW", "https://www.twse.com.tw")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"

_jar = http.cookiejar.CookieJar()
# 證交所憑證少一個欄位，Python 3.13 以後的嚴格檢查會擋；只關嚴格檢查，憑證照樣驗證
_ctx = ssl.create_default_context()
_ctx.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_jar), urllib.request.HTTPSHandler(context=_ctx))
_twse_warmed = False

EX_CH_RE = re.compile(r"^[A-Za-z0-9_.|]{1,800}$")
CID_RE = re.compile(r"^[A-Z]{2,4}$")


def upstream(url, data=None, referer=None):
    headers = {"User-Agent": UA, "Accept": "application/json, text/plain, */*"}
    if referer:
        headers["Referer"] = referer
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    with _opener.open(req, timeout=8) as r:
        return r.read()


def twse(ex_ch):
    global _twse_warmed
    if not _twse_warmed:
        try:
            upstream(TWSE_BASE + "/stock/index.jsp")
        except Exception:
            pass
        _twse_warmed = True
    q = urllib.parse.urlencode({"ex_ch": ex_ch, "json": "1", "delay": "0", "_": str(int(time.time() * 1000))})
    return upstream(TWSE_BASE + "/stock/api/getStockInfo.jsp?" + q, referer=TWSE_BASE + "/stock/index.jsp")


def top20():
    return upstream(TWSE_WWW + "/rwd/zh/afterTrading/MI_INDEX20?response=json", referer=TWSE_WWW + "/")


def taifex(market, cid):
    body = json.dumps({"MarketType": market, "SymbolType": "F", "KindID": "1", "CID": cid}).encode("utf-8")
    return upstream(TAIFEX_BASE + "/futures/api/getQuoteList", data=body, referer=TAIFEX_BASE + "/futures/")


def futchart(sym):
    body = json.dumps({"SymbolID": sym}).encode("utf-8")
    return upstream(TAIFEX_BASE + "/futures/api/getChartData1M", data=body, referer=TAIFEX_BASE + "/futures/")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # 不要洗版
        pass

    def send(self, code, body, ctype):
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def cors(self):
        # 讓書籤工具（在別的網站上執行）也能向這個小程式拿公開報價
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def err(self, code, msg):
        self.send(code, json.dumps({"error": msg}, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(u.query)
        try:
            if u.path in ("/", "/index.html"):
                with open(os.path.join(HERE, "index.html"), "rb") as f:
                    self.send(200, f.read(), "text/html; charset=utf-8")
            elif u.path == "/api/twse":
                ex_ch = (qs.get("ex_ch") or [""])[0]
                if not EX_CH_RE.match(ex_ch):
                    return self.err(400, "bad ex_ch")
                self.send(200, twse(ex_ch), "application/json; charset=utf-8")
            elif u.path == "/api/top20":
                self.send(200, top20(), "application/json; charset=utf-8")
            elif u.path == "/api/taifex":
                market = (qs.get("market") or ["0"])[0]
                cid = (qs.get("cid") or ["TXF"])[0]
                if market not in ("0", "1") or not CID_RE.match(cid):
                    return self.err(400, "bad params")
                self.send(200, taifex(market, cid), "application/json; charset=utf-8")
            elif u.path == "/api/futchart":
                sym = (qs.get("sym") or [""])[0]
                if not re.match(r"^[A-Z]{3}[A-L][0-9]-[FM]\Z", sym):
                    return self.err(400, "bad sym")
                self.send(200, futchart(sym), "application/json; charset=utf-8")
            else:
                self.err(404, "not found")
        except Exception as e:
            self.err(502, "上游連線失敗：%s" % e)


def main():
    port = 8787
    httpd = None
    for p in range(port, port + 20):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
            port = p
            break
        except OSError:
            continue
    if httpd is None:
        print("找不到可用的連接埠，請關掉其他程式後再試。")
        sys.exit(1)
    url = "http://localhost:%d/" % port
    print("台股即時看盤已啟動：", url)
    print("看盤時請保持這個視窗開著；要結束就關掉視窗或按 Ctrl+C。")
    if os.environ.get("NO_BROWSER") != "1":
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

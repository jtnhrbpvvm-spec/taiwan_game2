#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
site_downloader_universal.py　通用版網站下載工具（自己輸入網址，盡可能把整站資料抓下來）

跟 hope-game-tool 裡兩支舊工具的差別：
    site_downloader.py       只看 HTML 裡寫死的 <link>/<script>/<img>，JS 之後才載入的全都抓不到
    site_downloader_deep.py  用瀏覽器攔截，但只抓得到「瀏覽器當下真的要過」的檔案，而且裡面有很多針對特定遊戲的邏輯
    這一支                   不綁任何特定網站，三種方法一起用、互相補：

    A. 瀏覽器攔截：用 Chromium 真的把網頁跑起來（靜音），載入過程所有回應全部存檔。
       加 --interact 會開出視窗讓你自己登入、點各個頁面，操作期間載入的東西全部照收，關掉視窗才結束。
    B. 原始碼追蹤：把抓到的每個 HTML / CSS / JS / JSON 都掃一遍，找出裡面提到的其他檔案再去抓，
       抓回來的再掃，一直做到沒有新檔案為止。會追：
         - HTML 各種屬性（src / href / srcset / poster / data-* / og:image / inline style …）
         - CSS 的 url(...)、@import
         - JS 的 import / export from / import() / Worker / importScripts / fetch / sourceMappingURL
         - JS、JSON 裡任何「長得像檔案路徑」的字串（"assets/x.png"、"data/items.json" …）
         - manifest、sitemap.xml、robots.txt、service worker 等常見固定檔名
         - 站內 <a> 連結的其他頁面（--depth 控制層數）
    C. 動態路徑推測：JS 裡像 `assets/mob/${id}.png`、"icons/" + n + ".png" 這種「網址是算出來的」，
       優先拿網站自己的資料檔當清單來填（--no-guess 可關掉），全部不綁特定網站：
         - 清單池：已抓到的值跟哪份 JSON 清單重疊最多，就用那份清單整份去試
         - 同名資料檔：/gfx/${g}-${sub}.png 先填 g，再讀 /gfx/<g>.json 裡的值填 sub
         - 變數代入：const k = g + '-' + sub; … '/gfx/' + k + '.png' 會還原成 /gfx/${g}-${sub}.png
         - 數字往外擴：數字洞從中的值往前後擴；兩個數字洞（座標格）往四周擴
         - 幀數清單：JSON 裡 {"資料夾": {"walk_": 12}} 直接展開成 walk_0 … walk_11
         - 路徑前綴學習：JSON 寫 icons/a.png、實際在 assets/icons/a.png 的，照已抓到的資料夾結構補前綴
       都沒線索的才用原始碼裡出現過的數字／名稱硬試。

更新／續抓：選同一個輸出資料夾再跑一次，就會跟網站比對、只換掉有變動的檔案，並補抓新增的檔案。
      網頁、程式、資料表一律重新取得來比對；圖片、音樂等用「這個時間之後有沒有改過」詢問網站，沒改就不下載。
      被換掉的舊檔搬到輸出資料夾的 _舊版備份/<時間>/；網站上已經移除的檔案會留在本機。
      6 小時內檢查過的檔案不再檢查，所以中斷後再跑一次會從沒做完的地方接著做。
      只想續抓、不檢查更新：--no-update；全部重抓：--fresh。

輸出：
    保留網站原本的資料夾結構；其他網域（CDN 等）的檔案放在 _external/<網域>/ 底下。
    檔案內容「不改寫」，原樣保存。資料夾裡會多：
        開啟離線版.bat      雙擊就能離線瀏覽（會開一個本機小伺服器，ES module 才跑得起來）
        _更新紀錄.json      每個檔案上次檢查的時間（更新用）
        _下載報告.txt       抓了什麼、哪些失敗、哪些動態路徑沒猜出來、網站連了哪些 WebSocket / API

使用方式：
    python site_downloader_universal.py                         跳視窗問網址和資料夾
    python site_downloader_universal.py https://example.com/    指定網址
    python site_downloader_universal.py https://example.com/ 輸出資料夾 --interact --depth 3

抓不到的東西（任何下載工具都一樣）：
    - 伺服器端的程式和資料庫；要登入才看得到的內容（用 --interact 自己登入就抓得到登入後載入的檔案）
    - 透過 WebSocket 即時傳的資料（線上遊戲的地圖、怪物、角色狀態大多走這條）
請只用在你自己的網站、或有權取用的內容上。
"""

import os
import re
import sys
import json
import time
import hashlib
import argparse
import posixpath
import threading
from collections import Counter
from email.utils import formatdate
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from urllib.parse import urljoin, urlparse, unquote, quote

try:
    import requests
    from bs4 import BeautifulSoup
except ImportError as _e:   # 別人的電腦沒裝套件時，說清楚原因，不要一閃就關掉
    print(f"缺少套件：{_e.name}\n"
          "請改點兩下「一鍵下載網站.bat」啟動（第一次會自動安裝），\n"
          "或自己執行：python -m pip install requests beautifulsoup4 playwright")
    try:
        input("\n按 Enter 結束…")
    except Exception:
        pass
    sys.exit(1)

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
)

# 看到這些副檔名的字串，就當成「可能是檔案路徑」去試
ASSET_EXTS = (
    "png jpg jpeg gif webp avif svg ico bmp cur apng tga "
    "mp3 ogg oga wav m4a aac flac opus mid "
    "mp4 webm mov m4v ogv m3u8 "
    "woff woff2 ttf otf eot fnt "
    "js mjs cjs css json json5 map wasm xml txt csv tsv yaml yml webmanifest md "
    "bin dat data atlas plist skel spine glb gltf obj mtl ktx ktx2 basis dds pvr astc "
    "tmx tsj tmj ldtk pak unityweb mem symbols zip gz br pdf html htm"
).split()
EXT_ALT = "|".join(sorted(ASSET_EXTS, key=len, reverse=True))
PAGE_EXTS = {"", "html", "htm", "php", "asp", "aspx", "jsp", "shtml"}
# 這些類型的檔案會打開來掃裡面的連結
SCAN_EXTS = {"html", "htm", "php", "css", "js", "mjs", "cjs", "json", "json5", "webmanifest",
             "xml", "svg", "txt", "atlas", "plist", "fnt", "tmx", "tsj", "tmj", "gltf", "m3u8", "mtl"}

URL_ATTRS = {"src", "href", "poster", "data", "background", "xlink:href", "data-src", "data-href",
             "data-original", "data-lazy", "data-lazy-src", "data-bg", "data-background", "data-url",
             "data-image", "data-poster", "data-full", "data-thumb"}
SRCSET_ATTRS = {"srcset", "data-srcset", "imagesrcset"}
LINK_REL_OK = {"stylesheet", "icon", "manifest", "preload", "modulepreload", "prefetch", "shortcut",
               "apple-touch-icon", "apple-touch-icon-precomposed", "apple-touch-startup-image", "mask-icon"}
SKIP_SCHEMES = ("data:", "blob:", "javascript:", "mailto:", "tel:", "about:", "chrome:", "ws:", "wss:")

CSS_URL_RE = re.compile(r"url\(\s*(['\"]?)([^'\")\s]+)\1\s*\)", re.I)
CSS_IMPORT_RE = re.compile(r"@import\s+(['\"])([^'\"]+)\1", re.I)
# JS：確定是要載入檔案的寫法
JS_MODULE_RE = re.compile(
    r"""(?:\bfrom\s*|\bimport\s*\(?\s*|\bimportScripts\s*\(\s*|\bnew\s+(?:Shared)?Worker\s*\(\s*"""
    r"""|\bnew\s+URL\s*\(\s*|\.register\s*\(\s*)(["'`])([^"'`\n$]{1,300})\1""")
JS_LOAD_RE = re.compile(
    r"""(?:\bfetch\s*\(\s*|\.open\s*\(\s*["'](?:GET|get)["']\s*,\s*|\.src\s*=\s*|\.href\s*=\s*"""
    r"""|\bnew\s+Audio\s*\(\s*|\.load(?:Image|Audio|JSON|Texture)?\s*\(\s*)(["'`])([^"'`\n$]{1,300})\1""")
JS_SOURCEMAP_RE = re.compile(r"[#@]\s*sourceMappingURL=([^\s'\"*]+)")
# JS / JSON：任何以已知副檔名結尾的字串
STR_PATH_RE = re.compile(
    r"""(["'`])((?:(?!\1)[^\\\n\r\s<>{}$|^]){1,300}?\.(?:%s))(\?[^"'`\s<>]{0,100})?(#[^"'`\s<>]{0,60})?\1""" % EXT_ALT,
    re.I)
# JS：算出來的網址（模板字串、字串相加）
TPL_BACKTICK_RE = re.compile(r"`([^`\n]{0,200}\$\{[^`\n]{0,300}?\.(?:%s))(?:\?[^`\n]*)?`" % EXT_ALT, re.I)
_STR = r"""(?:"[^"\\\n]{0,150}"|'[^'\\\n]{0,150}')"""
TPL_CHAIN_RE = re.compile(r"%s(?:\s*\+\s*[^\"'\n;+,=]{1,80}?\s*\+\s*%s)+" % (_STR, _STR))
TPL_TOKEN_RE = re.compile(_STR)
_TOK = r"""[\w$.]+|"[^"\\\n]{0,80}"|'[^'\\\n]{0,80}'"""
TPL_TAIL_RE = re.compile(r"\.(?:%s)$" % EXT_ALT, re.I)
WELL_KNOWN = ["robots.txt", "sitemap.xml", "manifest.json", "manifest.webmanifest", "site.webmanifest",
              "favicon.ico", "sw.js", "service-worker.js", "serviceworker.js", "sw-precache.js",
              "asset-manifest.json", "precache-manifest.json", "ngsw.json", "version.json",
              "apple-touch-icon.png", "browserconfig.xml", "humans.txt", "ads.txt", "og-image.png"]

# 推測時填進洞裡的值：含這些字元的多半是一句話或網址，不是檔名的一部分
BAD_VAL_RE = re.compile(r"""[/\\%?#"'<>{}|:\n\t？（）！。，：]|^\s|\s$""")
RECORD_FILE = "_更新紀錄.json"
BACKUP_DIR = "_舊版備份"
RECHECK_SECS = 6 * 3600   # 這段時間內檢查過的檔案不再檢查（中斷後接著跑用）
# 這些會直接重新取得來比對；其他（圖片、音樂…）只問網站「之後有沒有改過」
ALWAYS_GET = {"html", "htm", "css", "js", "mjs", "cjs", "json", "webmanifest", "xml", "txt", ""}
BAD_CHARS_RE = re.compile(r'[<>:"|?*\\\x00-\x1f]')
RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


def sanitize(seg: str) -> str:
    seg = BAD_CHARS_RE.sub("_", seg).rstrip(" .")
    if seg.split(".")[0].lower() in RESERVED:
        seg = "_" + seg
    return seg or "_"


def ext_of(path: str) -> str:
    return posixpath.splitext(path)[1].lower().lstrip(".")


class Cand:
    """一個「想抓的東西」：urls 是照順序嘗試的候選網址（同一個相對路徑可能有好幾種解讀），抓到一個就停。"""
    __slots__ = ("urls", "depth", "page", "sure", "src", "raw")

    def __init__(self, urls, depth=0, page=False, sure=False, src="", raw=""):
        self.urls, self.depth, self.page, self.sure, self.src, self.raw = urls, depth, page, sure, src, raw


class Grabber:
    def __init__(self, entry, out_dir, depth=2, workers=12, external=True, max_mb=300, max_pages=500, delay=0.0):
        self.entry = entry.split("#")[0]
        p = urlparse(self.entry)
        self.host = p.netloc.lower()
        self.root = f"{p.scheme}://{p.netloc}/"
        self.doc_base = urljoin(self.entry, ".")
        self.out_dir = os.path.abspath(out_dir)
        self.max_depth, self.workers, self.external = depth, workers, external
        self.max_bytes, self.max_pages = max_mb * 1024 * 1024, max_pages

        self.lock = threading.Lock()
        self.state = {}            # key(本機相對路徑) -> "ok" | "bad" | "busy"
        self.saved = {}            # key -> 實際存檔的相對路徑
        self.failed_sure = {}      # 確定存在卻抓不到的網址 -> 原因
        self.templates = {}        # 模板字串 -> (來源檔網址)
        self.texts = {}            # key -> 文字內容（給動態路徑推測當字典用）
        self.page_count = 0
        self.probe_miss = 0
        self.n_browser = self.n_static = self.n_guess = 0
        self.req_log, self.ws_log = [], []
        self._guessing = False
        self.tls = threading.local()
        self.delay = delay
        self.memo = {}             # 模板 -> (已中的值組合, 試過的值組合)
        self.tpl_status = {}       # 模板 -> (來源, 沒猜出來的原因 或 None)
        self.failed_rel = set()    # JSON 裡的相對路徑、每種解讀都抓不到的（給前綴學習用）
        self.retried_rel = set()
        self.existing = set()      # 續抓：資料夾裡本來就有的檔
        self.saved_set = set()
        self.n_reused = 0
        self.update = True         # 已經有的檔案要不要跟網站比對更新
        self.record = {}           # 相對路徑 -> [網站的 Last-Modified, 上次檢查時間]
        self.updated = []          # 這次換成新版的檔案
        self.n_checked = self.n_check_fail = 0
        self.stamp = time.strftime("%Y%m%d_%H%M%S")
        self.budget_left = None
        self.ex = None

    # ---------- 網址 <-> 本機路徑 ----------

    def same_host(self, url):
        h = urlparse(url).netloc.lower()
        return h == self.host or h == "www." + self.host or "www." + h == self.host

    def key(self, url):
        """網址 → 輸出資料夾底下的相對路徑（同時拿來當去重用的 key）。
        靜態檔的 ?v=123 這類版本參數直接丟掉；頁面／API 的參數會影響內容，併進檔名。"""
        p = urlparse(url)
        path = unquote(p.path) or "/"
        if path.endswith("/"):
            path += "index.html"
        ext = ext_of(path)
        is_entry = url.split("#")[0] == self.entry
        if p.query and not is_entry and (ext in PAGE_EXTS or path.endswith("/index.html")):
            d, f = posixpath.split(path)
            stem, e = posixpath.splitext(f)
            path = posixpath.join(d, f"{stem}_q_{sanitize(unquote(p.query))[:80]}{e}")
        segs = [sanitize(s) for s in path.split("/") if s not in ("", ".", "..")]
        if not self.same_host(url):
            segs = ["_external", sanitize(p.netloc.lower())] + segs
        rel = "/".join(segs)
        if len(rel) > 200 or len(segs[-1]) > 120:   # Windows 路徑長度限制
            h = hashlib.md5(url.encode()).hexdigest()[:12]
            e = ("." + ext) if ext else ""
            rel = "/".join(segs[:-1])[:120].rstrip("/") + f"/_long_{h}{e}"
        return rel

    def save(self, key, content: bytes, is_html=False):
        rel = key
        if is_html and ext_of(rel) == "":
            rel += ".html"   # 沒副檔名的頁面（/about）存成 about.html，離線伺服器會自動對回來
        full = os.path.join(self.out_dir, *rel.split("/"))
        try:
            os.makedirs(os.path.dirname(full), exist_ok=True)
            if os.path.isdir(full):
                full = os.path.join(full, "index.html")
            if rel in self.existing and os.path.isfile(full):
                self.backup_old(rel, full, content)
            with open(full, "wb") as f:
                f.write(content)
        except OSError:
            # 檔名和資料夾名撞在一起等少見狀況：改放 _conflict/
            rel = "_conflict/" + hashlib.md5(key.encode()).hexdigest()[:12] + "_" + sanitize(rel.split("/")[-1])
            full = os.path.join(self.out_dir, *rel.split("/"))
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "wb") as f:
                f.write(content)
        with self.lock:
            self.saved[key] = rel
        return rel

    # ---------- 更新：跟網站比對已經有的檔案 ----------

    def backup_old(self, rel, full, content):
        """要被新版蓋掉之前：內容真的不一樣才備份"""
        with open(full, "rb") as f:
            old = f.read()
        if old == content:
            return
        dst = os.path.join(self.out_dir, BACKUP_DIR, self.stamp, *rel.split("/"))
        if not os.path.exists(dst):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, "wb") as f:
                f.write(old)
        with self.lock:
            if rel not in self.updated:
                self.updated.append(rel)

    def note(self, rel, modified=""):
        with self.lock:
            self.record[rel] = [modified or "", int(time.time())]
            if len(self.record) % 500 == 0:
                self.save_record()

    def save_record(self):
        full = os.path.join(self.out_dir, RECORD_FILE)
        try:
            with open(full + ".part", "w", encoding="utf-8") as f:
                json.dump(self.record, f, ensure_ascii=False)
            os.replace(full + ".part", full)
        except OSError:
            pass

    def load_record(self):
        try:
            with open(os.path.join(self.out_dir, RECORD_FILE), encoding="utf-8") as f:
                d = json.load(f)
            self.record = {k: v for k, v in d.items() if isinstance(v, list) and len(v) == 2}
        except (OSError, ValueError, AttributeError):
            self.record = {}

    def refresh(self, url, rel):
        """已經有的檔案跟網站比對。有新版回傳 (新內容, content-type)，沒變或問不到回傳 None（沿用本機的）"""
        full = os.path.join(self.out_dir, *rel.split("/"))
        modified, checked = self.record.get(rel, ["", 0])
        if time.time() - checked < RECHECK_SECS:
            return None
        ext = ext_of(urlparse(url).path)
        headers = {}
        if ext not in ALWAYS_GET:
            # 舊版工具抓的沒有紀錄：用本機檔案的時間（＝當時下載的時間）去問
            headers["If-Modified-Since"] = modified or formatdate(os.path.getmtime(full), usegmt=True)
        content, info = self.http_get(url, headers)
        with self.lock:
            self.n_checked += 1
            if self.n_checked % 1000 == 0:
                print(f"  （已比對 {self.n_checked} 個檔案，{len(self.updated)} 個有新版）")
        if content is None:
            if info == "HTTP 304":
                self.note(rel, modified)
            elif info in ("HTTP 404", "HTTP 410"):
                self.note(rel, modified)     # 網站已經移除：留著本機的
            else:
                with self.lock:
                    self.n_check_fail += 1
            return None
        if "html" in (info or "").lower() and ext not in PAGE_EXTS:
            return None                      # 假 404
        self.note(rel, self.tls.modified)
        with open(full, "rb") as f:
            if f.read() == content:
                return None
        return content, info

    def existing_cands(self):
        """把資料夾裡已經有的檔案還原成網址（檔名被改寫過、還原不了的，和其他網域的，跳過）"""
        out = []
        for rel in sorted(self.existing, key=lambda r: (ext_of(r) not in ALWAYS_GET, r)):
            if rel.startswith("_") or "_q_" in rel:
                continue
            url = self.root + quote(rel, safe="/")
            if self.key(url) == rel:
                out.append(Cand([url], depth=self.max_depth, src="更新"))
        return out

    # ---------- 從內容裡找出其他檔案 ----------

    def cand(self, raw, bases, **kw):
        raw = (raw or "").strip()
        if not raw or raw[0] == "#" or raw.startswith("%23") or len(raw) > 600:
            return None
        low = raw.lower()
        if low.startswith(SKIP_SCHEMES):
            return None
        if re.match(r"^[a-z][a-z0-9+.\-]*:", low) and not low.startswith(("http:", "https:")):
            return None
        urls = []
        for b in bases:
            try:
                u = urljoin(b, raw).split("#")[0]
            except ValueError:
                continue
            if not u.startswith(("http://", "https://")) or u in urls:
                continue
            if not self.same_host(u) and not self.external:
                continue
            urls.append(u)
        return Cand(urls, raw=raw, **kw) if urls else None

    def refs_css(self, text, base, out, src):
        for m in CSS_URL_RE.finditer(text):
            out.append(self.cand(m.group(2), [base], sure=True, src=src))
        for m in CSS_IMPORT_RE.finditer(text):
            out.append(self.cand(m.group(2), [base], sure=True, src=src))

    def refs_strings(self, text, bases, out, src):
        """任何以已知副檔名結尾的字串。不確定是相對於誰，所以每種解讀都試。"""
        for m in STR_PATH_RE.finditer(text):
            raw = m.group(2)
            if raw.startswith(("http://", "https://", "//", "/", "./", "../")) or "/" in raw or len(raw) < 80:
                out.append(self.cand(raw + (m.group(3) or ""), bases, src=src))

    def refs_js(self, text, script_url, out, src):
        bases = [script_url, self.doc_base, self.root]
        for m in JS_MODULE_RE.finditer(text):
            raw = m.group(2)
            if not raw.startswith(("./", "../", "/", "http://", "https://")):
                continue   # import "react" 這種套件名不是網址
            c = self.cand(raw, [script_url], sure=True, src=src)
            if c and ext_of(urlparse(c.urls[0]).path) == "":
                c.urls.append(c.urls[0] + ".js")   # import './foo' 省略副檔名
                c.sure = False
            out.append(c)
        for m in JS_LOAD_RE.finditer(text):
            raw = m.group(2)
            if "/" in raw or "." in raw:
                c = self.cand(raw, [self.doc_base, script_url, self.root], src=src)
                if c and all(self.same_host(u) or ext_of(urlparse(u).path) in ASSET_EXTS for u in c.urls):
                    out.append(c)
        for m in JS_SOURCEMAP_RE.finditer(text):
            out.append(self.cand(m.group(1), [script_url], src=src))
        self.refs_strings(text, bases, out, src)
        found, spots = [], {}
        for m in TPL_BACKTICK_RE.finditer(text):
            found.append(m.group(1))
            spots.setdefault(m.group(1), m.start())
        for m in TPL_CHAIN_RE.finditer(text):
            # 'a/' + x + '/b' + y + '.png' + … → a/${x}/b${y}.png（截到最後一個以副檔名結尾的字串為止）
            chain, pos, parts, cut = m.group(0), 0, [], -1
            for t in TPL_TOKEN_RE.finditer(chain):
                if parts:
                    parts.append("${" + chain[pos:t.start()].strip(" +\t") + "}")
                parts.append(t.group(0)[1:-1])
                pos = t.end()
                if TPL_TAIL_RE.search(parts[-1]):
                    cut = len(parts)
            if cut > 1:
                found.append("".join(parts[:cut]))
                spots.setdefault(found[-1], m.start())
        for tpl in found:
            self.templates.setdefault(tpl, script_url)
            for name in set(re.findall(r"\$\{([A-Za-z_$][\w$]*)\}", tpl)):
                rx = r"(?<![\w$.])" + re.escape(name) + r"\s*=\s*((?:%s)(?:\s*\+\s*(?:%s))+)\s*[,;\n)]" % (_TOK, _TOK)
                hits = list(re.finditer(rx, text))
                if len(name) <= 2:
                    # 壓縮過的程式到處都叫 t、e、n：只認模板前面不遠處的那一個，不然會湊出一堆不存在的網址
                    at = spots.get(tpl, 0)
                    hits = [h for h in hits if 0 <= at - h.end() <= 400][-1:]
                for m in hits[:3]:
                    toks = re.findall(_TOK, m.group(1))
                    if any(t[0] in "\"'" for t in toks):
                        piece = "".join(t[1:-1] if t[0] in "\"'" else "${" + t + "}" for t in toks)
                        self.templates.setdefault(tpl.replace("${" + name + "}", piece), script_url)

    def refs_html(self, text, url, depth, out):
        soup = BeautifulSoup(text, "html.parser")
        base = url
        b = soup.find("base", href=True)
        if b:
            base = urljoin(url, b["href"])
        for tag in soup.find_all(True):
            name = tag.name.lower()
            rel = " ".join(tag.get("rel") or []).lower() if name == "link" else ""
            for attr, val in list(tag.attrs.items()):
                if isinstance(val, list):
                    val = " ".join(val)
                if not isinstance(val, str) or not val.strip():
                    continue
                a = attr.lower()
                if name in ("a", "area", "iframe", "frame") and a in ("href", "src"):
                    c = self.cand(val, [base], src=url)
                    if not c:
                        continue
                    e = ext_of(urlparse(c.urls[0]).path)
                    if e in PAGE_EXTS:
                        if self.same_host(c.urls[0]) and depth < self.max_depth:
                            c.page, c.depth = True, depth + 1
                            out.append(c)
                    elif e in ASSET_EXTS:
                        out.append(c)
                elif name == "link" and a == "href":
                    if not rel or set(rel.split()) & LINK_REL_OK or ext_of(urlparse(val).path) in ASSET_EXTS:
                        out.append(self.cand(val, [base], sure=True, src=url))
                elif name == "base" or name == "form":
                    continue
                elif a in URL_ATTRS:
                    out.append(self.cand(val, [base], sure=True, src=url))
                elif a in SRCSET_ATTRS:
                    for item in val.split(","):
                        bits = item.strip().split()
                        if bits:
                            out.append(self.cand(bits[0], [base], sure=True, src=url))
                elif a == "style":
                    self.refs_css(val, base, out, url)
                elif a == "content" or a.startswith("data-"):
                    v = val.strip()
                    if " " not in v and ext_of(urlparse(v).path) in ASSET_EXTS and ("/" in v or a != "content"):
                        out.append(self.cand(v, [base, self.root], src=url))
        for st in soup.find_all("style"):
            self.refs_css(st.get_text() or "", base, out, url)
        for sc in soup.find_all("script"):
            if not sc.get("src"):
                body = sc.string or sc.get_text() or ""
                if body.strip():
                    self.refs_js(body, base, out, url)
                    with self.lock:
                        self.texts[self.key(url) + "#inline" + str(len(self.texts))] = body

    def scan(self, url, content: bytes, ctype: str, depth: int):
        """回傳從這個檔案裡找到的新候選清單"""
        ext = ext_of(urlparse(url).path)
        ctype = (ctype or "").lower()
        is_html = "html" in ctype or (ext in ("html", "htm") and not ctype)
        kind = None
        if is_html:
            kind = "html"
        elif ext == "css" or "text/css" in ctype:
            kind = "css"
        elif ext in ("js", "mjs", "cjs") or "javascript" in ctype:
            kind = "js"
        elif ext in SCAN_EXTS or "json" in ctype or "xml" in ctype or ctype.startswith("text/"):
            kind = "text"
        if not kind or len(content) > 40 * 1024 * 1024:
            return []
        text = content.decode("utf-8", "replace")
        out = []
        if kind == "html":
            self.refs_html(text, url, depth, out)
        elif kind == "css":
            self.refs_css(text, url, out, url)
        elif kind == "js":
            self.refs_js(text, url, out, url)
        else:
            t = text.replace("\\/", "/")
            bases = [url, self.doc_base, self.root]
            self.refs_strings(t, bases, out, url)
            if "<loc>" in t:   # sitemap
                for m in re.finditer(r"<loc>\s*([^<\s]+)\s*</loc>", t):
                    c = self.cand(m.group(1), [url], src=url)
                    if c and self.same_host(c.urls[0]):
                        c.page, c.depth = ext_of(urlparse(c.urls[0]).path) in PAGE_EXTS, 1
                        out.append(c)
            for m in re.finditer(r"(?im)^\s*sitemap:\s*(\S+)", t):   # robots.txt
                out.append(self.cand(m.group(1), [url], src=url))
            for m in re.finditer(r"""(?:xlink:href|href|src)\s*=\s*(["'])([^"']+)\1""", t):   # svg / xml
                out.append(self.cand(m.group(2), [url], src=url))
            for m in CSS_URL_RE.finditer(t):
                out.append(self.cand(m.group(2), [url], src=url))
        if kind in ("js", "text") and len(text) < 20 * 1024 * 1024:
            with self.lock:
                self.texts[self.key(url)] = text
        return [c for c in out if c]

    # ---------- 下載 ----------

    def session(self):
        s = getattr(self.tls, "s", None)
        if s is None:
            s = requests.Session()
            s.headers.update({"User-Agent": USER_AGENT, "Accept": "*/*",
                              "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8", "Referer": self.entry})
            self.tls.s = s
        return s

    def http_get(self, url, headers=None):
        """回傳 (內容, content-type) 或 (None, 原因)"""
        last = ""
        for attempt in range(3):
            if self.delay:
                time.sleep(self.delay)
            try:
                with self.session().get(url, timeout=(10, 60), stream=True, headers=headers) as r:
                    self.tls.modified = r.headers.get("Last-Modified", "")
                    if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                        time.sleep(1.5 * (attempt + 1))
                        last = f"HTTP {r.status_code}"
                        continue
                    if r.status_code != 200:
                        if int(r.headers.get("Content-Length") or 0) < 200000:
                            r.content   # 把內容讀完，連線才能重複使用（不然每個 404 都要重新握手，很慢）
                        return None, f"HTTP {r.status_code}"
                    chunks, size = [], 0
                    for ch in r.iter_content(65536):
                        chunks.append(ch)
                        size += len(ch)
                        if size > self.max_bytes:
                            return None, f"超過大小上限 {self.max_bytes // 1048576}MB"
                    return b"".join(chunks), r.headers.get("Content-Type", "")
            except requests.RequestException as e:
                last = type(e).__name__
                time.sleep(1 + attempt)
        return None, last or "連線失敗"

    def process(self, c: Cand):
        """抓一個候選（依序試它的每個網址），回傳從抓到的檔案裡再找出來的新候選"""
        reason = ""
        for url in c.urls:
            k = self.key(url)
            with self.lock:
                st = self.state.get(k)
                if st in ("ok", "busy"):
                    return []
                if st == "bad":
                    continue
                if c.page:
                    if self.page_count >= self.max_pages:
                        return []
                    self.page_count += 1
                self.state[k] = "busy"
                old = k if k in self.existing else (k + ".html" if k + ".html" in self.existing else None)
                if old:
                    self.state[k] = "ok"
                    self.n_reused += 1
            if old:   # 本機已經有：先看網站有沒有新版，沒有就只掃內容找新連結
                new = self.refresh(url, old) if self.update and self.same_host(url) else None
                if new:
                    self.save(old, new[0])
                    print(f"  [更新] {old}  ({len(new[0]):,} bytes)")
                    return self.scan(url, new[0], new[1], c.depth)
                e = ext_of(old)
                if e in SCAN_EXTS or e in ("html", "htm"):
                    try:
                        with open(os.path.join(self.out_dir, *old.split("/")), "rb") as f:
                            data = f.read()
                        return self.scan(url, data, "text/html" if e in ("html", "htm") else "", c.depth)
                    except OSError:
                        pass
                return []
            content, info = self.http_get(url)
            ext = ext_of(urlparse(url).path)
            is_html = content is not None and "html" in (info or "").lower()
            if content is not None and is_html and ext not in PAGE_EXTS:
                content, info = None, "伺服器回的是網頁不是檔案（假 404）"
            if content is None:
                reason = info
                with self.lock:
                    self.state[k] = "bad"
                    self.probe_miss += 1
                continue
            modified = self.tls.modified
            rel = self.save(k, content, is_html)
            self.note(rel, modified)
            with self.lock:
                self.state[k] = "ok"
                if self._guessing:
                    self.n_guess += 1
                else:
                    self.n_static += 1
                n = len(self.saved)
            print(f"  [{n:>5}] {rel}  ({len(content):,} bytes)")
            return self.scan(url, content, info, c.depth)
        r0 = (c.raw or "").split("?")[0]
        if (r0 and "/" in r0 and not r0.startswith(("/", "http:", "https:", "//")) and ext_of(r0) in ASSET_EXTS
                and c.src not in ("推測", "前綴學習", "幀數清單")):
            with self.lock:
                self.failed_rel.add(c.raw)
        if c.sure and reason and len(c.urls) == 1:
            with self.lock:
                self.failed_sure[c.urls[0]] = f"{reason}（出現在 {c.src}）"
        return []

    def drain(self, cands):
        """把候選清單抓完，抓到的檔案裡又冒出新的就繼續，直到沒有為止"""
        ex = self.ex
        if ex is None:
            with ThreadPoolExecutor(self.workers) as self.ex:
                return self.drain(cands)
        if True:
            pending = {ex.submit(self.process, c) for c in cands if c}
            while pending:
                done, pending = wait(pending, return_when=FIRST_COMPLETED)
                for f in done:
                    try:
                        new = f.result()
                    except Exception as e:   # 單一檔案出包不要讓整個流程停掉
                        print(f"  [略過] 處理時發生錯誤：{e!r}")
                        new = []
                    for c in new:
                        pending.add(ex.submit(self.process, c))

    # ---------- A. 瀏覽器攔截 ----------

    def browser_capture(self, wait_s, interact):
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            print("（沒有安裝 playwright，略過瀏覽器攔截。安裝：pip install playwright 然後 playwright install chromium）")
            return []
        captured = []   # (url, content, ctype)
        retry = []      # 瀏覽器拿不到內容的（影片分段、導頁中斷…），之後改用一般下載補

        def on_response(resp):
            try:
                req = resp.request
                url = resp.url.split("#")[0]
                if not url.startswith(("http://", "https://")):
                    return
                self.req_log.append(f"{resp.status} {req.method} {req.resource_type} {url}")
                if req.method != "GET":
                    return
                if not self.same_host(url) and not self.external:
                    return
                if resp.status == 206:
                    retry.append(url)
                    return
                if resp.status != 200:
                    return
                k = self.key(url)
                if self.state.get(k) == "ok":
                    return
                try:
                    body = resp.body()
                except Exception:
                    retry.append(url)
                    return
                ctype = resp.headers.get("content-type", "")
                is_html = "html" in ctype.lower()
                if is_html and ext_of(urlparse(url).path) not in PAGE_EXTS:
                    return
                rel = self.save(k, body, is_html)
                self.note(rel, resp.headers.get("last-modified", ""))
                self.state[k] = "ok"
                self.n_browser += 1
                captured.append((url, body, ctype))
                print(f"  [瀏覽器 {len(self.saved):>5}] {rel}  ({len(body):,} bytes)")
            except Exception as e:
                print(f"  [略過] {e!r}")

        try:
            with sync_playwright() as p:
                try:
                    browser = p.chromium.launch(headless=not interact, args=["--mute-audio"])
                except Exception as e:
                    print(f"（Chromium 開不起來，略過瀏覽器攔截：{str(e).splitlines()[0]}）\n"
                          "  第一次使用請先執行：playwright install chromium")
                    return []
                ctx = browser.new_context(service_workers="block", ignore_https_errors=True, locale="zh-TW",
                                          viewport={"width": 1366, "height": 850}, user_agent=USER_AGENT)
                ctx.on("response", on_response)
                ctx.on("page", lambda pg: pg.on("websocket", lambda ws: self.ws_log.append(ws.url)))
                page = ctx.new_page()
                try:
                    page.goto(self.entry, wait_until="load", timeout=60000)
                except Exception as e:
                    print(f"  （頁面載入逾時或失敗，繼續處理已經收到的部分：{str(e).splitlines()[0]}）")
                try:
                    page.wait_for_load_state("networkidle", timeout=15000)
                except Exception:
                    pass
                try:   # 一路捲到底，觸發延遲載入的圖片
                    page.evaluate("""async () => { for (let i = 0; i < 40; i++) {
                        const before = window.scrollY; window.scrollBy(0, window.innerHeight * 0.9);
                        await new Promise(r => setTimeout(r, 200));
                        if (window.scrollY === before) break; } window.scrollTo(0, 0); }""")
                except Exception:
                    pass
                page.wait_for_timeout(int(wait_s * 1000))
                try:
                    dom = page.content()
                    full = os.path.join(self.out_dir, "_渲染後的畫面.html")
                    with open(full, "w", encoding="utf-8") as f:
                        f.write(dom)
                    captured.append((self.entry, dom.encode("utf-8"), "text/html"))
                except Exception:
                    pass
                if interact:
                    print("\n" + "=" * 62)
                    print("瀏覽器視窗已開啟（靜音）。請在裡面自由操作：登入、切換各個頁面、")
                    print("把想保存的畫面都點開一次。操作期間載入的檔案會全部存下來。")
                    print("操作完「關掉那個瀏覽器視窗」，程式就會繼續下一步。")
                    print("=" * 62 + "\n")
                    try:
                        while ctx.pages:
                            ctx.pages[0].wait_for_timeout(500)
                    except Exception:
                        pass
                try:
                    browser.close()
                except Exception:
                    pass
        except Exception as e:
            print(f"（瀏覽器攔截中斷：{str(e).splitlines()[0]}）")

        out = []
        for url, body, ctype in captured:
            out.extend(self.scan(url, body, ctype, 0))
        out.extend(Cand([u], src="瀏覽器") for u in dict.fromkeys(retry))
        return out

    # ---------- C. 動態路徑推測 ----------
    #
    # 網站自己的資料檔通常就是最完整的清單，所以推測時優先「拿網站給的清單填空」，最後才用字典硬試：
    #   1. 清單池：把每個下載到的 JSON 拆成一堆「值的集合」（陣列、物件的 key、物件的值）。
    #      模板已經抓到的值跟哪個集合重疊最多，就拿那個集合整份去填（例：已抓 2776 個圖示編號 → 找到含 3961 個編號的那份清單）
    #   2. 同名資料檔：/gfx/${g}-${sub}.png 這種多個洞的，先填第一個洞（g），再讀 /gfx/<g>.json 這種「同名的資料檔」，
    #      裡面的值拿來填後面的洞
    #   3. 數字往外擴：數字的洞從已中的值往前後擴；兩個數字洞（座標格）就從中的格子往四周擴
    #   4. 幀數清單：JSON 裡 {"資料夾/路徑": {"檔名前綴_": 張數}} 這種，直接展開成每一張圖
    #   5. 路徑前綴學習：JSON 裡寫 "icons/a/b.png" 但實際在 /assets/icons/a/b.png 的，照已抓到的資料夾結構補前綴
    # 上面都沒線索的模板，才用原始碼裡出現過的數字／名稱當字典去試。

    def disk_json(self, rel, limit=8 * 1024 * 1024):
        full = os.path.join(self.out_dir, *rel.split("/"))
        try:
            if os.path.getsize(full) > limit:
                return None
            with open(full, "rb") as f:
                return json.loads(f.read().decode("utf-8", "replace"))
        except Exception:
            return None

    @staticmethod
    def norm_vals(items):
        out = set()
        for x in items:
            if isinstance(x, bool) or x is None:
                continue
            if isinstance(x, int):
                if 0 <= x <= 10 ** 7:
                    out.add(str(x))
            elif isinstance(x, str):
                x = x.strip()
                if not x or len(x) > 80:
                    continue
                for t in {x, *re.split(r"[|,;\s]+", x)} if re.search(r"[|,;]", x) else {x}:
                    if t and len(t) <= 80:
                        out.add(t)
                        if t[0] in "$#@:" and len(t) > 1:
                            out.add(t[1:])
        return out

    def build_pools(self):
        """讀遍已下載的 JSON，整理出「值的集合」清單和幀數清單"""
        pools, seen, manifests = [], set(), []
        rels = [r for r in set(self.saved.values()) if r.endswith((".json", ".webmanifest")) and not r.startswith("_")]

        def add(vals):
            if len(vals) >= 3:
                f = frozenset(vals)
                if f not in seen and len(f) <= 200000:
                    seen.add(f)
                    pools.append(f)

        def walk(o, depth=0):
            if depth > 12 or len(pools) > 60000:
                return
            if isinstance(o, dict):
                add(self.norm_vals(o.keys()))
                add(self.norm_vals(v for v in o.values() if not isinstance(v, (dict, list))))
                for k, v in o.items():
                    if isinstance(k, str) and "/" in k and not ext_of(k) and isinstance(v, (dict, list)) and v:
                        if isinstance(v, dict) and all(isinstance(n, int) and not isinstance(n, bool) and 0 < n <= 5000
                                                       for n in v.values()):
                            manifests.append((k, v))
                        elif isinstance(v, list) and all(isinstance(n, str) and ext_of(n) in ASSET_EXTS for n in v):
                            manifests.append((k, v))
                    if isinstance(v, (dict, list)):
                        walk(v, depth + 1)
            elif isinstance(o, list):
                add(self.norm_vals(v for v in o if not isinstance(v, (dict, list))))
                for v in o:
                    if isinstance(v, (dict, list)):
                        walk(v, depth + 1)

        # 小檔很多（每個外型一個 json）時只讀一部分當代表，大一點的清單檔全讀
        small, big = [], []
        for r in rels:
            try:
                (small if os.path.getsize(os.path.join(self.out_dir, *r.split("/"))) < 300 else big).append(r)
            except OSError:
                pass
        for r in big + small[:3000]:
            d = self.disk_json(r)
            if d is not None:
                walk(d)
        return pools, manifests

    def pick_pools(self, K, pools, cap=80000):
        """跟已知值重疊最多的幾個集合"""
        if len(K) < 2:
            return set()
        scored = []
        for P in pools:
            ov = len(P & K)
            if ov >= 2 and (ov >= 0.5 * len(K) or ov >= 0.6 * len(P)) and len(P - K):
                scored.append((ov, len(P), P))
        scored.sort(key=lambda x: (-x[0], x[1]))
        out = set()
        for _, _, P in scored[:8]:
            out |= P
            if len(out) > cap:
                break
        return out - K

    def dir_pools(self, prefix):
        """模板開頭那個資料夾裡的 JSON（例：/state-icons/${n}.png → /state-icons/list.json）"""
        d = prefix.lstrip("/")
        d = d if d.endswith("/") else posixpath.dirname(d) + "/"
        out = set()
        for r in [r for r in set(self.saved.values()) if r.startswith(d) and r.endswith(".json") and "/" not in r[len(d):]][:200]:
            o = self.disk_json(r)
            stack = [o]
            while stack and len(out) < 50000:
                x = stack.pop()
                if isinstance(x, dict):
                    out |= self.norm_vals(x.keys())
                    stack.extend(x.values())
                elif isinstance(x, list):
                    stack.extend(x)
                else:
                    out |= self.norm_vals([x])
        return out

    def sibling_vals(self, stem):
        """/gfx/171 → 讀 /gfx/171.json（或 .txt）裡所有的值"""
        s = stem.lstrip("/")
        for e in ("json", "txt"):
            if s + "." + e in self.saved_set:
                o = self.disk_json(s + "." + e)
                out, stack = set(), [o]
                while stack and len(out) < 20000:
                    x = stack.pop()
                    if isinstance(x, dict):
                        stack.extend(x.values())
                    elif isinstance(x, list):
                        stack.extend(x)
                    else:
                        out |= self.norm_vals([x])
                return out
        return set()

    def guess_templates(self, budget, pools):
        blob = "\n".join(v for k, v in list(self.texts.items())[:3000])
        nums = Counter(re.findall(r"(?<![\w.])\d{1,6}(?![\w.])", blob))
        words = Counter(m.group(2) for m in re.finditer(
            r"""(["'`])([\w\-一-鿿぀-ヿ]{1,40})\1""", blob))
        num_vals = [n for n, _ in nums.most_common()][:5000]
        word_vals = [w for w, _ in words.most_common() if not w.isdigit()][:3000]

        items, seen = [], set()
        for tpl, src in list(self.templates.items()):
            lits = re.split(r"\$\{[^{}]*\}", tpl)
            lits[-1] = lits[-1].split("?")[0]
            lits[0] = re.split(r"""[\s"'(=<>,]""", lits[0])[-1]   # 模板字串前面夾著 HTML（<img src="/a/${x}.png）時只留網址
            key = tuple(lits)
            if key in seen or len(lits) < 2:
                continue
            seen.add(key)
            if "${" in "".join(lits) or "}" in "".join(lits) or len(lits) > 4:
                self.tpl_status[tpl] = (src, "寫法太複雜")
            elif lits[0].startswith(("http:", "https:", "//")):
                self.tpl_status[tpl] = (src, "其他網域")
            elif len(re.sub(r"[/.]", "", lits[0])) < 2 or "/" not in lits[0]:
                self.tpl_status[tpl] = (src, "開頭不是固定路徑，無從猜起")
            else:
                items.append((tpl, src, lits))
        items.sort(key=lambda x: len(x[2]))
        files = ["/" + r for r in self.saved_set if not r.startswith("_")]
        print(f"\n[C] 動態路徑推測：{len(items)} 條網址模板、{len(pools)} 份清單，剩餘嘗試額度 {budget[0]}")

        for idx, (tpl, src, lits) in enumerate(items):
            L = tuple(lits)
            if budget[0] <= 0:
                self.tpl_status[tpl] = (src, "嘗試次數用完（--guess-limit 調高）")
                continue
            cap = [max(3000, budget[0] * 2 // max(1, len(items) - idx))]
            nh = len(lits) - 1
            bases = [self.doc_base, src, self.root]
            head = "^" if lits[0].startswith("/") else "^/(?:.*/)?"
            rx = re.compile(head + "([^/]+?)".join(re.escape(unquote(l)) for l in lits) + "$")
            known, tried = self.memo.setdefault(L, (set(), set()))
            known |= {m.groups() for m in map(rx.match, files) if m}
            before = len(known)

            def probe(tuples):
                tuples = [t for t in dict.fromkeys(tuples) if t not in tried and t not in known
                          and all(BAD_VAL_RE.search(v) is None and v.count(" ") <= 2 for v in t)]
                tuples = tuples[: max(0, min(budget[0], cap[0]))]
                budget[0] -= len(tuples)
                cap[0] -= len(tuples)
                tried.update(tuples)
                cs = {}
                for t in tuples:
                    c = self.cand(lits[0] + "".join(v + l for v, l in zip(t, lits[1:])), bases, src="推測")
                    if c:
                        cs[t] = c
                self.drain(list(cs.values()))
                hits = {t for t, c in cs.items() if any(self.state.get(self.key(u)) == "ok" for u in c.urls)}
                known.update(hits)
                return hits

            def grow1(mk, hits, j, span=12):
                """數字洞：從中的值往前後擴，直到擴不出新的"""
                new = set(hits)
                while new and budget[0] > 0 and cap[0] > 0:
                    nxt = []
                    for t in new:
                        s = t[j]
                        if s.isdigit():
                            w = len(s) if s.startswith("0") and len(s) > 1 else 0
                            nxt += [mk(t, str(int(s) + d).zfill(w)) for d in range(-span, span + 1) if int(s) + d >= 0]
                    new = probe(nxt)

            def grow2(seed, hits):
                """兩個數字洞（座標格）：先粗掃，再從中的格子往四周（半徑 2）擴"""
                new = set(hits)
                if not new:
                    new = probe([seed + (str(a), str(b)) for a in range(0, 33, 4) for b in range(0, 33, 4)])
                while new and budget[0] > 0 and cap[0] > 0:
                    nxt = []
                    for t in new:
                        if t[-1].isdigit() and t[-2].isdigit():
                            a, b = int(t[-2]), int(t[-1])
                            nxt += [seed + (str(a + da), str(b + db)) for da in range(-2, 3) for db in range(-2, 3)
                                    if a + da >= 0 and b + db >= 0]
                    new = probe(nxt)

            if nh == 1:
                K = {t[0] for t in known}
                mk = lambda t, v: (v,)
                vals = self.pick_pools(K, pools)
                if not vals:   # 沒有重疊的清單，才看模板所在資料夾自己的清單檔（例：/state-icons/list.json）
                    vals = self.dir_pools(lits[0])
                    if len(vals) > 5000:   # 資料夾裡是一大堆資料表，不是清單
                        vals = set()
                probe([(v,) for v in sorted(vals, key=lambda v: (not v.isdigit(), len(v), v))])
                if not vals:
                    hits = probe([(str(i),) for i in range(21)] + [(v,) for v in num_vals[:40] + word_vals[:80]])
                    if hits or K:   # 有中過才動用整本字典
                        probe([(v,) for v in num_vals[40:] + word_vals[80:]])
                grow1(mk, {t for t in known if t[0].isdigit()}, 0)
            else:
                # 第一個洞的候選：已知的 ＋ 同開頭的其他模板中過的 ＋ 跟它們重疊的清單
                firsts = {t[0] for t in known}
                for other, (k2, _t) in self.memo.items():
                    if other != L and other[0] == lits[0]:
                        firsts |= {t[0] for t in k2}
                firsts |= self.pick_pools(firsts, pools)
                firsts = sorted(firsts, key=lambda v: (not v.isdigit(), int(v) if v.isdigit() else 0, v))
                rest_known = {}
                for t in known:
                    rest_known.setdefault(t[0], set()).add(t[1:])
                sibs = {s: self.sibling_vals(lits[0] + s) for s in firsts}
                if any(sibs.values()):   # 有同名資料檔的話，只用有資料檔或已經中過的種子
                    firsts = [s for s in firsts if sibs[s] or s in rest_known]
                for s in firsts:
                    if budget[0] <= 0 or cap[0] <= 0:
                        break
                    sib = sibs.get(s) or set()
                    mine = rest_known.get(s, set())
                    if nh == 2:
                        vals = sib | {r[0] for r in mine}
                        if not vals:
                            vals = {str(i) for i in range(21)} | {r[0] for rs in rest_known.values() for r in rs}
                        hits = probe([(s, v) for v in sorted(vals)]) | {(s,) + r for r in mine}
                        if not sib:
                            grow1(lambda t, v: (t[0], v), hits, 1)
                    else:   # 三個洞：後兩個當成座標格
                        grow2((s,), {(s,) + r for r in mine})
            self.tpl_status[tpl] = (src, None if known else "試不出來")
            if len(known) > before:
                print(f"  [推測成功] {tpl}  → 多抓到 {len(known) - before} 個（累計 {len(known)}）")

    def expand_manifests(self, budget, manifests):
        """{"assets/anim/哥布林": {"d0/walk_": 12, ...}} → assets/anim/哥布林/d0/walk_0.png … walk_11.png"""
        if not manifests:
            return
        groups = {}
        for k, v in manifests:
            groups.setdefault("/".join(k.strip("/").split("/")[:2]), []).append((k.strip("/"), v))
        for g, entries in groups.items():
            if budget[0] <= 0:
                break
            exts = [e for t in self.templates for e in [ext_of(t.split("?")[0])] if "/" + g + "/" in t and e]
            exts += [ext_of(r) for r in self.saved_set if r.startswith(g + "/")]
            order = [e for e, _ in Counter(exts).most_common()] + ["png", "webp", "jpg", "gif"]
            k0, v0 = entries[0]
            fmt = None
            if isinstance(v0, dict):
                p0 = next(iter(v0))
                for e in dict.fromkeys(order):
                    for start in (0, 1):
                        c = self.cand(f"{k0}/{p0}{start}.{e}", [self.root, self.doc_base], src="幀數清單")
                        if c:
                            self.drain([c])
                            if any(self.state.get(self.key(u)) == "ok" for u in c.urls):
                                fmt = (e, start)
                                break
                    if fmt:
                        break
                if not fmt:
                    continue
            urls = []
            for k, v in entries:
                if isinstance(v, dict):
                    for p, n in v.items():
                        urls += [f"{k}/{p}{i}.{fmt[0]}" for i in range(fmt[1], fmt[1] + n)]
                else:
                    urls += [f"{k}/{x}" for x in v]
            urls = [u for u in urls if u not in self.saved_set][: budget[0]]
            budget[0] -= len(urls)
            print(f"  [幀數清單] {g}/…：{len(entries)} 個資料夾，展開 {len(urls)} 個檔")
            self.drain([self.cand(u, [self.root, self.doc_base], src="幀數清單") for u in urls])

    def retry_prefixes(self, budget):
        """JSON 寫 icons/x/y.png、實際在 assets/icons/x/y.png：照已抓到的資料夾結構補上前綴再試"""
        fails = sorted(self.failed_rel - self.retried_rel)
        self.retried_rel |= set(fails)
        if not fails:
            return
        index = {}   # 資料夾尾段 → 前綴
        firsts = {}
        for r in self.saved_set:
            segs = r.split("/")[:-1]
            for i in range(len(segs)):
                index.setdefault("/".join(segs[i:]), set()).add("/".join(segs[:i]))
                firsts.setdefault(segs[i], set()).add("/".join(segs[:i]))
        cands = []
        for raw in fails:
            path = raw.split("?")[0].lstrip("./")
            d = posixpath.dirname(path)
            pre = index.get(d) or firsts.get(d.split("/")[0]) or set()
            for p in sorted(pre, key=len)[:3]:
                cands.append(self.cand((p + "/" if p else "") + raw.lstrip("./"), [self.root], src="前綴學習"))
        cands = [c for c in cands if c][: budget[0]]
        budget[0] -= len(cands)
        if cands:
            print(f"  [前綴學習] {len(fails)} 個相對路徑抓不到，補前綴重試 {len(cands)} 次")
            self.drain(cands)

    def guess_phase(self, limit):
        self._guessing = True
        budget = [limit]
        for rnd in range(4):
            before = self.n_guess
            self.saved_set = set(self.saved.values())
            pools, manifests = self.build_pools()
            self.guess_templates(budget, pools)
            self.saved_set = set(self.saved.values())
            self.expand_manifests(budget, manifests)
            self.saved_set = set(self.saved.values())
            self.retry_prefixes(budget)
            got = self.n_guess - before
            print(f"  第 {rnd + 1} 輪推測多抓到 {got} 個，剩餘額度 {budget[0]}")
            if got == 0 or budget[0] <= 0:
                break
        self.budget_left = budget[0]
        self.unresolved = [(t, s, why) for t, (s, why) in self.tpl_status.items() if why]
        self._guessing = False

    def register_existing(self):
        """續抓：輸出資料夾裡已經有的檔案先登記起來，不重複下載"""
        n = 0
        for dp, dn, fn in os.walk(self.out_dir):
            if os.path.abspath(dp) == self.out_dir and BACKUP_DIR in dn:
                dn.remove(BACKUP_DIR)
            for f in fn:
                rel = os.path.relpath(os.path.join(dp, f), self.out_dir).replace(os.sep, "/")
                if rel.startswith("_") and "/" not in rel or f.endswith(".bat"):
                    continue
                self.saved[rel] = rel
                self.existing.add(rel)
                n += 1
        if n:
            how = "會跟網站比對，有新版才換掉" if self.update else "不會重新下載"
            print(f"（資料夾裡已有 {n} 個檔，{how}；要全部重抓請加 --fresh）")

    # ---------- 主流程 ----------

    def run(self, wait_s=6, interact=False, use_browser=True, guess=True, guess_limit=1000000, resume=True):
        os.makedirs(self.out_dir, exist_ok=True)
        t0 = time.time()
        self.unresolved = []
        if resume:
            self.load_record()
            self.register_existing()
        try:
            self.run_steps(wait_s, interact, use_browser, guess, guess_limit)
        finally:
            with self.lock:
                self.save_record()
        self.write_extras(time.time() - t0)

    def run_steps(self, wait_s, interact, use_browser, guess, guess_limit):
        with ThreadPoolExecutor(self.workers) as self.ex:
            cands = [Cand([self.entry], page=True, sure=True)]
            if use_browser:
                print("[A] 瀏覽器攔截：用 Chromium 把網頁跑起來…")
                cands += self.browser_capture(wait_s, interact)
            cands += [Cand([urljoin(self.root, w)], src="常見固定檔名") for w in WELL_KNOWN]
            print(f"\n[B] 原始碼追蹤：掃描已抓到的檔案、把提到的檔案全部抓回來…")
            self.drain(cands)
            if self.update and self.existing:
                olds = self.existing_cands()
                print(f"\n[更新] 跟網站比對資料夾裡原有的 {len(olds)} 個檔案…")
                for i in range(0, len(olds), 500):   # 分批：一次丟幾萬個進去會越跑越慢
                    self.drain(olds[i:i + 500])
            if guess:
                self.guess_phase(guess_limit)

    def write_extras(self, secs):
        files = sorted(set(self.saved.values()))
        total = 0
        by_ext = Counter()
        for rel in files:
            try:
                sz = os.path.getsize(os.path.join(self.out_dir, *rel.split("/")))
            except OSError:
                sz = 0
            total += sz
            by_ext[ext_of(rel) or "(無副檔名)"] += 1
        externals = sorted({r.split("/")[1] for r in files if r.startswith("_external/")})
        with open(os.path.join(self.out_dir, "_site_info.json"), "w", encoding="utf-8") as f:
            json.dump({"entry": self.entry, "host": self.host, "externals": externals}, f, ensure_ascii=False, indent=1)
        with open(os.path.join(self.out_dir, "_serve.py"), "w", encoding="utf-8") as f:
            f.write(SERVE_PY)
        with open(os.path.join(self.out_dir, "開啟離線版.bat"), "w", encoding="cp950", errors="replace") as f:
            f.write('@echo off\r\ncd /d "%~dp0"\r\npython _serve.py\r\nif errorlevel 1 pause\r\n')

        L = [f"網址：{self.entry}", f"時間：{time.strftime('%Y-%m-%d %H:%M:%S')}　耗時 {secs:.0f} 秒",
             f"檔案：{len(files)} 個，共 {total / 1048576:.1f} MB",
             f"　瀏覽器攔截到 {self.n_browser}　原始碼追蹤抓到 {self.n_static}　動態路徑推測抓到 {self.n_guess}",
             f"　（另外試了 {self.probe_miss} 個不存在的候選網址，屬正常）",
             *([f"　更新：比對了 {self.n_checked} 個原有檔案，{len(self.updated)} 個換成新版（舊檔在 {BACKUP_DIR}/{self.stamp}/）"]
               if self.update and self.existing else []),
             *([f"　有 {self.n_check_fail} 個檔案這次問不到網站，沿用本機的；再跑一次會重新檢查"] if self.n_check_fail else []),
             *([f"　資料夾裡本來就有 {len(self.existing)} 個檔案"] if self.existing else []),
             *([f"　推測嘗試額度用完了，可能還有沒抓到的（--guess-limit 調高再跑一次，已抓的不會重抓）"] if self.budget_left == 0 else []),
             "",
             "== 各類型檔案數 ==",
             "　" + "、".join(f"{e}:{n}" for e, n in by_ext.most_common()), ""]
        if externals:
            L += ["== 其他網域（放在 _external/ 底下）==", *("　" + h for h in externals), ""]
        if self.updated:
            L += [f"== 這次換成新版的檔案（{len(self.updated)}）==", *("　" + u for u in sorted(self.updated)[:500]), ""]
        if self.failed_sure:
            L += [f"== 原始碼明確引用、但抓不到的檔案（{len(self.failed_sure)}）==",
                  *(f"　{u}　← {r}" for u, r in sorted(self.failed_sure.items())), ""]
        if self.unresolved:
            L += [f"== 網址是程式算出來、沒能猜出來的（{len(self.unresolved)}）==",
                  "　這些檔案只有在網站上實際用到時才會載入；想抓就用 --interact 自己把相關畫面點開。",
                  *(f"　{t}　[{why}]　← {urlparse(s).path}" for t, s, why in self.unresolved), ""]
        ws = sorted(set(self.ws_log))
        if ws:
            L += ["== 網站連的 WebSocket（即時資料走這裡，無法下載）==", *("　" + u for u in ws), ""]
        api = sorted({l for l in self.req_log if " GET " not in l or " xhr " in l or " fetch " in l})
        if api:
            L += ["== 瀏覽器看到的 API / XHR 請求 ==", *("　" + l for l in api[:300]), ""]
        with open(os.path.join(self.out_dir, "_下載報告.txt"), "w", encoding="utf-8") as f:
            f.write("\n".join(L))
        print("\n" + "=" * 62)
        print("\n".join(L[:L.index("")]))
        if self.failed_sure:
            print(f"有 {len(self.failed_sure)} 個明確引用的檔案抓不到")
        if self.unresolved:
            print(f"有 {len(self.unresolved)} 條動態路徑沒猜出來")
        print(f"詳細內容見：{os.path.join(self.out_dir, '_下載報告.txt')}")
        print(f"離線瀏覽：雙擊 {os.path.join(self.out_dir, '開啟離線版.bat')}")


# 寫進輸出資料夾的離線伺服器。檔案本身不改寫，送出去的時候才把「https://原網域/」換成本機路徑。
SERVE_PY = r'''# -*- coding: utf-8 -*-
"""離線瀏覽用的小伺服器（site_downloader_universal.py 自動產生）。執行：python _serve.py"""
import os, re, sys, json, socket, threading, webbrowser, http.server, socketserver

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
try:
    INFO = json.load(open("_site_info.json", encoding="utf-8"))
except Exception:
    INFO = {"host": "", "externals": []}
TEXT = {".html", ".htm", ".css", ".js", ".mjs", ".json", ".webmanifest", ".svg", ".xml"}
SUBS = []
if INFO.get("host"):
    SUBS.append((re.compile(rb"(?:https?:)?//(?:www\.)?" + re.escape(INFO["host"].encode()) + rb"(?=[/\"'`\s)]|$)"), b""))
for h in INFO.get("externals", []):
    SUBS.append((re.compile(rb"(?:https?:)?//" + re.escape(h.encode()) + rb"(?=/)"), b"/_external/" + h.encode()))


class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
                      ".wasm": "application/wasm", ".webp": "image/webp", ".svg": "image/svg+xml",
                      ".webmanifest": "application/manifest+json", ".css": "text/css", ".avif": "image/avif",
                      ".woff2": "font/woff2", ".woff": "font/woff", ".mp3": "audio/mpeg", ".ogg": "audio/ogg"}

    def do_GET(self):
        path = self.translate_path(self.path)
        if not os.path.exists(path) and os.path.isfile(path + ".html"):
            path += ".html"
        if os.path.isdir(path) and os.path.isfile(os.path.join(path, "index.html")) and self.path.split("?")[0].endswith("/"):
            path = os.path.join(path, "index.html")
        ext = os.path.splitext(path)[1].lower()
        if os.path.isfile(path) and ext in TEXT:
            data = open(path, "rb").read()
            for rx, rep in SUBS:
                data = rx.sub(rep, data)
            ctype = self.guess_type(path)
            if ctype.startswith("text/") or "javascript" in ctype or "json" in ctype:
                ctype += "; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]) == "404":
            sys.stderr.write("  [離線版缺檔] %s\n" % str(args[0]))


class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def free_port(start=8765):
    for p in range(start, start + 50):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return 0


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else free_port()
    srv = S(("127.0.0.1", port), H)
    url = "http://127.0.0.1:%d/" % srv.server_address[1]
    print("離線版網址：" + url + "\n（這個視窗開著才看得到，關掉視窗就結束。畫面上缺的檔案會列在下面。）")
    if "--no-open" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
'''


# ---------- 互動輸入 ----------

def default_out_dir(url: str) -> str:
    """預設輸出：output_base() 底下，名稱＝網域_月日時分"""
    host = sanitize(urlparse(url).netloc or "site")
    return os.path.join(output_base(), f"{host}_{time.strftime('%m%d%H%M')}")


def in_git_repo(path: str) -> bool:
    path = os.path.abspath(path)
    while True:
        if os.path.exists(os.path.join(path, ".git")):
            return True
        up = os.path.dirname(path)
        if up == path:
            return False
        path = up


def output_base() -> str:
    """跟這個工具資料夾同一層；工具放在 GitHub 儲存庫或離線版遊戲資料夾裡的話，
    改放桌面的「爬蟲」，抓下來的東西才不會被推上去、也不會混進遊戲"""
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if in_git_repo(base) or os.path.isfile(os.path.join(base, "webl1_offline.py")):
        base = os.path.join(os.path.expanduser("~"), "Desktop", "爬蟲")
    return base


def last_out_dir(url: str):
    """上次抓同一個網站的資料夾（看裡面的 _site_info.json），沒有就 None"""
    host = urlparse(url).netloc.lower()
    found = []
    try:
        for d in os.scandir(output_base()):
            info = os.path.join(d.path, "_site_info.json")
            if d.is_dir() and os.path.isfile(info):
                try:
                    with open(info, encoding="utf-8") as f:
                        if json.load(f).get("host", "").lower() == host:
                            found.append((os.path.getmtime(info), d.path))
                except (OSError, ValueError, AttributeError):
                    pass
    except OSError:
        pass
    return max(found)[1] if found else None


def fix_url(url: str) -> str:
    url = (url or "").strip().strip('"').strip("'")
    if url and not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    return url


def ask_gui(url_default, out_default, interact_default):
    import tkinter as tk
    from tkinter import simpledialog, filedialog, messagebox

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)

    def cancel():
        print("已取消。")
        root.destroy()
        sys.exit(0)

    if not url_default:
        try:   # 剪貼簿裡剛好是網址就直接帶入
            clip = root.clipboard_get().strip()
            if re.match(r"^https?://\S+$", clip):
                url_default = clip
        except Exception:
            pass
    url = fix_url(simpledialog.askstring("步驟 1 / 3　輸入網址", "請輸入要下載的網址：" + " " * 60,
                                         initialvalue=url_default or "https://", parent=root))
    if not url or url == "https://":
        cancel()
    out_dir = out_default or default_out_dir(url)
    last = None if out_default else last_out_dir(url)
    if last:
        ans = messagebox.askyesnocancel(
            "步驟 2 / 3　更新上次的資料夾",
            f"之前抓過這個網站：\n\n{last}\n\n「是」：更新這個資料夾（只換有變動的、補新增的，舊檔會備份）\n"
            "「否」：另外存一份新的。", parent=root)
        if ans is None:
            cancel()
        if ans:
            out_dir = last
    ans = True if out_dir == last else messagebox.askyesnocancel(
        "步驟 2 / 3　輸出資料夾", f"要存到這個新資料夾嗎？\n\n{out_dir}\n\n「是」就用這個、「否」自己選別的資料夾。", parent=root)
    if ans is None:
        cancel()
    if not ans:
        out_dir = filedialog.askdirectory(title="請選擇輸出資料夾（可在視窗內建立新資料夾）",
                                          initialdir=os.path.dirname(out_dir), parent=root)
        if not out_dir:
            cancel()
    ans = messagebox.askyesnocancel(
        "步驟 3 / 3　要不要自己操作？",
        "要開出瀏覽器視窗，讓你自己登入、點各個頁面嗎？\n\n"
        "「是」：開視窗（靜音），你操作期間載入的檔案全部存下來，關掉視窗後繼續。\n"
        "　　　　需要登入、或很多內容要點了才出現的網站（遊戲）建議選這個。\n"
        "「否」：全自動，不用管它。", default="yes" if interact_default else "no", parent=root)
    if ans is None:
        cancel()
    root.destroy()
    return url, out_dir, bool(ans)


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="通用版網站下載工具：瀏覽器攔截 + 原始碼追蹤 + 動態路徑推測")
    ap.add_argument("url", nargs="?", help="要下載的網址（不給就跳視窗問）")
    ap.add_argument("out_dir", nargs="?", help="輸出資料夾（不給就用 …\\爬蟲\\網域_月日時分）")
    ap.add_argument("--interact", action="store_true", help="開出瀏覽器視窗讓你自己登入／操作，關掉視窗才繼續")
    ap.add_argument("--depth", type=int, default=2, help="站內 <a> 連結往下跟幾層（預設 2，0=只抓這一頁）")
    ap.add_argument("--wait", type=float, default=6, help="頁面載入後再等幾秒收動態資料（預設 6）")
    ap.add_argument("--workers", type=int, default=12, help="同時下載數（預設 12）")
    ap.add_argument("--max-pages", type=int, default=500, help="最多抓幾個頁面（預設 500）")
    ap.add_argument("--max-mb", type=int, default=300, help="單一檔案大小上限 MB（預設 300）")
    ap.add_argument("--guess-limit", type=int, default=1000000, help="動態路徑推測最多試幾個網址（預設 100 萬）")
    ap.add_argument("--fresh", action="store_true", help="全部重新下載（預設只換掉網站上有變動的檔案）")
    ap.add_argument("--no-update", action="store_true", help="已經有的檔案不跟網站比對，只補抓還沒有的")
    ap.add_argument("--delay", type=float, default=0, help="每個請求前等幾秒，對方網站比較慢或怕被擋時用（例如 0.1）")
    ap.add_argument("--no-guess", action="store_true", help="不做動態路徑推測")
    ap.add_argument("--no-browser", action="store_true", help="不開瀏覽器，只做原始碼追蹤")
    ap.add_argument("--no-external", action="store_true", help="不抓其他網域（CDN）的檔案")
    ap.add_argument("-y", "--yes", action="store_true", help="不跳視窗，直接用參數執行（一定要給網址）")
    args = ap.parse_args()

    url, out_dir, interact = fix_url(args.url), args.out_dir, args.interact
    if args.yes or (url and out_dir):
        if not url:
            ap.error("-y 模式一定要給網址")
        out_dir = out_dir or default_out_dir(url)
    else:
        try:
            url, out_dir, interact = ask_gui(url, out_dir, interact)
        except SystemExit:
            raise
        except Exception as e:
            print(f"（開不了視窗，改用文字輸入：{e!r}）")
            url = fix_url(input(f"請輸入要下載的網址{'（預設 ' + url + '）' if url else ''}: ").strip() or url)
            if not url:
                sys.exit("沒有網址，結束。")
            d = out_dir or last_out_dir(url) or default_out_dir(url)
            out_dir = input(f"輸出資料夾（預設 {d}）: ").strip() or d
            interact = interact or input("要開瀏覽器視窗自己操作嗎？(y/N): ").strip().lower() == "y"

    print(f"\n目標網址：{url}\n輸出資料夾：{out_dir}\n")
    g = Grabber(url, out_dir, depth=args.depth, workers=args.workers, external=not args.no_external,
                max_mb=args.max_mb, max_pages=args.max_pages, delay=args.delay)
    g.update = not args.no_update and not args.fresh
    g.run(wait_s=args.wait, interact=interact, use_browser=not args.no_browser,
          guess=not args.no_guess, guess_limit=args.guess_limit, resume=not args.fresh)


if __name__ == "__main__":
    main()

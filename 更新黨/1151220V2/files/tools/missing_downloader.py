#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
網頁奇岩城離線版：缺檔下載器
================================
把遊戲需要、但你的資料夾裡還沒有的圖檔、地圖、音樂、音效，從網頁奇岩城官網（https://webl1.com/）下載回來，
下載好之後就算完全沒有網路，角色、怪物、地圖也都看得到。

  - 下載「你電腦上還沒有」的檔案，以及「已經有、但是損壞」的檔案（空檔、沒抓完整、內容是錯誤網頁）；好的檔案不會重抓。
  - 每次開始遊戲都會在背景檢查一次。第一次要把每個檔案打開來看（約 5～10 分鐘），看過沒問題的會記在
    「素材檢查紀錄.sqlite3」，之後只看有變動的檔案，幾秒就好。
  - 損壞的檔案要等新的下載成功才換掉。加密過的圖（地圖拼圖、角色外型）看不出內容，只檢查是不是空檔或錯誤網頁。
  - 只下載圖片、地圖、音樂、音效這類素材，不會動到遊戲程式和存檔。
  - 中途關掉沒關係，再執行一次會從還沒抓的地方接著下載。
  - 下載清單：同資料夾的「缺檔清單.txt」＋遊戲 data/idle-meta.json 裡列的角色／怪物動畫圖。

用法：雙擊遊戲資料夾裡的「下載缺少的檔案.bat」（需要 Python 3.7 以上，跟開始遊戲用的同一個）。
"""
import http.client
import json
import os
import sqlite3
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HOST = "webl1.com"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) WebL1-Offline-Player"}
HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.dirname(HERE)          # 這支放在 遊戲資料夾\tools\ 底下
LIST_FILE = os.path.join(HERE, "缺檔清單.txt")
FAIL_FILE = os.path.join(HERE, "下載失敗清單.txt")
CHECK_DB = os.path.join(HERE, "素材檢查紀錄.sqlite3")   # 檢查過沒問題的檔案（大小、時間）＋官網沒有的檔案；刪掉就會全部重新檢查
MISS_DAYS = 7                                    # 官網沒有的檔案，隔幾天再問一次
LOCK_FILE = os.path.join(HERE, "下載中.lock")
AUTO = os.environ.get("WEBL1_AUTO") == "1"       # 開始遊戲時自動在背景跑的（webl1_offline.py start_downloader）
WORKERS = 16
# 進階用法（一般玩家不用管）：python missing_downloader.py [遊戲資料夾] [清單檔] [同時下載數]
if len(sys.argv) > 1: GAME = os.path.abspath(sys.argv[1])
if len(sys.argv) > 1: CHECK_DB = os.path.join(GAME, "tools", "素材檢查紀錄.sqlite3")
if len(sys.argv) > 2: LIST_FILE = os.path.abspath(sys.argv[2]); FAIL_FILE = LIST_FILE + ".failed.txt"
if len(sys.argv) > 3: WORKERS = max(1, min(32, int(sys.argv[3])))

# 檔案開頭該長什麼樣子（拿來擋掉錯誤頁面）；地圖拼圖頁（data/maps/*/p*.png）是加密過的，不檢查 PNG 開頭
SIG = {".png": [b"\x89PNG"], ".jpg": [b"\xff\xd8"], ".webp": [b"RIFF"], ".gif": [b"GIF8"], ".wav": [b"RIFF"],
       ".ogg": [b"OggS"], ".woff2": [b"wOF2"], ".mp3": [b"ID3", b"\xff"]}


def wanted():
    out = []
    if os.path.isfile(LIST_FILE):
        with open(LIST_FILE, encoding="utf-8") as f:
            out += [ln.strip() for ln in f if ln.strip() and not ln.startswith("#")]
    meta = os.path.join(GAME, "data", "idle-meta.json")
    if os.path.isfile(meta):
        with open(meta, encoding="utf-8") as f:
            man = json.load(f).get("MANIFEST", {})
        for folder, pf in man.items():
            for pfx, n in pf.items():
                for i in range(int(n)):
                    out.append(folder + "/" + pfx + str(i) + ".png")
    seen, res = set(), []
    for rel in out:
        rel = rel.replace("\\", "/").lstrip("/")
        if ".." in rel.split("/") or rel in seen:
            continue
        seen.add(rel)
        res.append(rel)
    return res


def packed(rel):
    """地圖拼圖頁、用戶端外型圖（gfx）官網是加密過才送的（遊戲 pack.js 解開），開頭不是 PNG"""
    name = rel.rsplit("/", 1)[-1]
    return rel.endswith(".png") and (rel.startswith("gfx/") or (rel.startswith("data/maps/") and name.startswith("p")))


def looks_ok(rel, data):
    """內容完整嗎？（下載回來的、電腦上原有的都用這個檢查）"""
    if not data:
        return False
    ext = os.path.splitext(rel)[1].lower()
    if data[:64].lstrip().lower().startswith((b"<!doctype", b"<html")) and ext != ".html":
        return False
    if not data[:4096].strip(b"\0"):          # 整段都是 0：當機、斷電時沒寫進硬碟的檔案
        return False
    if packed(rel):
        return True
    sig = SIG.get(ext)
    if sig and not any(data.startswith(x) for x in sig):
        return False
    if ext == ".png":
        return b"IEND" in data[-64:]
    if ext == ".jpg":
        return b"\xff\xd9" in data[-64:]
    if ext in (".wav", ".webp") and len(data) >= 8:
        return len(data) >= struct.unpack("<I", data[4:8])[0]   # 檔頭寫的長度比實際長＝沒抓完
    if ext == ".json":
        try:
            json.loads(data.decode("utf-8-sig"))
        except ValueError:
            return False
    if ext == ".bin" and rel.startswith("data/maps/"):   # 地圖分區：檔頭 12 ＋ 色盤 4×n ＋ 地面 1024 ＋ 通行 256，後面還有物件
        return len(data) >= 12 and len(data) >= 1292 + 4 * struct.unpack("<I", data[:4])[0]
    return True


class Record:
    """檢查紀錄：檢查過沒問題的檔案（大小＋修改時間沒變就不用再看）、官網沒有的檔案"""

    def __init__(self, path):
        self.path, self.ok, self.miss, self.new = path, {}, {}, []
        self.lock = threading.Lock()
        for again in (False, True):
            try:
                self.db = sqlite3.connect(path, check_same_thread=False)
                self.db.execute("CREATE TABLE IF NOT EXISTS ok (rel TEXT PRIMARY KEY, size INT, mtime INT)")
                self.db.execute("CREATE TABLE IF NOT EXISTS miss (rel TEXT PRIMARY KEY, at INT)")
                self.ok = {a: (b, c) for a, b, c in self.db.execute("SELECT rel, size, mtime FROM ok")}
                self.miss = dict(self.db.execute("SELECT rel, at FROM miss"))
                return
            except sqlite3.Error:      # 紀錄檔壞了：丟掉重來，頂多全部再檢查一次
                try:
                    self.db.close()
                    os.remove(path)
                except (OSError, AttributeError):
                    pass
        self.db = None

    def good(self, rel, st):
        with self.lock:
            self.ok[rel] = (st.st_size, st.st_mtime_ns)
            self.new.append((rel, st.st_size, st.st_mtime_ns))
            if len(self.new) >= 5000:
                self._flush()

    def missing(self, rel):
        with self.lock:
            self._sql("INSERT OR REPLACE INTO miss VALUES (?, ?)", [(rel, int(time.time()))])

    def _sql(self, sql, rows):
        if self.db and rows:
            try:
                with self.db:
                    self.db.executemany(sql, rows)
            except sqlite3.Error:
                pass

    def _flush(self):
        self._sql("INSERT OR REPLACE INTO ok VALUES (?, ?, ?)", self.new)
        self.new = []

    def flush(self):
        with self.lock:
            self._flush()


def same_as_local(path, data):
    """官網給的跟電腦上的一模一樣：官網的檔案本來就長這樣，不是損壞，不要每次都重抓"""
    if not data.strip(b"\0") or data[:64].lstrip().lower().startswith((b"<!doctype", b"<html")):
        return False
    try:
        with open(path, "rb") as f:
            return f.read() == data
    except OSError:
        return False


def local(rel):
    return os.path.join(GAME, *rel.split("/"))


def compare(rels, rec):
    """回 (要下載的, 還要打開來看的)。只看檔案大小和時間，很快"""
    todo, look, now = [], [], time.time()
    for rel in rels:
        try:
            st = os.stat(local(rel))
        except OSError:
            if now - rec.miss.get(rel, 0) >= MISS_DAYS * 86400:
                todo.append(rel)
            continue
        if not st.st_size:
            todo.append(rel)
        elif rec.ok.get(rel) != (st.st_size, st.st_mtime_ns):
            look.append(rel)
    return todo, look


def deep_check(look, rec):
    """把還沒檢查過的檔案打開來看，回損壞的清單"""
    if not look:
        return []
    print("檢查 %d 個檔案有沒有損壞（第一次比較久，之後只檢查有變動的）…" % len(look), flush=True)
    bad, n, last = [], 0, time.time()

    def one(rel):
        try:
            with open(local(rel), "rb") as f:
                st = os.fstat(f.fileno())
                data = f.read()
        except FileNotFoundError:
            return rel
        except OSError:
            return None                        # 正被別的程式使用：下次再看
        if not looks_ok(rel, data):
            return rel
        rec.good(rel, st)
        return None

    with ThreadPoolExecutor(8) as ex:
        for i in range(0, len(look), 2000):
            for hit in ex.map(one, look[i:i + 2000]):
                n += 1
                if hit:
                    bad.append(hit)
            if time.time() - last >= 10:
                last = time.time()
                print("  檢查進度 %d / %d（%.0f%%）  發現損壞 %d 個" % (n, len(look), n * 100.0 / len(look), len(bad)), flush=True)
    rec.flush()
    return bad


_lock_handle = None


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    print("網頁奇岩城離線版：缺檔下載器")
    print("遊戲資料夾：" + GAME)
    if not os.path.isfile(os.path.join(GAME, "webl1_offline.py")):
        print("\n找不到 webl1_offline.py：請把「缺檔補齊」資料夾裡的東西整個複製到遊戲資料夾（跟 開始遊戲.bat 同一層）再執行。")
        return 1
    # 同時只跑一個下載器（一般模式、GM 模式一起開，或下載中又雙擊「下載缺少的檔案.bat」）：鎖檔在程式結束時自動放開
    global _lock_handle
    try:
        import msvcrt
        _lock_handle = open(LOCK_FILE, "w")
        msvcrt.locking(_lock_handle.fileno(), msvcrt.LK_NBLCK, 1)
    except ImportError:
        pass
    except OSError:
        print("\n另一個下載器已經在下載了（看工作列的 WebL1 downloader 視窗），這個不用再跑。")
        return 0
    print("正在比對哪些檔案還沒有…", flush=True)
    rec = Record(CHECK_DB)
    todo, look = compare(wanted(), rec)
    try:
        # 缺的先抓（玩的時候馬上用得到），再檢查原有的檔案，把損壞的重抓
        code = download(todo, rec, "缺少")
        bad = deep_check(look, rec)
        if bad:
            print("\n發現 %d 個損壞的檔案，重新下載：" % len(bad))
            for rel in bad[:20]:
                print("  " + rel)
            code = download(bad, rec, "損壞") or code
        elif not todo:
            print("\n檔案都齊全、沒有損壞，不用下載。")
    except KeyboardInterrupt:
        print("\n已中斷。下次再執行會從還沒做的地方接著做。")
        code = 1
    rec.flush()
    if AUTO:
        time.sleep(8)   # 背景視窗：留幾秒讓人看到結果再關
    return code


def download(todo, rec, what):
    """下載清單裡的檔案，成功才換掉電腦上的。回 0＝都處理好了，1＝有失敗的"""
    if not todo:
        return 0
    print("需要下載 %d 個%s的檔案（每個約 2～10 KB，地圖、音樂比較大）。開始下載…\n" % (len(todo), what))

    lock = threading.Lock()
    st = {"ok": 0, "miss": 0, "fail": 0, "bytes": 0, "done": 0}
    failed, net_down = [], threading.Event()
    t0 = time.time()

    # 每條下載線各自留著一條連線重複用：每個檔案都重新連線要多等一次加密握手（實測約 0.9 秒），重用連線快一倍
    tl = threading.local()

    def fetch(path):
        c = getattr(tl, "conn", None)
        if c is None:
            c = tl.conn = http.client.HTTPSConnection(HOST, timeout=30)
        try:
            c.request("GET", path, headers=UA)
            r = c.getresponse()
            return r.status, r.read()
        except Exception:
            try:
                c.close()
            except Exception:
                pass
            tl.conn = None
            raise

    def get(rel):
        path = "/" + urllib.parse.quote(rel, safe="/")
        dst = local(rel)
        for attempt in range(4):
            if net_down.is_set():
                break
            try:
                code, data = fetch(path)
                if code == 404:
                    with lock:
                        st["miss"] += 1
                        failed.append(rel + "\t官網沒有這個檔案")
                    rec.missing(rel)
                    return
                if code != 200:
                    raise ValueError("HTTP %d" % code)
                if not looks_ok(rel, data) and not same_as_local(dst, data):
                    raise ValueError("內容不對")
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                tmp = dst + ".%d.part" % threading.get_ident()
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, dst)
                rec.good(rel, os.stat(dst))
                with lock:
                    st["ok"] += 1
                    st["bytes"] += len(data)
                return
            except Exception:
                if not net_down.is_set():
                    time.sleep(2 * (attempt + 1))
        with lock:
            st["fail"] += 1
            if st["fail"] >= 40 and not st["ok"] and not st["miss"]:
                net_down.set()     # 一個都抓不到：沒有網路，不用把幾萬個檔案都試完
            failed.append(rel + "\t下載失敗")

    def report():
        el = max(1.0, time.time() - t0)
        rate = st["done"] / el
        left = (len(todo) - st["done"]) / rate if rate > 0 else 0
        # 一開始先抓到的是幾個大的音樂檔，速度看起來很慢：跑滿一分鐘再估剩多久，免得顯示幾萬分鐘嚇到人
        eta = "約剩 %d 分鐘" % (int(left / 60) + 1) if el >= 60 and st["done"] >= 300 else "剩餘時間計算中"
        print("  進度 %d / %d（%.0f%%）  已下載 %.1f MB  %s" % (st["done"], len(todo), st["done"] * 100.0 / len(todo),
                                                         st["bytes"] / 1048576.0, eta), flush=True)

    with ThreadPoolExecutor(WORKERS) as ex:
        last = time.time()
        for i in range(0, len(todo), 2000):     # 分批：中途關掉才停得下來
            for _ in ex.map(get, todo[i:i + 2000]):
                st["done"] += 1
                if time.time() - last >= 10:
                    last = time.time()
                    report()
    rec.flush()
    if net_down.is_set():
        print("\n連不上官網，這次先不下載。下次開始遊戲會再試。")
        return 1
    report()
    with open(FAIL_FILE, "w", encoding="utf-8") as f:
        f.write("\n".join(failed))
    print("\n完成：成功 %d 個，官網沒有 %d 個，失敗 %d 個（共 %.1f MB，花了 %d 分鐘）" % (
        st["ok"], st["miss"], st["fail"], st["bytes"] / 1048576.0, int((time.time() - t0) / 60) + 1))
    if st["fail"]:
        print("有檔案下載失敗（多半是網路不穩），下次開始遊戲會補抓。清單在 tools\\下載失敗清單.txt")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

# 更新 ../stocks.js（自選股「依類型挑選」視窗用的清單）
# 用法：py 更新股票清單.py
# 資料來源：證交所 ISIN 公開清單（strMode=2 上市、4 上櫃）。權證數量太多，不收。
import datetime, json, pathlib, re, ssl, urllib.request

URL = "https://isin.twse.com.tw/isin/C_public.jsp?strMode=%d"
OUT = pathlib.Path(__file__).resolve().parent.parent / "stocks.js"
# 常看的排前面；沒列到的產業會自動接在後面
ORDER = ["半導體業", "電子零組件業", "電腦及週邊設備業", "光電業", "通信網路業", "其他電子業", "電子通路業", "資訊服務業",
         "數位雲端", "金融保險業", "航運業", "電機機械", "電器電纜", "綠能環保", "生技醫療業", "鋼鐵工業", "塑膠工業", "化學工業",
         "水泥工業", "油電燃氣業", "汽車工業", "建材營造業", "食品工業", "紡織纖維", "觀光餐旅", "貿易百貨業"]
LAST = ["其他業", "ETF 股票型", "ETF 主動式", "ETF 債券", "ETF 槓桿、反向、期貨", "ETN", "特別股", "存託憑證 DR"]


def etf_kind(code):
    s = code[-1]
    if s in "AD": return "ETF 主動式"
    if s in "BC": return "ETF 債券"
    if s in "LRUMSV": return "ETF 槓桿、反向、期貨"
    return "ETF 股票型"


def main():
    cats = {}
    # 證交所憑證少一個欄位，Python 3.13 以後的嚴格檢查會擋；只關嚴格檢查，憑證照樣驗證
    ctx = ssl.create_default_context()
    ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
    for mode, otc in ((2, False), (4, True)):
        req = urllib.request.Request(URL % mode, headers={"User-Agent": "Mozilla/5.0"})
        html = urllib.request.urlopen(req, timeout=120, context=ctx).read().decode("cp950", "replace")
        sec = ""
        for row in re.findall(r"<tr>(.*?)(?=<tr>|</table>|$)", html, re.S):
            c = [re.sub(r"<[^>]+>", "", x).strip() for x in re.findall(r"<td[^>]*>(.*?)(?=<td|</tr>|$)", row, re.S)]
            if len(c) == 1: sec = c[0]
            if len(c) < 6 or "　" not in c[0]: continue
            code, name = (x.strip() for x in c[0].split("　", 1))
            if not re.fullmatch(r"[0-9A-Z]{4,6}", code): continue
            if sec in ("股票", "創新板"): cat = c[4] or "其他業"
            elif sec == "ETF": cat = etf_kind(code)
            elif sec in ("ETN", "特別股"): cat = sec
            elif "TDR" in sec: cat = "存託憑證 DR"
            else: continue
            cats.setdefault(cat, []).append((code, name, otc))
    total = sum(map(len, cats.values()))
    if total < 2000: raise SystemExit(f"只抓到 {total} 檔，資料不完整，不更新")
    mid = sorted(k for k in cats if k not in ORDER and k not in LAST)
    names = [k for k in ORDER + mid + LAST if k in cats]
    lines = [json.dumps([k, "|".join(f"{c} {n}{' 櫃' if o else ''}" for c, n, o in sorted(cats[k]))], ensure_ascii=False) for k in names]
    OUT.write_text("// 由 工具/更新股票清單.py 產生，不要手動改。格式：[類型, \"代號 名稱[ 櫃]|…\"]，有「櫃」的是上櫃\n"
                   f'export const date = "{datetime.date.today()}";\nexport const cats = [\n' + ",\n".join(lines) + "\n];\n",
                   encoding="utf-8", newline="\n")
    print(total, "檔，", len(names), "類")
    for k in names: print(k, len(cats[k]), cats[k][0][:2])


main()

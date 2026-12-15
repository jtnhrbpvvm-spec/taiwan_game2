# 把電腦版需要的三個檔案包成 kanpan-pc.zip，給「玩家安裝.html」下載。
# 改過 start.bat、server.ps1 或 index.html 後要重跑一次：py -3.14 工具/打包電腦版.py
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = ["start.bat", "server.ps1", "index.html"]

with zipfile.ZipFile(ROOT / "kanpan-pc.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for name in FILES:
        data = (ROOT / name).read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        info = zipfile.ZipInfo("台股看盤/" + name, (2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, data)
print("完成：kanpan-pc.zip", (ROOT / "kanpan-pc.zip").stat().st_size, "bytes")

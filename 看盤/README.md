# 看盤

台股即時看盤工具：

- **台股輪播書籤**：在任何網頁下方顯示兩排輪播的股票，預設上市成交量前 10 名。安裝方式見 [安裝書籤.html](https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/%E5%AE%89%E8%A3%9D%E6%9B%B8%E7%B1%A4.html)。
- **看盤網頁**（index.html）：加權、櫃買、台指期／小台／微台日夜盤、自選股。

兩者都要先在電腦上點兩下 `start.bat`（Windows，用內建 PowerShell，不需安裝），由這個小程式向證交所、期交所的公開行情網站拿報價。Mac 或有 Python 的電腦可改用 `python3 server.py`。

資料約每 5 秒更新，僅供個人參考，請勿轉傳或公開散布。

# 看盤

台股即時看盤工具：

- **台股輪播書籤**：在任何網頁下方顯示兩排輪播的股票，預設上市成交量前 10 名。安裝方式見 [安裝書籤.html](https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/%E5%AE%89%E8%A3%9D%E6%9B%B8%E7%B1%A4.html)。
- **看盤網頁**（index.html）：加權、櫃買、台指期／小台／微台日夜盤、自選股。

報價需要轉接：手機和電腦都可以用自己的 Cloudflare 免費轉接站，照 [架設轉接站.html](https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/%E6%9E%B6%E8%A8%AD%E8%BD%89%E6%8E%A5%E7%AB%99.html) 用手機約 5 分鐘完成（程式在 `worker/worker.js`）。證交所擋 Cloudflare 時，可以在轉接站設 `FUGLE_API_KEY` 密鑰改用富果行情（見教學頁「3++」）。iPhone 也可以不用轉接站，改用 `scriptable/` 裡的 [Scriptable 小工具](https://jtnhrbpvvm-spec.github.io/taiwan_game2/%E7%9C%8B%E7%9B%A4/scriptable/)，報價直接從手機抓。電腦也可以改用本機小程式：點兩下 `start.bat`（Windows，用內建 PowerShell，不需安裝），由這個小程式向證交所、期交所的公開行情網站拿報價。Mac 或有 Python 的電腦可改用 `python3 server.py`。

資料約每 5 秒更新，僅供個人參考，請勿轉傳或公開散布。

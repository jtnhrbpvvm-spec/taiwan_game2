# 逝幻飄邈版存檔修改器：原作者更新檢查

檢查原作者 [tokey1988tw-hub/demonbaby](https://github.com/tokey1988tw-hub/demonbaby) 有沒有新版本，以及新版本會不會影響 `存檔修改_逝幻飄邈版.html`。

只下載必要的內容：第一次只抓提交紀錄（不含檔案），之後每次只抓新提交，比較時只下載有改動的檔案。
原作者的檔案放在本 repo **外面**的資料夾（預設是 repo 旁邊的 `demonbaby-upstream`），不會被提交進來。

## 用法（在 repo 根目錄執行）

| 指令 | 做什麼 | 需要 |
|---|---|---|
| `node tools/mythic-update/update.js` | 列出新提交、改了哪些檔案、哪些會影響修改器 | git、Node.js |
| `node tools/mythic-update/update.js --regen --test` | 另外重新產生修改器資料，並跑自動測試 | 再加 Playwright |
| `node tools/mythic-update/update.js --regen --test --accept` | 測試全部通過才把基準記到 `save_mythic/UPSTREAM.json` | 同上 |
| `node tools/mythic-update/update.js --accept` | 原作者沒動到修改器相關檔案時，只移動基準 | git、Node.js |

其他參數：`--dir <路徑>` 指定原作者副本位置；`--ref <提交>` 檢查到指定提交；`--hp-cases <數量>` HP/MP 隨機比對組數（預設 400）。

第一次要用 `--regen`／`--test` 前，在 `tools/mythic-update` 資料夾執行：

```
npm install
npx playwright install chromium
```

## 自動測試內容

1. **HP/MP 公式**：隨機角色（職業、等級、全身裝備、品質、遠古銘刻、增益、技能，約三分之一體質／精神超過 100）400 組，加上每種套裝×每個職業，修改器算出的 HP/MP 上限必須和遊戲完全相同。
2. **存檔來回**：在遊戲裡建立騎士、劍士、幻術士、黑暗妖精（全卡片）、法師（體質／精神超過 100＋全卡片）→ 遊戲匯出 → 修改器讀入：
   - 不修改直接匯出，必須和原檔完全相同（含點過所有頁籤後）。
   - 修改等級、金幣、背包強化、倉庫、寵物、頭盔（含遠古銘刻）、體質後匯出 → 匯入遊戲讀檔，數值與修改器預估的 HP/MP 必須一致。

3. **遺物石**：在遊戲裡給武器鑲 1 顆遺物石後匯出 → 修改器改威力、啟靈詞綴、加一孔（含 T4 保底與星級歸零的檢查）、改背包遺物石星級、新增遺物石 → 匯入遊戲，用遊戲自己的 `rsCanSocketStone`、`rsEffectivePowerPct` 與「修復舊存檔」檢查。
   - 遊戲撿到同種遺物石也會疊成一疊，但「修復舊存檔」會把數量大於 1 的遺物石算成舊版堆疊，這部分測試不算錯。
4. **全帳號完整備份**：遊戲建兩個角色（第 1 格帶第 2 格當傭兵）→ 全帳號備份 → 修改器讀入：
   - 不修改直接寫回（含點過所有頁籤），備份必須與原檔完全相同。
   - 改第 1 格金幣、倉庫、寵物、龍之鑽石，切到第 2 格改金幣 → 寫回 → 新瀏覽器用遊戲「還原全帳號備份」讀回，數值與傭兵都必須正確；只能動到該動的條目。

測試會在本機開兩個只限本機的臨時伺服器和靜音的瀏覽器，跑完自動關閉。

## 看到「⚠️ 以下改動可能影響修改器」時

- `js/13-shop-save.js`：存檔格式或匯入驗證有變，除了跑測試，還要人工看一下修改器的讀寫（`save_mythic/05-crypto-sig.js`、`06-save-io.js`）。
- `js/49-backup-storage.js`：全帳號備份格式有變，人工看一下 `save_mythic/06b-full-backup.js`。
- 其他檔案：執行 `--regen --test`，全部通過就可以提交 `save_mythic/` 的變更。
- 測試失敗：照失敗訊息修正修改器，不要用 `--accept` 跳過。

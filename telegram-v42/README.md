# V4.2 Telegram 個股查詢＋持股監控（私人免費測試）

延用已配對的 Telegram bot 與 GitHub Secrets，不重新配對、不接券商、不下單、不提供多人/收費功能。保留 V4.1 盤後起漲及賣出預警與全部資料完整性門檻。V4.2 只新增收訊、查詢、個人清單控制，不修改既有策略、回測或價格還原研究。

## 使用方式

在已配對的私人聊天中輸入指令（不需要一直開 GitHub）：

| 指令 | 功能 |
|---|---|
| `2356` 或 `/stock 2356` | 查詢該代號的行情日期、收盤、短線/波段/60日/120日進場階段、起漲原分數、相對強度、官方/代理風控、賣出風險/覆蓋率、實際風險原因 |
| `/top` | 按 V4.1 實際起漲條件的訊號等級與策略原分數排序，最多 10 組，不湊數；資料門檻不通過則停用 |
| `/watch 2356` | 新增該代號的波段賣出監控（預設 swing） |
| `/watch 2356:short` | 新增短線監控；另支援 long60、long120 |
| `/list` | 目前有效的個人監控清單 |
| `/remove 2356` | 移除該代號全部週期 |
| `/remove 2356:short` | 僅移除該週期 |
| `/resetwatch` | 恢復原 GitHub TELEGRAM_WATCHLIST Secret 初始清單 |
| `/status` | 查詢各資料源日期、完整性、當日自動預警閘門和監控數量 |
| `/help` | 使用方式 |

代號限定原系統全市場台股四位數股票。一開始使用原本的 TELEGRAM_WATCHLIST Secret；第一次實際增刪後，Telegram 私人清單成為正式有效清單（含空清單）。此後可直接在 Telegram 操作，不必更改 Secret；若要恢復原本 Secret，使用 /resetwatch。V4.1 的賣出預警會讀取同一份有效清單。清單最多 50 組、不是實際券商庫存。

## 免費測試方式與限制

- [V4.2 查詢 Actions](https://github.com/kasnm73791-arch/ai-stock-tw/actions/workflows/telegram-v42.yml) 採公開專案標準 GitHub-hosted runner，每 5 分鐘排程取一次 Telegram 新私聊訊息；GitHub 排程、排隊、網路可能延遲，沒有秒級即時 SLA。若專案轉成私人，排程自動停用以避免耗用付費分鐘。無開通付費服務。
- 各時間均台北時區、查詢使用最近已載入且標示日期的盤後資料，並非即時盤中行情。已有訊號照實顯示，缺分數一律顯示未知，非今日資料標明非今日。資料版本/日期不一致時不混合來源；不完整時不聲稱確認起漲，/top 暫停。既有 V4.1 今日完整性閘門仍不放寬。
- 要立即驗證，可先向 Bot 傳送 /status 或 2356，再在 V4.2 Actions 選 main 並手動 Run workflow（不用選 pair 或 test）。輪詢完成後回到 Telegram。如接收到資料缺漏狀態而不是股票訊號，也是正常的風控結果。
- 只接受既有 TELEGRAM_CHAT_ID 本人、私人聊天、最近一小時訊息、純文字；其他帳號、群組、舊訊息默默忽略。收到太晚的訊息請重送。只有有訊息時才更新私人狀態；輪詢不主動洗版。
- 個人狀態（清單及已處理 Telegram 更新編號）以 AES-256-GCM 加密在獨立分支 telegram-v42-state，金鑰由既有 Token、Chat ID 派生；不公開持股、Chat ID、Token、文字或查詢結果。分支提交時間仍可能公開，勿公開 Token。Token/Chat ID 更換後舊狀態不能解密；程式會停止，不自動覆蓋，需先由本人確認清單與重置作業。
- 優先避免同一更新重複回覆：先成功保留游標及清單，再發送文字；網路出錯或結果不明時不自動重傳，可重新輸入指令。不同股/週期仍由 V4.1 去重預警邏輯處理。
- 配對完成後可刪除 TELEGRAM_PAIR_CODE。若未來需要重新配對，先停用 V4.2 輪詢（或移除 Chat ID），避免兩個服務同時讀取 Telegram 更新；重新配對完成且處理舊加密分支後再恢復。
- 如需秒級回應，需另外配置真正的持續服務或 HTTPS webhook；本版不宣稱已部署即時伺服器。

## 測試

```bash
node --test telegram-v41/notify.test.cjs telegram-v42/query.test.cjs
```

測試以本機 fixtures、模擬 Bot API 以及臨時 Git 遠端驗證，不發出真實訊息。真實整合測試請用本人已配對 Telegram 傳送 /status 或股票代號。

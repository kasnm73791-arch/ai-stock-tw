# V4.1 Telegram 智慧起漲＋賣出預警

獨立通知轉接器。原 V4.0、回測、網頁及正式策略不變，不連券商、不下單。
預設每日成功盤後更新後自動執行；不是即時盤中監控。若跨午夜、休市、行情舊/不完整或 V3.7 官方公司行動資料未完整，預警靜默。可手動選 dry_run 驗證當日資料、pair 配對、test 測試（與真實預警無關）、auto 執行當日預警。自動執行依賴 Daily Taiwan Stock Update V03 成功及 GitHub Actions。

## 只推兩類訊號

- 起漲觀察（短線/波段）：V3.0 watch、原始分數 ≥80、流動性/基本面/相對強度通過、官方及代理風控綠燈、無待確認風險；V3.3 相應週期不是減碼/退出/未知，覆蓋率至少80。V3.0 confirm 且 entry、v30Eligible 為真時標示突破確認。V3.7 researchEntry、entry、正式官方驗證、strong 且雙綠燈則標示研究強訊號（V3.7 尚未通過正式策略驗收）。不使用 V4.0 原始價格動能排名當買點；未改動既有價格還原方法。
- 賣出預警：只對使用者設定的股票及週期，讀取 V3.3 reduce（減碼風險）或 exit（賣出風險），覆蓋率至少80、風險數值有效。沒有清單即不發賣出通知；不是券商持股同步、成本停利/停損或訂單指令，不假設已買入。
- 新增或升級才送出，持續相同訊號不洗版；有效資料解除後可再觸發，未知賣出資料不視為解除。當天重跑不重送。訊號全無即不發消息。只在當下資料日期等於台北今日、三份資料完整且 V3.0 風控當日更新、V3.7 官方公司行動完整時執行。
- 獨立 Git 分支 `telegram-v41-state` 保存 HMAC 狀態及日期，不保存代號、姓名、持股、Chat ID、Token。先確保狀態成功保留，再發訊息；若網路中斷/拒絕，為避免重複該批不自動重送，請檢查 Actions。Token 或 Chat ID 更換會建立新雜湊識別，可能重新出現仍有效的訊號。多個分支作業以 workflow concurrency + Git lease 防止衝突。
- 現有 V4.0 公司行動研究修正尚未合併，本版不代表回測已改善或保證獲利。

## iPhone 設定

1. 在 Telegram 找官方 [@BotFather](https://t.me/BotFather)，Start，輸入 `/newbot`，依指示建立機器人並取得 Token。不要把 Token 傳給別人或貼在本專案。
2. 在 Safari 打開 [本專案 GitHub Actions Secrets](https://github.com/kasnm73791-arch/ai-stock-tw/settings/secrets/actions)，登入，選 **New repository secret**：Name 為 `TELEGRAM_BOT_TOKEN`，Secret 貼 BotFather Token，按 Add secret。
3. 再新增 `TELEGRAM_PAIR_CODE`，自行設定 12–64 位不易猜測的英數字（亦可含 _ 或 -）。在自己的機器人私聊中輸入 `/start 你的配對碼`。配對訊息須在 15 分鐘內；不要使用群組。
4. 打開 [V4.1 Actions](https://github.com/kasnm73791-arch/ai-stock-tw/actions/workflows/telegram-v41.yml)，點 Run workflow，分支選 main、mode 選 pair，再按 Run workflow。機器人會私下回覆 Chat ID。若手機版沒有按鈕，Safari 切至桌面版網站。
5. 回 GitHub Secrets 新增 `TELEGRAM_CHAT_ID`，貼上機器人私聊回覆的正數 ID，刪除配對用 `TELEGRAM_PAIR_CODE`。
6. 再到 V4.1 Actions，mode 選 test。Telegram 應收到「通知測試成功」；若未收到，查 Actions 執行結果。
7. 選填 `TELEGRAM_WATCHLIST`（Secret），例如 `2330:swing,4763:short`，這只是格式示例，非推薦。週期支援 short、swing、long60、long120；未指定週期預設 swing。請依自己實際持股/觀察對象更新。最多50個股票/週期組合。想暫停全部通知可移除 `TELEGRAM_CHAT_ID`；想暫停賣出提醒可移除 `TELEGRAM_WATCHLIST`。

Token 必須保密。若外洩請透過 BotFather 撤銷並更新 GitHub Secret。只接受配對碼吻合的近期私人對話，不向日誌輸出 Chat ID、Token、配對碼或清單。

## 驗證

```bash
node --test telegram-v41/notify.test.cjs
node telegram-v41/notify.cjs dry_run
```

測試不會傳送真實 Telegram 訊息或修改正式資料。真實傳送需使用者設定 Secrets，並執行 test 確認。

## V4.2 個股直接查詢
已配對的私人 Telegram 可使用股票代號、/top、/watch、/list、/remove、/status。V4.1 盤後通知沿用同一份加密持股清單；詳見 [V4.2 使用說明](../telegram-v42/README.md)。

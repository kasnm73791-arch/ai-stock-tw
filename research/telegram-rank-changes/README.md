# Daily ranking changes
Read-only V3.7 momentum, V3.8 swing, V4.0 momentum top lists, compared in original order with the immediately preceding actual exchange session from complete V0.3 history. Seeded with complete 2026-12-21 lists. No changes to strategy, original rank thresholds, exits or orders. Notifications use existing repository secrets. Complete synchronized inputs only; if missing, retry at scheduled times. If an earlier session was missed, recover the previous snapshot from recent git history or explicitly report missing comparison; never infer changes from nonadjacent dates. Reservation in a separate result branch precedes sending to avoid duplicates; uncertain outcomes are not retried automatically. Delivery receipt indicates API acceptance, not device read. Three versions are deliberately shown independently. A repeat of unchanged lists is reported as zero changes. No messages on non-trading dates unless catching up a delayed prior trading session.

## Telegram 動能榜掉榜追蹤

使用原盤後排程與同一個指定收件聊天。V3.7、V4.0 動能榜須完整、同日、名次與收盤價相同，另驗證近 160 交易日的行情和重算榜單。V3.8 波段榜、V6.2 的 /top、選股程式和交易規則都不變。

* 昨日榜外、今日前十算第 0 日，跟蹤第 1 至 20 個市場交易日，掉榜仍保留，再入榜不刷新。第 20 日結束後需有新進榜事件才重啟。
* 收盤較本輪最高收盤回落至少 3% 後，日後同時收高於昨高及 5 日均線為回檔再轉強。收盤高於前 20 日最高價為獨立突破。重疊時只報突破，任一成立即清除回檔旗標。
* 限訊號日仍在榜外、收盤至少 10 元且不低於 20 日均線、近 20 日平均成交額至少 3,000 萬、最近 21 日有連續報價且無超過 20% 跳動。沿用回測原始日 K。當天無訊號不發追蹤訊息。不同日期的新突破可再提醒。
* watch20-seed.json 來自 2024-01-18 至 2026-12-23 共 709 個交易日的原榜回放。初次安裝接續 15 檔，當時已完成交易日不補發。執行狀態與傳送回執保存在既有 results 分支的 watch20.json，與原榜單 state.json 分開。禁止刪除或重置正式回執。
* 若通知程序錯過交易日，用完整行情可重建的前序榜單補進狀態，只送最新完整交易日。若超過 160 日行情可重建的區間、交易日有缺口或兩個動能榜與行情不符，會停止本次追蹤並在工作紀錄報錯，避免虛構名次。長期停機需從完整歷史恢復檢查點。
* 每則訊息先提交 reserved 才傳送，sent 表示 Telegram API 已受理。相同資料重跑只重試明確拒絕或尚未傳送的分段。若回執為 uncertain 或停在 reserved，先核對聊天紀錄以免重複。請勿將金鑰或收件人 ID 寫入檔案。

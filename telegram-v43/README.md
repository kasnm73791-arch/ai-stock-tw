# V4.3 Telegram 即時回應（免費測試）
以 Cloudflare Workers + D1 的 Webhook 回覆私人查詢，無須等待 GitHub Actions 輪詢。策略完全沿用 V4.1/V4.2；原 V4.1 盤後起漲及賣出提醒仍由每日資料成功更新後發送。回覆是最近有效盤後快照，不是盤中即時報價。無自動下單、收費或公開訂閱。

## 一次設定
1. 在 https://dash.cloudflare.com/ 登入或建立 Cloudflare 帳號。選 Workers & Pages 的 **Free**，完成初始 workers.dev 子網域設定；不購買網域、不開通付費方案。
2. 從該帳戶 Workers & Pages 取得 Account ID。
3. 到 https://dash.cloudflare.com/profile/api-tokens 建立 Custom Token。限定自己的 Cloudflare 帳戶，Account 權限 Workers Scripts Edit（Workers Scripts Write）、D1 Edit（D1 Write）、Account Settings Read。不要使用 Global API Key 或 Billing 權限。
4. 在既有 GitHub 專案 Settings → Secrets and variables → Actions → New repository secret 各新增：`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`。原有 `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID` 不必更改，不要把 token 貼到對話或程式。
5. GitHub Actions → V4.3 Telegram Webhook → Run workflow → main / deploy。工作流程會測試、建立 D1、同步快照、遷移既有加密清單、部署 Worker、檢查健康及私人資料端點，再切換 Telegram Webhook。未切換成功前保留 V4.2 查詢。
6. 收到啟用通知後，在原本的機器人輸入 `/status`、`2356`、`/top`。實際回覆延遲須部署後量測，不能保證秒數。綁定為指定私聊 ID，其他人無法查詢或變更清單。

## 運作方式
每日股票資料更新成功後同步盤後資料；可手動執行 sync。若資料缺漏、日期早於現有快照、或發布前筆數不符，不切換快照。公司行動等原本預警門檻維持，不會硬湊排行榜。D1 只保存預先產生的查詢文字及私人監控清單；原 V4.2 加密狀態分支不覆寫。已啟用 webhook 時 V4.2 不再呼叫 getUpdates，V4.1 從經驗證、私密的 Worker 端點取得監控清單。若端點不可用，預警安全停止，不回退到過期清單。
 
Cloudflare Free 每日 Workers 100,000 請求、每次 CPU 10ms，D1 有獨立免費額度；超過額度或外部服務異常會影響回覆與同步。此流程不設定付費方案。免費 CPU 限制下仍需實際部署驗證。D1 資料庫不可公開。注意：Webhook 的切換會使舊 V4.2 持股清單不再更新；若需回退，應先匯出並移轉 D1 監控清單，確認後以 Telegram deleteWebhook 恢復輪詢。

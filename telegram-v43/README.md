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


## 邀請制免費測試（V4.3 多人版）

- 保留原管理員的私聊 ID、原觀察清單、到價提醒、資料門檻與策略，不遷移或清除舊表。
- 管理員在原機器人輸入 `/invite`，私下將產生的連結傳給朋友。一個連結只能啟用一位朋友，24 小時後失效。未啟用者只能看到邀請提示。
- `/members` 查詢已加入的 ID、`/revoke ID` 撤銷該會員、`/cancelinvites` 取消全部未使用邀請。會員可 `/stop` 退出。撤銷／退出會移除該會員的私人清單和提醒；不影響管理員。已進入傳送中的訊息不一定能撤回。
- 免費試用限 5 位受邀朋友（不含管理員）。每位會員可設定最多 50 組盤後監控；朋友之間共享 16 筆尚未觸價的盤中提醒容量，管理員原有的 16 筆額度獨立保留。
- 受邀會員可用原個股、/top、/top40、/top34、/status、/watch、/list、/remove、/resetwatch、/price、/alert、/alerts、/unalert 指令，並接收已驗證的當日自適應盤後榜單、原始起漲及個人賣出風險推播。資料不完整、日期不符或無有效成交時依原門檻停止通知。原管理員既有研究追蹤通知不共享。無自動下單。
- 會員 ID、邀請雜湊、清單、去重與提醒狀態只存在私人 D1；不寫入公開 Git 資料。邀請連結請勿公開轉傳。到價提醒採既有 MIS 驗證，不承諾即時或保證送達。
- 部署：既有 V4.3 workflow 自動測試後上傳 Worker；只新增資料表，既有觀察／到價狀態不變。健康檢查需確認會員表與原 V6.2 榜單。無額外 Secret 或付費資源。

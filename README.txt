台股 AI 智慧選股 v0.2（免費每日收盤測試）

內容：
- index.html / app.js：前端掃描與技術指標排序
- scripts/update_daily.py：抓取 TWSE 上市、TPEx 上櫃每日收盤資料
- .github/workflows/update-daily.yml：GitHub Actions 週一至週五 18:40（台灣時間）排程
- data/history.json：首次執行成功後自動建立，累積最近 100 個交易日

安裝到既有 GitHub Pages：
1. 將 index.html、app.js 上傳並覆蓋 repo 根目錄同名檔案。
2. 新增 scripts/update_daily.py（路徑必須是 scripts/update_daily.py）。
3. 新增 .github/workflows/update-daily.yml（路徑必須包含 .github/workflows）。
4. 到 Actions 分頁，選擇 Update Taiwan daily stock prices，按 Run workflow。
5. 執行成功後，data/history.json 會自動建立並提交。回到 Pages 網站重新整理。

注意：
- 官方資料是每日收盤快照，不是盤中即時行情。
- 初次只有最新一個交易日；需累積至少 20 日才會有初步排行，60 日以上較完整。
- GitHub Actions 排程可能延遲，免費額度及平台政策可能變動。
- 目前用四位數代碼作普通股初步篩選，仍需人工核對特殊商品與公司行動。
- 本系統不下單，分數不是投資建議或獲利保證。

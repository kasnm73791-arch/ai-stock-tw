# V1.2 / V6.2 歷史籌碼隔離研究（2026-12-23）

## 鎖定基準與結論

- 基準 main：`882f44153efbf8492678ab6ce3eb761a9c50d02a`。
- `data/v12/progress.json`：485 個行情日、484 個籌碼達標日、220 日行情暖機、20 日籌碼暖機；quoteComplete=true、complete=false、attempts=25、stalledRuns=22、repair321Attempts=15。
- 2025-04-07 上櫃：519/845 = 61.42%，326 個未知；70% 需 ceil(845×0.7)=592，還差 73 筆。實際 April 月檔與行情月檔的 Git blob 指紋一致，所有 24 個 V6.2 籌碼 pins 均與基準 main 的檔案指紋吻合。
- 12/23 Actions [run 51241759881](https://github.com/kasnm73791-arch/ai-stock-tw/actions/runs/51241759881/job/158279647666)：台灣時間 11:54 民國、西元查詢分別回報 519→519/845；legacy 回報 HTTP 525。12/22 [run 51029375411](https://github.com/kasnm73791-arch/ai-stock-tw/actions/runs/51029375411/job/157549717470)：兩個 daily 端點 connection reset by peer，legacy 519→519/845。
- backfill_fiveyear_v12.py 40 行的 repair321Attempts 每次未完成的執行即增加，不是每次真實網路成功次數；134–145 行直接依覆蓋增量更新月檔，沒有逐股查詢；145 行只記錄錯誤、不拋到 workflow，因此成功 run 不等於完整。checkpoint 的 gain 只看達標日/暖機總數，沒有反映未達門檻的個股增量。five-year.yml 255 行的 scheduled skip 條件也可能在 stalledRuns>=6、repair321Attempts>=3 且其他條件成立後跳過，非當前確定已跳過所有執行。
- backfill_context_v10.py 的 recover_otc_history 只嘗試同一 dailyTrade 端點的兩種日期格式和舊端點；parse_otc_history 固定 24 欄位置，日期/帳務檢查及重疊衝突拒絕合理，但若官方只回傳有法人交易的個股、漏列、分頁、或欄位格式不同，現有日報重試不能證明哪一種原因。缺值不得補零，不能降 70% 門檻或排除缺值以宣稱完成。
- v62-dashboard.cjs 79 行逐檔用 Git Blob SHA-1（`sha1("blob <length>\0" + bytes)`）鎖定約 24 個月；2025-04.json 現為 `80a3d0d9bf2c074c8b3d8f0ddfb7f96ae52c28cd`。加入任何一筆，甚至純空白修改都會令 generate catch 寫 status.ok=false 並回傳 null，latest、journal 不改。其他工作仍可能成功。切勿只更新 v62-config.json 的 pin，因為第 47、58、83 行另有市場/選組、benchmarkEquity=1013941.4789776679、已封存決策及淨值重現檢查。鎖定資料仍須保留。

## 隔離方案

1. 正式 V6.2 原始配置、月檔、回測、最新結果、journal 全部不碰。正式 V1.2 progress 也不修改。
2. `repair.py` 只在 repo 以外的新目錄寫入 2025-04.original.json、候選 2025-04.json 和 audit.json；只補同日同市場真實有證據的符號、拒絕錯日/格式/帳務不符/重疊衝突。不降標準，永遠列示 remaining unknown。保留來源、原始回應 SHA-256、欄數、列數、成功/失敗狀態；不保存原始法人股數。
3. `shadow.py` 從明確 Git commit 的 data 和 research-web 建立獨立目錄。使用原始 v62-config 的 24 個 pin，若來源月檔曾修改，就從 Git 物件庫依原 blob SHA 還原「影子」副本；找不到原 blob 直接停機。不能從修正版生成新 pin，不能更新正式 journal。完整執行也只寫影子目錄。
4. 本實驗在合併候選資料前不允許覆蓋任何正式檔案。若後續要採用修正版做回測，另建 dataset/version + 新回測輸出，保持相同成本、交易日、公司行動、策略與樣本外驗收，與原 V6.2 比較，且不得回溯改寫紙上績效。不需本次變更任何 workflow。

## 執行（Python 3.12+、Node.js 22+、Git；repo 完整 clone）

於 repo 根目錄，研究檔案在 `research/v62-chip-isolation-20261223/`。只需跑第一段測試即可離線驗收；其餘屬獨立選項。

```bash
LAB=research/v62-chip-isolation-20261223
python "$LAB/test_repair.py" .
node "$LAB/test_guard.cjs" .
python "$LAB/repair.py" --repo . --out /tmp/v62-chip-audit-01
```

網路試驗（僅官方 TPEx，3 個日報查詢 + 最多 20 個缺股探測；每次超時 12 秒、節流 2 秒）：

```bash
python "$LAB/repair.py" --repo . --online --limit 20 --out /tmp/v62-chip-probe-01
python "$LAB/repair.py" --repo . --online --limit 20 --prior /tmp/v62-chip-probe-01 --out /tmp/v62-chip-probe-02
```

查詢的 `id` 參數是否真能獨立查詢，須看官方回應；若不含目標就保留未知。已收到回應但未補齊的代號記錄在 queriedSymbols，分批避免重試同一代號；網路失敗可在下次重試。若要重新探測已回應的代號，使用全新研究輸出。已達 70% 即停逐股探測（仍需報告剩餘未知）；只接受既有驗證器能解析的官方報告。另可將人工從 [櫃買中心日報](https://www.tpex.org.tw/zh-tw/mainboard/trading/major-institutional/detail/day.html) 頁面取得的同日期官方 JSON 傳給 `--official-json daily FILE` 或 `--official-json legacy FILE`；操作員須確認來源，程式驗證日期、帳務與方向但不能獨立驗證離線檔案的來源真偽。CSV 或其他欄位格式需先核對規格，不自行轉成 24 欄。

影子驗證（需完整 Git 物件，若 shallow clone 缺失就用含原始 commit 的完整倉庫）：

```bash
# 先建立只隔離固定資料的影子；無需外部網路及不觸發 workflow。
python "$LAB/shadow.py" --repo . --ref HEAD --out /tmp/v62-shadow-01
# 真正執行原 V6.2 完整生成：同樣只寫 shadow/ ，需要全部有效日行情/公司行動/官方指數。
python "$LAB/shadow.py" --repo . --ref HEAD --out /tmp/v62-shadow-02 --run
```

在 shadow-audit.json 檢查 24 個 frozen 指紋、V6.2 status.ok/date/requested、過去 journal 位元組完全相同、passed=true；generator.log 含原本 PC 版市場、策略、基準及 journal 驗證。不要將任何影子輸出發佈。若在研究資料變更的獨立 commit 測試，先確保原始 pins 仍可讀取；別把研究資料覆蓋回 main。

## 本次離線結果

- 使用實際 2025-04 月行情與籌碼 blob（原始指紋完全相同）執行 7 項 Python 測試：基準、72/73 筆門檻及分批合併、錯日/衝突、明示零、忽略 id 的模擬 API、禁止寫入 repo、從 Git blob 復原影子。
- 使用 **實際正式 v62-dashboard.cjs** 的 guard 測試（僅 mock 策略依賴並限制 April pin；不跑完整引擎）：原始月檔通過 hash 階段；純換行/新增一筆均觸發 withheld，且無 latest 寫入；還原 exact bytes 後通過 hash 階段。
- 72/73 筆新增僅為**合成測試資料**，不是修復行情。尚未取得真實新增官方資料，仍是 519/845；未在本次環境執行完整歷史策略重現及實際交易日盤後更新。正式 12/22 status.ok=true。

範圍：不下單、不推送 Telegram、不發佈 Pages、不改 main 或回測結果；不以模擬值當真實資料。

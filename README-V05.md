# V0.5 策略驗證（草稿）

本分支**不部署正式站**，保留 V0.3／V0.4 對照及同樣的交易時點、成本預設。沒有交易不是100%勝率。以下是待驗證的研究參數，不是投資建議。

## 研究機制

- 市場廣度 ≥55% 且20日報酬中位數正值：偏多，模擬配置上限100%；廣度 ≥45% 且中位數 ≥−2%：中性，40%；其餘弱勢或有效股票不足500檔：0%。配置比例是每次新建倉批次的總模擬資金上限，不是建議實際投入的金額。
- 短線及波段使用不同權重；中性市場提高趨勢及進場型態權重。保留量價、相對市場強度、波動與追價、資料連續性等門檻；突破或回檔依訊號日收盤判定。
- 分級策略有固定退出及 ATR 對照；空倉時每日重新檢查，而非只在固定5或15日批次檢查。保留不重疊持倉批次。ATR 使用訊號日已知波動、下一日開盤成交價作初始參考，最高已知收盤價後移，觸發條件在收盤後才生效、以隔日開盤嘗試退出。模擬目標停利、跳空及持有期也保留。不能保證停損價必然成交。
- 無大盤門檻對照現在顯示「略過」，而不是假裝已通過；報酬、勝率、交易數、最大回撤、平均單筆、獲利因子與平均資金使用一起檢視。

## 產業與籌碼

已新增官方產業分類、三大法人及融資融券收集器（來源日期嚴格核對；實際資料覆蓋由回補工作逐批驗證）。無法取得的歷史產業分類不回填。可匯入自己合法取得的點時資料，格式如下（**僅為格式示意，不是真實行情**）：

```json
{"version":1,"days":{"2026-01-05":{"上市:1234":{"sector":"示例產業","foreign":10000,"trust":-2000,"marginDelta":300,"shortDelta":-100}}}}
```

所有數值單位為股，外資及投信為收盤後公布的買賣超，融資融券為相對前一交易日餘額變化（須換算成股）。日期必須是可在下一次交易前得知的交易日；不可將現在的分類回填至過去。產業內至少5檔有效連續行情才計算中位數。缺少或無效欄位不計入得分，並顯示「未提供」，資料覆蓋不同時分數不應直接視為同等可靠。獨立長期歷史的全資料回測前，不建議用於自動下單。

## 長歷史研究工具（不啟用正式站）

既有日更程式只保存100個交易日。可分批回補到獨立月檔，利用現有官方行情解析、每次限制新日期數並儲存進度。請先以 0 驗證現有行情的種子匯入，再逐步改為10（最多30）。官方來源的舊資料及流量限制、除權息及下市資料尚待驗證：

```sh
python scripts/backfill_v05.py --start 2023-12-19 --end 2026-12-18 --max-new-days 0
python scripts/backfill_v05.py --start 2023-12-19 --end 2026-12-18 --max-new-days 10
node --max-old-space-size=4096 scripts/backtest_v05.cjs data/research/v05 report.json
```

離線引擎最多支援1100交易日；手機版仍限制365日，避免大型資料造成手機負載。月檔不寫入 V0.3 正式行情檔。回補期間未確認平日不能當作休市；離線回測會拒絕未確認的平日缺口。長期驗證仍需還原權息、下市停牌及成交限制、未見樣本與更貼近實際交易的成本。

## 檢查

```sh
node --test tests/v05-strategy.test.cjs
node scripts/backtest_v05.cjs data/v03/history.json report.json
```

自動測試使用**人工合成**行情，只驗證邏輯，不證明獲利能力。現有真實100日行情以及三年歷史尚待實際執行。

### 官方資料自動接入

```sh
python scripts/collect_v05_context.py --history data/v03/history.json --archive data/research/v05-context --output data/v05/context.json --max-new-days 1
```

TWSE T86 / MI_MARGN 與 TPEx dailyTrade / margin/balance 經官方逐日報表取得；外資不含外資自營商、投信、自營商及三大法人合計核對，融資券由各自前後餘額差換算（普通股標準每張1000股假設，特殊交易單位不適用）。產業依政府開放資料公司分類代碼，報表日期與採集日期獨立紀錄；歷史分類缺失不回填。官方參考：
- https://data.gov.tw/dataset/18419、https://data.gov.tw/dataset/25036
- https://www.twse.com.tw/zh/trading/foreign/t86.html
- https://www.tpex.org.tw/zh-tw/mainboard/trading/major-institutional/detail/day.html
- https://www.tpex.org.tw/zh-tw/mainboard/trading/margin-trading/transactions.html

研究工作流只更新 `v05-history-archive` 和 `v05-context-data`，不部署 Pages。行情回補有界且保留每批進度；籌碼工作以當次已驗證價格交易日為準，若行情回補尚未結束，下一次需續跑。官方工作流狀態對照 `status.json`、`context-status.json`，不因工作開始即宣稱資料完整。

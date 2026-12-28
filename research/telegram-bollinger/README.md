# Independent Telegram Bollinger C-group observation alerts
保留原 V4.0 排行、賣出、Telegram webhook、邀請清單、策略及回測原樣。不下單。
每個台股交易日盤後 19:15、21:15（台北時間，GitHub 排程可能延後）核對最新有效 V4.0 D5 與研究行情、封存權息及160日OHLC。過期/不完整/休市不送；同日只送一次。新工作流程 push 首次部署會使用同日有效訊號，手動 dispatch 預設 dry-run。
20日布林 ±2 個母體標準差；前5日有至少1天帶寬不高於其前60日帶寬第20百分位；今日收盤上穿上軌、帶寬擴張、成交值至少前20日均值1.2倍。公司行動依官方參考價格調整過去收盤；缺資料或異常跳動重啟個股暖機。僅上市四碼股票，無排名限制。價格低於10元或前20日均成交值低於3,000萬元仍列為觀察並標記非回測交易候選。
只利用既有 TELEGRAM_BOT_TOKEN 與 TELEGRAM_CHAT_ID 傳給原設定收件人，不廣播受邀用戶。傳送前將保留狀態寫至獨立 research/telegram-bollinger-results 分支，成功後記錄 sent；不確定結果不重複送，需人工核對。無新訊號不推送。Telegram 接受不等於使用者已讀。

import json, os, re, sys
from datetime import datetime, timezone
from urllib.request import Request, urlopen

URLS = {
    "上市": "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
    "上櫃": "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
}
def get_json(url):
    req=Request(url,headers={"User-Agent":"Mozilla/5.0 (compatible; TaiwanStockDailyScanner/0.2)"})
    with urlopen(req,timeout=45) as r:
        return json.loads(r.read().decode("utf-8-sig"))
def num(v):
    s=str(v or "").replace(",","").strip()
    if not s or s in {"--","-","X"}: return None
    try: return float(s)
    except ValueError: return None
def iso_date(v):
    s=re.sub(r"\D","",str(v or ""))
    if len(s)==7: return f"{int(s[:3])+1911:04d}-{s[3:5]}-{s[5:7]}"
    if len(s)==8: return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    return None
def normalize(rows, market):
    out=[]
    for r in rows:
        if market=="上市":
            code=str(r.get("Code","")).strip()
            name=str(r.get("Name","")).strip()
            date=iso_date(r.get("Date"))
            op=num(r.get("OpeningPrice")); hi=num(r.get("HighestPrice")); lo=num(r.get("LowestPrice")); cl=num(r.get("ClosingPrice"))
            vol=num(r.get("TradeVolume"))
        else:
            code=str(r.get("SecuritiesCompanyCode","")).strip()
            name=str(r.get("CompanyName","")).strip()
            date=iso_date(r.get("Date"))
            op=num(r.get("Open")); hi=num(r.get("High")); lo=num(r.get("Low")); cl=num(r.get("Close"))
            vol=num(r.get("TradingShares"))
        # 僅納入四位數普通股代碼；排除 ETF、權證及其他非普通股商品
        if not re.fullmatch(r"\d{4}",code): continue
        if not date or not name or None in (op,hi,lo,cl,vol): continue
        out.append({"date":date,"symbol":code,"name":name,"market":market,"open":op,"high":hi,"low":lo,"close":cl,"volume":vol})
    return out
def main():
    all_rows=[]
    for market,url in URLS.items():
        rows=normalize(get_json(url),market)
        if len(rows)<300: raise RuntimeError(f"{market}資料筆數異常：{len(rows)}，停止寫入避免污染資料")
        all_rows.extend(rows)
    dates=sorted({r["date"] for r in all_rows})
    if not dates: raise RuntimeError("兩市場都沒有有效交易日期")
    # 同一交易日可能有不同資料更新時間；只保留各市場最新日期的列
    latest_by_market={}
    for m in ("上市","上櫃"):
        ds=[r["date"] for r in all_rows if r["market"]==m]
        if ds: latest_by_market[m]=max(ds)
    new_rows=[r for r in all_rows if r["date"]==latest_by_market.get(r["market"])]
    path="data/history.json"
    os.makedirs("data",exist_ok=True)
    old=[]
    if os.path.exists(path):
        try: old=json.load(open(path,encoding="utf-8")).get("rows",[])
        except Exception: old=[]
    keyed={(r["date"],r["symbol"]):r for r in old}
    for r in new_rows: keyed[(r["date"],r["symbol"])]=r
    # 保留最近 100 個不同交易日，讓 MA60 與 RSI 有足夠資料
    days=sorted({k[0] for k in keyed})[-100:]
    final=[v for (d,_),v in keyed.items() if d in days]
    final.sort(key=lambda x:(x["symbol"],x["date"]))
    with open(path,"w",encoding="utf-8") as f:
        json.dump({"updated_at":datetime.now(timezone.utc).isoformat(),"latest_dates":latest_by_market,"rows":final},f,ensure_ascii=False,separators=(",",":"))
    print(f"Saved {len(final)} rows; latest dates: {latest_by_market}")
if __name__=="__main__": main()

"""Independent read-only TAIEX diagnostic. Does not feed any selection/trading engine."""
import json
import math
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / "data/research-web"
CACHE = DIR / "market-index-cache.json"
OUT = DIR / "market.json"
SOURCE = "https://www.twse.com.tw/zh/indices/taiex/mi-5min-hist.html"
ENDPOINTS = (
    "https://www.twse.com.tw/indicesReport/MI_5MINS_HIST",
    "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST",
)
NAMES = {-2:"極端空頭", -1:"弱勢空頭", 0:"震盪整理", 1:"溫和多頭", 2:"強勢多頭"}

def read(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default

def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)+"\n", encoding="utf-8")
    tmp.replace(path)

def month_keys(today, count=24):
    i = today.year * 12 + today.month - 1
    return [f"{j//12:04d}-{j%12+1:02d}" for j in range(i-count+1, i+1)]

def parse_month(payload, month, today):
    if payload.get("stat") != "OK" or not isinstance(payload.get("data"), list):
        raise ValueError("TWSE report unavailable")
    fields = payload.get("fields", [])
    if len(fields)<5 or "日期" not in fields[0] or "收盤" not in fields[4]:
        raise ValueError("TWSE report schema mismatch")
    rows = {}
    for row in payload["data"]:
        y,m,d = map(int,row[0].split("/"))
        day = date(y+1911 if y<1911 else y,m,d)
        value = float(row[4].replace(",",""))
        if day.isoformat()[:7]!=month or day>today or day.weekday()>=5 or not math.isfinite(value) or value<=0 or day.isoformat() in rows:
            raise ValueError("Invalid TWSE row")
        rows[day.isoformat()] = value
    if not rows:
        raise ValueError("Empty TWSE report")
    return rows

def fetch_month(month, today):
    # Legacy official monthly endpoint and official replacement. TLS enabled.
    for endpoint in ENDPOINTS:
        try:
            url = endpoint+"?date="+month.replace("-","")+"01&response=json"
            req = Request(url, headers={"User-Agent":"Mozilla/5.0 TaiwanStockResearch/1.0","Accept":"application/json"})
            with urlopen(req,timeout=20) as res:
                payload = json.load(res)
            return parse_month(payload,month,today)
        except Exception:
            continue
    raise RuntimeError("TWSE monthly report unavailable: "+month)

def verify_series(rows, today, known_days=()):
    dates = sorted(rows)
    if len(dates)<260 or any(date.fromisoformat(d)>today for d in dates):
        raise ValueError("Index history insufficient")
    if any((date.fromisoformat(b)-date.fromisoformat(a)).days>14 for a,b in zip(dates,dates[1:])):
        raise ValueError("Gap in index history")
    missing = [d for d in known_days if dates[0]<=d<=today.isoformat() and d not in rows]
    if missing:
        raise ValueError("Index report missing known stock trading dates")

def diagnose(rows):
    """Each day's output depends only on that day's and earlier closing prices.
    Directional changes require 2 consecutive days; extreme/strong subgrades are descriptive.
    An intervening neutral regime does not erase the last confirmed directional regime."""
    days = sorted(rows)
    values = [rows[d] for d in days]
    confirmed = None
    pending = None
    streak = 0
    last_direction = None
    last_direction_date = None
    last_turn = None
    snapshots = []
    for i in range(251,len(values)):
        p=values[i]
        ma20=sum(values[i-19:i+1])/20
        ma60=sum(values[i-59:i+1])/60
        ma240=sum(values[i-239:i+1])/240
        peak=max(values[i-251:i+1])
        dd=p/peak-1
        slope=ma60>sum(values[i-64:i-4])/60
        if p<ma60 and (p<ma240 or dd<=-.20):
            raw=-2 if dd<=-.30 and p<ma20 and p<ma240 else -1
        elif p>=max(ma20,ma60,ma240) and dd>-.20:
            raw=2 if slope else 1
        else:
            raw=0
        direction=(raw>0)-(raw<0)
        if pending==direction: streak+=1
        else: pending,streak=direction,1
        turn=False
        if streak>=2:
            if confirmed!=direction:
                confirmed=direction
                if direction:
                    if direction==1 and last_direction==-1:
                        last_turn={"date":days[i],"fromDate":last_direction_date}
                        turn=True
                    last_direction=direction
            if direction!=0:
                last_direction_date=days[i]
        # retain confirmed direction until new confirmation; no false subgrade
        grade=raw if confirmed==direction else confirmed
        snapshots.append({"date":days[i],"close":round(p,2),"changePct":round((p/values[i-1]-1)*100,2),
            "ma20":round(ma20,2),"ma60":round(ma60,2),"ma240":round(ma240,2),
            "peak252":round(peak,2),"drawdownPct":round(dd*100,2),
            "raw":NAMES[raw],"state":NAMES[grade] if grade is not None else "待確認",
            "technicalBear":dd<=-.20,"confirmedDirection":confirmed,"turn":turn,"lastTurn":last_turn,
            "pendingDirection":pending,"confirmationDays":streak})
    if not snapshots or snapshots[-1]["confirmedDirection"] is None:
        raise ValueError("Insufficient trend confirmation history")
    return snapshots

def research_state():
    snap=read(DIR/"latest.json",{}) or {}
    status=read(DIR/"status.json",{}) or {}
    state=snap.get("state")
    return {"date":snap.get("date"),"state":state.get("name"),"breadth":state.get("breadth"),
        "validated":status.get("ok") is True} if isinstance(state,dict) else None

def main():
    now = datetime.now(ZoneInfo("Asia/Taipei"))
    today = now.date()
    previous = read(OUT,{}) or {}
    cache = read(CACHE,{}) or {}
    months = month_keys(today)
    # Never treat a current or just-ended month as complete without refreshing it.
    cache = {m:v for m,v in cache.items() if m in months}
    try:
        for m in months:
            if m not in cache or m in months[-2:]:
                cache[m]=fetch_month(m,today)
                write(CACHE,cache)
                time.sleep(.4)
        rows = {d:p for m in months for d,p in cache[m].items()}
        stock = read(ROOT/"data/v03/history.json",{}) or {}
        known = stock.get("days",{})
        # The existing stock calendar provides an independent check for missing sessions.
        known = [d for d in known if isinstance(d,str) and len(d)==10 and d[4]=="-"]
        verify_series(rows,today,known)
        items = diagnose(rows)
        latest=items[-1]
        fresh=latest["date"]==today.isoformat() and now.hour>=14
        out={"version":1,"ok":fresh,"checkedDate":today.isoformat(),
            "reason":None if fresh else "今日正式收盤尚未確認或休市；保留最近確認交易日",
            "source":SOURCE,"method":"252日收盤高點回撤、MA20/60/240、連續2日方向確認",
            "latest":latest,"research":research_state()}
        write(OUT,out)
        print("Official index date:", latest["date"],"fresh:",fresh,"state:",latest["state"])
    except Exception as exc:
        # Do not expose credentials or transport paths. Keep previous good observation.
        previous.update(version=1,ok=False,checkedDate=today.isoformat(),source=SOURCE,
            reason="證交所行情資料未通過完整性或日期確認；停止新訊號",research=research_state())
        write(OUT,previous)
        print("Index refresh withheld:", type(exc).__name__)

if __name__=="__main__":
    main()

"""Backfill independently dated institutional direction; retain derived signs only."""
import json, time, re
from pathlib import Path
from datetime import date, timedelta
from calendar import monthrange
from urllib.parse import urlencode
import update_context_v07 as v7

DEST=Path("data/v10/chips.json")
OTC_HISTORY="https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade"

def cutoff(last):
    y,m=last.year,last.month-2
    if m<=0:y-=1;m+=12
    return date(y,m,min(last.day,monthrange(y,m)[1])).isoformat()

def reported_dates(obj):
    out=[]
    for x in [obj.get("date"),obj.get("Date"),obj.get("reportDate"),obj.get("title"),obj.get("subtitle")]:
        if not isinstance(x,str):continue
        d=v7.iso(x)
        if d:out.append(d)
        for match in re.findall(r"(\d{3,4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?",x):
            y,m,day=map(int,match)
            try:out.append(date(y+1911 if y<1911 else y,m,day).isoformat())
            except ValueError:pass
    return out

def parse_otc_history(obj,day):
    if not isinstance(obj,dict):raise ValueError("TPEx format")
    top_dates=reported_dates(obj)
    if top_dates and any(d!=day for d in top_dates):raise ValueError("TPEx top date mismatch")
    out={};valid=0;bad=0
    for table in obj.get("tables",[]):
        if not isinstance(table,dict):continue
        rows=table.get("data",[])
        if not rows or not any(isinstance(r,list) and len(r)==24 and v7.code(r[0]) for r in rows):continue
        dates=reported_dates(table)
        if (not top_dates and not dates) or any(d!=day for d in dates):raise ValueError("TPEx date not verified")
        for r in rows:
            if not isinstance(r,list) or len(r)!=24 or not v7.code(r[0]):continue
            nums=[v7.num(r[i]) for i in (4,13,16,19,22,23)]
            if None in nums:bad+=1;continue
            f,t,ds,dh,d,total=nums
            if ds+dh!=d or f+t+d!=total:bad+=1;continue
            out[str(r[0]).strip()]=v7.direction([f,t,d,total]);valid+=1
    if not valid or bad>max(5,valid*.02):raise ValueError("TPEx accounting validation failed")
    return out

# Historical repair paths all point to the official TPEx site. The legacy endpoint
# may be unavailable or return a different schema: accept only verified data.
OTC_LEGACY="https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php"

def parse_otc_legacy(obj,day):
    if not isinstance(obj,dict):raise ValueError("TPEx legacy format")
    if isinstance(obj.get("tables"),list):
        return parse_otc_history(obj,day)
    rows=obj.get("aaData",obj.get("data"))
    if not isinstance(rows,list):raise ValueError("TPEx legacy rows missing")
    # Do not infer the report date from the outbound request.
    dates=reported_dates(obj)
    if not dates or any(d!=day for d in dates):raise ValueError("TPEx legacy date not verified")
    return parse_otc_history({**obj,"tables":[{"data":rows}]},day)

def merge_otc_verified(old,new):
    # Data is categorical. A conflicting overlap is not proof of a correction.
    if not isinstance(old,dict) or not isinstance(new,dict):raise ValueError("TPEx rows format")
    for rows in (old,new):
        if any(not v7.code(k) or not isinstance(v,list) or len(v)!=5 or
               any(type(x) is not int or x not in (-1,0,1) for x in v)
               for k,v in rows.items()):
            raise ValueError("TPEx invalid direction row")
    overlaps=old.keys() & new.keys()
    if any(old[k]!=new[k] for k in overlaps):raise ValueError("TPEx overlapping direction conflict")
    return {**old,**new}

def recover_otc_history(day,symbols,previous,deadline,get=None,log=print):
    """Try bounded official alternatives; retain nonconflicting verified rows.
    No unmatched or missing symbol is converted to a zero direction.
    """
    get=get or v7.get
    dt=date.fromisoformat(day);roc=f"{dt.year-1911}/{dt.month:02d}/{dt.day:02d}"
    greg=dt.strftime("%Y/%m/%d")
    targets=set(symbols)
    minimum=max(100,len(targets)*.7)
    rows=previous if isinstance(previous,dict) else {}
    if len(targets & rows.keys())>=minimum:return rows
    attempts=[
        ("daily-ROC",OTC_HISTORY+"?"+urlencode({"type":"Daily","sect":"EW","date":roc,"id":"","response":"json"}),parse_otc_history),
        ("daily-Gregorian",OTC_HISTORY+"?"+urlencode({"type":"Daily","sect":"EW","date":greg,"id":"","response":"json"}),parse_otc_history),
        ("legacy",OTC_LEGACY+"?"+urlencode({"l":"zh-tw","o":"json","se":"EW","t":"D","d":roc,"s":"0,asc"}),parse_otc_legacy),
    ]
    for label,url,parser in attempts:
        if time.monotonic()+35>deadline:break
        try:
            candidate=parser(get(url),day)
            before=len(targets & rows.keys())
            rows=merge_otc_verified(rows,candidate)
            after=len(targets & rows.keys())
            log(f"TPEx repair {day} {label}: {before}->{after}/{len(targets)}")
            if after>=minimum:break
        except Exception as exc:
            log(f"TPEx repair {day} {label}: {type(exc).__name__}: {str(exc)[:160]}")
    return rows

def main():
    hist=json.loads(v7.HISTORY.read_text(encoding="utf-8"))
    if not hist.get("complete"):raise RuntimeError("history incomplete")
    days=sorted(hist["days"]);start=cutoff(date.fromisoformat(days[-1]))
    try:cache=json.loads(DEST.read_text(encoding="utf-8"))
    except (OSError,ValueError):cache={"version":10,"chips":{}}
    if cache.get("version")!=10:raise ValueError("cache version")
    data={d:r for d,r in cache.get("chips",{}).items() if d in days and d>=start}
    try:context=json.loads(v7.OUTPUT.read_text(encoding="utf-8"))
    except (OSError,ValueError):context={}
    dates=[d for d in days if d>=start]
    def save():
        DEST.parent.mkdir(parents=True,exist_ok=True)
        tmp=DEST.with_suffix(".tmp")
        tmp.write_text(json.dumps({"version":10,"start":start,"end":days[-1],"chips":data},ensure_ascii=False,separators=(",",":")),encoding="utf-8")
        tmp.replace(DEST)
    deadline=time.monotonic()+540
    for day in dates:
        now=data.setdefault(day,{})
        for market in v7.MARKETS:
            symbols={r[0] for r in hist["days"][day] if len(r)==8 and r[2]==market}
            adequate=lambda rows:isinstance(rows,dict) and len(symbols & rows.keys())>=max(100,len(symbols)*.70)
            if adequate(now.get(market)):continue
            cached=context.get("chips",{}).get(day,{}).get(market)
            if adequate(cached):now[market]=cached;save();continue
            if time.monotonic()+35>deadline:save();print("Time budget; resume next run");return
            for attempt in range(2):
                try:
                    if market=="上市":
                        url=v7.T86+"?"+urlencode({"response":"json","date":day.replace("-",""),"selectType":"ALLBUT0999"})
                        rows=v7.parse_twse(v7.get(url),day)
                    else:
                        dt=date.fromisoformat(day);roc=f"{dt.year-1911}/{dt.month:02d}/{dt.day:02d}"
                        url=OTC_HISTORY+"?"+urlencode({"type":"Daily","sect":"EW","date":roc,"id":"","response":"json"})
                        rows=parse_otc_history(v7.get(url),day)
                    if not adequate(rows):raise ValueError("coverage <70%")
                    now[market]=rows;save();print(day,market,len(rows),flush=True);break
                except Exception as e:
                    print(day,market,type(e).__name__,str(e)[:140],flush=True)
                    if attempt==0 and time.monotonic()+40<deadline:time.sleep(4)
                    else:break
        save()
    print("Completed coverage:",sum(all(m in data.get(d,{}) for m in v7.MARKETS) for d in dates),"/",len(dates),flush=True)
if __name__=="__main__":main()

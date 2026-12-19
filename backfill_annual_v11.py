"""V1.1 annual archive, separate from live 110-day scanner.
Retains daily quotes and derived institutional signs only; checkpoints/resumes.
"""
import json,time
from pathlib import Path
from datetime import date,timedelta
from calendar import monthrange
from urllib.parse import urlencode
import update_history as q
import update_context_v07 as c
from backfill_context_v10 import parse_otc_history,OTC_HISTORY

ROOT=Path("data/v11")
H=ROOT/"history.json"; C=ROOT/"chips.json"; P=ROOT/"progress.json"
MARKETS=("上市","上櫃")
def read(p,default):
    if not p.exists():return default
    return json.loads(p.read_text(encoding="utf-8"))
def save(p,obj):
    p.parent.mkdir(parents=True,exist_ok=True)
    tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8");tmp.replace(p)
def anniversary(d):
    return date(d.year-1,d.month,min(d.day,monthrange(d.year-1,d.month)[1])).isoformat()
def retry(fn,deadline):
    for i in range(2):
        try:return fn()
        except Exception:
            if i or time.monotonic()+125>deadline:raise
            time.sleep(5)
def main():
    live=read(q.PATH,{})
    if live.get("complete") is not True or not live.get("days"):raise RuntimeError("Live history incomplete")
    state=read(P,{})
    attempts=int(state.get("attempts",0))+1
    end=state.get("end") or max(live["days"]);start=state.get("start") or anniversary(date.fromisoformat(end))
    historical=read(H,{});days=historical.get("days",{})
    for d,rows in live["days"].items():
        if d<=end:days.setdefault(d,rows)
    closed=set(historical.get("closed",[]))|set(live.get("closed",[]))
    # Previous 62 verified trading sessions are warm-up. Fixed calendar window.
    chip_cache=read(C,{}).get("chips",{})
    recent=read(Path("data/v10/chips.json"),{}).get("chips",{})
    context=read(c.OUTPUT,{})
    for d in (set(recent)|set(context.get("chips",{}))):
        if start<=d<=end:
            dest=chip_cache.setdefault(d,{})
            for src in (recent,context.get("chips",{})):
                for market,rows in src.get(d,{}).items():dest.setdefault(market,rows)
    missing=[];warm=0;quotes_complete=False;scanned=0
    quote_deadline=time.monotonic()+1440
    def enough(day,market,rows):
        symbols={r[0] for r in days.get(day,[]) if len(r)==8 and r[2]==market}
        return isinstance(rows,dict) and len(symbols&rows.keys())>=max(100,len(symbols)*.7)
    def checkpoint():
        selected={d:days[d] for d in sorted(days) if d<=end}
        requested=[d for d in selected if start<=d<=end and d<end]
        complete_chips=sum(all(enough(d,m,chip_cache.get(d,{}).get(m)) for m in MARKETS) for d in requested)
        save(H,{"version":3,"complete":quotes_complete,"days":selected,"closed":sorted(closed)})
        save(C,{"version":11,"start":start,"end":end,"chips":{d:v for d,v in chip_cache.items() if start<=d<=end}})
        save(P,{"version":11,"attempts":attempts,"start":start,"end":end,"quoteComplete":quotes_complete,"quoteDays":len(requested),"warmup":warm,"chipDays":complete_chips,"missingQuotes":missing,"complete":quotes_complete and complete_chips==len(requested),"sourceProfile":{m:v.get("fetched") for m,v in context.get("profiles",{}).items()}})
    day=date.fromisoformat(end)
    for _ in range(550):
        ds=day.isoformat()
        if day.weekday()<5:
            if ds not in days and ds not in closed:
                if time.monotonic()+125>quote_deadline:break
                try:
                    tw=retry(lambda:q.parse(q.download("上市",day),"上市",day),quote_deadline)
                    ot=retry(lambda:q.parse(q.download("上櫃",day),"上櫃",day),quote_deadline)
                    if bool(tw)!=bool(ot):raise ValueError("market mismatch")
                    if tw:days[ds]=tw+ot
                    else:closed.add(ds)
                    scanned+=1;print("quote",ds,len(tw),len(ot),flush=True)
                except Exception as e:
                    missing.append(ds);print("quote unavailable",ds,str(e)[:120],flush=True)
            if ds in days and ds<start:warm+=1
            if scanned and scanned%10==0:checkpoint();scanned+=1
            if warm>=62:
                quotes_complete=not missing;break
        day-=timedelta(days=1)
    # Limit archive to earliest verified warm-up boundary; exclude accidental extra cached days.
    boundary=day.isoformat()
    days={d:v for d,v in days.items() if boundary<=d<=end}
    checkpoint()
    if not quotes_complete:
        print("Quote history pending; continue next run",flush=True);return
    deadline=time.monotonic()+1440
    pending=[(d,m) for d in sorted(days) if start<=d<end for m in MARKETS if not enough(d,m,chip_cache.get(d,{}).get(m))]
    for idx,(ds,market) in enumerate(pending):
        if time.monotonic()+70>deadline:break
        try:
            if market=="上市":
                url=c.T86+"?"+urlencode({"response":"json","date":ds.replace("-",""),"selectType":"ALLBUT0999"})
                rows=retry(lambda:c.parse_twse(c.get(url),ds),deadline)
            else:
                dt=date.fromisoformat(ds);roc=f"{dt.year-1911}/{dt.month:02d}/{dt.day:02d}"
                url=OTC_HISTORY+"?"+urlencode({"type":"Daily","sect":"EW","date":roc,"id":"","response":"json"})
                rows=retry(lambda:parse_otc_history(c.get(url),ds),deadline)
            if not enough(ds,market,rows):raise ValueError("coverage <70%")
            chip_cache.setdefault(ds,{})[market]=rows
            print("chip",ds,market,len(rows),flush=True)
        except Exception as e:print("chip unavailable",ds,market,str(e)[:120],flush=True)
        if idx%10==9:checkpoint()
    checkpoint();print("V11 progress",P.read_text(encoding="utf-8"),flush=True)
if __name__=="__main__":main()

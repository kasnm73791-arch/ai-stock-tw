"""V1.2 two-year archival backfill with monthly shards and bounded resume.
Only official daily quote rows and derived institutional signs are retained.
"""
import json,time
from pathlib import Path
from datetime import date,timedelta
from calendar import monthrange
from urllib.parse import urlencode
import update_history as q
import update_context_v07 as c
from backfill_context_v10 import recover_otc_history

ROOT=Path("data/v12")
P=ROOT/"progress.json"
MARKETS=("上市","上櫃")
TARGET_YEARS=2
WARMUP=220
def read(p,default):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default
def save(p,obj):
    p.parent.mkdir(parents=True,exist_ok=True)
    tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8");tmp.replace(p)
def anniversary(d):
    return date(d.year-TARGET_YEARS,d.month,min(d.day,monthrange(d.year-TARGET_YEARS,d.month)[1])).isoformat()
def retry(fn,deadline):
    for i in range(2):
        try:return fn()
        except Exception:
            if i or time.monotonic()+125>deadline:raise
            time.sleep(5)
def main():
    live=read(q.PATH,{})
    if not live.get("complete") or not live.get("days"):raise RuntimeError("Live quote history incomplete")
    prior=read(P,{})
    end=prior.get("end") or max(live["days"]);start=anniversary(date.fromisoformat(end))
    if prior.get("start")!=start or prior.get("targetYears")!=TARGET_YEARS or prior.get("warmupTarget")!=WARMUP:
        prior={**prior,"attempts":0,"stalledRuns":0,"quoteDays":0,"chipDays":0,"warmup":0,"chipWarmup":0}
    attempts=int(prior.get("attempts",0))+1
    # Allow the new repair path up to three automatic attempts even after old stalls.
    repair_attempts=int(prior.get("repair321Attempts",0))+(0 if prior.get("complete") else 1)
    months={kind:{} for kind in ("quotes","chips")};dirty=set()
    def month(kind,ds):
        key=ds[:7]
        if key not in months[kind]:months[kind][key]=read(ROOT/kind/(key+".json"),{})
        return months[kind][key]
    def put(kind,ds,rows):
        m=month(kind,ds)
        if ds not in m:m[ds]=rows;dirty.add((kind,ds[:7]))
    def setchip(ds,m,rows):
        obj=month("chips",ds);obj.setdefault(ds,{})[m]=rows;dirty.add(("chips",ds[:7]))
    closed=set(prior.get("closed",[]))
    annual=read(Path("data/v11/history.json"),{})
    for source in (annual,live):
        closed.update(d for d in source.get("closed",[]) if d<=end)
        for ds,rows in source.get("days",{}).items():
            if ds<=end:put("quotes",ds,rows)
    for source in (read(Path("data/v11/chips.json"),{}),read(Path("data/v10/chips.json"),{}),read(c.OUTPUT,{})):
        for ds,obj in source.get("chips",{}).items():
            if ds<=end:
                for m,rows in obj.items():
                    if m not in month("chips",ds).get(ds,{}):setchip(ds,m,rows)
    def quote_symbols(ds,m):
        return {r[0] for r in month("quotes",ds).get(ds,[]) if len(r)==8 and r[2]==m}
    def coverage(ds,m):
        symbols=quote_symbols(ds,m)
        rows=month("chips",ds).get(ds,{}).get(m)
        matched=len(symbols & rows.keys()) if isinstance(rows,dict) else 0
        return matched,len(symbols)
    def adequate(ds,m):
        matched,total=coverage(ds,m)
        return matched>=max(100,total*.7)
    def contiguous():
        d=date.fromisoformat(end);known=[];warm=0
        for _ in range(2300):
            ds=d.isoformat()
            if d.weekday()<5:
                if ds in month("quotes",ds):
                    known.append(ds)
                    if ds<start:warm+=1
                elif ds not in closed:break
                if warm>=WARMUP:break
            d-=timedelta(days=1)
        return list(reversed(known)),warm
    def checkpoint(final=False):
        for kind,key in list(dirty):save(ROOT/kind/(key+".json"),months[kind][key])
        dirty.clear()
        dates,warm=contiguous()
        target=[d for d in dates if start<=d<end]
        chipdays=sum(all(adequate(d,m) for m in MARKETS) for d in target)
        # 20 pre-start sessions of institutional directions warm up the long signal.
        warmdates=[d for d in dates if d<start][-20:]
        chipwarm=sum(all(adequate(d,m) for m in MARKETS) for d in warmdates)
        gaps=[]
        for ds in warmdates+target:
            for m in MARKETS:
                matched,total=coverage(ds,m)
                if matched<max(100,total*.7):
                    gaps.append({"date":ds,"market":m,"matched":matched,"quoteSymbols":total,
                                 "coveragePct":round(100*matched/total,2) if total else None})
        done=warm>=WARMUP and chipdays==len(target) and chipwarm==20
        gain=(len(target)>prior.get("quoteDays",0) or chipdays>prior.get("chipDays",0) or warm>prior.get("warmup",0) or chipwarm>prior.get("chipWarmup",0))
        stalled=(0 if gain else int(prior.get("stalledRuns",0)) + (1 if final else 0))
        save(P,{"stalledRuns":stalled,"version":12,"targetYears":TARGET_YEARS,"start":start,"end":end,"attempts":attempts,"closed":sorted(closed),"contiguousFrom":dates[0] if dates else None,"quoteDays":len(target),"warmup":warm,"warmupTarget":WARMUP,"chipDays":chipdays,"chipWarmup":chipwarm,"quoteComplete":warm>=150,"complete":done,"chipCoverageThreshold":0.7,"chipGaps":gaps,"repair321Attempts":repair_attempts})
        print("V12 checkpoint",len(target),"quote days;",chipdays,"chip days; warm",warm,chipwarm,flush=True)
    checkpoint()
    deadline=time.monotonic()+900
    d=date.fromisoformat(end);warm=0;processed=0
    # Interleave quote and chip downloads so partial recent periods become usable.
    for _ in range(2300):
        ds=d.isoformat()
        if time.monotonic()+135>deadline:break
        if d.weekday()<5:
            if ds not in month("quotes",ds) and ds not in closed:
                try:
                    tw=retry(lambda:q.parse(q.download("上市",d),"上市",d),deadline)
                    ot=retry(lambda:q.parse(q.download("上櫃",d),"上櫃",d),deadline)
                    if bool(tw)!=bool(ot):raise ValueError("market mismatch")
                    if tw:put("quotes",ds,tw+ot)
                    else:closed.add(ds)
                    print("quote",ds,len(tw),len(ot),flush=True)
                except Exception as e:print("quote unavailable",ds,str(e)[:120],flush=True)
            if ds in month("quotes",ds):
                if ds<start:warm+=1
                if ds<end and (ds>=start or warm<=20):
                    for m in MARKETS:
                        if adequate(ds,m):continue
                        if time.monotonic()+65>deadline:break
                        try:
                            if m=="上市":
                                url=c.T86+"?"+urlencode({"response":"json","date":ds.replace("-",""),"selectType":"ALLBUT0999"})
                                rows=retry(lambda:c.parse_twse(c.get(url),ds),deadline)
                            else:
                                previous=month("chips",ds).get(ds,{}).get(m)
                                rows=recover_otc_history(ds,quote_symbols(ds,m),previous,deadline,
                                                         log=lambda message:print(message,flush=True))
                            previous=month("chips",ds).get(ds,{}).get(m)
                            # Keep the better archive if a source returns fewer matching rows.
                            symbols=quote_symbols(ds,m)
                            before=len(symbols & previous.keys()) if isinstance(previous,dict) else 0
                            if len(symbols & rows.keys())>before or previous is None:setchip(ds,m,rows)
                            if not adequate(ds,m):
                                matched,total=coverage(ds,m)
                                raise ValueError(f"coverage <70% ({matched}/{total})")
                            print("chip",ds,m,len(rows),flush=True)
                        except Exception as e:print("chip unavailable",ds,m,str(e)[:120],flush=True)
            processed+=1
            if processed%10==0:checkpoint()
            if warm>=WARMUP:break
        d-=timedelta(days=1)
    checkpoint(final=True)
if __name__=="__main__":main()


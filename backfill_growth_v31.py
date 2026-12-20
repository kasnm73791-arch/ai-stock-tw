"""Fetch historical annual Q4 cumulative income reports; reuse validated V19 files.
Never imply missing periods or individual companies have zero revenue/EPS.
"""
import time,datetime as dt
import update_history as quotes
from pathlib import Path
from backfill_fundamental_v19 import MARKETS,HOST,fetch,parse_quarter,load,save
ROOT=Path("data/v31")
def main():
    p=load(Path("data/v12/progress.json"))
    end=dt.date.fromisoformat(p["end"])
    first=dt.date.fromisoformat(p["start"]).year-12
    jobs=[(y,mk,m) for y in range(end.year-1,first-1,-1) for mk,m in MARKETS.items()]
    stop=time.monotonic()+480;errors=[];done=[];expected=len(jobs)
    for y,mk,m in jobs:
        period=dt.date(y,12,31);available=period+dt.timedelta(days=120)
        name=f"income-{period}-{mk}.json";dest=ROOT/"annual"/name;old=Path("data/v19/archive")/name
        if old.exists() or dest.exists():done.append(name);continue
        if time.monotonic()+35>stop or len(errors)>=6:continue
        if available>=end:continue
        try:
            url=HOST+"/mops/web/ajax_t163sb04"
            data=parse_quarter(fetch(url,{"encodeURIComponent":1,"step":1,"firstin":1,"off":1,"isQuery":"Y","TYPEK":mk,"year":y-1911,"season":"04"}),m,"income")
            if len(data)<100:raise ValueError(f"only {len(data)} valid annual rows")
            save(dest,{"kind":"income","period":str(period),"available":str(available),"market":m,"source":url,"rows":data})
            done.append(name);print("V31 annual",y,m,len(data),flush=True)
        except Exception as e:errors.append(f"{y} {m}: {e}");print(errors[-1],flush=True)
        time.sleep(2)
    prior=load(ROOT/"progress.json");save(ROOT/"progress.json",{"engineVersion":31,"expected":expected,"downloaded":len(done),"complete":len(done)==expected,"years":[first,end.year-1],"files":done,"failures":errors,"stalledRuns":0 if len(done)>prior.get("downloaded",0) else prior.get("stalledRuns",0)+1,"method":"歷史MOPS年度累計損益，保守延後120天可用，可能含重編；上市櫃市場身分不跨市場補值。"})
def price_yearends():
    p=load(Path("data/v12/progress.json"));end=dt.date.fromisoformat(p["end"]);stop=time.monotonic()+240
    closed=set(p.get("closed",[]));done=[];errors=[]
    for y in range(end.year-1,end.year-12,-1):
        dest=ROOT/"yearend"/f"{y}.json"
        if dest.exists():done.append(y);continue
        if time.monotonic()+125>stop or len(errors)>=3:continue
        cache=load(Path("data/v12/quotes")/f"{y}-12.json")
        try:
            d=dt.date(y,12,31)
            for _ in range(12):
                ds=d.isoformat()
                if d.weekday()>=5 or ds in closed:d-=dt.timedelta(days=1);continue
                rs=cache.get(ds)
                if rs is None:
                    tw_raw=quotes.download("上市",d);ot_raw=quotes.download("上櫃",d)
                    tw=quotes.parse(tw_raw,"上市",d);ot=quotes.parse(ot_raw,"上櫃",d)
                    if not tw and not ot and not (quotes.iso(tw_raw.get("date"))==ds and quotes.iso(ot_raw.get("date"))==ds):raise ValueError("undated empty response; year-end not verified")
                    if bool(tw)!=bool(ot):raise ValueError("markets disagree")
                    rs=tw+ot
                if not rs:d-=dt.timedelta(days=1);continue
                by={r[2]+":"+r[0]:r[6] for r in rs if len(r)==8 and r[6]>0}
                if sum(k.startswith("上市:") for k in by)<500 or sum(k.startswith("上櫃:") for k in by)<350:raise ValueError("market coverage insufficient")
                save(dest,{"year":y,"date":ds,"rows":by,"method":"未調整收盤，不含股息"});done.append(y);break
            else:raise ValueError("no verified year-end session")
        except Exception as e:errors.append(f"{y}: {e}");print("V31 yearend",errors[-1],flush=True)
    save(ROOT/"price-progress.json",{"years":done,"expected":11,"failures":errors,"complete":len(done)==11})
if __name__=="__main__":main();price_yearends()


"""Research-only latest MOPS archive refresh, same conservative lag as V5.3.
New observations cannot be applied before their observed acquisition day.
Never edits data/v19 or production files.
"""
import sys, datetime as dt, time
from pathlib import Path
from zoneinfo import ZoneInfo
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backfill_fundamental_v19 import MARKETS, HOST, fetch, parse_revenue, parse_quarter, month_end, add_month, save
def main():
    today=dt.datetime.now(ZoneInfo("Asia/Taipei")).date()
    jobs=[]
    for d in (add_month(today,-1),add_month(today,-2)):
        period=month_end(d.year,d.month)
        if period+dt.timedelta(days=20)<=today:
            jobs.append(("revenue",d.year,d.month,period))
            break
    for offset in range(1,6):
        d=add_month(today,-offset)
        if d.month%3==0:
            period=month_end(d.year,d.month)
            if period+dt.timedelta(days=120 if d.month==12 else 75)<=today:
                jobs.append(("income",d.year,d.month//3,period))
                break
    for kind,y,per,period in jobs:
        for mk,market in MARKETS.items():
            name=f"{kind}-{period}-{mk}.json"
            dest=Path("data/research-web/v53-fundamentals")/name
            if dest.exists() or (Path("data/v19/archive")/name).exists():continue
            try:
                if kind=="revenue":
                    url=f"{HOST}/nas/t21/{mk}/t21sc03_{y-1911}_{per}_0.html"
                    rows=parse_revenue(fetch(url),market)
                else:
                    url=HOST+"/mops/web/ajax_t163sb04"
                    rows=parse_quarter(fetch(url,{"encodeURIComponent":1,"step":1,"firstin":1,"off":1,"isQuery":"Y","TYPEK":mk,"year":y-1911,"season":f"{per:02d}"}),market,kind)
                if len(rows)<100:raise ValueError("insufficient rows")
                save(dest,{"kind":kind,"period":str(period),"available":str(today),"market":market,"source":url,"rows":rows})
                print("V5.3 fundamental archive",name,len(rows),flush=True)
            except Exception as e:print("V5.3 source unavailable",name,str(e)[:160],flush=True)
            time.sleep(2)
if __name__=="__main__":main()

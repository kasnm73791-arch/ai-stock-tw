"""Latest official monthly revenue snapshot for individual stock lookup.
Separate from material announcements; report date is not announcement date.
"""
import argparse,json,math,re
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from update_context_v07 import get,code
from update_risk_v08 import iso
from update_events_v30 import save
SOURCES={"上市":"https://openapi.twse.com.tw/v1/opendata/t187ap05_L","上櫃":"https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O"}
def number(x):
    try:
        n=float(str(x).replace(",","").strip())
        return n if math.isfinite(n) else None
    except (ValueError,TypeError):return None
def parse(rows,market,asof,observed):
    if not isinstance(rows,list):raise ValueError("invalid monthly revenue data")
    out={};invalid=0
    for r in rows:
        if not isinstance(r,dict):invalid+=1;continue
        c=str(r.get("公司代號","")).strip();ym=str(r.get("資料年月",""));d=iso(r.get("出表日期"))
        if not code(c) or not re.fullmatch(r"\d{3}(0[1-9]|1[012])",ym) or not d or d>asof:invalid+=1;continue
        period=f"{int(ym[:3])+1911}-{ym[3:]}"
        if period>asof[:7]:invalid+=1;continue
        vals=[number(r.get(k)) for k in ("營業收入-當月營收","營業收入-去年同月增減(%)","營業收入-上月比較增減(%)","累計營業收入-當月累計營收","累計營業收入-前期比較增減(%)")]
        if vals[0] is None:invalid+=1;continue
        note=str(r.get("備註") or "").strip()
        out[market+":"+c]={"code":c,"name":str(r.get("公司名稱",""))[:80],"period":period,"reportDate":d,"revenueThousand":vals[0],"yoy":vals[1],"mom":vals[2],"ytdThousand":vals[3],"ytdYoy":vals[4],"note":"" if note in ("-","--") else note[:500],"observedAt":observed}
    if not out:raise ValueError("no verifiable revenue records")
    return out,{"state":"ok" if not invalid else "partial","periods":sorted({r["period"] for r in out.values()}),"rows":len(out),"invalid":invalid,"observedAt":observed,"source":SOURCES[market]}
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--local-history",type=Path);args=ap.parse_args()
    now=datetime.now(ZoneInfo("Asia/Taipei"));asof=now.date().isoformat();observed=now.isoformat()
    p=Path("data/v30/revenue.json");old=json.loads(p.read_text()) if p.exists() else {};data=dict(old.get("stocks",{}));st={}
    for m,url in SOURCES.items():
        try:
            rows=json.loads((args.local_history/("revenue-"+m+".json")).read_text()) if args.local_history else get(url)
            items,info=parse(rows,m,asof,observed)
            for k,x in items.items():
                if k not in data or (x["period"],x["reportDate"])>=(data[k]["period"],data[k]["reportDate"]):data[k]=x
            st[m]=info
        except Exception as e:st[m]={"state":"error","error":str(e)[:200],"observedAt":observed,"source":url}
    save(p,{"engineVersion":30,"asof":asof,"observedAt":observed,"sources":st,"stocks":data,"method":"官方月營收快照，金額仟元；出表日不是個股公告日，備註是公司申報文字，非訂單或買進訊號。"})
    print("V30 monthly revenue",len(data),st)
if __name__=="__main__":main()

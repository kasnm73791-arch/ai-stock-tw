"""Official public series and Federal Register scoped records; no synthesized observations."""
import csv, io, json, math, urllib.request, urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
ROOT=Path("data/v32")
SERIES={"DEXTAUS":8,"VIXCLS":2,"NASDAQCOM":2,"SP500":2,"DFF":3,"DGS10":3}
FR="https://www.federalregister.gov/api/v1/documents.json"
def fetch(url):
    req=urllib.request.Request(url,headers={"User-Agent":"TaiwanStockResearch/3.2","Accept":"*/*"})
    with urllib.request.urlopen(req,timeout=18) as res:return res.read().decode("utf-8-sig")
def valid_date(s):
    try:return date.fromisoformat(s).isoformat()==s
    except (ValueError,TypeError):return False
def parse_csv(body,key):
    reader=csv.DictReader(io.StringIO(body));out={}
    if key not in (reader.fieldnames or []):raise ValueError("unexpected series")
    for x in reader:
        d=x.get("observation_date") or x.get("DATE")
        if not valid_date(d):continue
        try:v=float(x[key])
        except (ValueError,TypeError):continue
        if math.isfinite(v) and (v>0 or key in ("DFF","DGS10")):out[d]=v
    if not out:raise ValueError("empty series")
    return out
def collect_series(key,start,end):
    url="https://fred.stlouisfed.org/graph/fredgraph.csv?"+urllib.parse.urlencode({"id":key,"cosd":start,"coed":end})
    return parse_csv(fetch(url),key)
def collect_policy(start,end):
    """Narrow official publication search. Not an exhaustive tariff/news feed."""
    allrows={}; coverage={}
    for term in ("Taiwan tariff","Taiwan export controls"):
        page=1
        while True:
            params=[("conditions[term]",term),("conditions[publication_date][gte]",start),("conditions[publication_date][lte]",end),("order","oldest"),("per_page","100"),("page",str(page))]
            params += [("fields[]",k) for k in ("document_number","title","abstract","publication_date","html_url","type")]
            x=json.loads(fetch(FR+"?"+urllib.parse.urlencode(params)))
            if not isinstance(x.get("results"),list) or not isinstance(x.get("count"),int):raise ValueError("unexpected federal register result")
            for r in x["results"]:
                d=r.get("publication_date"); title=r.get("title") or ""; body=(title+" "+(r.get("abstract") or "")).lower()
                if not valid_date(d) or not start<=d<=end or not r.get("document_number"):continue
                if "taiwan" not in body or not any(k in body for k in ("tariff","duty","duties","export control","export restriction","export license","semiconductor")):continue
                kind=r.get("type") or ""; material=kind in ("Rule","Presidential Document") and any(k in body for k in ("tariff","duties","export control","export restriction","export license"))
                allrows[r["document_number"]]={"id":r["document_number"],"date":d,"title":title[:400],"kind":kind,"material":material,"url":r.get("html_url"),"scope":"Taiwan explicitly mentioned; company exposure unknown"}
            pages=max(1,int(x.get("total_pages") or 1))
            if page>=pages:break
            if page>=25:raise ValueError("policy pagination cap; incomplete")
            page+=1
        coverage[term]=x["count"]
    return sorted(allrows.values(),key=lambda r:(r["date"],r["id"])),coverage
def save(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True);p=path.with_suffix(".tmp");p.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n");p.replace(path)
def main():
    now=datetime.now(ZoneInfo("Asia/Taipei"));end=now.date().isoformat();start=(now.date()-timedelta(days=1250)).isoformat()
    p=ROOT/"macro.json";old=json.loads(p.read_text()) if p.exists() else {};series={};status={}
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs={k:pool.submit(collect_series,k,start,end) for k in SERIES}
        for k,f in jobs.items():
            try:
                obs=f.result();series[k]=obs;status[k]={"state":"ok","count":len(obs),"latest":max(obs),"lag":SERIES[k]}
            except Exception as e:
                series[k]=old.get("series",{}).get(k,{});status[k]={"state":"error","error":str(e)[:160],"latest":max(series[k],default=None),"lag":SERIES[k]}
    try:
        events,cov=collect_policy(start,end);policy={"state":"ok","from":start,"to":end,"queryCounts":cov,"events":events}
    except Exception as e:policy={**old.get("policy",{}),"state":"error","error":str(e)[:160]}
    report={"engineVersion":32,"observedAt":now.isoformat(),"series":series,"status":status,"policy":policy,"method":"FRED daily revised observations; conservative date delays; Federal Register publication search limited to Taiwan tariff/export controls; missing never safe."}
    save(p,report);print("V32 sources",status,"policy",policy.get("state"),len(policy.get("events",[])))
if __name__=="__main__":main()

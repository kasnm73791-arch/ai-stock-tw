"""Official MOPS historical aggregate collector, checkpoint per period.
Archive availability dates are conservative proxies, NOT actual publication dates.
No current fundamentals are substituted for historical ones.
"""
import json, re, time, math, datetime as dt, calendar, urllib.request, urllib.parse
from pathlib import Path
from html.parser import HTMLParser
ROOT=Path("data/v19")
HOST="https://mopsov.twse.com.tw"
MARKETS={"sii":"上市","otc":"上櫃"}
class Rows(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr": self.row=[]
        if tag in ("td","th") and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            if self.row is not None:self.row.append("".join(self.cell).strip())
            self.cell=None
        if tag=="tr" and self.row is not None:
            if self.row:self.rows.append(self.row)
            self.row=None
def norm(x):return re.sub(r"[\s（）()％%－—]", "", x)
def number(x):
    try:
        z=float(x.replace(",","").strip().replace("−","-"))
        return z if math.isfinite(z) else None
    except (ValueError,AttributeError):return None
def fetch(url,params=None):
    req=urllib.request.Request(url,data=urllib.parse.urlencode(params).encode() if params else None,headers={"User-Agent":"Mozilla/5.0","Accept":"text/html","Referer":HOST+"/mops/web/index"})
    with urllib.request.urlopen(req,timeout=30) as r:
        b=r.read(12_000_000); charset=r.headers.get_content_charset()
    for enc in (charset,"utf-8","cp950","big5"):
        if not enc:continue
        try:return b.decode(enc)
        except (UnicodeError,LookupError):pass
    raise ValueError("Cannot decode response")
def rows(html):
    p=Rows();p.feed(html);return p.rows
def parse_revenue(html,market):
    out={}
    for r in rows(html):
        if len(r)<10 or not re.fullmatch(r"\d{4,6}",r[0]):continue
        cur,prev=number(r[2]),number(r[4])
        if cur is None or prev is None or cur<0 or prev<=0:continue
        out[market+":"+r[0]]={"rev":cur,"revPrior":prev,"revYoY":cur/prev-1}
    return out
# Exact aggregate columns only; reject ambiguous/incompatible tables rather than guessing.
ALIASES={
 "revenue":("營業收入","營業收入合計","收入合計"),
 "gross":("營業毛利毛損","營業毛利毛損淨額","營業毛利"),
 "op":("營業利益損失","營業利益"),
 "net":("歸屬於母公司業主之淨利損","歸屬於母公司業主之淨利淨損","本期淨利淨損歸屬於母公司業主","本期淨利淨損","本期淨利損"),
 "eps":("基本每股盈餘元","基本每股盈餘","每股盈餘元"),
 "assets":("資產總額","資產總計","資產合計"),
 "liabilities":("負債總額","負債總計","負債合計"),
 "equity":("權益總額","權益總計","權益合計"),
 "ca":("流動資產","流動資產合計","流動資產總額"),
 "cl":("流動負債","流動負債合計","流動負債總額"),
 "bvps":("每股參考淨值","每股參考淨值元","每股淨值元")
}
def parse_quarter(html,market,kind):
    out={};cols=None; ididx=None; n=0
    fields=("revenue","gross","op","net","eps") if kind=="income" else ("assets","liabilities","equity","ca","cl","bvps")
    for r in rows(html):
        rr=[norm(x) for x in r]
        if "公司代號" in rr:
            ididx=rr.index("公司代號");n=len(r);cols={}
            for key in fields:
                # Distinguish total vs parent-only equity and income by priority,
                # but refuse duplicate instances of the same exact header.
                for alias in ALIASES[key]:
                    ids=[i for i,x in enumerate(rr) if x==alias]
                    if len(ids)==1:cols[key]=ids[0];break
                    if len(ids)>1:break
            continue
        if not cols or len(r)!=n or not re.fullmatch(r"\d{4,6}",r[ididx]):continue
        v={k:number(r[i]) for k,i in cols.items()};v={k:x for k,x in v.items() if x is not None}
        if kind=="income" and not ("eps" in v and "revenue" in v):continue
        if kind=="balance":
            if not all(k in v for k in ("assets","liabilities","equity")):continue
            # Assets = liabilities + total equity (allow reported unit rounding).
            if v["assets"]<=0 or v["liabilities"]<0 or abs(v["assets"]-v["liabilities"]-v["equity"])>max(2,v["assets"]*.005):continue
        out[market+":"+r[ididx]]=v
    return out
def load(p):
    return json.loads(p.read_text()) if p.exists() else {}
def save(p,obj):
    p.parent.mkdir(parents=True,exist_ok=True);tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")));tmp.replace(p)
def month_end(y,m):return dt.date(y,m,calendar.monthrange(y,m)[1])
def add_month(d,delta):
    i=d.year*12+d.month-1+delta;return dt.date(i//12,i%12+1,1)
def collect():
    today=dt.date.today();p=load(Path("data/v12/progress.json"))
    start=dt.date.fromisoformat(p["start"]);end=max(dt.date.fromisoformat(p["end"]),today)
    stop=time.monotonic()+540
    errors=[];done=0;expected=0;failed_by_kind={}
    # Prior year required for TTM EPS growth; collect oldest to newest but resume.
    jobs=[]
    d=add_month(start,-3)
    while d<=end:
        date=month_end(d.year,d.month);effective=date+dt.timedelta(days=20)
        if effective<=today:
            for mk,m in MARKETS.items():jobs.append(("revenue",d.year,d.month,date,effective,mk,m))
        d=add_month(d,1)
    for y in range(start.year-3,end.year+1):
        for q in range(1,5):
            date=month_end(y,q*3);effective=date+dt.timedelta(days=120 if q==4 else 75)
            if effective<=today:
                for mk,m in MARKETS.items():
                    for k in ("income","balance"):jobs.append((k,y,q,date,effective,mk,m))
    # Recent periods first; alternate archive tasks naturally over repeated runs.
    jobs.sort(key=lambda x:(x[0]=="revenue",x[3],x[0]),reverse=True)
    for kind,y,per,date,effective,mk,market in jobs:
        expected+=1;dest=ROOT/"archive"/f"{kind}-{date}-{mk}.json"
        if dest.exists():done+=1;continue
        if time.monotonic()+32>stop or failed_by_kind.get(kind,0)>=4:continue
        try:
            if kind=="revenue":
                url=f"{HOST}/nas/t21/{mk}/t21sc03_{y-1911}_{per}_0.html";data=parse_revenue(fetch(url),market)
            else:
                url=HOST+"/mops/web/ajax_t163sb"+("04" if kind=="income" else "05")
                data=parse_quarter(fetch(url,{"encodeURIComponent":1,"step":1,"firstin":1,"off":1,"isQuery":"Y","TYPEK":mk,"year":y-1911,"season":f"{per:02d}"}),market,kind)
            if len(data)<100:raise ValueError(f"Only {len(data)} valid rows")
            save(dest,{"kind":kind,"period":str(date),"available":str(effective),"market":market,"source":url,"rows":data});done+=1;print("V19",kind,date,market,len(data),flush=True)
        except Exception as e:
            failed_by_kind[kind]=failed_by_kind.get(kind,0)+1
            errors.append(f"{kind} {date} {market}: {str(e)[:120]}");print(errors[-1],flush=True)
        time.sleep(2)
    prior=load(ROOT/"progress.json");stalled=0 if done>prior.get("downloaded",0) else prior.get("stalledRuns",0)+1
    save(ROOT/"progress.json",{"stalledRuns":stalled,"expected":expected,"downloaded":done,"complete":done==expected,"failures":errors[:40],"parserVersion":21,"method":"historical MOPS aggregates; publication-lag approximation; restatements possible"})
if __name__=="__main__":collect()

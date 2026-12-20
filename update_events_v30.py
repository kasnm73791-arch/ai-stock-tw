"""V3.0 official radar: latest OpenAPI and dated MOPS report backfill.
Observation timestamps are actual collection times, never historical PIT signals.
"""
import argparse,json,re,hashlib,time
from datetime import datetime,timedelta,date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request,urlopen
from zoneinfo import ZoneInfo
from update_context_v07 import get,code
from update_risk_v08 import SOURCES,iso,pick,ident
OUT=Path("data/v30")
HISTORY_SOURCE="https://mopsov.twse.com.tw/mops/web/ajax_t05st02"
MARKET={"sii":"上市","otc":"上櫃"}
RULES=[
 ("風險警示",r"違約|破產|重整|財報重編|重大損失|終止上市|終止上櫃|停止買賣|裁罰|訴訟|停工|減資"),
 ("治理／人事",r"更名|公司名稱變更|變更公司名稱|簡稱變更|名稱及簡稱|財務主管|會計主管|發言人|董事.*(?:辭任|異動|改選|任命)|總經理.*(?:異動|任命|辭任)"),
 ("訂單／營運",r"訂單|合約|得標|策略合作|簽署.{0,10}合作|擴產|量產|新產品|出貨|投資案|取得.{0,10}(?:設備|資產)|併購"),
 ("財務／營收",r"營收|盈餘|財務報告|財報|自結|每股盈餘|EPS|獲利|損益"),
 ("籌碼／資本",r"可轉換|轉換公司債|轉換價格|庫藏股|持股|增資|股權|股利|質押"),
 ("產業／展望",r"法說|營運展望|財務預測|AI|人工智慧|半導體|伺服器|能源|電力|生技|車用|光通訊"),
]
def classify(s):
    return next((k for k,p in RULES if re.search(p,s,re.I)),"其他公告")
def clean(s):return " ".join(str(s or "").split())
def normtime(s):
    s=clean(s)
    digits=re.sub(r"\D","",s)
    return ":".join([digits[:2],digits[2:4],digits[4:]]) if len(digits)==6 else s
def key_for(m,c,d,stamp,subject):
    return hashlib.sha256(f"{m}:{c}:{d}:{normtime(stamp)}:{clean(subject)[:600]}".encode()).hexdigest()[:24]
def event(m,c,d,stamp,subject,name,observed,source):
    subject=clean(subject)[:600];stamp=normtime(stamp)
    return {"id":key_for(m,c,d,stamp,subject),"stock":m+":"+c,"market":m,"code":c,"name":clean(name)[:80],"date":d,"time":stamp[:16],"subject":subject,"category":classify(subject),"observedAt":observed,"source":source}
def parse(rows,market,asof,observed):
    if not isinstance(rows,list):raise ValueError("invalid source rows")
    valid=[];bad=0;seen=set()
    for r in rows:
        if not isinstance(r,dict):bad+=1;continue
        c=ident(r);d=iso(pick(r,"發言日期","SpeechDate","AnnouncementDate","Date"))
        subject=pick(r,"主旨","Subject","Title","SpeechSubject","AnnouncementSubject")
        if not code(c) or not d or d>asof or not isinstance(subject,str) or not subject.strip():bad+=1;continue
        x=event(market,c,d,pick(r,"發言時間","SpeechTime","AnnouncementTime","Time"),subject,pick(r,"公司名稱","CompanyName","公司簡稱"),observed,SOURCES[market]["news"])
        if x["id"] not in seen:seen.add(x["id"]);valid.append(x)
    if rows and not valid:raise ValueError("unrecognized source fields")
    latest=max((x["date"] for x in valid),default=None)
    status="ok" if latest and latest>=(date.fromisoformat(asof)-timedelta(days=4)).isoformat() and not bad else "partial_or_stale"
    return valid,{"state":status,"latest":latest,"rows":len(valid),"invalid":bad,"dates":sorted({x["date"] for x in valid})}
class ReportRows(HTMLParser):
    """Parse visible table cells + official market-specific form names, never body text."""
    def __init__(self):super().__init__(convert_charrefs=True);self.row=None;self.cell=None;self.rows=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="tr":self.row={"cells":[],"market":None};self.cell=None
        elif self.row is not None and tag in ("td","th"):self.cell=[]
        elif self.row is not None and tag=="form":
            match=re.fullmatch(r"(sii|otc|rotc|pub)_fm\d+",a.get("name",""))
            if match:self.row["market"]=match[1]
        elif self.cell is not None and tag=="br":self.cell.append(" ")
    def handle_data(self,s):
        if self.cell is not None:self.cell.append(s)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None and self.row is not None:
            self.row["cells"].append(clean("".join(self.cell)));self.cell=None
        elif tag=="tr" and self.row is not None:self.rows.append(self.row);self.row=None;self.cell=None
def history_url(day):
    d=date.fromisoformat(day)
    return HISTORY_SOURCE+"?"+urlencode(dict(encodeURIComponent=1,step=1,step00=0,firstin=1,off=1,TYPEK="all",year=d.year-1911,month=f"{d.month:02}",day=f"{d.day:02}"))
def parse_history(html,day,observed):
    if any(s in html for s in ("FOR SECURITY REASONS","查詢過於頻繁","因為安全性考量")):raise ValueError("official source access limited")
    if "公司當日重大訊息" not in html:raise ValueError("not an official dated announcement report")
    parser=ReportRows();parser.feed(html)
    prev=(date.fromisoformat(day)-timedelta(days=1)).isoformat()
    records={};counts={m:0 for m in MARKET.values()};invalid=0;market_rows=0
    for r in parser.rows:
        if r["market"] not in MARKET:continue
        market_rows+=1;cells=r["cells"];m=MARKET[r["market"]]
        if len(cells)<5:invalid+=1;continue
        raw,stamp,c,name,subject=cells[:5];d=iso(raw)
        if not code(c) or d not in (prev,day) or not subject or not re.fullmatch(r"\d{2}:\d{2}:\d{2}",normtime(stamp)):invalid+=1;continue
        x=event(m,c,d,stamp,subject,name,observed,history_url(day));records[x["id"]]=x;counts[m]+=1
    if not records:
        # An empty/error page must not be called a successful no-announcement day.
        raise ValueError("no verifiable listed/OTC rows in dated report")
    if invalid:raise ValueError(f"unexpected date/fields in {invalid}/{market_rows} market rows")
    return list(records.values()),{"state":"ok","rows":len(records),"markets":counts,"dates":sorted({x["date"] for x in records.values()}),"source":history_url(day),"observedAt":observed}
def fetch_history(day):
    time.sleep(3)
    req=Request(history_url(day),headers={"User-Agent":"Mozilla/5.0","Accept":"text/html"})
    with urlopen(req,timeout=18) as f:return f.read().decode("utf-8","replace")
def save(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(path)
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--local-history",type=Path,help="Parse actual saved official responses, without fetching missing dates");ap.add_argument("--skip-latest",action="store_true");args=ap.parse_args()
    now=datetime.now(ZoneInfo("Asia/Taipei"));asof=now.date().isoformat();observed=now.isoformat();cutoff=(now.date()-timedelta(days=13)).isoformat()
    p=OUT/"events.json";old=json.loads(p.read_text()) if p.exists() else {};records={};status=dict(old.get("sources",{}))
    def add(x):
        k=x["id"];existing=records.get(k)
        if existing is None or x["observedAt"]<existing["observedAt"]:records[k]=x
    for x in old.get("events",[]):
        if cutoff<=x.get("date","")<=asof:
            add(event(x["market"],x["code"],x["date"],x.get("time"),x["subject"],x.get("name"),x.get("observedAt",observed),x.get("source",SOURCES[x["market"]]["news"])))
    if not args.skip_latest:
        for m in MARKET.values():
            url=SOURCES[m]["news"]
            try:
                rows,st=parse(get(url),m,asof,observed)
                for x in rows:add(x)
                status[m]={**st,"source":url,"observedAt":observed}
            except Exception as e:status[m]={"state":"error","error":str(e)[:200],"source":url,"observedAt":observed}
    history={k:v for k,v in old.get("history",{}).items() if cutoff<=k<=asof}
    for i in range(14):
        day=(now.date()-timedelta(days=i)).isoformat()
        if i>=2 and history.get(day,{}).get("state")=="ok":continue
        try:
            if args.local_history:
                file=args.local_history/(day+".html")
                if not file.exists():
                    ep=args.local_history/"errors.json"
                    error=json.loads(ep.read_text()).get(day) if ep.exists() else None
                    if error:raise ValueError(error)
                    continue
                html=file.read_text()
            else:html=fetch_history(day)
            rows,st=parse_history(html,day,observed)
            for x in rows:add(x)
            history[day]=st
        except Exception as e:
            if history.get(day,{}).get("state")!="ok":history[day]={"state":"error","error":str(e)[:200],"source":history_url(day),"observedAt":observed}
            if "access limited" in str(e):break
        print("V30 history",day,history.get(day,{}).get("state"),history.get(day,{}).get("rows",0),flush=True)
    events=sorted([x for x in records.values() if cutoff<=x["date"]<=asof],key=lambda x:(x["date"],x["time"],x["id"]),reverse=True)
    report={"engineVersion":30,"radarVersion":2,"asof":asof,"observedAt":observed,"windowFrom":cutoff,"sources":status,"history":history,"events":events,"method":"官方OpenAPI與MOPS日期報表；查詢日期與發言日期不同，查詢成功不保證無遺漏。保留實際首次取得時間，不得當歷史入場訊號。"}
    save(p,report);save(OUT/"archive"/(asof+".json"),report)
    print("V30 events",len(events),"queried reports",sum(x["state"]=="ok" for x in history.values()),"publication dates",len({x["date"] for x in events}))
if __name__=="__main__":main()

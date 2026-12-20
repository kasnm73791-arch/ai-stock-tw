"""Official V0.8 risk inputs. Store derived flags, not personal identities.
No empty or stale feed is treated as a verified all-clear.
"""
import json,re,time
from pathlib import Path
from datetime import datetime,date,timedelta
from zoneinfo import ZoneInfo
from urllib.parse import urlencode
from update_context_v07 import get,iso as compact_iso,num,code
HISTORY=Path("data/v03/history.json")
OUTPUT=Path("data/v08/risk.json")
TW="https://openapi.twse.com.tw/v1/"
OT="https://www.tpex.org.tw/openapi/v1/"
SOURCES={
 "上市":{"notice":TW+"announcement/notice","disposal":TW+"announcement/punish","news":TW+"opendata/t187ap04_L","transfer":TW+"opendata/t187ap12_L"},
 "上櫃":{"notice":OT+"tpex_trading_warning_information","disposal":OT+"tpex_disposal_information","news":OT+"mopsfin_t187ap04_O","transfer":OT+"mopsfin_t187ap12_O","margin":OT+"tpex_mainboard_margin_balance"}
}
def iso(x):
    text=str(x or "").strip()
    m=re.fullmatch(r"(\d{3,4})[/年.-](\d{1,2})[/月.-](\d{1,2})日?",text)
    if m:
        y,mo,d=map(int,m.groups());y=y+1911 if y<1911 else y
        try:return date(y,mo,d).isoformat()
        except ValueError:return None
    return compact_iso(x)
def key(x):return re.sub(r"[\s_\-]","",str(x)).lower()
def pick(row,*names):
    d={key(k):v for k,v in row.items()}
    for n in names:
        if key(n) in d:return d[key(n)]
    return None
def ident(row):
    return str(pick(row,"證券代號","股票代號","公司代號","Code","StockCode","SecuritiesCode","SecuritiesCompanyCode","CompanyCode") or "").strip()
def when(row,kind):
    if kind=="news":return iso(pick(row,"發言日期","SpeechDate","AnnouncementDate","Date","出表日期"))
    if kind=="transfer":return iso(pick(row,"出表日期","ReportDate","Date","申報日期","DeclarationDate"))
    return iso(pick(row,"日期","公布日期","公告日期","Date","AnnouncementDate","AnnouncementDay","TradingDate","WarningDate"))
def interval(value):
    tokens=re.findall(r"(?:\d{3,4}[/年.-]\d{1,2}[/月.-]\d{1,2}日?|\d{7,8})",str(value or ""))
    dates=[iso(v) for v in tokens]
    return (dates[0],dates[1]) if len(dates)>=2 and dates[0] and dates[1] and dates[0]<=dates[1] else None
def tags(subject):
    s=str(subject or "")
    out=[]
    if re.search("質押|解質|質權|設質|解除質權",s):out.append("質權相關公告")
    if re.search("持股轉讓|持股變動|釋股|鉅額轉讓|股權轉讓",s):out.append("持股異動公告")
    if re.search("停牌|暫停交易|停止買賣|終止上市|終止上櫃|下市|下櫃",s):out.append("交易狀態相關公告")
    if re.search("違約|重整|破產|跳票|財務危機|財報重編|掏空|搜索|裁罰|弊案|重大訴訟|重大損失",s):out.append("財務或法遵相關公告")
    if re.search("法說會|法人說明會|營運展望|財務預測",s):out.append("法說或展望公告")
    return out
def parse_events(rows,kind,quote_day,asof):
    if not isinstance(rows,list):raise ValueError("not a record array")
    out={};valid=0;latest=None
    earliest=(date.fromisoformat(quote_day)-timedelta(days=7)).isoformat()
    for r in rows:
        if not isinstance(r,dict):continue
        c=ident(r);d=when(r,kind)
        if not code(c):continue
        if d and d<=asof:latest=max(latest or d,d)
        ev=[]
        if kind=="disposal":
            t=interval(pick(r,"處置起迄時間","處置起迄日期","處置期間","DispositionPeriod","DisposalPeriod"))
            if not t:continue
            valid+=1
            if d and d>asof:continue
            if t[1]>=quote_day and t[0]<=(date.fromisoformat(asof)+timedelta(days=4)).isoformat():
                ev=[{"tag":"處置期間","date":d or t[0],"until":t[1],"start":t[0]}]
        elif kind=="notice":
            if not d:continue
            valid+=1
            if earliest<=d<=asof:ev=[{"tag":"近期注意股票","date":d}]
        elif kind=="news":
            subject=pick(r,"主旨","Subject","Title","SpeechSubject","AnnouncementSubject")
            if not d or subject is None:continue
            valid+=1
            if earliest<=d<=asof:ev=[{"tag":t,"date":d} for t in tags(subject)]
        elif kind=="transfer":
            t=interval(pick(r,"有效轉讓期間","EffectiveTransferPeriod","TransferPeriod","Period"))
            if not d and not t:continue
            valid+=1
            if d and d>asof:continue
            if (t and t[1]>=quote_day and t[0]<=asof) or (d and earliest<=d<=asof):
                ev=[{"tag":"內部人轉讓事前申報","date":d or t[0],**({"until":t[1]} if t else {})}]
        if ev:out.setdefault(c,[]).extend(ev)
    if rows and not valid:
        # TWSE may return a documented no-record placeholder on non-trading days.
        if kind=="notice" and all(isinstance(r,dict) and str(r.get("Number",""))=="0" and not ident(r) and not when(r,kind) for r in rows):return {}, "undated_or_stale", None, 0
        raise ValueError("unrecognized fields")
    # Empty arrays carry no source date; do not claim confirmed absence.
    recent=latest and earliest<=latest<=asof
    return out,("ok" if recent else "undated_or_stale"),latest,valid
def title_dates(text):
    tokens=re.findall(r"(?:\d{3,4}[/年.-]\d{1,2}[/月.-]\d{1,2}日?|\d{7,8})",str(text or ""))
    return [d for d in (iso(t) for t in tokens) if d]
def report_tables(obj):
    if not isinstance(obj,dict):raise ValueError("report wrapper missing")
    tables=list(obj.get("tables") or [])
    if isinstance(obj.get("fields"),list):tables.append({"fields":obj["fields"],"data":obj.get("data"),"title":obj.get("title")})
    return tables
def parse_tw_notice_range(obj,start,end,day,asof):
    # A dated official range report is distinct from an undated empty OpenAPI snapshot.
    if not isinstance(obj,dict) or str(obj.get("stat","")).upper()!="OK":raise ValueError("TWSE report not OK")
    for t in report_tables(obj):
        title=t.get("title") or obj.get("title")
        dates=title_dates(title)
        if len(dates)<2 or dates[0]!=start or dates[-1]!=end or "注意" not in str(title):continue
        if not isinstance(t.get("data"),list) or not isinstance(t.get("fields"),list):continue
        fields=t["fields"];keys=[key(x) for x in fields]
        if not any(x in keys for x in ("證券代號","股票代號","Code".lower())) or not any(x in keys for x in ("日期","公告日期","公布日期")):continue
        rows=[dict(zip(fields,r)) for r in t["data"] if isinstance(r,list) and len(r)==len(fields)]
        if len(rows)!=len(t["data"]):raise ValueError("TWSE malformed notice rows")
        # Validate all recognized equity rows, including out-of-range responses.
        for r in rows:
            if code(ident(r)) and not (when(r,"notice") and start<=when(r,"notice")<=end):raise ValueError("TWSE notice date mismatch")
        out,_,_,n=parse_events(rows,"notice",day,asof) if rows else ({},None,None,0)
        return out,"ok",end,n
    raise ValueError("TWSE notice title/range/fields unverified")
def parse_margin_ot_report(obj,day):
    # Legacy date-parameter report has its own response reportDate; newer tables carry title/date.
    if not isinstance(obj,dict):raise ValueError("TPEx report wrapper")
    d=iso(obj.get("reportDate") or obj.get("date") or obj.get("Date"))
    if d and d!=day:raise ValueError("TPEx margin report date mismatch")
    if not d:
        dates=title_dates(obj.get("title")) or [x for t in report_tables(obj) for x in title_dates(t.get("title"))]
        if not dates or set(dates)!={day}:raise ValueError("TPEx margin date unverified")
    out={}
    tables=report_tables(obj)
    if not tables and isinstance(obj.get("aaData"),list):
        # Documented legacy layout: code/name, previous, buy, sell, cash, today, ...
        if not isinstance(obj.get("iTotalRecords"),int) or obj["iTotalRecords"]!=len(obj["aaData"]):raise ValueError("TPEx legacy row count mismatch")
        tables=[{"fields":["代號","名稱","前資餘額","資買","資賣","現償","資餘額"],"data":obj["aaData"]}]
    for t in tables:
        keys=[key(x) for x in t.get("fields",[])]
        def idx(*names):return next((i for i,x in enumerate(keys) if x in names),None)
        ci=idx("代號","證券代號","股票代號")
        pi=idx("前資餘額","融資前日餘額","前日融資餘額","融資前餘額")
        ti=idx("資餘額","融資今日餘額","今日融資餘額","融資餘額")
        if None in (ci,pi,ti):continue
        for r in t.get("data",[]):
            if not isinstance(r,list) or len(r)<=max(ci,pi,ti):continue
            c=str(r[ci]).strip();v=margin_pair(r[pi],r[ti])
            if code(c) and v:out[c]=v[0]
    if len(out)<100:raise ValueError("TPEx date report coverage insufficient")
    return out
def fetch_tw_notice(day,asof):
    start=(date.fromisoformat(day)-timedelta(days=7)).isoformat()
    query=urlencode({"response":"json","startDate":start.replace("-",""),"endDate":asof.replace("-",""),"selectType":"ALL"})
    failures=[]
    for root in ("https://www.twse.com.tw/rwd/zh/announcement/notice?","https://www.twse.com.tw/announcement/notice?"):
        try:return (*parse_tw_notice_range(get(root+query),start,asof,day,asof),root.split("?")[0])
        except Exception as e:failures.append(type(e).__name__+":"+str(e)[:80])
    raise ValueError("; ".join(failures))
def fetch_ot_margin(day,url):
    failures=[]
    try:
        rows=parse_margin_ot(get(url),day)
        if len(rows)>=100:return rows,url
        raise ValueError("OpenAPI exact date/coverage insufficient")
    except Exception as e:failures.append(type(e).__name__+":"+str(e)[:80])
    modern="https://www.tpex.org.tw/www/zh-tw/margin/balance"
    try:return parse_margin_ot_report(get(modern+"?"+urlencode({"date":day.replace("-","/"),"response":"json"})),day),modern
    except Exception as e:failures.append(type(e).__name__+":"+str(e)[:80])
    dt=date.fromisoformat(day);roc=f"{dt.year-1911}/{dt.month:02d}/{dt.day:02d}"
    for ds in (roc,day.replace("-","/")):
        endpoint="https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php"
        try:return parse_margin_ot_report(get(endpoint+"?"+urlencode({"l":"zh-tw","o":"json","d":ds,"s":"0,asc"})),day),endpoint
        except Exception as e:failures.append(type(e).__name__+":"+str(e)[:80])
    raise ValueError("; ".join(failures))
def margin_pair(p,t):
    p,t=num(p),num(t)
    if p==0 and t==0:return [0.0,0]
    return [round((t-p)/p,6),p] if p is not None and t is not None and p>=100 and t>=0 else None
def parse_margin_tw(obj,day):
    if not isinstance(obj,dict) or iso(obj.get("date"))!=day:raise ValueError("TWSE margin date mismatch")
    tables=list(obj.get("tables",[]) or [])
    for k,fields in obj.items():
        if re.fullmatch(r"fields\d*",k):tables.append({"fields":fields,"data":obj.get("data"+k[6:],[])})
    out={}
    for t in tables:
        f=[key(x) for x in t.get("fields",[])]
        try:
            ci=next(i for i,n in enumerate(f) if n in ("股票代號","證券代號","代號"))
            pi=f.index("融資前日餘額") if "融資前日餘額" in f else f.index("前日餘額")
            ti=f.index("融資今日餘額") if "融資今日餘額" in f else f.index("今日餘額")
            if len(f)<14 or pi>=ti:continue
        except (ValueError,StopIteration):continue
        for r in t.get("data",[]):
            if len(r)<=max(ci,pi,ti):continue
            c=str(r[ci]).strip();v=margin_pair(r[pi],r[ti])
            if code(c) and v:out[c]=v[0]
    return out
def parse_margin_ot(rows,day):
    if not isinstance(rows,list):raise ValueError("TPEx margin format")
    out={}
    for r in rows:
        if not isinstance(r,dict) or iso(r.get("Date"))!=day:continue
        c=ident(r);v=margin_pair(r.get("MarginPurchaseBalancePreviousDay"),r.get("MarginPurchaseBalance"))
        if code(c) and v:out[c]=v[0]
    return out
def main():
    raw=json.loads(HISTORY.read_text(encoding="utf-8"))
    if raw.get("complete") is not True:raise ValueError("history incomplete")
    day=max(raw["days"]);asof=datetime.now(ZoneInfo("Asia/Taipei")).date().isoformat()
    try:old=json.loads(OUTPUT.read_text(encoding="utf-8"))
    except (OSError,ValueError):old={}
    old=old if old.get("version")==8 else {}
    events={};margins={};statuses={}
    for market,urls in SOURCES.items():
        events[market]={};statuses[market]={};margins[market]={}
        for kind,url in urls.items():
            if kind=="margin":continue
            try:
                out,state,d,n=parse_events(get(url),kind,day,asof)
                for c,ls in out.items():events[market].setdefault(c,[]).extend(ls)
                statuses[market][kind]={"state":state,"date":d,"rows":n,"source":url}
            except Exception as e:
                statuses[market][kind]={"state":"unavailable","date":None,"rows":0}
                print(market,kind,type(e).__name__,str(e)[:100])
        if market=="上市" and statuses[market].get("notice",{}).get("state")!="ok":
            try:
                out,state,d,n,source=fetch_tw_notice(day,asof)
                for c,ls in out.items():events[market].setdefault(c,[]).extend(ls)
                statuses[market]["notice"]={"state":state,"date":d,"rows":n,"source":source,"recovered":True}
            except Exception as e:
                statuses[market]["notice"]["repairError"]=str(e)[:250]
                print("notice fallback",str(e)[:250])
        # Retain recent known notices/events even if an endpoint is delayed;
        # dates and expiry remain visible; never extend an expired disposal.
        cutoff=(date.fromisoformat(day)-timedelta(days=7)).isoformat()
        for c,ls in old.get("events",{}).get(market,{}).items():
            for e in ls:
                if e.get("until",e.get("date",""))>=cutoff and (e.get("tag")!="處置期間" or e.get("until","")>=day):
                    a=events[market].setdefault(c,[])
                    if e not in a:a.append(e)
        try:
            if market=="上市":
                url="https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?"+urlencode({"response":"json","date":day.replace("-",""),"selectType":"STOCK"})
                rows=parse_margin_tw(get(url),day);source=url.split("?")[0]
            else:rows,source=fetch_ot_margin(day,urls["margin"])
            if len(rows)<100:raise ValueError("margin coverage/date insufficient")
            margins[market]=rows
            statuses[market]["margin"]={"state":"ok","date":day,"rows":len(rows),"source":source,"recovered":market=="上櫃" and source!=urls.get("margin")}
        except Exception as e:
            statuses[market]["margin"]={"state":"unavailable","date":None,"rows":0,"repairError":str(e)[:250]}
            print(market,"margin",type(e).__name__,str(e)[:100])
        if statuses[market]["margin"]["state"]!="ok" and old.get("date")==day and old.get("status",{}).get(market,{}).get("margin",{}).get("state")=="ok":
            prior=old["status"][market]["margin"];vals=old.get("margin",{}).get(market,{})
            if prior.get("date")==day and len(vals)>=100:
                margins[market]=vals;statuses[market]["margin"]={**prior,"cachedSameDay":True}
    result={"version":8,"repairVersion":28,"date":day,"asof":asof,"events":events,"margin":margins,"status":statuses}
    OUTPUT.parent.mkdir(parents=True,exist_ok=True)
    tmp=OUTPUT.with_suffix(".tmp");tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":")),encoding="utf-8");tmp.replace(OUTPUT)
    print(day,json.dumps(statuses,ensure_ascii=False))
if __name__=="__main__":main()


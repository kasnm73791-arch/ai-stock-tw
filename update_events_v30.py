"""V3.0 official announcement radar. No guessed timestamps or fabricated history.
Only source headline/date/time/company, classification by deterministic keywords.
Archive observed snapshots prospectively; not used as historical trade inputs.
"""
import json,re,hashlib
from datetime import datetime,timedelta,date
from pathlib import Path
from zoneinfo import ZoneInfo
from update_context_v07 import get,code
from update_risk_v08 import SOURCES,iso,pick,ident
OUT=Path("data/v30")
RULES=[
 ("風險警示",r"違約|破產|重整|財報重編|重大損失|終止上市|終止上櫃|停止買賣|裁罰|訴訟|停工|減資"),
 ("訂單／營運",r"訂單|合約|得標|合作|擴產|量產|新產品|出貨|投資|併購"),
 ("財務／營收",r"營收|盈餘|財務|財報|自結|每股盈餘|EPS|獲利|損益"),
 ("籌碼／資本",r"可轉換|轉換公司債|轉換價格|庫藏股|持股|增資|股權|股利|質押"),
 ("產業／展望",r"法說|營運展望|財務預測|AI|人工智慧|半導體|伺服器|能源|電力|生技|車用|光通訊"),
]
def classify(s):
    return next((k for k,p in RULES if re.search(p,s,re.I)),"其他公告")
def parse(rows,market,asof,observed):
    if not isinstance(rows,list):raise ValueError("invalid source rows")
    valid=[];bad=0;seen=set()
    for r in rows:
        if not isinstance(r,dict):bad+=1;continue
        c=ident(r);d=iso(pick(r,"發言日期","SpeechDate","AnnouncementDate","Date"))
        subject=pick(r,"主旨","Subject","Title","SpeechSubject","AnnouncementSubject")
        if not code(c) or not d or d>asof or not isinstance(subject,str) or not subject.strip():bad+=1;continue
        stamp=str(pick(r,"發言時間","SpeechTime","AnnouncementTime","Time") or "").strip()
        key=hashlib.sha256(f"{market}:{c}:{d}:{stamp}:{subject.strip()}".encode()).hexdigest()[:24]
        if key in seen:continue
        seen.add(key)
        valid.append({"id":key,"stock":market+":"+c,"market":market,"code":c,"name":str(pick(r,"公司名稱","CompanyName","公司簡稱") or "")[:80],"date":d,"time":stamp[:16],"subject":subject.strip()[:600],"category":classify(subject),"observedAt":observed})
    if rows and not valid:raise ValueError("unrecognized source fields")
    latest=max((x["date"] for x in valid),default=None)
    status="ok" if latest and latest>=(date.fromisoformat(asof)-timedelta(days=4)).isoformat() and not bad else "partial_or_stale"
    return valid,{"state":status,"latest":latest,"rows":len(valid),"invalid":bad}
def save(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(path)
def main():
    now=datetime.now(ZoneInfo("Asia/Taipei"));asof=now.date().isoformat();observed=now.isoformat()
    p=OUT/"events.json";old=json.loads(p.read_text()) if p.exists() else {};records={x["id"]:x for x in old.get("events",[])};status={}
    for m in ["上市","上櫃"]:
        url=SOURCES[m]["news"]
        try:
            rows,st=parse(get(url),m,asof,observed)
            for x in rows:records.setdefault(x["id"],x)
            status[m]={**st,"source":url,"observedAt":observed}
        except Exception as e:status[m]={"state":"error","error":str(e)[:200],"source":url,"observedAt":observed}
    cutoff=(now.date()-timedelta(days=14)).isoformat()
    events=sorted([x for x in records.values() if x["date"]>=cutoff],key=lambda x:(x["date"],x["time"],x["id"]),reverse=True)
    report={"engineVersion":30,"asof":asof,"observedAt":observed,"sources":status,"events":events,"method":"官方公告標題關鍵字分類，非AI推論利多或買進訊號。保留首次實際觀測時間；失敗／空來源不視為無公告。"}
    save(p,report);save(OUT/"archive"/(asof+".json"),report)
    print("V30 events",len(events),status)
if __name__=="__main__":main()

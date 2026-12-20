"""V0.7: official company industry profiles and derived institutional direction.
Only industry codes and categorical indicators are retained, never raw TWSE
institutional share counts. No incomplete or date-mismatched data becomes zero.
"""
import json, re, time, sys
from pathlib import Path
from datetime import datetime, timezone, date
from urllib.request import Request,urlopen
from urllib.parse import urlencode

HISTORY=Path("data/v03/history.json")
OUTPUT=Path("data/v07/context.json")
MARKETS=("上市","上櫃")
PROFILE={
 "上市":"https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
 "上櫃":"https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O"
}
T86="https://www.twse.com.tw/rwd/zh/fund/T86"
OTC="https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading"

def clean(x):return re.sub(r"\s+","",str(x or ""))
def iso(x):
    s=re.sub(r"\D","",str(x or ""))
    if len(s)==7:s=str(int(s[:3])+1911)+s[3:]
    try:return datetime.strptime(s,"%Y%m%d").date().isoformat()
    except ValueError:return None
def num(x):
    try:return int(str(x).replace(",","").strip())
    except (TypeError,ValueError):return None
def code(x):return re.fullmatch(r"[1-9]\d{3}",str(x or "").strip()) is not None
def get(url):
    time.sleep(2)
    req=Request(url,headers={"User-Agent":"Mozilla/5.0","Accept":"application/json"})
    with urlopen(req,timeout=30) as f:return json.loads(f.read().decode("utf-8-sig"))

def parse_profile(rows,market):
    if not isinstance(rows,list):raise ValueError("profile format")
    out={};dates=[]
    for r in rows:
        if not isinstance(r,dict):continue
        c=str(r.get("公司代號" if market=="上市" else "SecuritiesCompanyCode","")).strip()
        v=str(r.get("產業別" if market=="上市" else "SecuritiesIndustryCode","")).strip()
        if not code(c) or not v.isdigit() or int(v)<1 or int(v)>99:continue
        d=iso(r.get("出表日期" if market=="上市" else "Date"))
        if d:dates.append(d)
        out[c]=v.zfill(2)
    return out,max(dates) if dates else None

def direction(vals):
    if len(vals)!=4 or any(x is None for x in vals):return None
    f,t,d,total=vals
    # Individual signs plus combined direction; no raw share-count publication.
    sign=lambda n:1 if n>0 else -1 if n<0 else 0
    mood=1 if total>0 and f+t>0 else -1 if total<0 and f+t<0 else 0
    return [sign(f),sign(t),sign(d),sign(total),mood]

def parse_twse(obj,day):
    if not isinstance(obj,dict) or iso(obj.get("date"))!=day:raise ValueError("TWSE chip date mismatch")
    fields=[clean(x) for x in obj.get("fields",[])]
    labels=["證券代號","外陸資買賣超股數(不含外資自營商)","投信買賣超股數","自營商買賣超股數","三大法人買賣超股數"]
    idx=[fields.index(clean(x)) for x in labels]
    out={}
    for r in obj.get("data",[]):
        if not isinstance(r,list) or len(r)<=max(idx):continue
        c=str(r[idx[0]]).strip()
        v=direction([num(r[i]) for i in idx[1:]])
        if code(c) and v is not None:out[c]=v
    return out

def parse_tpex(rows,day):
    if not isinstance(rows,list):raise ValueError("TPEx chip format")
    out={}
    labels=["ForeignInvestorsincludeMainlandAreaInvestors(ForeignDealersexcluded)-Difference","SecuritiesInvestmentTrustCompanies-Difference","Dealers-Difference","TotalDifference"]
    for r in rows:
        if not isinstance(r,dict) or iso(r.get("Date"))!=day:continue
        c=str(r.get("SecuritiesCompanyCode","")).strip()
        fields={clean(k):v for k,v in r.items()}
        v=direction([num(fields.get(k)) for k in labels])
        if code(c) and v is not None:out[c]=v
    return out


def v13_number(x):
    try:
        import math
        n=float(str(x).replace(",","").strip())
        return n if math.isfinite(n) and n>0 else None
    except (TypeError,ValueError):return None

def v13_twse(obj,month,allowed):
    if not isinstance(obj,dict) or obj.get("stat")!="OK":return {}
    fields=[clean(x) for x in obj.get("fields",[])]
    try: di=fields.index("日期");pi=fields.index("發行量加權股價指數")
    except ValueError:return {}
    out={}
    for r in obj.get("data",[]):
        if not isinstance(r,list) or len(r)<=max(di,pi):continue
        d=iso(r[di]);v=v13_number(r[pi])
        if d in allowed and d.startswith(month) and v is not None:out[d]=v
    return out

def v13_tpex(rows,allowed):
    if not isinstance(rows,list):return {}
    out={}
    for r in rows:
        if not isinstance(r,dict):continue
        f={re.sub(r"[^a-z0-9]","",str(k).lower()):v for k,v in r.items()}
        d=iso(f.get("date") or f.get("tradedate") or r.get("日期"))
        # Accept only explicit closing-index fields, never open/return index.
        v=next((v13_number(f[k]) for k in ("close","closingindex","closeindex","closing","closingprice","indexclose","closeprice","closingstockindex","closeindexvalue","tpexindex") if k in f and v13_number(f[k]) is not None),None)
        if d in allowed and v is not None:out[d]=v
    return out

def v13_indices(old,days):
    allowed=set(days[-65:]);base=old.get("market13",{})
    result={k:{d:v for d,v in base.get(k,{}).items() if d in allowed and v13_number(v) is not None} for k in ("tw","ot")}
    # Smaller timeouts ensure optional index data cannot hold up context deployment.
    def fetch_index(url):
        time.sleep(1)
        req=Request(url,headers={"User-Agent":"Mozilla/5.0","Accept":"application/json"})
        with urlopen(req,timeout=8) as f:return json.loads(f.read().decode("utf-8-sig"))
    months=sorted({d[:7] for d in allowed},reverse=True)
    for month in months:
        if all(d in result["tw"] for d in allowed if d.startswith(month)):continue
        try:
            url="https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?"+urlencode({"date":month.replace("-","")+"01","response":"json"})
            result["tw"].update(v13_twse(fetch_index(url),month,allowed))
        except Exception as exc:print("V13 TWSE index unavailable:",type(exc).__name__)
    try:
        rows=fetch_index("https://www.tpex.org.tw/openapi/v1/tpex_index")
        result["ot"].update(v13_tpex(rows,allowed))
    except Exception as exc:print("V13 TPEx index unavailable:",type(exc).__name__)
    print("V13 official index dates:",len(result["tw"]),len(result["ot"]))
    return result

def merge_recent_chip_shards(archive, days, root=Path("data/v12/chips")):
    """Fill only missing entries from dated direction shards; current official values win."""
    allowed=set(days[-20:])
    for month in sorted({d[:7] for d in allowed}):
        try: shard=json.loads((root/(month+".json")).read_text(encoding="utf-8"))
        except (OSError,ValueError):continue
        for ds,markets in shard.items():
            if ds not in allowed or not isinstance(markets,dict):continue
            for m in MARKETS:
                rows=markets.get(m,{})
                if not isinstance(rows,dict):continue
                dest=archive.setdefault(ds,{}).setdefault(m,{})
                for code,signs in rows.items():
                    if isinstance(code,str) and isinstance(signs,list) and len(signs)==5 and all(type(v) is int and v in (-1,0,1) for v in signs):
                        dest.setdefault(code,signs)
    return archive

def main():
    history=json.loads(HISTORY.read_text(encoding="utf-8"))
    if history.get("complete") is not True:raise RuntimeError("history incomplete")
    days=sorted(history["days"]);day=days[-1]
    symbols={m:{r[0] for r in history["days"][day] if isinstance(r,list) and len(r)==8 and r[2]==m} for m in MARKETS}
    try:old=json.loads(OUTPUT.read_text(encoding="utf-8"))
    except (OSError,ValueError):old={}
    if old.get("version")!=7:old={}
    profiles=old.get("profiles",{});archive={d:v for d,v in old.get("chips",{}).items() if d in days[-20:]}
    archive=merge_recent_chip_shards(archive,days)
    today=archive.setdefault(day,{})
    status={}
    def adequate(rows,m):return len(rows.keys() & symbols[m])>=max(100,len(symbols[m])*.70)
    for market in MARKETS:
        st=status[market]={}
        try:
            rows,asof=parse_profile(get(PROFILE[market]),market)
            if not adequate(rows,market):raise ValueError("profile coverage too low")
            profiles[market]={"asof":asof,"fetched":datetime.now(timezone.utc).date().isoformat(),"rows":rows}
            st["profile"]="updated"
        except Exception as exc:
            st["profile"]="cached" if market in profiles else "missing"
            print(market,"profile unavailable:",type(exc).__name__,str(exc)[:120])
        try:
            if market=="上市":
                url=T86+"?"+urlencode({"response":"json","date":day.replace("-",""),"selectType":"ALLBUT0999"})
                rows=parse_twse(get(url),day)
            else:rows=parse_tpex(get(OTC),day)
            if not adequate(rows,market):raise ValueError("chip coverage/date mismatch")
            today[market]=rows;st["chips"]="updated"
        except Exception as exc:
            st["chips"]="cached" if market in today else "missing"
            print(market,"chips unavailable:",type(exc).__name__,str(exc)[:120])
        st["profile_count"]=len(profiles.get(market,{}).get("rows",{}).keys() & symbols[market])
        st["chip_count"]=len(today.get(market,{}).keys() & symbols[market])
        st["quote_count"]=len(symbols[market])
    result={"version":7,"date":day,"profiles":profiles,"chips":archive,"status":status,"market13":v13_indices(old,days)}
    OUTPUT.parent.mkdir(parents=True,exist_ok=True)
    tmp=OUTPUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    tmp.replace(OUTPUT)
    print(day,json.dumps(status,ensure_ascii=False))

if __name__=="__main__":main()

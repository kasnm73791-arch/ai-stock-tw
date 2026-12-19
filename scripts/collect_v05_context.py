"""Build dated, verified TWSE/TPEx research context from public official sources.

Only official records with the requested trading date are used. Missing rows/fields
are never converted to zeros. Industry snapshots are not retroactively assigned.
"""
import argparse, json, math, os, re, sys, time
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Taipei")
MARKETS = ("上市", "上櫃")
CODE = re.compile(r"^[1-9]\d{3}$")
SECTORS = {
    "01":"水泥工業","02":"食品工業","03":"塑膠工業","04":"紡織纖維","05":"電機機械",
    "06":"電器電纜","08":"玻璃陶瓷","09":"造紙工業","10":"鋼鐵工業","11":"橡膠工業",
    "12":"汽車工業","14":"建材營造","15":"航運業","16":"觀光餐旅","17":"金融保險",
    "18":"貿易百貨","19":"綜合","20":"其他","21":"化學工業","22":"生技醫療業",
    "23":"油電燃氣業","24":"半導體業","25":"電腦及週邊設備業","26":"光電業",
    "27":"通信網路業","28":"電子零組件業","29":"電子通路業","30":"資訊服務業",
    "31":"其他電子業","32":"文化創意業","33":"農業科技業","35":"綠能環保",
    "36":"數位雲端","37":"運動休閒","38":"居家生活"
}
TW_INST_FIELDS = ["證券代號","證券名稱","外陸資買進股數(不含外資自營商)",
 "外陸資賣出股數(不含外資自營商)","外陸資買賣超股數(不含外資自營商)",
 "外資自營商買進股數","外資自營商賣出股數","外資自營商買賣超股數",
 "投信買進股數","投信賣出股數","投信買賣超股數","自營商買賣超股數",
 "自營商買進股數(自行買賣)","自營商賣出股數(自行買賣)","自營商買賣超股數(自行買賣)",
 "自營商買進股數(避險)","自營商賣出股數(避險)","自營商買賣超股數(避險)","三大法人買賣超股數"]
OT_INST_FIELDS = ["代號","名稱"] + ["買進股數","賣出股數","買賣超股數"]*7 + ["三大法人買賣超股數合計"]
TW_MARGIN_FIELDS = ["代號","名稱","買進","賣出","現金償還","前日餘額","今日餘額","次一營業日限額",
 "買進","賣出","現券償還","前日餘額","今日餘額","次一營業日限額","資券互抵","註記"]
OT_MARGIN_FIELDS = ["代號","名稱","前資餘額(張)","資買","資賣","現償","資餘額","資屬證金","資使用率(%)",
 "資限額","前券餘額(張)","券賣","券買","券償","券餘額","券屬證金","券使用率(%)","券限額","資券相抵(張)","備註"]

def iso(v):
    s=re.sub(r"\D","",str(v or ""))
    if len(s)==7:s=str(int(s[:3])+1911)+s[3:]
    try:return datetime.strptime(s,"%Y%m%d").date().isoformat()
    except ValueError:return None

def integer(v):
    if isinstance(v,bool):return None
    s=str(v).strip().replace(",","")
    if not re.fullmatch(r"[+-]?\d+",s):return None
    return int(s)

def get_json(url,params=None):
    q=("?"+urlencode(params)) if params else ""
    # Sequential requests, deliberately throttled. Non-OK / malformed payload stops
    # that source; batch checkpoints preserve other successfully verified dates.
    time.sleep(4)
    req=Request(url+q,headers={"User-Agent":"Mozilla/5.0","Accept":"application/json"})
    with urlopen(req,timeout=45) as response:
        return json.loads(response.read().decode("utf-8-sig"))

def table_for(payload,day,fields,prefix=False):
    if not isinstance(payload,dict) or str(payload.get("stat","")).lower()!="ok":
        raise ValueError("source did not report OK")
    if iso(payload.get("date"))!=day:
        raise ValueError("requested and reported date differ")
    tables=list(payload.get("tables") or [])
    if "fields" in payload:tables.append({"fields":payload["fields"],"data":payload.get("data"),"totalCount":payload.get("total")})
    matches=[]
    for table in tables:
        fs=table.get("fields")
        if not isinstance(fs,list):continue
        fs=[re.sub(r"\s+","",str(f)) for f in fs]
        if (fs[:len(fields)]==fields if prefix else fs==fields):
            matches.append(table)
    if len(matches)!=1:raise ValueError("unrecognized or ambiguous source fields")
    table=matches[0]
    if table.get("date") and iso(table.get("date"))!=day:raise ValueError("table date differs")
    rows=table.get("data")
    if not isinstance(rows,list) or not rows:raise ValueError("empty verified table")
    count=integer(table.get("totalCount"))
    if count is not None and count!=len(rows):raise ValueError("truncated report")
    return rows

def parse_inst(payload,day,market,allowed):
    # TPEx repeated subheaders have seven groups in the official dataset order:
    # foreign excluding foreign-dealer, foreign-dealer, combined foreign,
    # trust, dealer own, dealer hedging, combined dealer, total.
    fields=TW_INST_FIELDS if market=="上市" else OT_INST_FIELDS
    rows=table_for(payload,day,fields)
    out={}
    for row in rows:
        if not isinstance(row,list) or len(row)<(19 if market=="上市" else 24):continue
        code=str(row[0]).strip(); id=f"{market}:{code}"
        if id not in allowed:continue
        indices=(4,10,11,18) if market=="上市" else (4,13,22,23)
        foreign,trust,dealer,total=(integer(row[i]) for i in indices)
        if None in (foreign,trust,dealer,total):continue
        if foreign+trust+dealer!=total:raise ValueError("institutional totals do not reconcile")
        if id in out:raise ValueError("duplicate security in institution report")
        out[id]={"foreign":foreign,"trust":trust,"dealer":dealer,"institutionalTotal":total}
    if len(out)<max(1,int(len(allowed)*.45)):raise ValueError(f"institution rows unexpectedly low: {len(out)}/{len(allowed)}")
    return out

def parse_margin(payload,day,market,allowed):
    rows=table_for(payload,day,TW_MARGIN_FIELDS if market=="上市" else OT_MARGIN_FIELDS)
    out={}
    for row in rows:
        if not isinstance(row,list) or len(row)<(16 if market=="上市" else 20):continue
        code=str(row[0]).strip();id=f"{market}:{code}"
        if id not in allowed:continue
        indices=(5,6,11,12) if market=="上市" else (2,6,10,14)
        oldm,newm,olds,news=(integer(row[i]) for i in indices)
        if None in (oldm,newm,olds,news) or min(oldm,newm,olds,news)<0:continue
        if id in out:raise ValueError("duplicate security in margin report")
        # Normal four-digit stocks use the standard 1,000-stock lot; special
        # securities are outside this model's verified unit assumptions.
        out[id]={"marginDelta":(newm-oldm)*1000,"shortDelta":(news-olds)*1000,
                 "marginBalance":newm*1000,"shortBalance":news*1000}
    if len(out)<max(1,int(len(allowed)*.35)):raise ValueError(f"margin rows unexpectedly low: {len(out)}/{len(allowed)}")
    return out

def fetch_inst(day,market,allowed):
    d=date.fromisoformat(day)
    if market=="上市":
        p=get_json("https://www.twse.com.tw/rwd/zh/fund/T86",
                   {"response":"json","date":d.strftime("%Y%m%d"),"selectType":"ALL"})
    else:
        p=get_json("https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade",
                   {"response":"json","date":f"{d.year-1911}/{d.month:02d}/{d.day:02d}","type":"Daily","sect":"EW","id":""})
    return parse_inst(p,day,market,allowed)

def fetch_margin(day,market,allowed):
    d=date.fromisoformat(day)
    if market=="上市":
        p=get_json("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN",
                   {"response":"json","date":d.strftime("%Y%m%d"),"selectType":"ALL"})
    else:
        p=get_json("https://www.tpex.org.tw/www/zh-tw/margin/balance",
                   {"response":"json","date":d.strftime("%Y/%m/%d"),"l":"zh-tw"})
    return parse_margin(p,day,market,allowed)

def parse_sectors(payload,market,observed):
    if not isinstance(payload,list) or len(payload)<300:raise ValueError("company report unexpectedly small")
    report_dates=set();records={}
    for row in payload:
        if not isinstance(row,dict):continue
        ck,dk,sk=("公司代號","出表日期","產業別") if market=="上市" else ("SecuritiesCompanyCode","Date","SecuritiesIndustryCode")
        code=str(row.get(ck,"")).strip();day=iso(row.get(dk));sector=str(row.get(sk,"")).strip().zfill(2)
        if not CODE.fullmatch(code) or not day:continue
        report_dates.add(day)
        if re.fullmatch(r"\d{2}",sector) and sector not in ("00","80"):
            records[f"{market}:{code}"]=sector+" "+SECTORS.get(sector,"產業代碼")
    if len(report_dates)!=1 or not records:raise ValueError("company report dates ambiguous or invalid")
    day=next(iter(report_dates))
    if day>observed[:10]:raise ValueError("future dated company report")
    return {"date":day,"observed_at":observed,"records":records}

def atomic(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    os.replace(tmp,path)

def read_json(path,default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default

def read_prices(path):
    files=[path] if path.is_file() else sorted(path.glob("????-??.json"))
    prices={}
    for f in files:
        raw=read_json(f,{})
        if raw.get("version")!=3 or not isinstance(raw.get("days"),dict):raise ValueError("invalid price input: "+str(f))
        for day,rows in raw["days"].items():
            if day in prices:raise ValueError("duplicate date in prices")
            if not iso(day)==day or not isinstance(rows,list):raise ValueError("bad price date or rows")
            prices[day]={m:{f"{m}:{str(row[0])}" for row in rows if isinstance(row,list) and len(row)==8 and row[2]==m and CODE.fullmatch(str(row[0]))} for m in MARKETS}
    return prices

def run(args):
    prices=read_prices(args.history)
    dates=sorted(d for d in prices if (not args.start or d>=args.start) and (not args.end or d<=args.end))
    if not dates:raise ValueError("no verified price dates")
    args.archive.mkdir(parents=True,exist_ok=True)
    months={ym:read_json(args.archive/(ym+".json"),{"version":1,"days":{},"coverage":{}}) for ym in sorted({d[:7] for d in dates})}
    sectorpath=args.archive/"sector-snapshots.json"
    sectors=read_json(sectorpath,{})
    if not args.skip_sector:
        observed=datetime.now(TZ).isoformat()
        for m,url in zip(MARKETS,["https://openapi.twse.com.tw/v1/opendata/t187ap03_L","https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O"]):
            try:
                snapshot=parse_sectors(get_json(url),m,observed)
                key=m+":"+snapshot["date"]
                sectors.setdefault(key,snapshot)
                print("industry",m,snapshot["date"],len(snapshot["records"]),flush=True)
            except Exception as e:print("industry",m,"ERROR",e,flush=True)
        atomic(sectorpath,sectors)
    # Incorporate only snapshots dated for this session, or actually observed
    # before/by a later session; never backfill a revised current industry into old dates.
    sector_changed=set()
    for d in dates:
        month=months[d[:7]]
        byid=month["days"].setdefault(d,{})
        for m in MARKETS:
            possible=[s for k,s in sectors.items() if k.startswith(m+":") and s["date"]<=d and
              (s["date"]==d or s["observed_at"][:10]<=d) and (date.fromisoformat(d)-date.fromisoformat(s["date"])).days<=31]
            if possible:
                snapshot=max(possible,key=lambda s:s["date"])
                for id,sector in snapshot["records"].items():
                    if id in prices[d][m] and "sector" not in byid.get(id,{}):
                        byid.setdefault(id,{})["sector"]=sector
                        sector_changed.add(d[:7])
    for ym in sector_changed:atomic(args.archive/(ym+".json"),months[ym])
    attempted=0; failures=0; total_new=0
    for d in reversed(dates):
        month=months[d[:7]]
        state=month["coverage"].setdefault(d,{})
        pending=[(m,kind,fn) for m in MARKETS for kind,fn in [("inst",fetch_inst),("margin",fetch_margin)] if not state.get(f"{m}:{kind}",{}).get("ok")]
        if not pending:continue
        if attempted>=args.max_new_days:break
        attempted+=1
        for m,kind,fn in pending:
            try:
                records=fn(d,m,prices[d][m])
                for id,values in records.items():month["days"].setdefault(d,{}).setdefault(id,{}).update(values)
                state[f"{m}:{kind}"]={"ok":True,"rows":len(records)}
                total_new+=1
                print(d,m,kind,len(records),"verified",flush=True)
            except Exception as exc:
                state[f"{m}:{kind}"]={"ok":False,"error":str(exc)[:250]}
                failures+=1
                print(d,m,kind,"ERROR",exc,flush=True)
            atomic(args.archive/(d[:7]+".json"),month)
    all_days={d:months[d[:7]]["days"].get(d,{}) for d in dates}
    complete=sum(all(months[d[:7]]["coverage"].get(d,{}).get(f"{m}:{kind}",{}).get("ok") for m in MARKETS for kind in ("inst","margin")) for d in dates)
    latest=dates[-1]
    coverage={m:{k:sum(1 for id,row in all_days[latest].items() if id.startswith(m+":") and k in row) for k in ("sector","foreign","trust","marginDelta","shortDelta")} for m in MARKETS}
    # Mobile sidecar contains only dates matching current price window. Full
    # monthly archive remains separate and does not inflate the production app.
    out={"version":1,"days":{d:all_days[d] for d in dates[-365:] if all_days[d]},
         "coverage":coverage,"status":{"source":"TWSE / TPEx official dated reports","latest":latest,"verified_context_days":complete,"target_price_days":len(dates)}}
    if args.output:atomic(args.output,out)
    summary={"latest":latest,"price_days":len(dates),"verified_context_days":complete,
             "remaining":len(dates)-complete,"new_source_reports":total_new,"failures":failures,"latest_coverage":coverage}
    atomic(args.archive/"context-status.json",summary)
    print(json.dumps(summary,ensure_ascii=False),flush=True)
    if failures:sys.exit(1)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--history",type=Path,required=True)
    p.add_argument("--archive",type=Path,required=True)
    p.add_argument("--output",type=Path)
    p.add_argument("--start");p.add_argument("--end")
    p.add_argument("--max-new-days",type=int,default=1)
    p.add_argument("--skip-sector",action="store_true")
    args=p.parse_args()
    if not 0<=args.max_new_days<=15:p.error("max-new-days must be 0–15")
    for d in (args.start,args.end):
        if d and iso(d)!=d:p.error("start/end must be ISO dates")
    run(args)
if __name__=="__main__":main()

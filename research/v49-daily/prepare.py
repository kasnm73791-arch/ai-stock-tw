"""Assemble an independent V4.9 replay input; fail closed rather than guess missing market data.
Only the immutable research runner performs the simulation. No broker or Telegram access.
"""
import datetime as dt
import importlib.util
import json
import math
import re
import sys
import time
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

CUTOFF = "2026-12-18"
PIN = "fff2c1a6f557e6bc2ff176f729f0b50e2a9390c3"
MARKETS = ("上市", "上櫃")
SOURCES = {"twse", "tpex", "twse_reduction", "twse_par", "tpex_reduction", "tpex_par"}
CALENDAR = "https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule"
class Pending(Exception): pass

def require(ok, message):
    if not ok:
        raise Pending(message)

def read(path): return json.loads(Path(path).read_text())
def write(path, obj): Path(path).write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n")
def import_file(path, name):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def expected_date(now):
    return (now.date() - dt.timedelta(days=now.hour<18)).isoformat()

def dates_through(end):
    d=dt.date.fromisoformat(CUTOFF)
    while d.isoformat()<end:
        d+=dt.timedelta(days=1)
        yield d

def validate_rows(rows, baseline_counts):
    require(isinstance(rows,list), "缺少行情")
    seen=set(); counts=Counter()
    for r in rows:
        require(isinstance(r,list) and len(r)==8 and isinstance(r[0],str) and re.fullmatch(r"[1-9]\d{3}",r[0])
          and isinstance(r[1],str) and r[2] in MARKETS and all(isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) and x>0 for x in r[3:])
          and r[5]<=min(r[3],r[6])<=max(r[3],r[6])<=r[4], "OHLCV 格式錯誤")
        key=(r[2],r[0])
        require(key not in seen,"重複行情代號")
        seen.add(key);counts[r[2]]+=1
    for m in MARKETS:
        require(counts[m]>=.9*baseline_counts[m],f"{m} 行情覆蓋低於凍結日90%")
    return {f"{m}:{c}" for m,c in seen}

def load_calendar(year, fetch=None):
    if fetch is None:
        def fetch(url):
            with urlopen(Request(url,headers={"User-Agent":"Mozilla/5.0","Accept":"application/json"}),timeout=30) as r:
                return json.loads(r.read().decode("utf-8-sig"))
    url=CALENDAR+"?"+urlencode({"response":"json","queryYear":year})
    x=fetch(url)
    require(str(x.get("stat","")).lower()=="ok" and int(x.get("queryYear",0))==year and isinstance(x.get("data"),list) and len(x["data"])>=10,
        f"{year} 官方市場日曆無法確認")
    closed=set()
    for row in x["data"]:
        require(isinstance(row,list) and len(row)>=3 and isinstance(row[0],str) and row[0].startswith(str(year)+"-"),"官方日曆欄位未確認")
        day,name,note=row[:3]
        dt.date.fromisoformat(day)
        if "開始交易" in name or "最後交易" in name: continue
        if "放假" in note or "補假" in note or "無交易" in name or "無交易" in note or "休市" in name:
            closed.add(day)
        else: require(False,"官方日曆事件種類未確認："+day)
    return closed,url

def validate_actions(a,through,frozen):
    st=a.get("status",{})
    require(a.get("start","")<=CUTOFF and a.get("end","")>=through and isinstance(a.get("rows"),list),"公司行動資料日期未更新")
    require(a.get("complete") is True and set(st)==SOURCES and all(v.get("state")=="ok" for v in st.values()),"官方公司行動未通過："+",".join(sorted(k for k in SOURCES if st.get(k,{}).get("state")!="ok")))

    # Ensure the same date-range response did not silently drop recent known historical events.
    before=(dt.date.fromisoformat(CUTOFF)-dt.timedelta(days=45)).isoformat()
    keys=lambda xs:{(r["date"],r["id"],r["source"],r["previous"],r["reference"]) for r in xs if before<=r["date"]<=CUTOFF}
    require(keys(frozen["rows"])<=keys(a["rows"]),"公司行動來源與凍結前45日官方資料不一致")
    rows=[r for r in a["rows"] if CUTOFF<r["date"]<=through]
    seen=set()
    for r in rows:
        key=(r["date"],r["id"])
        require(key not in seen,"公司行動重複，需核對")
        seen.add(key)
        require(r["previous"]>0 and r["reference"]>0 and abs(r["factor"]-r["reference"]/r["previous"])<1e-10 and r["source"] in {v["source"] for v in st.values()}, "公司行動欄位不完整")
    return rows

def confirmed_suspensions(records,day,missing,present):
    approved={}
    for record in records:
        if record["start"]<=day<=record["end"]:
            id=record["id"]
            require(isinstance(record["source"],str) and record["source"].startswith("https://") and record["announced"]<=day,"停牌公告來源未驗證")
            require(id not in present,"停牌公告與行情不符："+id+" "+day)
            if id in missing: approved[id]=record
    require(missing<=set(approved),"固定股票行情缺漏："+day+" "+",".join(sorted(missing-set(approved))))
    return approved

def prepare(current,pinned,previous,output,now):
    through=expected_date(now)
    require(through>CUTOFF,"尚未到第一個追蹤交易日")
    base=read(pinned/"data/v12/quotes/2026-12.json")[CUTOFF]
    counts=Counter(r[2] for r in base)
    frozen=read(pinned/"research/v49-followup/outputs/snapshot.json")
    holdings={x["id"] for g in frozen["groups"] for x in g["snapshot"]["lots"]}
    raw=read(current/"data/v03/history.json")
    require(raw.get("complete") is True,"原每日行情未通過完整門檻")
    # Previous report input is preserved only after a successful pinned replay.
    old=read(previous) if previous.exists() else {}
    require(not old or old.get("confirmedComplete") is True and old.get("through","")<=through and old.get("sourceCommit")==PIN,"既有續算輸入版本不符")
    quotes={};closed=[];cal={};urls=[];suspensions={}
    susp_path=current/"research/v49-daily/verified-suspensions.json"
    suspension_records=read(susp_path) if susp_path.exists() else []
    for d in dates_through(through):
        day=d.isoformat()
        if d.weekday()>=5: continue
        fresh=raw.get("days",{}).get(day); prior=old.get("quotes",{}).get(day)
        if fresh is not None and prior is not None:
            require(fresh==prior,"歷史行情修訂需核對："+day)
        rows=fresh if fresh is not None else prior
        if rows is None:
            if d.year not in cal:
                c,url=load_calendar(d.year);cal[d.year]=c;urls.append(url)
            require(day in cal[d.year] and (day in raw.get("closed",[]) or day in old.get("closed",[])),"未取得已核實開盤行情／休市："+day)
            closed.append(day);continue
        keys=validate_rows(rows,counts)
        # Known exchange-announced suspension is not a fabricated quote. The unchanged
        # simulator carries its last mark and cannot trade without an actual price.
        approved=confirmed_suspensions(suspension_records,day,holdings-keys,keys)
        if approved: suspensions[day]=approved
        quotes[day]=rows
    require(bool(quotes),"尚無完整追蹤行情")
    last=max(quotes)
    # Use latest official archive if complete; otherwise query original six official sources in an isolated directory.
    frozen_archive=read(pinned/"data/v37/actions.json")
    a=read(current/"data/v37/actions.json")
    try: rows=validate_actions(a,last,frozen_archive)
    except Pending:
        mod=import_file(current/"update_actions_v37.py","official_actions")
        mod.OUT=output/"action-refresh.json";mod.PROGRESS=output/"action-progress.json"
        original_fetch=mod.fetch
        def retry_fetch(url):
            for attempt in range(3):
                try: return original_fetch(url)
                except Exception:
                    if attempt==2: raise
                    time.sleep((5,15)[attempt])
        mod.fetch=retry_fetch
        write(mod.PROGRESS,{"start":frozen_archive["start"],"end":last})
        mod.main()
        a=read(mod.OUT)
        rows=validate_actions(a,last,frozen_archive)
    old_rows=old.get("actionArchive",{}).get("rows",[])
    require(all(r in rows for r in old_rows),"已驗證公司行動資料修訂需核對")
    # The original frozen model can estimate reference-based actions for other names in the
    # ranking. For a frozen name, terms need independent official verification before replay.
    terms_path=current/"research/v49-daily/verified-terms.json"
    terms=read(terms_path) if terms_path.exists() else {}
    for r in rows:
        if r["id"] in holdings:
            k=r["date"]+"|"+r["id"]
            require(k in terms and isinstance(terms[k].get("source"),str) and terms[k]["source"].startswith("https://"),"固定持股公司行動條款待核對："+k)
    # If an already announced par change becomes effective, the official reference row
    # must exist before allowing the newly split prices. Do not apply future terms early.
    for rec in suspension_records:
        effective=rec.get("resume")
        if rec["id"] in holdings and effective and CUTOFF<effective<=last:
            require(any(r["date"]==effective and r["id"]==rec["id"] and r["source"]=="TPEx pvChgRslt" for r in rows),"面額變更官方參考價未確認："+rec["id"]+" "+effective)
    selected_terms={k:v for k,v in terms.items() if any(k==r["date"]+"|"+r["id"] for r in rows)}
    f={"sourceCommit":PIN,"confirmedComplete":True,"through":through,"provenance":{
      "quotes":"GitHub main data/v03/history.json, TWSE MI_INDEX / TPEx dailyQuotes date-validated official data; prior verified input retained",
      "calendar":"Actual dated official prices; missing weekdays must match TWSE calendar and two-market closed record; "+", ".join(urls),
      "actions":"TWSE TWT49U/TWTAUU/TWTB8U; TPEx exDailyQ/revivt/pvChgRslt; six sources complete and freeze overlap checked; non-held action reference estimates per original model",
      "calendar_urls":urls,"actionStatus":a["status"],"latestTradingDate":last,
      "verifiedSuspensions":suspensions,"suspendedValuation":"公告停牌期間無成交，沿用原模擬器最後實際成交價估值、不模擬成交；不代表當日新行情"},
      "quotes":quotes,"closed":closed,"actionArchive":{"complete":True,"start":CUTOFF,"end":through,"rows":rows},"terms":selected_terms}
    # End of a holiday is not a trading date; actions are checked through last trading day.
    f["through"]=last
    f["actionArchive"]["end"]=last
    f["closed"]=[d for d in closed if d<=last]
    return f

def main():
    current,pinned,previous,output=map(Path,sys.argv[1:5])
    output.mkdir(parents=True,exist_ok=True)
    now=dt.datetime.now(ZoneInfo("Asia/Taipei"))
    status={"version":"49-fixed-cohort-daily","sourceCommit":PIN,"requestedThrough":expected_date(now),"checkedAt":now.isoformat()}
    try:
        f=prepare(current,pinned,previous,output,now)
        write(output/"future.json",f)
        status.update(state="input-verified",through=f["through"],sessions=len(f["quotes"]))
    except Exception as e:
        status.update(state="waiting",reason=str(e)[:500] if isinstance(e,Pending) else "官方來源或資料格式驗證失敗："+type(e).__name__)
    write(output/"status.json",status);print(json.dumps(status,ensure_ascii=False))
if __name__=="__main__":main()

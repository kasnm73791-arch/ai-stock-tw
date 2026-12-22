"""Preserve the last proved output on failed or incomplete inputs; publish only pinned replay."""
import datetime as dt
import json
import shutil
import sys
from pathlib import Path
from prepare import CUTOFF, PIN, read, write, require

def publish(check,replay,dest):
    dest.mkdir(parents=True,exist_ok=True)
    status=read(check/"status.json")
    previous=read(dest/"latest.json") if (dest/"latest.json").exists() else None
    last=previous["through"] if previous else CUTOFF
    try:
        if status["state"]=="input-verified":
            f=read(check/"future.json"); r=read(replay/"report.json")
            require(r["version"]=="49-fixed-cohort-followup" and r["sourceCommit"]=="8f113a43b1053c12020c19ce5534b186c1811e5a","原始策略來源不符")
            require(r["cutoff"]==CUTOFF and r["through"]==f["through"] and f["sourceCommit"]==PIN and r["through"]>=last,"資料日期／凍結版不符")
            require(r["verification"]=={"normalizedMatches":36,"rawMatches":36,"files":13},"原始資料指紋不符")
            require(r["sessionsSinceCutoff"]==len(f["quotes"]) and r["provenance"]["through"]==f["through"],"追蹤交易日不符")
            require([q["group"] for q in r["current"]]==list("ABCDE"),"五組結果缺少")
            for q in r["current"]:
                require(len(q["remaining"])==19 and len({x["id"] for x in q["remaining"]})==10,"原始持股不符")
                require(q["lastDate"]==f["through"] and all(o["reason"] not in {"買進","加碼"} for o in q["sellOrders"]),"不允許新的買進或加碼")
                require(sum(x["open"] for x in q["remaining"])==q["last"]["remainingCount"],"持股狀態不符")
            reports=dest/"reports"; reports.mkdir(exist_ok=True)
            for file, target in [(replay/"report.json",reports/(r["through"]+".json")),(replay/"report.json",dest/"latest.json"),(check/"future.json",dest/"future.json")]:
                shutil.copyfile(file,target)
            last=r["through"]
            status.update(state="verified",through=last,sessions=r["sessionsSinceCutoff"])
    except Exception as e:
        status.update(state="waiting",reason="固定持倉原始重播驗證失敗："+type(e).__name__)
    status["lastVerifiedThrough"]=last
    write(dest/"status.json",status)
    print(json.dumps(status,ensure_ascii=False))
    return status

if __name__=="__main__":publish(*map(Path,sys.argv[1:4]))

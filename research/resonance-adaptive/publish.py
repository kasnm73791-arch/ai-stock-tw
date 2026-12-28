"""Publish read-only formal paper strategy; deduplicate owner notification."""
import hashlib,json,os,subprocess,sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import urllib.request

def write(p,x):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(x,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

def persist(repo,files,message):
    subprocess.run(["git","add","--",*map(str,files)],cwd=repo,check=True,stdout=subprocess.DEVNULL)
    changed=subprocess.run(["git","diff","--cached","--quiet"],cwd=repo).returncode
    if changed==1:
        subprocess.run(["git","commit","-m",message],cwd=repo,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(["git","push","origin","HEAD:refs/heads/research/adaptive-resonance-results"],cwd=repo,check=True,stdout=subprocess.DEVNULL)
    elif changed!=0:raise RuntimeError("State diff failed")

def message(d):
    m=d["market"]; p=d["paper"]
    lines=[f"📊 正式 E組｜牛熊自適應共振 {d['date']}",f"市場：{m['label']}｜{'5%收盤停損＋原布林出場' if m['stopPct'] else '原布林出場'}",
           f"每檔上限10萬元｜本金100萬元｜累計紙上盈虧 {p['pnl']:+,.0f} 元"]
    if d["risk"]==0:lines.append("組合風控冷卻：禁止新倉")
    new=[r for r in d["candidates"] if not r["held"]]
    lines.append("下一交易日共振候選（非保證成交）：" if new else "今日無新增共振候選")
    for r in new:lines.append(f"• {r['id'].split(':')[1]} {r['name']}｜收 {r['price']:g}｜第{r['rank']}名｜放量 {r['turnRatio']:.2f}倍")
    for r in d["positions"]:
        if r["pending"]:lines.append(f"⚠️ {r['id'].split(':')[1]} {r['name']}｜待出場：{r['pending']}")
    for r in d["orders"]:lines.append(f"紙上成交 {r['id'].split(':')[1]} {r['name']} {r['reason']} {r['qty']:g}股 @ {r['price']:g}")
    lines.extend(["新正式版：https://kasnm73791-arch.github.io/ai-stock-tw/v40-resonance.html","原V4.0排行保留。只做紙上驗收，不自動下單。"])
    msg="\n".join(lines)
    assert len(msg.encode("utf-16-le"))//2<=4096
    return msg

def send(msg):
    token,chat=os.environ.get("TELEGRAM_BOT_TOKEN"),os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat:raise RuntimeError("Telegram credentials unavailable")
    req=urllib.request.Request("https://api.telegram.org/bot"+token+"/sendMessage",data=json.dumps({"chat_id":chat,"text":msg,"disable_web_page_preview":True}).encode(),headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(req,timeout=20) as resp:
            result=json.load(resp)
            return result.get("ok") is True and isinstance(result.get("result",{}).get("message_id"),int)
    except Exception:return False

def main():
    src=Path(sys.argv[1]);repo=Path(sys.argv[2]).resolve();rel=Path("research/resonance-adaptive-results");dest=repo/rel
    d=json.loads((src/"latest.json").read_text());today=datetime.now(ZoneInfo("Asia/Taipei")).date().isoformat()
    assert d["strategyId"]=="E_REGIME_100K" and d["formal"] and d["paperOnly"] and d["complete"] and d["date"]<=today
    assert d["source"]["indexDate"]==d["source"]["actionsThrough"]==d["date"]
    snapshot=dest/"snapshots"/(d["date"]+".json")
    if snapshot.exists() and json.loads(snapshot.read_text())!=d:raise RuntimeError("Same-day revision requires review")
    last=dest/"latest.json"
    if last.exists() and json.loads(last.read_text())["date"]>d["date"]:raise RuntimeError("Data regressed")
    write(snapshot,d);write(last,d);write(dest/"index-archive.json",json.loads((src/"index-archive.json").read_text()))
    persist(repo,[rel/"snapshots"/(d["date"]+".json"),rel/"latest.json",rel/"index-archive.json"],"Publish verified formal resonance paper snapshot")
    if d["date"]!=today:print("Historical bootstrap published; no stale push");return
    if not(d["candidates"] or d["orders"] or any(x["pending"] for x in d["positions"])):print("No new candidate/exit; no push");return
    msg=message(d);h=hashlib.sha256(msg.encode()).hexdigest();f=dest/"state.json";state=json.loads(f.read_text())
    assert state["version"]==1 and state.get("date","")<=d["date"]
    if state.get("date")==d["date"]:
        if state.get("fingerprint")==h and state.get("status")=="sent":print("Already delivered");return
        raise RuntimeError("Same-day notification reserved or changed; review required; no resend")
    state={"version":1,"date":d["date"],"fingerprint":h,"status":"reserved"}
    write(f,state);persist(repo,[rel/"state.json"],"Reserve adaptive resonance owner notification")
    state["status"]="sent" if send(msg) else "uncertain"
    write(f,state);persist(repo,[rel/"state.json"],"Record adaptive resonance delivery result")
    if state["status"]!="sent":raise RuntimeError("Telegram response unconfirmed; no auto resend")
    print("Telegram accepted formal resonance notification")
if __name__=="__main__":main()

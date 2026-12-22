"""Telegram read-only market diagnosis delivery; one reservation per real trading day."""
import json
import os
import subprocess
from datetime import datetime
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
from market_diagnosis import ROOT, DIR, OUT, read, write

STATE = DIR / "market-notify-state.json"

def eligible(report, today, state):
    latest=report.get("latest") or {}
    return report.get("ok") is True and latest.get("date")==today and today not in state

def message(report):
    x=report["latest"]
    turn="🔔 由空轉多已確認（連續兩日）" if x["turn"] else "轉多提醒：尚無新的確認訊號"
    lines=["📊 台股盤後牛熊診斷",f"交易日：{x['date']}｜證交所收盤",
        f"加權指數 {x['close']:,.2f}（{x['changePct']:+.2f}%）",
        f"確認狀態：{x['state']}｜當日初判：{x['raw']}",
        f"MA20 {x['ma20']:,.2f}｜MA60 {x['ma60']:,.2f}｜MA240 {x['ma240']:,.2f}",
        f"距252交易日收盤高點 {x['drawdownPct']:+.2f}%"+
        ("（達技術性熊市跌幅門檻）" if x["technicalBear"] else ""),turn]
    if x["lastTurn"]:
        lines.append("最近確認由空轉多："+x["lastTurn"]["date"])
    r=report.get("research")
    if r and r.get("state"):
        lines.append(f"V5.2 上市櫃廣度模型：{r['state']}（{r['date']}"+
            ("，獨立模型）" if r.get("validated") and r.get("date")==x["date"] else "，非本日已確認資料）"))
    lines.extend(["僅供觀察；原選股前十名及交易規則不變、不下單。",
        "https://kasnm73791-arch.github.io/ai-stock-tw/research.html#marketDiagnosis"])
    return "\n".join(lines)

def checkpoint(state):
    write(STATE,state)
    subprocess.run(["git","add",str(STATE.relative_to(ROOT))],cwd=ROOT,check=True)
    subprocess.run(["git","commit","-m","Record market diagnosis Telegram delivery state"],cwd=ROOT,check=True)
    subprocess.run(["bash","push_checkpoint.sh"],cwd=ROOT,check=True)

def main():
    token=os.getenv("TELEGRAM_BOT_TOKEN","").strip()
    chat=os.getenv("TELEGRAM_CHAT_ID","").strip()
    if not token or not chat:
        print("Telegram secrets missing; no send.")
        return
    today=datetime.now(ZoneInfo("Asia/Taipei")).date().isoformat()
    report=read(OUT,{}) or {}
    state=read(STATE,{}) or {}
    if not eligible(report,today,state):
        print("No fresh unsent market diagnosis.")
        return
    body=json.dumps({"chat_id":chat,"text":message(report),"disable_web_page_preview":True}).encode()
    req=Request("https://api.telegram.org/bot"+token+"/sendMessage",data=body,headers={"Content-Type":"application/json"},method="POST")
    # Store reservation before network request; ambiguous transport failures are not auto-retried.
    # Existing daily alert mechanisms and original bot webhook are unchanged.
    state[today]={"status":"reserved"}
    checkpoint(state)
    try:
        with urlopen(req,timeout=20) as response:
            result=json.load(response)
        if result.get("ok") is not True:
            # A definite Telegram rejection may be retried on the next eligible run.
            state.pop(today);checkpoint(state)
            print("Telegram rejected market message.")
            return
    except HTTPError as err:
        if 400<=err.code<500:
            state.pop(today);checkpoint(state)
            print("Telegram rejected market message; HTTP",err.code)
        else:
            print("Telegram response uncertain; reservation retained.")
        return
    except Exception:
        print("Telegram response uncertain; reservation retained.")
        return
    state[today]={"status":"sent","messageId":result.get("result",{}).get("message_id")}
    checkpoint(state)
    print("Telegram accepted market diagnosis for",today)

if __name__=="__main__":
    main()

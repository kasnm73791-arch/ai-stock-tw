"""Owner-only, independent alert. Reserve before sending; ambiguous sends never repeat."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import urllib.request
import urllib.error

def messages(data):
    signals = data["signals"]
    if not signals:
        return []
    # Never truncate the universe to Top10; liquidity is labelled, not used as an alert gate.
    lines = []
    for s in signals:
        rank = f"｜V4.0第{s['v40Rank']}名" if s["v40Rank"] else "｜未入V4.0 Top10"
        flag = "" if s["eligible"] else "｜未達回測價量門檻"
        lines.append(f"{s['code']} {s['name']}｜收 {s['price']:g}｜量值 {s['turnRatio']:.2f}倍{rank}{flag}")
    header = f"📈 布林放量起漲提醒｜{data['date']}\n上市 {data['listed']} 檔｜符合 {len(lines)} 檔（價量門檻內 {sum(s['eligible'] for s in signals)} 檔）"
    tail = "\n條件：布林收口後向上突破、帶寬擴張，成交值≥前20日均值1.2倍。觀察訊號，非買進指令。"
    chunks = []
    for i in range(0, len(lines), 20):
        chunk = header + f"｜第{i//20+1}/{(len(lines)+19)//20}則\n" + "\n".join(lines[i:i+20]) + tail
        if len(chunk.encode("utf-16-le"))//2 > 4096:
            raise ValueError("Telegram message too long")
        chunks.append(chunk)
    return chunks

def persist(path, state):
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    repo = path.parent.parent.parent
    rel = str(path.relative_to(repo))
    for cmd in (["git","add","--",rel], ["git","commit","-m","Record Bollinger alert delivery state"], ["git","push","origin","HEAD:refs/heads/research/telegram-bollinger-results"]):
        subprocess.run(cmd, cwd=repo, check=True, stdout=subprocess.DEVNULL)

def deliver(state_file, data, send, save):
    parts = messages(data)
    if not parts:
        return 0
    state = json.loads(state_file.read_text(encoding="utf-8"))
    if state.get("version") != 1:
        raise ValueError("Invalid alert state")
    date = data["date"]
    if state.get("date", "") > date:
        raise ValueError("Data older than delivery state")
    fingerprint = hashlib.sha256(json.dumps(parts,ensure_ascii=False).encode()).hexdigest()
    if state.get("date") != date:
        state = {"version":1,"date":date,"fingerprint":fingerprint,"parts":{}}
    elif state.get("fingerprint") != fingerprint:
        raise ValueError("Same-day data changed; no duplicate/revised push automatically")
    count = 0
    for i, msg in enumerate(parts):
        k = str(i)
        if k in state["parts"]:
            continue
        # Durable reservation prevents duplicate sends even if process dies after Telegram accepts.
        state["parts"][k] = "reserved"
        save(state_file, state)
        try:
            accepted = send(msg)
        except Exception:
            accepted = False
        state["parts"][k] = "sent" if accepted else "uncertain"
        save(state_file, state)
        if not accepted:
            raise RuntimeError("Telegram delivery unconfirmed; reserved part will not be resent automatically")
        count += 1
    if any(v != "sent" for v in state["parts"].values()):
        raise RuntimeError("An earlier delivery is unconfirmed; manual review required")
    return count

def telegram_sender():
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat:
        raise RuntimeError("Existing Telegram credentials are unavailable")
    def send(message):
        # Do not print URLs, token, chat ID or response body.
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{token}/sendMessage",
            data=json.dumps({"chat_id":chat,"text":message,"disable_web_page_preview":True}).encode(),
            headers={"Content-Type":"application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                result = json.load(r)
                return result.get("ok") is True and isinstance(result.get("result",{}).get("message_id"),int)
        except Exception:
            return False
    return send

def main():
    p = argparse.ArgumentParser()
    p.add_argument("scan", type=Path)
    p.add_argument("state", type=Path)
    p.add_argument("--dry-run",action="store_true")
    args = p.parse_args()
    data = json.loads(args.scan.read_text())
    if data is None:
        print("No fresh, complete same-day data; no alert.")
        return
    parts = messages(data)
    print(f"{data['date']}: {data['listed']} listed, {data['ready']} ready, {len(data['signals'])} signals, {len(parts)} messages.")
    if args.dry_run:
        print("Dry-run: no Telegram send or state change.")
        return
    if parts:
        sent = deliver(args.state,data,telegram_sender(),persist)
        print(f"Telegram accepted {sent} new messages; previous successful parts deduplicated.")

if __name__ == "__main__":
    main()

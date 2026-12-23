"""Targeted TPEx research repair. Never writes production archive or progress."""
import argparse
import hashlib
import json
import re
import sys
import time
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DAY = "2025-04-07"
MONTH = "2025-04"
MARKET = "上櫃"
CHIP = f"data/v12/chips/{MONTH}.json"
QUOTE = f"data/v12/quotes/{MONTH}.json"
BASE_CHIP = "80a3d0d9bf2c074c8b3d8f0ddfb7f96ae52c28cd"
BASE_QUOTE = "48be34ead132ae82bd95a6dfa305757c11783941"
DAILY = "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade"
LEGACY = "https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php"

def blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()

def read(path):
    return json.loads(path.read_bytes())

def write(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def new_output(repo, out):
    repo, out = Path(repo).resolve(), Path(out).resolve()
    if out == repo or repo in out.parents:
        raise ValueError("Output must be outside the source repository")
    out.mkdir(parents=True, exist_ok=False)
    return out

def valid(rows):
    return isinstance(rows, dict) and all(
        isinstance(k, str) and re.fullmatch(r"[1-9]\d{3}", k)
        and isinstance(v, list) and len(v) == 5
        and all(type(n) is int and n in (-1, 0, 1) for n in v)
        for k, v in rows.items())

def coverage(rows, targets):
    return len(rows.keys() & targets)

def merge(rows, proposed, targets):
    if not valid(rows) or not valid(proposed):
        raise ValueError("Invalid direction row")
    # Reject conflict as a batch; never silently overwrite archived signs.
    conflicts = sorted(k for k in rows.keys() & proposed.keys() if rows[k] != proposed[k])
    if conflicts:
        raise ValueError(f"Overlapping direction conflict: {conflicts[:10]}")
    return {**rows, **{k: v for k, v in proposed.items() if k in targets}}

def inputs(repo):
    p = (repo / CHIP).read_bytes()
    q = (repo / QUOTE).read_bytes()
    if blob(p) != BASE_CHIP or blob(q) != BASE_QUOTE:
        raise ValueError("Audit baseline changed; use pinned commit, do not auto-repin")
    month = json.loads(p)
    quotes = json.loads(q)[DAY]
    targets = {r[0] for r in quotes if len(r) == 8 and r[2] == MARKET}
    rows = month[DAY][MARKET]
    if not valid(rows) or len(targets) != 845 or coverage(rows, targets) != 519:
        raise ValueError("Unexpected audited baseline")
    return month, targets, rows

def shape(obj):
    if not isinstance(obj, dict):
        return {"type": type(obj).__name__}
    tables = obj.get("tables") or [{"data": obj.get("aaData", obj.get("data", []))}]
    return {"topKeys": sorted(obj), "tables": [
        {"rowWidths": dict(Counter(str(len(r)) for r in t.get("data", []) if isinstance(r, list))),
         "rows": len(t.get("data", [])), "metadataKeys": sorted(t.keys() - {"data"})}
        for t in tables if isinstance(t, dict) and isinstance(t.get("data", []), list)]}

def request(url, timeout):
    time.sleep(2)
    req = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    with urlopen(req, timeout=timeout) as response:
        return response.read()

def run(repo, out, online=False, limit=20, offline=(), prior=None, fetch=request):
    repo = Path(repo).resolve()
    month, targets, base = inputs(repo)
    # Reuse the repository's accounting/date verification. No inferred zero rows.
    sys.path.insert(0, str(repo))
    from backfill_context_v10 import parse_otc_history, parse_otc_legacy
    rows = dict(base)
    attempts = []
    tried = set()
    if prior:
        p = Path(prior)
        info = read(p / "audit.json")
        raw = (p / f"{MONTH}.json").read_bytes()
        if info["baseChipBlob"] != BASE_CHIP or info["baseQuoteBlob"] != BASE_QUOTE or blob(raw) != info["candidateBlob"]:
            raise ValueError("Prior candidate hashes do not match")
        candidate = json.loads(raw)
        others = dict(candidate)
        old_day = dict(others[DAY]); old_day[MARKET] = base; others[DAY] = old_day
        if others != month or not base.keys() <= candidate[DAY][MARKET].keys():
            raise ValueError("Prior candidate modified unrelated records")
        rows = merge(rows, candidate[DAY][MARKET], targets)
        attempts = info["attempts"][:]
        tried = set(info["queriedSymbols"])
    out = new_output(repo, out)
    def receive(label, parser, raw, symbol=None):
        nonlocal rows
        entry = {"source": label, "symbol": symbol, "before": coverage(rows, targets)}
        try:
            entry["payloadSha256"] = hashlib.sha256(raw).hexdigest()
            obj = json.loads(raw.decode("utf-8-sig"))
            entry["shape"] = shape(obj)
            proposed = parser(obj, DAY)
            entry["parsedRows"] = len(proposed)
            entry["matchedRows"] = coverage(proposed, targets)
            if symbol and symbol not in proposed:
                entry["status"] = "target-not-returned; missing remains unknown"
            else:
                # In a per-symbol request only accept the specifically requested record.
                if symbol:
                    merge(rows, proposed, targets)  # reject contradictory overlap even in bulk response
                    proposed = {symbol: proposed[symbol]}
                rows = merge(rows, proposed, targets)
                entry["status"] = "added" if coverage(rows, targets) > entry["before"] else "no-gain"
        except Exception as exc:
            entry.update(status="rejected", error=f"{type(exc).__name__}: {exc}"[:300])
        entry["after"] = coverage(rows, targets)
        attempts.append(entry)
    def query(label, parser, url, symbol=None):
        try:
            receive(label, parser, fetch(url, 12), symbol)
        except Exception as exc:
            attempts.append({"source": label, "symbol": symbol,
                             "status": "request-failed", "error": f"{type(exc).__name__}: {exc}"[:300],
                             "before": coverage(rows, targets), "after": coverage(rows, targets)})
    for parser_name, path in offline:
        parser = {"daily": parse_otc_history, "legacy": parse_otc_legacy}[parser_name]
        receive(f"operator-supplied:{parser_name}:{Path(path).name}", parser, Path(path).read_bytes())
    if online:
        if not 1 <= limit <= 50:
            raise ValueError("limit must be 1..50")
        def daily(dt, symbol=""):
            return DAILY + "?" + urlencode({"type": "Daily", "sect": "EW", "date": dt, "id": symbol, "response": "json"})
        query("daily-ROC", parse_otc_history, daily("114/04/07"))
        query("daily-Gregorian", parse_otc_history, daily("2025/04/07"))
        query("legacy", parse_otc_legacy, LEGACY + "?" + urlencode({"l":"zh-tw","o":"json","se":"EW","t":"D","d":"114/04/07","s":"0,asc"}))
        # Probe bounded batches; id may be ignored by server, no result is assumed.
        missing = sorted(targets - rows.keys() - tried)
        for symbol in missing[:limit]:
            if coverage(rows, targets) >= max(100, (len(targets)*7+9)//10):
                break
            query("daily-ROC-symbol-probe", parse_otc_history, daily("114/04/07", symbol), symbol)
            # Retry transient network failure in a separately scheduled batch, not immediately.
            if attempts[-1]["status"] != "request-failed":
                tried.add(symbol)
    month[DAY][MARKET] = rows
    raw = json.dumps(month, ensure_ascii=False, separators=(",", ":")).encode()
    # Always save exact original too; output path cannot be production.
    (out / f"{MONTH}.original.json").write_bytes((repo / CHIP).read_bytes())
    (out / f"{MONTH}.json").write_bytes(raw)
    count = coverage(rows, targets)
    goal = max(100, (len(targets)*7+9)//10)
    result = {"date": DAY, "market": MARKET, "baseChipBlob": BASE_CHIP, "baseQuoteBlob": BASE_QUOTE,
              "candidateBlob": blob(raw), "matchedBefore": 519, "matchedAfter": count,
              "quotes": len(targets), "thresholdRows": goal, "adequate": count >= goal,
              "coveragePct": round(count*100/len(targets), 2), "added": sorted(rows.keys()-base.keys()),
              "unknown": sorted(targets-rows.keys()), "queriedSymbols": sorted(tried),
              "attempts": attempts, "researchOnly": True, "notProductionComplete": True}
    write(out / "audit.json", result)
    print(f"TPEx {DAY}: 519 -> {count}/{len(targets)}, goal {goal}; research only")
    return result

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--online", action="store_true", help="Read official public endpoints; no workflow/Telegram")
    p.add_argument("--limit", type=int, default=20, help="Max additional individual queries per batch (1..50)")
    p.add_argument("--official-json", nargs=2, metavar=("daily|legacy", "FILE"), action="append", default=[])
    p.add_argument("--prior", type=Path, help="Previous independent output; creates new output, never overwrites")
    args = p.parse_args()
    run(args.repo,args.out,args.online,args.limit,args.official_json,args.prior)

if __name__ == "__main__":
    main()

"""Incremental historical research archive, independent of production data.

Run from the repository root. The existing exchange download/parser is reused.
No production file is changed, no credential is required, no deployment occurs.
"""
import argparse
import json
import sys
import os
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_history as exchange

def read_month(folder, ym):
    path = folder / f"{ym}.json"
    if path.exists():
        raw = json.loads(path.read_text(encoding="utf-8"))
        if raw.get("version") != 3 or not isinstance(raw.get("days"), dict):
            raise ValueError(f"Invalid archive: {path}")
        return raw
    return {"version": 3, "days": {}, "closed": []}

def write_month(folder, ym, raw):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{ym}.json"
    temp = folder / f"{ym}.tmp"
    temp.write_text(json.dumps(raw, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temp, path)

def date_range(start, end):
    d = end
    while d >= start:
        if d.weekday() < 5:
            yield d.isoformat()
        d -= timedelta(days=1)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--start", required=True, type=date.fromisoformat)
    p.add_argument("--end", required=True, type=date.fromisoformat)
    p.add_argument("--archive", type=Path, default=Path("data/research/v05"))
    p.add_argument("--seed", type=Path, default=Path("data/v03/history.json"))
    p.add_argument("--max-new-days", type=int, default=10)
    args = p.parse_args()
    today = datetime.now(ZoneInfo("Asia/Taipei")).date()
    if args.end < args.start or args.end > today or not 0 <= args.max_new_days <= 30:
        p.error("Invalid date range or batch size (0–30).")
    if (args.end - args.start).days > 1600:
        p.error("Archive range limited to 1600 calendar days per invocation.")
    desired = set(date_range(args.start, args.end))
    # Load and seed existing official snapshots. Preserve the archive on later runs.
    months = {ym: read_month(args.archive, ym) for ym in sorted({ds[:7] for ds in desired})}
    if args.seed.exists():
        seed = json.loads(args.seed.read_text(encoding="utf-8"))
        if seed.get("version") != 3 or not isinstance(seed.get("days"), dict):
            raise ValueError("Seed format is not V0.3.")
        changed = set()
        for ds, rows in seed["days"].items():
            if ds in desired and ds not in months[ds[:7]]["days"] and isinstance(rows,list) and rows:
                months[ds[:7]]["days"][ds] = rows
                months[ds[:7]]["closed"] = [x for x in months[ds[:7]]["closed"] if x != ds]
                changed.add(ds[:7])
        for ds in seed.get("closed", []):
            if ds in desired and ds not in months[ds[:7]]["days"] and ds not in months[ds[:7]]["closed"]:
                months[ds[:7]]["closed"].append(ds)
                changed.add(ds[:7])
        for ym in changed:
            write_month(args.archive, ym, months[ym])
    requests = 0
    for ds in sorted(desired, reverse=True):
        raw = months[ds[:7]]
        if ds in raw["days"] or ds in raw["closed"]:
            continue
        if requests >= args.max_new_days:
            break
        day = date.fromisoformat(ds)
        # Skip today's unfinished session; the existing provider updates after close.
        if day == today:
            continue
        try:
            tw = exchange.parse(exchange.download("上市", day), "上市", day)
            ot = exchange.parse(exchange.download("上櫃", day), "上櫃", day)
            if bool(tw) != bool(ot):
                raise RuntimeError("Inconsistent market responses; date not recorded")
            if tw:
                raw["days"][ds] = tw + ot
                print(ds, len(tw), len(ot), flush=True)
            else:
                raw["closed"].append(ds)
                print(ds, "verified closed", flush=True)
            write_month(args.archive, ds[:7], raw)
            requests += 1
        except Exception as exc:
            print(f"{ds} stopped; prior progress is saved: {exc}", file=sys.stderr)
            raise
    covered = {d for raw in months.values() for d in raw["days"] if d in desired}
    closed = {d for raw in months.values() for d in raw["closed"] if d in desired}
    print(json.dumps({"trading_days": len(covered), "verified_closed":len(closed),
                      "unverified_weekdays":len(desired-covered-closed),
                      "archive":str(args.archive)},ensure_ascii=False))
if __name__ == "__main__":
    main()

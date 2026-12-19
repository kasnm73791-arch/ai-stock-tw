#!/usr/bin/env bash
# Bounded one-off research job. Does not write to main or deploy Pages.
set -euo pipefail
root="$PWD"
archive="$root/archive-work/data/research/v05"
start="2023-09-01"
end="2026-12-18"
mkdir -p "$archive"
git -C archive-work config user.name "github-actions[bot]"
git -C archive-work config user.email "41898282+github-actions[bot]@users.noreply.github.com"
save_progress(){
 git -C archive-work add data/research/v05
 if ! git -C archive-work diff --cached --quiet; then
   git -C archive-work commit -m "V0.5 checkpoint: historical prices"
   git -C archive-work push origin HEAD:refs/heads/v05-history-archive
 fi
}
failures=0
for batch in $(seq 1 65); do
 echo "Archive batch $batch (up to 15 missing weekdays)"
 set +e
 python -u scripts/backfill_v05.py --start "$start" --end "$end" --archive "$archive" --max-new-days 15 2>&1 | tee /tmp/v05-archive-progress.log
 status=${PIPESTATUS[0]}
 set -e
 python - "$archive" "$start" "$end" "$status" <<'PY'
import datetime,json,pathlib,sys
folder=pathlib.Path(sys.argv[1]); start,end=map(datetime.date.fromisoformat,sys.argv[2:4])
trading=set(); closed=set()
for p in folder.glob("????-??.json"):
 x=json.loads(p.read_text()); trading.update(x.get("days",{}));closed.update(x.get("closed",[]))
wanted=set();d=start
while d<=end:
 if d.weekday()<5:wanted.add(d.isoformat())
 d+=datetime.timedelta(days=1)
missing=wanted-trading-closed
out={"start":start.isoformat(),"end":end.isoformat(),"trading_days":len(wanted&trading),"verified_closed":len(wanted&closed),"unverified_weekdays":len(missing),"last_batch_status":int(sys.argv[4]),"updated_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"state":"complete" if not missing else "backfilling"}
(folder/"status.json").write_text(json.dumps(out,ensure_ascii=False,indent=2))
print(json.dumps(out,ensure_ascii=False),flush=True)
PY
 save_progress
 missing=$(python -c 'import json,sys;print(json.load(open(sys.argv[1]))["unverified_weekdays"])' "$archive/status.json")
 if [ "$missing" = "0" ]; then
   echo "Verified historical archive complete"
   node --max-old-space-size=4096 scripts/backtest_v05.cjs "$archive" "$archive/report.json" > /tmp/v05-archive-report.log
   save_progress
   exit 0
 fi
 if [ "$status" != "0" ]; then
   failures=$((failures+1))
   if [ "$failures" -ge 3 ]; then echo "Source failed three consecutive batches; checkpoint retained."; exit 1; fi
   sleep 120
 else
   failures=0
   sleep 30
 fi
done
echo "Batch limit reached; checkpoints retained. Re-run to resume."
exit 1

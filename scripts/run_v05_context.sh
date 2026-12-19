#!/usr/bin/env bash
# Bounded research context collection; commits exclusively to context-data branch.
set -euo pipefail
root="$PWD"
history="$root/data/v03/history.json"
if [ -f "$root/price-work/data/research/v05/status.json" ]; then
  history="$root/price-work/data/research/v05"
fi
archive="$root/context-work/data/research/v05-context"
output="$root/context-work/data/v05/context.json"
mkdir -p "$archive" "$(dirname "$output")"
git -C context-work config user.name "github-actions[bot]"
git -C context-work config user.email "41898282+github-actions[bot]@users.noreply.github.com"
save(){
 git -C context-work add data/research/v05-context data/v05
 if ! git -C context-work diff --cached --quiet; then
  git -C context-work commit -m "V0.5 dated official context checkpoint"
  git -C context-work push origin HEAD:refs/heads/v05-context-data
 fi
}
failures=0
for batch in $(seq 1 18); do
 echo "Context batch $batch"
 extra=()
 batch_size=8
 if [ "$batch" = "1" ]; then batch_size=1; else extra+=(--skip-sector); fi
 set +e
 python -u scripts/collect_v05_context.py --history "$history" --archive "$archive" --output "$output" --max-new-days "$batch_size" "${extra[@]}"
 status=$?
 set -e
 test -f "$archive/context-status.json" && save
 if [ "$status" = "0" ]; then
  failures=0
  remaining=$(python -c 'import json,sys; print(json.load(open(sys.argv[1]))["remaining"])' "$archive/context-status.json")
  if [ "$remaining" = "0" ]; then
    echo "Context complete for available price dates."
    report_history="$root/data/v03/history.json"
    if [ -f "$root/price-work/data/research/v05/status.json" ] && [ "$(python -c 'import json,sys; print(json.load(open(sys.argv[1]))["unverified_weekdays"])' "$root/price-work/data/research/v05/status.json")" = "0" ]; then
      report_history="$history"
    fi
    node --max-old-space-size=4096 scripts/backtest_v05.cjs "$report_history" "$archive/context-report.json" "$archive" >/tmp/v05-context-report.log
    save
    exit 0
  fi
  sleep 25
 else
  failures=$((failures+1))
  if [ "$failures" -ge 3 ]; then echo "Source error: verified checkpoints retained, incomplete entries are not used."; exit 1; fi
  sleep 90
 fi
done
echo "Batch limit reached; verified checkpoints retained. Re-run to resume."

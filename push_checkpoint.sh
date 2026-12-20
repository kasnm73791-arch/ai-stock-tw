#!/usr/bin/env bash
# Save only the commit already staged by the caller. Preserve other tracked edits.
# No force push, hard reset, or conflict resolution by data deletion.
set -euo pipefail
for attempt in 1 2 3; do
  if [[ -n "$(git diff --name-only --diff-filter=U)" ]]; then
    echo "::error::Unresolved checkpoint conflict; refusing to push." >&2
    exit 1
  fi
  if git pull --rebase --autostash origin main; then
    # Git can report success after an autostash conflict. Never push that state.
    if [[ -n "$(git diff --name-only --diff-filter=U)" ]]; then
      echo "::error::Autostash conflict; edits retained, manual review required." >&2
      exit 1
    fi
    if git push origin HEAD:main; then
      exit 0
    fi
  else
    if [[ -d "$(git rev-parse --git-path rebase-merge)" || -d "$(git rev-parse --git-path rebase-apply)" || -n "$(git diff --name-only --diff-filter=U)" ]]; then
      echo "::error::Checkpoint rebase conflict; retained for review, refusing to overwrite remote data." >&2
      exit 1
    fi
  fi
  if [[ "$attempt" != 3 ]]; then
    echo "Checkpoint synchronization attempt $attempt failed; retrying." >&2
    sleep "$((attempt * 5))"
  fi
done
echo "::error::Checkpoint synchronization failed after three attempts." >&2
exit 1

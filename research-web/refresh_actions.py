"""Research-only adapter: reuse the original official downloader, with rolling end date.
Never modifies data/v37/actions.json or production progress.
"""
import json, sys, tempfile
from pathlib import Path
from datetime import date, timedelta
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import update_actions_v37 as source
history = json.loads(Path("data/v03/history.json").read_text())
assert history.get("complete") and len(history["days"]) == 160
end = max(history["days"])
start = min("2024-12-18", end) if end <= "2026-12-18" else max("2024-12-18", (date.fromisoformat(end)-timedelta(days=730)).isoformat())
with tempfile.TemporaryDirectory() as temp:
    source.PROGRESS = Path(temp) / "progress.json"
    source.PROGRESS.write_text(json.dumps({"start": start, "end": end}))
    source.OUT = Path("data/research-web/actions-current.json")
    source.main()

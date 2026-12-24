"""Validate the official rolling archive before it is visible to the dashboards."""
import os
import shutil
import tempfile
from pathlib import Path
from refresh_actions_safe import load, refresh

def main():
    repo = Path.cwd()
    target = repo / "data/research-web/actions-current.json"
    target.unlink(missing_ok=True)
    day = os.environ.get("EXPECTED_SESSION") or max(load(repo/"data/v03/history.json")["days"])
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "candidate"
        try:
            audit = refresh(repo, day, stage)
            print("Validated official coverage:", audit["validation"])
            draft = target.with_suffix(".tmp")
            shutil.copyfile(stage / target.name, draft)
            draft.replace(target)
        finally:
            if (stage / "audit.json").is_file():
                report = load(stage / "audit.json")
                print("Actions audit", day, report.get("ok"), report.get("error", ""))
                for item in report["attempts"]:
                    print(item["url"].split("?")[0], item["attempt"], item.get("payloadSha256", item.get("error")))

if __name__ == "__main__":
    main()

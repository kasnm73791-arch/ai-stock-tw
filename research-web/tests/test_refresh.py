import json
import shutil
import tempfile
import unittest
import hashlib
import ssl
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
import refresh_actions_safe as repair

HERE = Path(__file__).parent
F = json.loads((HERE / "fixture.json").read_text())
END = "2026-12-23"
NEW = {"date": END, "id": "上市:TEST", "source": "TWSE TWT49U",
       "previous": 100, "reference": 99, "factor": 0.99, "type": "息"}
LABELS = dict(zip(("TWT49U","exDailyQ","TWTAUU","TWTB8U","revivt","pvChgRslt"),
                  repair.SOURCES.values()))

class Scenario(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        shutil.copyfile(HERE.parents[1] / "update_actions_v37.py", self.repo / "update_actions_v37.py")
        d = date.fromisoformat(END)
        # Synthetic dates, sufficient to exercise the unchanged 160-session contract.
        days = {(d - timedelta(days=i)).isoformat(): [] for i in range(158)}
        days.pop("2026-12-19"); days.pop("2026-12-20")
        for i in range(158,162):
            days[(d-timedelta(days=i)).isoformat()] = []
        self.put("data/v03/history.json", {"complete": True, "days": days})
        self.put("data/v40/live.json", {"complete": True, "date": END})
        self.put("data/v37/actions.json", F["baseline"])
        self.put("research-web/engine/baseline-actions.json", F["baseline"])
        for j in F["journals"]:
            self.put("data/research-web/journal/" + j["date"] + ".json", j)
        self.put("data/v62/latest.json", {"date": "2026-12-22", "historical": {"fullPnl": 13941.478977667866}})
        self.put("data/v62/status.json", {"ok": False})
        self.out = self.root / "candidate"
        self.counter = Counter()
        self.events = F["baseline"]["rows"] + [a for j in F["journals"] for a in j["actions"]] + [NEW]
    def put(self, name, v):
        p = self.repo / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
    def hashes(self):
        return {str(p.relative_to(self.repo)): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in self.repo.rglob("*") if p.is_file()}
    def fake(self, url, timeout, *, fails=0, cert=False, empty=False, change=False, journal_change=False):
        endpoint = urlsplit(url).path.rsplit("/", 1)[-1]
        self.counter[endpoint] += 1
        if endpoint == "revivt":
            if cert:
                raise URLError(ssl.SSLCertVerificationError("certificate rejected"))
            if self.counter[endpoint] <= fails:
                raise HTTPError(url, 525, "edge handshake error", {}, None)
        label = LABELS[endpoint]
        rr = [dict(r) for r in self.events if r["source"] == label]
        if empty and endpoint == "revivt":
            rr = []
        if change and endpoint == "revivt":
            rr[0]["reference"] += 0.01
        if journal_change and endpoint == "TWT49U":
            next(r for r in rr if r["date"] == "2026-12-22")["reference"] += 0.01
        with_type = any(r["type"] is not None for r in rr)
        fields = ["日期", "股票代號", "停止前收盤價", "參考價"]
        if with_type:
            fields.append("權/息")
        data = [[r["date"], r["id"].split(":")[1], r["previous"], r["reference"]]
                + ([r["type"]] if with_type else []) for r in rr]
        return {"fields": fields, "data": data}
    def run_case(self, **kwargs):
        before = self.hashes()
        try:
            return repair.refresh(self.repo, END, self.out,
                                  fetch=lambda u,t: self.fake(u,t,**kwargs), sleep=lambda _: None)
        finally:
            self.assertEqual(before, self.hashes(), "source checkout changed")
    def blocked(self, pattern, **kwargs):
        with self.assertRaisesRegex(repair.Rejected, pattern):
            self.run_case(**kwargs)
        self.assertFalse((self.out / "actions-current.json").exists())
        self.assertFalse(repair.load(self.out / "audit.json")["ok"])
    def test_525_then_success(self):
        result = self.run_case(fails=1)
        self.assertTrue(result["ok"])
        self.assertEqual(self.counter["revivt"], 2)
        self.assertEqual(result["validation"]["newActions"], 1)
        self.assertEqual(repair.load(self.out/"actions-current.json")["end"], END)
    def test_525_persistent(self):
        self.blocked("incomplete", fails=4)
        self.assertEqual(self.counter["revivt"], 4)
        self.assertEqual(repair.load(self.out/"audit.json")["sources"]["tpex_reduction"]["state"], "error")
    def test_certificate_error_no_retry(self):
        self.blocked("incomplete", cert=True)
        self.assertEqual(self.counter["revivt"], 1)
    def test_zero_rows_blocked(self):
        self.blocked("incomplete", empty=True)
    def test_historical_correction_blocked(self):
        self.blocked("historical action overlap changed", change=True)
    def test_journal_correction_blocked(self):
        self.blocked("archived corporate actions changed", journal_change=True)
    def test_date_regression_blocked(self):
        self.put("data/v40/live.json", {"complete": True, "date": "2026-12-22"})
        self.blocked("date mismatch")
        self.assertEqual(sum(self.counter.values()), 0)
    def test_output_inside_repo_blocked(self):
        with self.assertRaisesRegex(repair.Rejected, "outside"):
            repair.refresh(self.repo, END, self.repo/"output")
        self.assertFalse((self.repo/"output").exists())
    def test_upstream_changed_blocked(self):
        with (self.repo/"update_actions_v37.py").open("a") as f:
            f.write("\n# changed")
        self.blocked("downloader changed")
        self.assertEqual(sum(self.counter.values()),0)
    def test_duplicate_action_blocked(self):
        self.events.append({**NEW, "source": "TWSE TWTAUU", "type": None})
        self.blocked("duplicate action")
    def test_budget_expired(self):
        with self.assertRaisesRegex(repair.Rejected, "budget exhausted"):
            repair.retry_fetch("https://www.tpex.org.tw/www/zh-tw/bulletin/revivt", [], 0,
                               fetch=lambda *_: self.fail("unexpected request"), clock=lambda: 0)
    def test_original_failure_reproduction(self):
        # Exact pinned original downloader, one 525, no retry. No production writes.
        import importlib.util
        spec=importlib.util.spec_from_file_location("origin", self.repo/"update_actions_v37.py")
        mod=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.PROGRESS=self.root/"progress.json"
        repair.write(mod.PROGRESS, {"start":"2024-12-23", "end": END})
        mod.OUT=self.root/"old.json"
        mod.fetch=lambda u:self.fake(u,45,fails=1)
        mod.main()
        self.assertFalse(repair.load(mod.OUT)["complete"])
        self.assertEqual(self.counter["revivt"],1)

if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
"""Staged V6.2 corporate action downloader with historical overlap checks.
Output MUST be a new directory outside the source checkout. Never deploys.
"""
import argparse
import hashlib
import http.client
import importlib.util
import json
import math
import ssl
import sys
import tempfile
import time
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

PIN = "85807adfab92d240344bf5d9262c035bde33451b"
SOURCES = {
    "twse": "TWSE TWT49U", "tpex": "TPEx exDailyQ",
    "twse_reduction": "TWSE TWTAUU", "twse_par": "TWSE TWTB8U",
    "tpex_reduction": "TPEx revivt", "tpex_par": "TPEx pvChgRslt",
}
RETRY_CODES = {408, 429, 500, 502, 503, 504, 520, 522, 524, 525, 526}
# 526 is retried only as an HTTP edge response, not a local certificate error.
DELAYS = (5, 15, 30)

class Rejected(RuntimeError):
    pass

def require(ok, message):
    if not ok:
        raise Rejected(message)

def load(path):
    return json.loads(path.read_text(encoding="utf-8"))

def write(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)

def git_blob(path):
    b = path.read_bytes()
    return hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()

def official_fetch(url, timeout):
    req = Request(url, headers={"User-Agent": "ai-stock-tw research/3.5 (official public data)",
                                "Accept": "application/json"})
    # Keep default TLS verification: no unverified context, no HTTP downgrade.
    with urlopen(req, timeout=timeout) as response:
        require(urlsplit(response.geturl()).scheme == "https", "non-HTTPS response")
        require(urlsplit(response.geturl()).hostname == urlsplit(url).hostname, "official origin changed")
        return json.loads(response.read().decode("utf-8-sig"))

def retriable(exc):
    if isinstance(exc, HTTPError):
        return exc.code in RETRY_CODES
    if isinstance(exc, ssl.SSLCertVerificationError):
        return False
    if isinstance(exc, URLError):
        return not isinstance(exc.reason, ssl.SSLCertVerificationError)
    return isinstance(exc, (TimeoutError, ConnectionError, http.client.IncompleteRead))

def retry_fetch(url, audit, deadline, fetch=official_fetch, sleep=time.sleep, clock=time.monotonic):
    endpoint = urlsplit(url)
    require(endpoint.scheme == "https" and endpoint.hostname in {"www.twse.com.tw", "www.tpex.org.tw"},
            "unexpected official URL")
    for attempt in range(1, 5):
        remaining = deadline - clock()
        require(remaining > 0, "overall download budget exhausted")
        entry = {"url": url, "attempt": attempt}
        try:
            result = fetch(url, min(45, remaining))
            require(isinstance(result, dict), "official source is not a JSON object")
            entry["result"] = "response"
            entry["payloadSha256"] = hashlib.sha256(
                json.dumps(result, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest()
            audit.append(entry)
            return result
        except Exception as exc:
            entry.update(result="error", error=type(exc).__name__ + ": " + str(exc))
            audit.append(entry)
            if attempt == 4 or not retriable(exc):
                raise
            delay = DELAYS[attempt - 1]
            if deadline - clock() <= delay:
                raise Rejected("overall download budget exhausted before retry") from exc
            print("Retry", attempt, endpoint.path, entry["error"], flush=True)
            sleep(delay)
    raise Rejected("unreachable retry state")

def iso(s):
    require(isinstance(s, str) and date.fromisoformat(s).isoformat() == s, "invalid ISO date")
    return s

def bounds(repo, expected):
    history = load(repo / "data/v03/history.json")
    live = load(repo / "data/v40/live.json")
    require(history.get("complete") is True and len(history.get("days", {})) == 160,
            "incomplete 160-session history")
    dates = sorted(iso(d) for d in history["days"])
    end = dates[-1]
    require(end == iso(expected), "requested day does not equal latest history")
    require(live.get("complete") is True and live.get("date") == end, "V4.0 / OHLC date mismatch")
    # Exact current adapter date-window formula; not a change to strategy history.
    start = min("2024-12-18", end) if end <= "2026-12-18" else max(
        "2024-12-18", (date.fromisoformat(end) - timedelta(days=730)).isoformat())
    return start, end, dates

def signature(rows):
    # JSON numeric 34 and 34.0 are equivalent, as in the Node generator.
    return sorted((tuple(r[k] for k in (
        "date", "id", "source", "previous", "reference", "factor", "type"
    )) for r in rows), key=lambda x: x[:3])

def validate(candidate, start, end, dates, baseline, journals):
    require(candidate.get("complete") is True, "one or more official sources incomplete")
    require(candidate.get("start") == start and candidate.get("end") == end,
            "candidate date window mismatch")
    status = candidate.get("status", {})
    require(set(status) == set(SOURCES), "six-source status mismatch")
    counts = Counter()
    keys = set()
    rows = candidate.get("rows", [])
    for r in rows:
        d = iso(r["date"])
        require(start <= d <= end, "corporate action outside requested date window")
        require(r["source"] in SOURCES.values(), "unknown official source")
        require(r["id"].startswith(("上市:", "上櫃:")) and r["id"].split(":", 1)[1],
                "invalid security id")
        p, q, f = r["previous"], r["reference"], r["factor"]
        require(all(isinstance(x, (float, int)) and math.isfinite(x) and x > 0 for x in (p, q, f))
                and f < 50 and math.isclose(f, q / p, rel_tol=1e-12), "invalid adjustment factor")
        key = (d, r["id"])
        require(key not in keys, "duplicate action date/security: " + str(key))
        keys.add(key)
        counts[r["source"]] += 1
    for key, label in SOURCES.items():
        s = status[key]
        require(s.get("state") == "ok" and s.get("source") == label and
                isinstance(s.get("rows"), int) and s["rows"] >= counts[label] > 0,
                "source failed or empty: " + label)
    # Additional conservative checks: do not silently amend prior history.
    require(baseline.get("complete") is True, "original action baseline incomplete")
    frozen_end = iso(baseline["end"])
    require(iso(baseline["start"]) <= start <= end and frozen_end <= end, "baseline coverage mismatch")
    window = lambda r: start <= r["date"] <= frozen_end
    require(signature(r for r in baseline["rows"] if window(r)) ==
            signature(r for r in rows if window(r)), "historical action overlap changed; manual review required")
    last = frozen_end
    old = []
    for j in sorted(journals, key=lambda j: j["date"]):
        d = iso(j["date"])
        require(last < d <= end and (d < dates[0] or d in dates), "journal date mismatch")
        require(all(last < iso(a["date"]) <= d for a in j["actions"]), "journal action date mismatch")
        old.extend(j["actions"])
        last = d
    require(last in dates and start <= last, "journal gap or coverage mismatch")
    require([j["date"] for j in journals if j["date"] >= dates[0]] == [d for d in dates if frozen_end < d <= last],
            "archived trading sessions not consecutive")
    require(signature(a for a in old if a["date"] >= start) ==
            signature(a for a in rows if frozen_end < a["date"] <= last),
            "archived corporate actions changed; manual review required")
    return {"requested": end, "start": start, "lastArchivedDay": last,
            "sourceCounts": dict(counts), "newActions": sum(a["date"] > last for a in rows)}

def refresh(repo, expected, output, fetch=official_fetch, sleep=time.sleep, clock=time.monotonic, budget=360):
    repo, output = Path(repo).resolve(), Path(output).resolve()
    require(not output.is_relative_to(repo), "output must be outside repository")
    output.mkdir(parents=True, exist_ok=False)
    audit = {"requested": expected, "ok": False, "attempts": [], "upstreamBlob": PIN}
    try:
        script = repo / "update_actions_v37.py"
        require(git_blob(script) == PIN, "upstream downloader changed; re-audit before using")
        start, end, dates = bounds(repo, expected)
        baseline = load(repo / "research-web/engine/baseline-actions.json")
        journals = []
        for p in sorted((repo / "data/research-web/journal").glob("????-??-??.json")):
            j = load(p)
            require(j.get("date") == p.stem, "journal filename/date mismatch")
            if j["date"] > baseline["end"]:
                journals.append(j)
        # Load only pinned downloader code; never change its source, progress or output.
        sys.dont_write_bytecode = True
        spec = importlib.util.spec_from_file_location("pinned_actions", script)
        source = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(source)
        deadline = clock() + budget
        def wrapped(url):
            q = parse_qs(urlsplit(url).query)
            normalize = lambda v: v.replace("/", "").replace("-", "")
            require(normalize(q["startDate"][0]) == normalize(start) and
                    normalize(q["endDate"][0]) == normalize(end), "official query date mismatch")
            return retry_fetch(url, audit["attempts"], deadline, fetch, sleep, clock)
        with tempfile.TemporaryDirectory() as tmp:
            source.PROGRESS = Path(tmp) / "progress.json"
            write(source.PROGRESS, {"start": start, "end": end})
            source.OUT = Path(tmp) / "actions.json"
            source.fetch = wrapped
            source.main()
            candidate = load(source.OUT)
        audit["sources"] = candidate["status"]
        audit["candidateRows"] = len(candidate["rows"])
        audit["validation"] = validate(candidate, start, end, dates, baseline, journals)
        write(output / "actions-current.json", candidate)
        audit["ok"] = True
        return audit
    except Exception as exc:
        audit["error"] = type(exc).__name__ + ": " + str(exc)
        raise
    finally:
        write(output / "audit.json", audit)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--repo", required=True, type=Path)
    p.add_argument("--expected-date", required=True)
    p.add_argument("--output", required=True, type=Path)
    args = p.parse_args()
    try:
        result = refresh(args.repo, args.expected_date, args.output)
        print("Validated research candidate:", result["validation"])
        return 0
    except Exception as exc:
        print("BLOCKED:", exc, file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())

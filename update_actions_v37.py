"""Fetch official TWSE/TPEx ex-right/ex-dividend reference prices for V3.7.

The file is an auditable price-adjustment input, not a trading signal. A failed or schema-changed
source is recorded as incomplete and must block formal V3.7 deployment.
"""
import json
import re
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

OUT = Path("data/v37/actions.json")
PROGRESS = Path("data/v12/progress.json")


def fetch(url):
    req = Request(url, headers={"User-Agent": "ai-stock-tw research/3.5 (official public data)"})
    with urlopen(req, timeout=45) as response:
        return json.loads(response.read().decode("utf-8-sig"))


def iso_day(value):
    text = str(value or "").strip().replace("年", "/").replace("月", "/").replace("日", "")
    parts = re.findall(r"\d+", text)
    if len(parts) == 1 and len(parts[0]) in (7, 8):
        token = parts[0]
        if len(token) == 7:
            parts = [token[:3], token[3:5], token[5:]]
        else:
            parts = [token[:4], token[4:6], token[6:]]
    if len(parts) < 3:
        return None
    y, m, d = map(int, parts[:3])
    if y < 1911:
        y += 1911
    try:
        return date(y, m, d).isoformat()
    except ValueError:
        return None


def number(value):
    try:
        return float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def find_field(fields, names):
    for name in names:
        for i, field in enumerate(fields):
            if name in str(field).replace(" ", ""):
                return i
    return None


def parse(payload, market, source):
    if isinstance(payload.get("tables"), list) and payload["tables"]:
        table = payload["tables"][0]
        fields, data = table.get("fields", []), table.get("data", [])
    else:
        fields, data = payload.get("fields", []), payload.get("data", [])
    if not fields or not isinstance(data, list):
        raise RuntimeError("official response has no fields/data")
    di = find_field(fields, ["除權息日期", "資料日期", "日期"])
    ci = find_field(fields, ["股票代號", "證券代號", "代號"])
    pi = find_field(fields, ["除權息前收盤價", "收盤價格", "收盤價"])
    ri = find_field(fields, ["除權息參考價", "減除股利參考價", "參考價"])
    ti = find_field(fields, ["權/息", "權息", "類別"])
    if None in (di, ci, pi, ri):
        raise RuntimeError("official corporate-action schema is missing required columns")
    rows = []
    for raw in data:
        if not isinstance(raw, list) or max(di, ci, pi, ri) >= len(raw):
            continue
        day, code, previous, reference = iso_day(raw[di]), str(raw[ci]).strip(), number(raw[pi]), number(raw[ri])
        if not day or not code or not previous or not reference or previous <= 0 or reference <= 0:
            continue
        factor = reference / previous
        if not 0 < factor < 50:
            continue
        rows.append({"date": day, "id": f"{market}:{code}", "previous": previous, "reference": reference,
                     "factor": factor, "type": str(raw[ti]).strip() if ti is not None and ti < len(raw) else None,
                     "source": source})
    return rows


def main():
    progress = json.loads(PROGRESS.read_text(encoding="utf-8")) if PROGRESS.exists() else {}
    end = progress.get("end") or date.today().isoformat()
    start = progress.get("start") or (date.fromisoformat(end) - timedelta(days=800)).isoformat()
    ymd = lambda value: value.replace("-", "")
    sources = {
        "twse": ("上市", "TWSE TWT49U", "https://www.twse.com.tw/rwd/zh/exRight/TWT49U?" + urlencode({"startDate": ymd(start), "endDate": ymd(end), "response": "json"})),
        "tpex": ("上櫃", "TPEx exDailyQ", "https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?" + urlencode({"startDate": start.replace("-", "/"), "endDate": end.replace("-", "/"), "response": "json"})),
        "twse_reduction": ("上市", "TWSE TWTAUU", "https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?" + urlencode({"startDate": ymd(start), "endDate": ymd(end), "response": "json"})),
        "twse_par": ("上市", "TWSE TWTB8U", "https://www.twse.com.tw/rwd/zh/change/TWTB8U?" + urlencode({"startDate": ymd(start), "endDate": ymd(end), "response": "json"})),
        "tpex_reduction": ("上櫃", "TPEx revivt", "https://www.tpex.org.tw/www/zh-tw/bulletin/revivt?" + urlencode({"startDate": start.replace("-", "/"), "endDate": end.replace("-", "/"), "response": "json"})),
        "tpex_par": ("上櫃", "TPEx pvChgRslt", "https://www.tpex.org.tw/www/zh-tw/bulletin/pvChgRslt?" + urlencode({"startDate": start.replace("-", "/"), "endDate": end.replace("-", "/"), "response": "json"})),
    }
    rows, status = [], {}
    for key, (market, label, url) in sources.items():
        try:
            parsed = parse(fetch(url), market, label)
            if not parsed:
                raise RuntimeError("official source returned zero usable rows")
            rows.extend(parsed)
            status[key] = {"state": "ok", "rows": len(parsed), "source": label}
        except Exception as exc:
            status[key] = {"state": "error", "rows": 0, "source": label, "error": str(exc)}
    unique = {(x["date"], x["id"], x["source"]): x for x in rows}
    output = {"engineVersion": 35, "start": start, "end": end,
              "complete": all(x["state"] == "ok" for x in status.values()),
              "status": status, "rows": sorted(unique.values(), key=lambda x: (x["date"], x["id"], x["source"])),
              "method": "官方除權息、減資及面額變更之參考價／停止前收盤價比率；只調整OHLC，不以資料缺漏冒充完整。歷史產業分類仍需另行完整驗證。"}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    temp = OUT.with_suffix(".tmp")
    temp.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(OUT)
    print("V3.7 official actions", output["complete"], len(output["rows"]), status)


if __name__ == "__main__":
    main()

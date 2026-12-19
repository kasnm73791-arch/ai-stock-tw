import json
import re
import time
import math
import os
from datetime import datetime, timedelta, date, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode

PATH = Path("data/v03/history.json")
TARGET = 160

URLS = {
    "上市": "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX",
    "上櫃": "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes"
}

ALIASES = {
    "code": ["證券代號", "股票代號", "代號"],
    "name": ["證券名稱", "股票名稱", "名稱"],
    "open": ["開盤價", "開盤"],
    "high": ["最高價", "最高"],
    "low": ["最低價", "最低"],
    "close": ["收盤價", "收盤"],
    "volume": ["成交股數", "成交量(股)"]
}

def iso(value):
    s = re.sub(r"\D", "", str(value or ""))
    if len(s) == 7:
        s = str(int(s[:3]) + 1911) + s[3:]
    try:
        return datetime.strptime(s, "%Y%m%d").date().isoformat()
    except ValueError:
        return None

def number(value):
    try:
        n = float(str(value).replace(",", "").strip())
        return n if math.isfinite(n) else None
    except (ValueError, TypeError):
        return None

def download(market, day):
    if market == "上市":
        params = {
            "response": "json",
            "date": day.strftime("%Y%m%d"),
            "type": "ALLBUT0999"
        }
    else:
        params = {
            "response": "json",
            "date": day.strftime("%Y/%m/%d"),
            "l": "zh-tw",
            "s": "0,asc,0",
            "o": "json"
        }

    url = URLS[market] + "?" + urlencode(params)
    time.sleep(3)

    req = Request(url, headers={
        "User-Agent": "Mozilla/5.0",
        "Accept": "application/json"
    })

    with urlopen(req, timeout=60) as response:
        return json.loads(
            response.read().decode("utf-8-sig")
        )

def parse(obj, market, day):
    expected = day.isoformat()
    message = str(obj.get("stat", "")) + str(
        obj.get("message", "")
    )

    if any(s in message for s in [
        "沒有符合條件", "查無資料",
        "無交易資料", "無資料", "尚無資料"
    ]):
        return []

    reported = iso(obj.get("date"))
    if reported and reported != expected:
        raise RuntimeError("回應日期不符：" + reported)

    tables = list(obj.get("tables", []) or [])

    for key, fields in obj.items():
        if re.fullmatch(r"fields\d*", key):
            suffix = key[6:]
            tables.append({
                "fields": fields,
                "data": obj.get("data" + suffix, []),
                "title": obj.get("title" + suffix, "")
            })

    rows = {}
    found = False

    for table in tables:
        fields = [
            re.sub(r"\s+", "", str(f))
            for f in table.get("fields", [])
        ]

        idx = {}

        for key, names in ALIASES.items():
            for name in names:
                if name in fields:
                    idx[key] = fields.index(name)
                    break

        if len(idx) != len(ALIASES):
            continue

        found = True

        lines = table.get("data") or []

        if not lines:
            continue

        table_date = iso(table.get("date"))

        if not table_date:
            match = re.search(
                r"(\d{3,4})年\s*(\d{1,2})月\s*(\d{1,2})日",
                str(table.get("title", ""))
            )
            if match:
                y, m, d = map(int, match.groups())
                table_date = date(
                    y + 1911 if y < 1911 else y,
                    m, d
                ).isoformat()

        if table_date and table_date != expected:
            raise RuntimeError("表格日期不符")

        if not (reported or table_date):
            raise RuntimeError("無法確認行情日期")

        for line in lines:
            if len(line) <= max(idx.values()):
                continue

            code = str(line[idx["code"]]).strip()
            name = str(line[idx["name"]]).strip()

            if not re.fullmatch(r"[1-9]\d{3}", code):
                continue

            values = [
                number(line[idx[k]])
                for k in [
                    "open", "high", "low", "close", "volume"
                ]
            ]

            if None in values:
                continue

            o, h, l, c, v = values

            if min(o, h, l, c, v) <= 0:
                continue

            if not l <= min(o, c) <= max(o, c) <= h:
                continue

            rows[code] = [
                code, name, market, o, h, l, c, int(v)
            ]

    if not rows:
        if found:
            valid = [
                t for t in tables
                if any(
                    a in (t.get("fields") or [])
                    for a in ALIASES["code"]
                )
            ]
            if valid and all(not t.get("data") for t in valid):
                return []

        raise RuntimeError(
            f"{market} {day} 無法確認行情或休市"
        )

    minimum = 500 if market == "上市" else 350

    if len(rows) < minimum:
        raise RuntimeError(
            f"{market} {day} 資料筆數異常"
        )

    return sorted(rows.values())

def save(days, closed, complete):
    dates = sorted(days)[-TARGET:]

    output = {
        "version": 3,
        "complete": complete,
        "target": TARGET,
        "updated_at": datetime.now(
            timezone.utc
        ).isoformat(),
        "columns": [
            "symbol", "name", "market",
            "open", "high", "low", "close", "volume"
        ],
        "days": {d: days[d] for d in dates},
        "closed": sorted(closed)
    }

    PATH.parent.mkdir(parents=True, exist_ok=True)

    temp = PATH.with_suffix(".tmp")
    temp.write_text(
        json.dumps(
            output,
            ensure_ascii=False,
            separators=(",", ":")
        ),
        encoding="utf-8"
    )
    os.replace(temp, PATH)

def main():
    old = {}

    if PATH.exists():
        old = json.loads(
            PATH.read_text(encoding="utf-8")
        )

    days = old.get("days", {})
    closed = set(old.get("closed", []))
    # Reuse already verified annual and five-year archive rows if available.
    from datetime import timedelta as _td
    cutoff=(datetime.now(ZoneInfo("Asia/Taipei")).date()-_td(days=270)).isoformat()
    annual=Path("data/v11/history.json")
    if annual.exists():
        cached=json.loads(annual.read_text(encoding="utf-8"))
        for ds,rows in cached.get("days",{}).items():
            if ds>=cutoff:days.setdefault(ds,rows)
        closed.update(d for d in cached.get("closed",[]) if d>=cutoff)
    archived=Path("data/v12/quotes")
    if archived.exists():
        for f in archived.glob("*.json"):
            if f.stem>=cutoff[:7]:
                for ds,rows in json.loads(f.read_text(encoding="utf-8")).items():
                    if ds>=cutoff:days.setdefault(ds,rows)

    now = datetime.now(ZoneInfo("Asia/Taipei"))

    day = now.date()

    if now.hour < 18:
        day -= timedelta(days=1)

    closed = {
        d for d in closed
        if d < (
            now.date() - timedelta(days=7)
        ).isoformat()
    }

    selected = []
    modified = False

    try:
        for _ in range(280):
            ds = day.isoformat()

            if day.weekday() < 5:

                if ds not in days and ds not in closed:

                    tw = parse(
                        download("上市", day),
                        "上市", day
                    )

                    ot = parse(
                        download("上櫃", day),
                        "上櫃", day
                    )

                    if bool(tw) != bool(ot):
                        raise RuntimeError(
                            f"{ds} 兩市場資料不一致"
                        )

                    if tw:
                        days[ds] = tw + ot

                        print(
                            f"{ds}: 上市 {len(tw)}, "
                            f"上櫃 {len(ot)}",
                            flush=True
                        )

                    else:
                        closed.add(ds)
                        print(f"{ds}: 休市", flush=True)

                    modified = True

                if ds in days:
                    selected.append(ds)

                    if len(selected) >= TARGET:
                        break

            day -= timedelta(days=1)

        if len(selected) != TARGET:
            raise RuntimeError(
                "歷史交易日不足 160 日"
            )

        final = {d: days[d] for d in selected}

        save(final, closed, True)

        print(
            f"COMPLETE {len(final)} trading days, "
            f"{sum(len(v) for v in final.values())} rows",
            flush=True
        )

    except Exception:
        if modified:
            save(days, closed, False)
            print("CHECKPOINT SAVED", flush=True)
        raise

if __name__ == "__main__":
    main()

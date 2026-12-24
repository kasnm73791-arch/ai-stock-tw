"""Read-only Top 10 follow-up. Never writes to the scanner or an order book."""
import datetime as dt
import json
import math
import os
import re
from pathlib import Path
from zoneinfo import ZoneInfo


def step(state, days, bars, top):
    """Advance exactly one confirmed trading session. First entry is day zero."""
    if state['date'] != days[-2] or len(top) != len(set(top)) or len(top) > 10:
        raise ValueError('Nonadjacent date or duplicate ranking')
    slots = state['watch']
    for key in list(slots):
        if len(days) - 1 - days.index(slots[key]['start']) > 20:
            del slots[key]
    for rank, key in enumerate(top, 1):
        if key not in state['top'] and key not in slots:
            price = bars[-1][key][6]
            slots[key] = dict(start=days[-1], rank=rank, first=price, peak=price, dip=False)
    alerts = []
    for key, w in slots.items():
        age = len(days) - 1 - days.index(w['start'])
        if not age or key not in bars[-1]:
            continue
        row = bars[-1][key]
        price = row[6]
        w['peak'] = max(w['peak'], price)
        pullback = price <= w['peak'] * .97
        window = [q.get(key) for q in bars[-21:]]
        if (len(window) != 21 or not all(window) or
                any(abs(b[6] / a[6] - 1) > .20 for a, b in zip(window, window[1:]))):
            w['dip'] |= pullback
            continue
        high = max(b[4] for b in window[:-1])
        previous = window[-2][4]
        ma5 = sum(b[6] / 5 for b in window[-5:])
        ma20 = sum(b[6] / 20 for b in window[-20:])
        turnover = sum(b[6] * b[7] / 20 for b in window[-20:])
        breakout = price > high
        recovery = w['dip'] and price > previous and price > ma5
        if breakout or recovery:
            w['dip'] = False
            if key not in top and price >= 10 and price >= ma20 and turnover >= 30_000_000:
                alerts.append(dict(id=key, name=row[1], age=age, price=price, start=w['start'],
                                   rank=w['rank'], first=w['first'], high=high, ma5=ma5,
                                   previous=previous, kind='突破' if breakout else '再轉強'))
        elif pullback:
            w['dip'] = True
    state.update(date=days[-1], top=list(top))
    return sorted(alerts, key=lambda x: (x['kind'] != '突破', x['rank'], x['age'], x['id']))


def history(hist):
    """The rolling V03 archive is also the exchange session calendar."""
    if hist.get('complete') is not True or len(hist['days']) != 160:
        raise ValueError('Incomplete rolling history')
    days = sorted(hist['days'])
    if any(dt.date.fromisoformat(d).isoformat() != d for d in days):
        raise ValueError('Invalid session dates')
    closed = set(hist['closed'])
    calendar = set(days)
    d = dt.date.fromisoformat(days[0])
    while d.isoformat() <= days[-1]:
        if d.weekday() < 5 and d.isoformat() not in calendar and d.isoformat() not in closed:
            raise ValueError('Trading calendar gap ' + d.isoformat())
        d += dt.timedelta(days=1)
    bars = []
    for day in days:
        if dt.date.fromisoformat(day).weekday() >= 5 or day in closed:
            raise ValueError('Conflicting trading calendar ' + day)
        daily = {}
        for row in hist['days'][day]:
            if not isinstance(row, list) or len(row) != 8:
                continue
            code, name, market, o, h, low, p, v = row
            if (market not in ('上市', '上櫃') or not isinstance(name, str)
                    or not isinstance(code, str) or not re.fullmatch('[1-9][0-9]{3}', code)
                    or not all(type(n) in (int, float) and math.isfinite(n) for n in row[3:])
                    or v <= 0 or not 0 < low <= min(o, p) or h < max(o, p)):
                continue
            daily.setdefault(market + ':' + code, row)
        if any(sum(k.startswith(m + ':') for k in daily) < 500 for m in ('上市', '上櫃')):
            raise ValueError('Missing market coverage ' + day)
        bars.append(daily)
    return days, bars


def replay(bars):
    """V3.7 raw scanner, used only to bridge skipped sessions and verify the live list."""
    if len(bars) < 121:
        raise ValueError('Not enough data to recover missed ranking')
    scores = []
    for key, b in bars[-1].items():
        p = b[6]
        if p < 10:
            continue
        a = [q.get(key) for q in bars[-121:]]
        if not all(a) or p <= a[0][6] or p <= sum(x[6] / 60 for x in a[-60:]):
            continue
        if (sum(x[6] * x[7] / 20 for x in a[-20:]) < 30_000_000 or
                any(abs(y[6] / x[6] - 1) > .20 for x, y in zip(a, a[1:]))):
            continue
        mom = sum(math.log(r[6] / r[3]) for r in a[-60:])
        if mom > 0:
            scores.append((-math.expm1(mom), key))
    return [key for _, key in sorted(scores)[:10]]


def confirmed(root, day, bars):
    top = None
    for folder, version in [('v37m', 37), ('v40', 40)]:
        src = json.loads((root / 'data' / folder / 'live.json').read_text())
        if (src.get('complete') is not True or src.get('engineVersion') != version
                or src.get('date') != day or src.get('total', 0) < 500):
            raise ValueError('Unsynchronized momentum snapshot')
        ids = [r['id'] for r in src['picks']]
        if (len(ids) > 10 or len(set(ids)) != len(ids) or (top is not None and top != ids)
                or any(r['id'] not in bars[-1] or r['p'] != bars[-1][r['id']][6]
                       for r in src['picks'])):
            raise ValueError('Inconsistent momentum snapshot')
        top = ids
    if replay(bars) != top:
        raise ValueError('Momentum archive and daily rankings disagree')
    return top


def messages(day, alerts):
    header = '🔔 動能 Top 10 掉榜追蹤｜' + day + ' 盤後'
    footer = '\n\n僅供觀察，不影響原榜單及交易規則。'
    parts = []
    body = header
    for a in alerts:
        name = ' '.join(a['name'].split())[:24]
        label = a['id'].split(':')[1] + ' ' + name
        if a['kind'] == '突破':
            detail = f"🚀 突破｜前 20 日最高 {a['high']:g} 元"
        else:
            detail = (f"📈 回檔再轉強｜站上昨高 {a['previous']:g} 元"
                      f"及 5 日均線 {a['ma5']:.2f} 元")
        block = (f"\n\n{label}　收盤 {a['price']:g} 元\n{detail}\n"
                 f"{a['start']} 第 {a['rank']} 名入榜，當時 {a['first']:g} 元"
                 f"｜第 {a['age']}/20 日")
        if len((body + block + footer).encode('utf-16-le')) > 8192:
            parts.append(body + footer)
            body = header
        body += block
    if body != header:
        parts.append(body + footer)
    return parts


def deliver(path, state, save, send):
    """One durable reservation per chunk. Unknown delivery never auto-replays."""
    failed = False
    for index, part in enumerate(state.get('outbox', [])):
        if part['status'] not in ('ready', 'rejected'):
            continue
        if not os.environ.get('TELEGRAM_BOT_TOKEN') or not os.environ.get('TELEGRAM_CHAT_ID'):
            raise RuntimeError('Missing Telegram configuration')
        part['status'] = state['receipts'][state['date']]['chunks'][index] = 'reserved'
        save(path, state)
        outcome = send(part['text'])
        if outcome not in ('sent', 'rejected', 'uncertain'):
            outcome = 'uncertain'
        part['status'] = state['receipts'][state['date']]['chunks'][index] = outcome
        save(path, state)
        failed |= outcome != 'sent'
    if failed:
        raise RuntimeError('Check watch20 delivery receipts before retrying')


def main(root, path, save, send, now=None):
    path = path.with_name('watch20.json')
    initial = not path.exists()
    seed = Path(__file__).with_name('watch20-seed.json')
    state = json.loads((seed if initial else path).read_text())
    if state.get('version') != 1:
        raise ValueError('Unknown watch20 state version')
    hist = json.loads((root / 'data/v03/history.json').read_text())
    now = now or dt.datetime.now(ZoneInfo('Asia/Taipei'))
    latest = max(hist['days'])
    today = now.date().isoformat()
    if (hist.get('complete') is not True or latest > today or
            (latest == today and now.hour < 14) or latest < state['date']):
        print('Watch20 waiting for complete closing data')
        return
    if not initial and latest == state['date'] and not any(
            x['status'] in ('ready', 'rejected') for x in state.get('outbox', [])):
        print('Watch20 already processed', latest)
        return
    days, bars = history(hist)
    top = confirmed(root, latest, bars)
    if latest == state['date']:
        if top != state['top']:
            raise ValueError('Watch20 checkpoint mismatch')
        if initial:
            save(path, state)
            print('Watch20 initialized without historical alerts', latest, len(state['watch']))
        else:
            deliver(path, state, save, send)
        return
    # Bridge missed sessions for continuity, but never send stale historical signals.
    start = days.index(state['date']) + 1
    for i in range(start, len(days)):
        ranking = top if i == len(days)-1 else replay(bars[:i+1])
        alerts = step(state, days[:i+1], bars[:i+1], ranking)
    state['outbox'] = [{'text': part, 'status': 'ready'} for part in messages(latest, alerts)]
    state['receipts'][latest] = {'signals': [a['id'] for a in alerts],
                                 'watchCount': len(state['watch']),
                                 'chunks': ['ready'] * len(state['outbox'])}
    print('Watch20', latest, 'active', len(state['watch']), 'alerts', len(alerts))
    if not state['outbox']:
        save(path, state)
        return
    deliver(path, state, save, send)

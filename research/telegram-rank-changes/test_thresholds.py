import datetime as dt
import unittest

from watch20 import step


ID = "上市:1234"
DATES = [(dt.date(2026, 3, 2) + dt.timedelta(days=i)).isoformat()
         for i in range(60) if i % 7 < 5]


def bar(p, volume=1_000_000):
    return {ID: ["1234", "測試", "上市", p, p * 1.01, p * .99, p, volume]}


class WatchThresholds(unittest.TestCase):
    def start(self, price=100, volume=1_000_000):
        self.bars = [bar(price, volume) for _ in range(21)]
        self.state = {
            "version": 1, "date": DATES[20], "top": [ID], "receipts": {},
            "watch": {ID: {"start": DATES[20], "rank": 1, "first": price,
                           "peak": price, "dip": False}}
        }

    def advance(self, price, ranked=False):
        self.bars.append({} if price is None else bar(price))
        alerts = step(self.state, DATES[:len(self.bars)], self.bars, [ID] if ranked else [])
        return [(a["id"], a["kind"], a["age"]) for a in alerts]

    def test_recovery_after_three_percent_dip(self):
        self.start()
        self.assertEqual(self.advance(97), [])
        self.assertEqual(self.advance(100), [(ID, "再轉強", 2)])

    def test_independent_breakout_requires_strictly_higher_close(self):
        self.start()
        self.assertEqual(self.advance(101), [])
        self.assertEqual(self.advance(103), [(ID, "突破", 2)])

    def test_ranked_breakout_suppressed(self):
        self.start()
        self.assertEqual(self.advance(102, ranked=True), [])

    def test_turnover_and_price_filters(self):
        self.start(volume=100_000)
        self.assertEqual(self.advance(102), [])
        self.start(price=8, volume=10_000_000)
        self.assertEqual(self.advance(8.5), [])

    def test_reentry_does_not_renew_window(self):
        self.start()
        self.assertEqual(self.advance(100), [])
        self.assertEqual(self.advance(100, ranked=True), [])
        self.assertEqual(self.advance(102), [(ID, "突破", 3)])

    def test_day_twenty_included_then_expires(self):
        self.start()
        for _ in range(19):
            self.assertEqual(self.advance(100), [])
        self.assertEqual(self.advance(102), [(ID, "突破", 20)])
        self.assertEqual(self.advance(105), [])
        self.assertNotIn(ID, self.state["watch"])

    def test_missing_quote_blocks_signal(self):
        self.start()
        self.assertEqual(self.advance(None), [])
        self.assertEqual(self.advance(102), [])


if __name__ == "__main__":
    unittest.main()

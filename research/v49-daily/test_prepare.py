import datetime as dt
import unittest
from prepare import *
class Test(unittest.TestCase):
    def test_date(self):
        self.assertEqual(expected_date(dt.datetime(2026,12,22,17)), "2026-12-21")
        self.assertEqual(expected_date(dt.datetime(2026,12,22,18)), "2026-12-22")
    def test_quotes(self):
        q=[["1234","a","上市",1,2,1,2,100],["4567","b","上櫃",1,2,1,2,100]]
        self.assertEqual(validate_rows(q,{"上市":1,"上櫃":1}),{"上市:1234","上櫃:4567"})
        for bad in [q[:1],q+q[:1],[q[0],q[1][:6]+[0,100]]]:
            with self.assertRaises(Pending):validate_rows(bad,{"上市":1,"上櫃":1})
    def test_actions_blocks_stale(self):
        with self.assertRaises(Pending):validate_actions({"complete":False},"2026-12-21",{"rows":[]})
        with self.assertRaises(Pending):validate_actions({"complete":True,"start":CUTOFF,"end":CUTOFF},"2026-12-21",{"rows":[]})
    def test_calendar_rejects_wrong_year(self):
        with self.assertRaises(Pending):load_calendar(2026,lambda x:{"stat":"ok","queryYear":2027,"data":[1]*10})
if __name__=="__main__":unittest.main()

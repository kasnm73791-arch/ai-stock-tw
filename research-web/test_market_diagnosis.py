import unittest
from datetime import date,timedelta
from market_diagnosis import parse_month, diagnose, verify_series, month_keys
from notify_market import eligible,message

def series(values):
    d=date(2024,1,1)
    out={}
    for p in values:
        while d.weekday()>=5: d+=timedelta(days=1)
        out[d.isoformat()]=p
        d+=timedelta(days=1)
    return out

class DiagnosisTest(unittest.TestCase):
    def test_two_day_confirmation_and_prefix(self):
        rows=series([100+i*.1 for i in range(300)]+[75]*20+[145]*5)
        result=diagnose(rows)
        turns=[x for x in result if x["turn"]]
        self.assertEqual(len(turns),1)
        turn=turns[0]
        ix=list(rows).index(turn["date"])
        self.assertEqual(turn["date"],list(rows)[321])
        self.assertEqual(turn["confirmedDirection"],1)
        self.assertFalse(result[-1]["turn"])
        self.assertEqual(diagnose(dict(list(rows.items())[:ix+1]))[-1],turn)
        self.assertEqual(diagnose(dict(list(rows.items())[:ix]))[-1]["confirmedDirection"],-1)
    def test_neutral_bridge(self):
        rows=series([100+i*.1 for i in range(300)]+[75]*20+[112]*5+[145]*5)
        result=diagnose(rows)
        self.assertEqual(sum(x["turn"] for x in result),1)
        self.assertTrue(any(x["confirmedDirection"]==0 for x in result))
    def test_parse_and_integrity(self):
        payload={"stat":"OK","fields":["日期","開盤指數","最高指數","最低指數","收盤指數"],"data":[["115/12/21","1","2","1","39,520.69"]]}
        self.assertEqual(parse_month(payload,"2026-12",date(2026,12,22)),{"2026-12-21":39520.69})
        with self.assertRaises(ValueError):
            parse_month(payload,"2026-11",date(2026,12,22))
        rows=series([100]*300)
        self.assertIsNone(verify_series(rows,date(2026,12,22)))
        missing=list(rows)[260];del rows[missing]
        with self.assertRaises(ValueError): verify_series(rows,date(2026,12,22),[missing])
        self.assertEqual(month_keys(date(2026,12,22))[-1],"2026-12")
    def test_notification_gate(self):
        rows=series([100+i*.1 for i in range(300)]+[75]*20+[145]*2)
        x=diagnose(rows)[-1]
        report={"ok":True,"latest":x}
        self.assertTrue(eligible(report,x["date"],{}))
        self.assertFalse(eligible(report,x["date"],{x["date"]:{"status":"reserved"}}))
        self.assertFalse(eligible(report,"2026-12-22",{}))
        self.assertFalse(eligible({**report,"ok":False},x["date"],{}))
        self.assertIn("由空轉多已確認",message(report))
        self.assertIn("不下單",message(report))
if __name__=="__main__":unittest.main()

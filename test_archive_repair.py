"""Offline tests for V3.2.1 archive repair. No fabricated data is published."""
import time
import unittest
from backfill_context_v10 import recover_otc_history, parse_otc_legacy, merge_otc_verified
from urllib.parse import urlparse,parse_qs

DAY="2025-04-07"
SYMBOLS={str(k) for k in range(1000,1845)}
SIGN=[1,1,-1,1,1]
def row(code):
    r=["0"]*24
    r[0]=code
    for i,v in {4:5,13:2,16:-2,19:-1,22:-3,23:4}.items():r[i]=str(v)
    return r
def payload(codes,date=DAY):
    return {"date":date,"tables":[{"data":[row(k) for k in codes]}]}

class ArchiveRepairTests(unittest.TestCase):
    def setUp(self):
        self.old={str(k):SIGN[:] for k in range(1000,1519)}
        self.deadline=time.monotonic()+1000
        self.logs=[]
    def test_alternative_merges_without_zero_filling(self):
        calls=[]
        def get(url):
            calls.append(url)
            query=parse_qs(urlparse(url).query)
            if query.get("date")==["114/04/07"]:return payload(self.old)
            if query.get("date")==["2025/04/07"]:return payload(str(k) for k in range(1500,1600))
            raise AssertionError("unexpected legacy request")
        result=recover_otc_history(DAY,SYMBOLS,self.old,self.deadline,get,self.logs.append)
        self.assertEqual(len(result),600)
        self.assertNotIn("1844",result)
        self.assertEqual(len(self.old),519)
        self.assertEqual(len(calls),2)
    def test_unavailable_or_wrong_date_preserves_existing(self):
        def get(url):return payload(["1600"],"2025-04-08")
        result=recover_otc_history(DAY,SYMBOLS,self.old,self.deadline,get,self.logs.append)
        self.assertEqual(result,self.old)
        self.assertEqual(len(self.logs),3)
    def test_conflicting_overlap_rejected(self):
        with self.assertRaisesRegex(ValueError,"conflict"):
            merge_otc_verified(self.old,{"1000":[0,0,0,0,0],"1600":SIGN})
        self.assertNotIn("1600",self.old)
    def test_legacy_requires_reported_date_and_accounting(self):
        with self.assertRaises(ValueError):parse_otc_legacy({"aaData":[row("1000")]},DAY)
        self.assertEqual(parse_otc_legacy({"reportDate":"114/04/07","aaData":[row("1000")]},DAY),{"1000":SIGN})
        broken=row("1000");broken[23]="999"
        with self.assertRaises(ValueError):parse_otc_legacy({"reportDate":"114/04/07","aaData":[broken]},DAY)
    def test_deadline_prevents_requests(self):
        def get(url):raise AssertionError("request outside budget")
        self.assertEqual(recover_otc_history(DAY,SYMBOLS,self.old,time.monotonic(),get,self.logs.append),self.old)
    def test_coverage_already_adequate(self):
        old={str(k):SIGN[:] for k in range(1000,1600)}
        def get(url):raise AssertionError("unnecessary request")
        self.assertEqual(recover_otc_history(DAY,SYMBOLS,old,self.deadline,get,self.logs.append),old)

if __name__=="__main__":unittest.main()

import unittest
from update_risk_v08 import parse_tw_notice_range,parse_margin_ot_report,margin_pair
class TestRepair(unittest.TestCase):
    def test_notice(self):
        start,end="2026-12-11","2026-12-20"
        obj={"stat":"OK","title":"公布注意有價證券資訊 (115年12月11日 至 115年12月20日 全部上市有價證券)","fields":["證券代號","日期","注意交易資訊"],"data":[["2412","115/12/18","test"]]}
        result,state,d,n=parse_tw_notice_range(obj,start,end,"2026-12-18",end)
        self.assertEqual((state,d,n),("ok",end,1));self.assertIn("2412",result)
        obj["data"]=[];self.assertEqual(parse_tw_notice_range(obj,start,end,"2026-12-18",end)[1],"ok")
        obj["title"]="公布注意有價證券資訊";self.assertRaises(ValueError,parse_tw_notice_range,obj,start,end,"2026-12-18",end)
    def test_margin(self):
        rows=[[str(1000+i),"test","1000","0","0","0","1200"] for i in range(100)]
        obj={"reportDate":"115/12/18","aaData":rows,"iTotalRecords":len(rows)}
        self.assertEqual(len(parse_margin_ot_report(obj,"2026-12-18")),100)
        self.assertAlmostEqual(parse_margin_ot_report(obj,"2026-12-18")["1000"],.2)
        self.assertRaises(ValueError,parse_margin_ot_report,obj,"2026-12-19")
        self.assertEqual(margin_pair("0","0"),[0,0]);self.assertIsNone(margin_pair("0","10"))
if __name__=="__main__":unittest.main()

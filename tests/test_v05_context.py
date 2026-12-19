import sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import collect_v05_context as c

DAY="2026-12-18"
def payload(fields, rows, market="上市", total=None):
    if market=="上市":
        return {"stat":"OK","date":"20261218","fields":fields,"data":rows,"total":len(rows) if total is None else total}
    return {"stat":"ok","date":"20261218","tables":[{"date":"115/12/18","fields":fields,"data":rows,"totalCount":len(rows) if total is None else total}]}
def institutional(market):
    if market=="上市":
        f=c.TW_INST_FIELDS; r=["1234","測試"]+["0"]*17
        r[4]="1,500";r[10]="-250";r[11]="10";r[18]="1,260"
    else:
        f=c.OT_INST_FIELDS;r=["1234","測試"]+["0"]*22
        r[4]="1,500";r[13]="-250";r[22]="10";r[23]="1,260"
    return f,r
class ContextTests(unittest.TestCase):
    def test_inst_both_markets(self):
        for m in c.MARKETS:
            f,r=institutional(m)
            o=c.parse_inst(payload(f,[r],m),DAY,m,{m+":1234"})
            self.assertEqual(o[m+":1234"],{"foreign":1500,"trust":-250,"dealer":10,"institutionalTotal":1260})
    def test_no_future_date_or_truncated_report(self):
        m="上櫃";f,r=institutional(m)
        for p,d in [(payload(f,[r],m),"2026-12-17"),(payload(f,[r],m,2),DAY)]:
            with self.assertRaises(ValueError):c.parse_inst(p,d,m,{m+":1234"})
    def test_no_fake_zero_or_inconsistent_total(self):
        m="上市";f,r=institutional(m)
        r[18]="999"
        with self.assertRaises(ValueError):c.parse_inst(payload(f,[r],m),DAY,m,{m+":1234"})
        r[4]="--"
        with self.assertRaises(ValueError):c.parse_inst(payload(f,[r],m),DAY,m,{m+":1234"})
        self.assertIsNone(c.integer("--"))
    def test_margin_delta_converts_lots(self):
        for m,fields,inds in [("上市",c.TW_MARGIN_FIELDS,(5,6,11,12)),("上櫃",c.OT_MARGIN_FIELDS,(2,6,10,14))]:
            row=["1234","測試"]+["0"]*(len(fields)-2)
            for i,v in zip(inds,["1,000","1,005","100","98"]):row[i]=v
            out=c.parse_margin(payload(fields,[row],m),DAY,m,{m+":1234"})[m+":1234"]
            self.assertEqual(out["marginDelta"],5000);self.assertEqual(out["shortDelta"],-2000)
    def test_sector_report_date_and_code(self):
        rows=[{"公司代號":str(1000+i),"產業別":"24","出表日期":"1151218"} for i in range(300)]
        s=c.parse_sectors(rows,"上市","2026-12-19T00:00:00+08:00")
        self.assertEqual(s["date"],DAY);self.assertEqual(s["records"]["上市:1000"],"24 半導體業")
        with self.assertRaises(ValueError):c.parse_sectors(rows,"上市","2026-12-17T00:00:00+08:00")
if __name__=="__main__":unittest.main()

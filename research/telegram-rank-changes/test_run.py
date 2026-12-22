import unittest
from run import compare,snapshot,fmt,SOURCES
def r(k,p=20): return {'id':'上市:'+k,'name':k,'p':p}
class RankTests(unittest.TestCase):
    def test_difference(self):
        add,drop,stay=compare([r('1111'),r('2222'),r('3333')],[r('3333'),r('4444'),r('1111')])
        self.assertEqual([x[1]['id'] for x in add],['上市:4444'])
        self.assertEqual([x[1]['id'] for x in drop],['上市:2222'])
        self.assertEqual([(a,b) for a,b,_ in stay],[(3,1),(1,3)])
    def test_unchanged(self):
        a,d,s=compare([r('1111')],[r('1111',25)])
        self.assertEqual((a,d),([],[])); self.assertEqual(s[0][:2],(1,1))
    def test_snapshot(self):
        data={p:{'date':'2026-12-22','engineVersion':v,'complete':True,'total':100,'picks':[r('1111')],'lists':{'swing':[r('2222'),r('1111')]}} for p,v in SOURCES.values()}
        snap=snapshot(data.__getitem__,'2026-12-22')
        self.assertEqual(snap['V3.8'][0]['id'],'上市:2222')
        with self.assertRaises(ValueError):snapshot(data.__getitem__,'2026-12-21')
        data[SOURCES['V3.7'][0]]['picks']=[r('1111'),r('1111')]
        with self.assertRaises(ValueError):snapshot(data.__getitem__,'2026-12-22')
    def test_missing_prior(self):
        self.assertIn('無法確認新進／移出',fmt('2026-12-22','2026-12-21',None,{k:[r('1111')] for k in SOURCES}))
    def test_empty(self):
        self.assertEqual(compare([],[]),([],[],[]))

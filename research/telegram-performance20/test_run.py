import unittest
from run import *
def quote(n, overrides={}):
    return {x['id']:[x['id'].split(':')[1],x['name'],x['id'].split(':')[0],overrides.get(x['id'],x['price']),max(x['price'],overrides.get(x['id'],x['price'])),min(x['price'],overrides.get(x['id'],x['price'])),overrides.get(x['id'],x['price']),100] for g in CFG['groups'].values() for x in g}
class Tests(unittest.TestCase):
    def test_frozen_base(self):
        self.assertEqual({len(x) for x in CFG['groups'].values()},{10})
        self.assertEqual(len(IDS),17)
        r=simulate({'2026-12-21':quote(1)}, {}, {})[0]
        for g in r['groups'].values(): self.assertAlmostEqual(g['pnl'],0)
    def test_next_open_and_cash(self):
        q=quote(1,{'上櫃:6690':300}); q2=quote(2,{'上櫃:6690':310})
        a,b=simulate({'2026-12-21':q,'2026-12-22':q2},{},{})
        self.assertEqual(a['groups']['V3.7']['sold'],[])
        self.assertEqual(b['groups']['V3.7']['sold'][0]['reason'],'停損')
        self.assertAlmostEqual(b['groups']['V3.7']['realized'],100000*(310/333-1))
        self.assertEqual(b['groups']['V3.7']['open'],9)
    def test_action(self):
        q=quote(1,{'上櫃:6690':333/2}); q['上櫃:6690'][3:7]=[166.5]*4
        r=simulate({'2026-12-21':q},{'2026-12-21|上櫃:6690':{'cash':0,'ratio':2}}, {})[0]
        self.assertAlmostEqual(r['groups']['V3.7']['pnl'],0)
        with self.assertRaises(ValueError): simulate({'2026-12-21':q},{},{})
    def test_profit_and_block(self):
        a=quote(1,{'上櫃:6690':380}); b=quote(2,{'上櫃:6690':340})
        r=simulate({'2026-12-21':a,'2026-12-22':b},{},{})[-1]['groups']['V3.7']
        self.assertEqual(r['sold'],[]);self.assertIn('上櫃:6690',r['blocked'])
    def test_stale_archive(self):
        self.assertFalse(valid_action_archive({'complete':True,'start':BASE,'end':BASE,'status':{}},'2026-12-21'))
if __name__=='__main__': unittest.main()

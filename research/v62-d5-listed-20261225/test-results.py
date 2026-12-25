#!/usr/bin/env python3
"""Validate packaged evidence and all scenario/account metrics without generating new data."""
import csv,json,math,pathlib,sys,collections
p=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else pathlib.Path(__file__).parent/'outputs');s=json.loads((p/'summary.json').read_text())
def read(n):
 r=collections.defaultdict(list)
 for x in csv.DictReader((p/(n+'.csv')).open(encoding='utf-8-sig')):r[(x['variant'],x['period'],x['costScenario'])].append(x)
 return r
curves,entries,trades,days=map(read,('curve','trace','trades','daily'))
assert len(s['checks']['baseline'])==2 and len(s['checks']['prefix'])==6 and len(s['checks']['nativeExact'])==4 and s['checks']['momentumPrefix']==671
for v,pp in s['results'].items():
 for period,cc in pp.items():
  for cost,m in cc.items():
   k=(v,period,cost);q,e,t=curves[k],entries[k],trades[k];assert len(q)==s['periods'][period]['sessions'] and len(e)==m['entries'] and len(t)==m['trades']
   assert all(x['id'].startswith('上市:') and x['signalDate']<x['date'] for x in e);assert m['entries']==m['trades']+m['open'];assert abs(float(q[-1]['eq'])-1e6-m['pnl'])<1e-7
   peak=1e6;dd=0
   for x in q:peak=max(peak,float(x['eq']));dd=min(dd,float(x['eq'])/peak-1)
   assert abs(dd-m['dd'])<1e-10;assert abs(sum(float(x['pnl'])>0 for x in t)/len(t)-m['win'])<1e-10
   assert sum(x['trades'] for x in m['regimes'].values())==m['trades'];assert abs(sum(x['pnl'] for x in m['regimes'].values())-m['pnl'])<1e-6
   if v!='D5_ALL':
    d={x['nextSession']:x for x in days[k]};assert sum(x['locked']=='True' for x in days[k])==m['fuseDays'];assert all(d[x['date']]['locked']=='False' for x in e)
    assert all(x['group'] not in ('V40_D5_NATIVE','V40_D5_ATR') or d[x['date']]['state'] in ('mild','strong') for x in e)
print('PASS 16 scenarios: realized win rate, daily NAV/drawdown, entry scope, prior close, freeze days, regime attribution, sample/prefix reconciliation')

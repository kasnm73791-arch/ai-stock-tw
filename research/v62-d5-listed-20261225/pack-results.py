#!/usr/bin/env python3
"""Produce auditable compact CSV evidence for every scenario from raw local output JSON."""
import csv,json,pathlib,sys
p=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else pathlib.Path(__file__).parent/'outputs')
s=json.loads((p/'summary.json').read_text());tables={k:[] for k in ('curve','trace','trades','ledger','daily','events')}
for variant,periods in s['results'].items():
 for period,costs in periods.items():
  for cost,m in costs.items():
   d=json.loads((p/f'{variant}-{period}-{cost}.json').read_text());assert d['metrics']==m
   for k,t in tables.items():
    for x in d[k]:
     t.append(dict(variant=variant,period=period,costScenario=cost,**{n:(json.dumps(v,ensure_ascii=False,separators=(',',':')) if isinstance(v,(dict,list)) else v) for n,v in x.items()}))
for k,t in tables.items():
 keys=list(dict.fromkeys(n for x in t for n in x));out=p/(k+'.csv')
 with out.open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.DictWriter(f,keys);w.writeheader();w.writerows(t)
 print(k,len(t),out.stat().st_size)

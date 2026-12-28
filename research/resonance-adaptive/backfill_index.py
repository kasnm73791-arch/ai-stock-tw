"""Extend official TWSE history for causal 252-day warmup; write only a new result file."""
import importlib.util,json,sys,time
from datetime import date
from pathlib import Path
root=Path(sys.argv[1]).resolve()
output=Path(sys.argv[2]).resolve()
spec=importlib.util.spec_from_file_location("market_diagnosis",root/"research-web/market_diagnosis.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
cache=json.loads((root/"data/research-web/market-index-cache.json").read_text())
today=date.fromisoformat(max(d for p in cache.values() for d in p))
if today<date(2026,12,28):raise ValueError("stale official index cache")
old=json.loads(output.read_text()) if output.exists() else {}
for year,month in [(2023,i) for i in range(9,13)]+[(2024,i) for i in range(1,13)]:
    key=f"{year:04d}-{month:02d}"
    if key not in old:
        old[key]=m.fetch_month(key,today)
        print(key,len(old[key]),flush=True)
        time.sleep(.45)
used={d:v for vals in {**old,**cache}.values() for d,v in vals.items()}
m.verify_series(used,today)
assert len([d for d in used if d<"2024-12-30"])>=252
output.parent.mkdir(parents=True,exist_ok=True)
output.write_text(json.dumps(old,ensure_ascii=False,separators=(",",":"))+"\n")
print("TWSE warmup",min(used),max(used),len(used))

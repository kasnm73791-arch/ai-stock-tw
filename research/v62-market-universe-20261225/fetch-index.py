import json, urllib.request, concurrent.futures, time, pathlib, datetime
months=['2023-11','2023-12']+[f'2024-{i:02d}' for i in range(1,13)]+['2025-01']
def get(m):
    url=f'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date={m.replace("-", "")}01&response=json'
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0','Accept':'application/json'}),timeout=20) as r: a=json.load(r)
            assert a['stat']=='OK' and '加權股價指數' in a['fields'][4],a.get('stat')
            result={}
            for row in a['data']:
                y,mo,d=map(int,row[0].split('/')); day=datetime.date(y+1911 if y<1911 else y,mo,d).isoformat(); assert day.startswith(m) and day not in result
                p=float(row[4].replace(',',''));assert p>0;result[day]=p
            assert len(result)>=5
            return m,result
        except Exception as e:
            if attempt==2: raise RuntimeError((m,str(e)))
            time.sleep(2)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    out=dict(pool.map(get,months))
print([(k,len(v)) for k,v in out.items()])
pathlib.Path(__file__).parent.joinpath('inputs/index-extension.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')

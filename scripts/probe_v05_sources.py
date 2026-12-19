"""Read-only diagnostic for official public endpoint layouts; no trading or deployment."""
import json, time, re, sys
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from datetime import date
DAY=date.fromisoformat(sys.argv[1])
d=DAY.strftime("%Y%m%d"); g=DAY.strftime("%Y/%m/%d"); r=f"{DAY.year-1911}/{DAY.month:02d}/{DAY.day:02d}"
sources={
 "twse_t86":("https://www.twse.com.tw/rwd/zh/fund/T86",{"response":"json","date":d,"selectType":"ALL"}),
 "twse_margin":("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN",{"response":"json","date":d,"selectType":"ALL"}),
 "tpex_inst":("https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade",{"response":"json","date":r,"type":"Daily","sect":"EW","id":""}),
 "tpex_margin":("https://www.tpex.org.tw/www/zh-tw/margin/balance",{"response":"json","date":g,"l":"zh-tw"}),
 "twse_company":("https://openapi.twse.com.tw/v1/opendata/t187ap03_L",{}),
 "tpex_company":("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",{}),
}
for name,(url,params) in sources.items():
 try:
  time.sleep(3)
  full=url+("?" + urlencode(params) if params else "")
  req=Request(full,headers={"User-Agent":"Mozilla/5.0","Accept":"application/json"})
  with urlopen(req,timeout=35) as response: obj=json.loads(response.read().decode("utf-8-sig"))
  if isinstance(obj,list):
   sample=obj[0] if obj else {}
   safe={k:v for k,v in sample.items() if k in ["出表日期","公司代號","產業別","Date","SecuritiesCompanyCode","IndustryCategory","DateOfData"]}
   print(name,json.dumps({"count":len(obj),"keys":list(sample),"selected":safe},ensure_ascii=False),flush=True)
  elif isinstance(obj,dict):
   ts=list(obj.get("tables") or [])
   for key,fields in obj.items():
    if re.fullmatch(r"fields\d*",key): ts.append({"fields":fields,"data":obj.get("data"+key[6:],[]),"title":obj.get("title"+key[6:],"")})
   data={"date":obj.get("date"),"stat":obj.get("stat"),"keys":list(obj),"tables":[{"title":t.get("title"),"date":t.get("date"),"fields":t.get("fields"),"units":t.get("unit"),"totalCount":t.get("totalCount"),"count":len(t.get("data") or []),"sample":(t.get("data") or [None])[0]} for t in ts]}
   print(name,json.dumps(data,ensure_ascii=False),flush=True)
 except Exception as exc: print(name,"ERROR",str(exc),flush=True)

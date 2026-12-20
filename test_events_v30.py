from update_events_v30 import classify,parse,parse_history,key_for
assert classify("重大損失及訂單")=="風險警示"
assert classify("簽署新訂單")=="訂單／營運"
assert classify("公告本公司更名長耀地產投資股份有限公司")=="治理／人事"
assert classify("財務主管任命")=="治理／人事"
r=[{"公司代號":"2412","發言日期":"1151218","發言時間":"160000","主旨":"營收公告"}]
a,s=parse(r+r,"上市","2026-12-20","2026-12-20T19:00:00+08:00")
assert len(a)==1 and a[0]["date"]=="2026-12-18" and s["state"]=="ok"
assert a[0]["time"]=="16:00:00"
assert parse([],"上市","2026-12-20","2026-12-20T19:00:00+08:00")[1]["state"]!="ok"
try:parse([dict(r[0],發言日期="1151221")],"上市","2026-12-20","now")
except ValueError:pass
else:raise AssertionError("future date admitted")
header="<h1>公司當日重大訊息</h1><table>"
row="<tr><td>115/12/18</td><td>16:00:00</td><td>2412</td><td>中華電</td><td>營收公告</td><td><form name='sii_fm0'></form></td></tr>"
x,st=parse_history(header+row+row+"</table>","2026-12-18","now")
assert len(x)==1 and x[0]["id"]==a[0]["id"] and st["state"]=="ok"
for bad in [header+"</table>",header+row.replace("115/12/18","115/12/10")+"</table>","FOR SECURITY REASONS"]:
 try:parse_history(bad,"2026-12-18","now")
 except ValueError:pass
 else:raise AssertionError("unverified dated report accepted")
print("V30 source schema, dates, market, dedup, empty/error and classification passed")

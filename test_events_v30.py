from update_events_v30 import classify,parse
assert classify("重大損失及訂單")=="風險警示"
assert classify("簽署新訂單")=="訂單／營運"
r=[{"公司代號":"2412","發言日期":"1151218","發言時間":"160000","主旨":"營收公告"}]
a,s=parse(r+r,"上市","2026-12-20","2026-12-20T19:00:00+08:00")
assert len(a)==1 and a[0]["date"]=="2026-12-18" and s["state"]=="ok"
assert parse([],"上市","2026-12-20","2026-12-20T19:00:00+08:00")[1]["state"]!="ok"
try:parse([dict(r[0],發言日期="1151221")],"上市","2026-12-20","now")
except ValueError:pass
else:raise AssertionError("future date admitted")
print("V30 source schema, dedup, date and classification passed")

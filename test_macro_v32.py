from update_macro_v32 import parse_csv,collect_policy
import update_macro_v32 as m,json
assert parse_csv("observation_date,VIXCLS\n2026-12-01,17.4\n2026-12-02,.\n","VIXCLS")=={"2026-12-01":17.4}
try:parse_csv("date,foo\n2026-12-01,1","DEXTAUS");raise AssertionError("must fail")
except ValueError:pass
m.fetch=lambda url:json.dumps({"count":1,"total_pages":1,"results":[{"document_number":"x","title":"Taiwan export controls","publication_date":"2026-12-01","type":"Rule","html_url":"https://www.federalregister.gov/example"}]})
events,coverage=collect_policy("2026-01-01","2026-12-18")
assert len(events)==1 and events[0]["material"] and len(coverage)==2
print("V32 official parser and scoped policy tests passed")

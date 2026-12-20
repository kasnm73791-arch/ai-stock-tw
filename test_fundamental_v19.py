from backfill_fundamental_v19 import parse_revenue,parse_quarter
def table(headers,values):
    return "<table><tr>"+"".join("<th>"+str(a)+"</th>" for a in headers)+"</tr><tr>"+"".join("<td>"+str(a)+"</td>" for a in values)+"</tr></table>"
assert parse_revenue(table([""]*10,["2330","A","1,200","900","1,000","0","0","0","0","0"]),"上市")["上市:2330"]["revYoY"]>.19
r=parse_quarter(table(["公司代號","公司名稱","營業收入","營業毛利（毛損）","營業利益（損失）","本期淨利（淨損）","基本每股盈餘（元）"],["2330","A","100","50","30","20","5"]),"上市","income")
assert r["上市:2330"]["eps"]==5 and r["上市:2330"]["op"]==30
b=parse_quarter(table(["公司代號","資產總計","負債總計","權益總計","流動資產合計","流動負債合計"],["2330","100","40","60","30","15"]),"上市","balance")
assert b["上市:2330"]["assets"]==100 and b["上市:2330"]["cl"]==15
assert not parse_quarter("<table><tr><td>服務錯誤</td></tr></table>","上市","income")
print("V1.9 historical MOPS parser fixture checks passed (not live transport validation)")

# Official general-industry format exposes BOTH parent-attributable equity and total.
b=parse_quarter(table(["公司代號","資產總計","負債總計","歸屬於母公司業主之權益合計","權益總計"],["2330","100","40","55","60"]),"上市","balance")
assert b["上市:2330"]["equity"]==60
assert not parse_quarter(table(["公司代號","資產總計","負債總計","歸屬於母公司業主之權益合計"],["2330","100","40","55"]),"上市","balance")
assert not parse_quarter(table(["公司代號","資產總計","負債總計","權益總計"],["2330","100","40","55"]),"上市","balance")
r=parse_quarter(table(["公司代號","營業收入","營業利益","歸屬於母公司業主之淨利（損）","本期淨利（淨損）","基本每股盈餘（元）"],["2330","100","20","10","12","2"]),"上市","income")
assert r["上市:2330"]["net"]==10
print("V2.1 total vs parent-only equity regression checks passed")

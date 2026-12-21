import update_actions_v37 as u


def test_parse_twse_and_tpex_shapes():
    fields = ["資料日期", "股票代號", "除權息前收盤價", "除權息參考價", "權/息"]
    row = ["115年08月10日", "5904", "720", "72", "權"]
    a = u.parse({"fields": fields, "data": [row]}, "上市", "TWSE")
    b = u.parse({"tables": [{"fields": fields, "data": [row]}]}, "上櫃", "TPEx")
    assert a[0]["date"] == "2026-08-10" and a[0]["factor"] == .1 and a[0]["id"] == "上市:5904"
    assert b[0]["id"] == "上櫃:5904"
    compact = u.parse({"tables": [{"fields": ["恢復買賣日期", "證券代號", "最後交易日之收盤價格", "恢復買賣開始參考價"], "data": [["1150810", "5904", "720", "72"]]}]}, "上櫃", "TPEx split")
    assert compact[0]["date"] == "2026-08-10" and compact[0]["factor"] == .1


if __name__ == "__main__":
    test_parse_twse_and_tpex_shapes()
    print("V3.7 official corporate-action parser passed")

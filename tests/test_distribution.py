"""Distribution days that expired (index closed 5%+ above that day's close) are left out of the counts."""
import copy, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pandas as pd
import desk_extras as X, markets as M

# prices: a 1% drop on more volume, then a rally that closes 4.9% above it, then 5.1% above it
def frame(last):
    c = [100, 101, 100, 102, 104, last]; v = [10, 10, 12, 9, 9, 8]
    return pd.DataFrame({"Close": c, "High": [x + .5 for x in c], "Low": [x - .5 for x in c], "Volume": v}, index=pd.bdate_range("2026-12-14", periods=6))
for last, live in ((104.9, 1), (105.1, 0)):
    s = X.distribution_summary(X.distribution_days(frame(last)))
    assert (s["dist_days"], s["dist_live"]) == (1, live), (last, s)

rows = lambda ex: [{"date": f"2026-12-{d:02}", "kind": "distribution", "weight": 1.0, "expired": e} for d, e in zip((7, 8, 9, 10), ex)]
ftd = {"state": "ftd", "ftd_date": "2026-11-30", "ftd_chg": 1.5, "ftd_vol_ratio": 1.3, "day0": "2026-11-20", "day0_low": 100.0}
def big(ex):
    r = rows(ex); x = {"vs_sma50": -1.0, "dist_days": 4, "dist_weighted": sum(1.0 for q in r if not q["expired"]), "dist_detail": r, "ftd": ftd}
    return M.big_picture({"spx": copy.deepcopy(x), "nasdaq": copy.deepcopy(x)})
a, b = big([False] * 4), big([True, False, False, False])
assert a["state"] == "Uptrend under pressure" and "4 distribution days since still count" in a["note"], a
assert b["state"] == "Confirmed uptrend" and "S&P 500 3 of 4" in b["note"], b
print("all passed")

"""python tests/test_ipo_watch.py: the newest issues lead the IPO watch, shells stay out."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from markets import ipo_watch, is_shell

old = [{"sym": f"N{i}", "ipo_sessions": 60, "rs_rank": 90 - i, "close": 20, "avg_vol50": 1e6} for i in range(30)]
new = [{"sym": "TINY", "ipo_sessions": 10, "rs_rank": None, "close": 10, "avg_vol50": 1e5},
       {"sym": "ANT", "ipo_sessions": 25, "rs_rank": None, "close": 157, "avg_vol50": 2e8}]
got = [f["sym"] for f in ipo_watch(old + new + [{"sym": "AAPL", "ipo_sessions": None, "rs_rank": 99}])]
ok = [got[:3] == ["ANT", "TINY", "N0"], len(got) == 25, "AAPL" not in got,
      all(is_shell(*x) for x in (("TBCVU", "Thunder Bridge Capital Partners V, Ltd."), ("CAES", "Cantor Equity Partners VII, Inc."))),
      not any(is_shell(*x) for x in (("ANT", "Anthropic, PBC"), ("BSP", "Bending Spoons S.p.A."), ("JMKE", "Jersey Mike's Subs Inc.")))]
print("all passed" if all(ok) else f"FAILED {ok} {got[:5]}")
sys.exit(not all(ok))

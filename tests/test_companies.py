"""python tests/test_companies.py: Yahoo's company record to one saved row in companies.record()."""
import sys
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from companies import record

T, ok = date(2026, 12, 31), True


def check(name, info, want):
    global ok
    got = record(info, T)
    want = {"at": "2026-12-31", **want}
    ok &= got == want
    print("PASS" if got == want else "FAIL", name, "" if got == want else f"got {got} want {want}")


check("full record", {"website": "https://www.okta.com", "sharesShort": 5_100_000, "shortRatio": 2.31, "sharesShortPriorMonth": 4_700_000,
                      "shortPercentOfFloat": 0.0312, "dateShortInterest": 1797292800},
      {"w": "https://www.okta.com", "ss": 5_100_000, "dc": 2.3, "sp": 4_700_000, "pf": 3.1, "d": "2026-12-15"})
check("no ratio: shares short over average volume", {"sharesShort": 900, "averageVolume": 300}, {"ss": 900, "dc": 3.0})
check("a fund has neither", {"longName": "Some ETF"}, {})
check("not a web address", {"website": "javascript:alert(1)//x.com"}, {})
check("junk numbers", {"sharesShort": float("nan"), "shortRatio": "n/a"}, {})
sys.exit(0 if ok else 1)

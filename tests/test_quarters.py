"""python tests/test_quarters.py: fourth quarters, stock splits and loss quarters in quarters.parse()."""
import sys
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from quarters import parse, split_adjust, years


def row(start, end, val, filed, accn):
    return {"start": start, "end": end, "val": val, "filed": filed, "accn": accn}


def doc(eps, ni=(), rev=()):
    return {"facts": {"us-gaap": {"EarningsPerShareDiluted": {"units": {"USD/shares": list(eps)}},
                                  "NetIncomeLoss": {"units": {"USD": list(ni)}}, "Revenues": {"units": {"USD": list(rev)}}}}}


T = date(2026, 12, 26)


def check(name, got, want):
    print("PASS" if got == want else "FAIL", name, "" if got == want else f"got {got} want {want}")
    return got == want


# a 10-for-1 split between the two filings: the change comes from the filing that restates last year
split = [row("2025-07-01", "2025-09-30", 6.0, "2025-10-20", "a"),
         row("2026-07-01", "2026-09-30", 0.9, "2026-10-20", "b"), row("2025-07-01", "2025-09-30", 0.6, "2026-10-20", "b")]
# a fourth quarter = the year less nine months; the split landed between the 10-Q and the 10-K
q4 = [row("2025-01-01", "2025-09-30", 15.0, "2025-10-20", "q"), row("2024-01-01", "2024-09-30", 10.0, "2025-10-20", "q"),
      row("2025-01-01", "2025-12-31", 2.1, "2026-02-10", "k"), row("2024-01-01", "2024-12-31", 1.3, "2026-02-10", "k")]
ni = [row("2025-01-01", "2025-09-30", 1500, "2025-10-20", "q"), row("2025-01-01", "2025-12-31", 2100, "2026-02-10", "k")]
loss = [row("2026-07-01", "2026-09-30", 0.5, "2026-10-20", "b"), row("2025-07-01", "2025-09-30", -0.2, "2026-10-20", "b")]
ok = [check("split", [r[:3] for r in parse(doc(split), T)], [["2026-09-30", 0.9, 50.0], ["2025-09-30", 0.6, None]]),
      check("fourth quarter across a split", parse(doc(q4, ni), T)[0][:3], ["2025-12-31", 0.6, 100.0]),
      check("from a loss", parse(doc(loss), T)[0][2], "loss"),
      check("fiscal year", years(doc(q4), T)[0][:3], ["2025-12-31", 2.1, 61.5]),
      check("old years after a 10-for-1", [r[1] for r in split_adjust([["a", 1.19, 600.0], ["b", 0.17, -54.8], ["c", 3.85, 122.5], ["d", 1.73, None]])],
            [1.19, 0.17, 0.39, 0.17]),
      check("no filings", parse({"facts": {}}, T), [])]
print("all passed" if all(ok) else "FAILED")
sys.exit(not all(ok))

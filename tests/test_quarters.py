"""python tests/test_quarters.py: fourth quarters, stock splits and loss quarters in quarters.parse()."""
import json
import sys
import tempfile
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from quarters import bank_revenue, growth_file, margin, parse, roe, split_adjust, years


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


def books(ni, eq0, eq1):
    at = lambda end, v: {"end": end, "val": v, "filed": "2026-02-10", "accn": "k"}   # noqa: E731
    return {"facts": {"us-gaap": {
        "NetIncomeLoss": {"units": {"USD": [row("2025-01-01", "2025-12-31", ni, "2026-02-10", "k"), row("2026-07-01", "2026-09-30", 30, "2026-10-20", "q")]}},
        "Revenues": {"units": {"USD": [row("2026-07-01", "2026-09-30", 200, "2026-10-20", "q")]}},
        "StockholdersEquity": {"units": {"USD": [at("2024-12-31", eq0), at("2025-12-31", eq1)]}}}}}


with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp) / "g.json"
    growth_file(out, {"X": {"q": [["2026-09-30", 0.9, 50.0, None, None]], "y": [], "roe": 20.0, "m": 15.0}, "Z": {"q": []}}, {"X": 1.2, "Y": 0.8}, funds={"q": ["2026-09-30"], "n": {"X": [120, 100, 90, 95]}})
    grown = json.loads(out.read_text(encoding="utf-8"))
ok = [check("split", [r[:3] for r in parse(doc(split), T)], [["2026-09-30", 0.9, 50.0], ["2025-09-30", 0.6, None]]),
      check("fourth quarter across a split", parse(doc(q4, ni), T)[0][:3], ["2025-12-31", 0.6, 100.0]),
      check("from a loss", parse(doc(loss), T)[0][2], "loss"),
      check("fiscal year", years(doc(q4), T)[0][:3], ["2025-12-31", 2.1, 61.5]),
      check("old years after a 10-for-1", [r[1] for r in split_adjust([["a", 1.19, 600.0], ["b", 0.17, -54.8], ["c", 3.85, 122.5], ["d", 1.73, None]])],
            [1.19, 0.17, 0.39, 0.17]),
      check("no filings", parse({"facts": {}}, T), []),
      check("return on equity", roe(books(120, 500, 700)), 20.0),                 # 120 over the average of 500 and 700
      check("return on equity, negative equity", roe(books(120, 500, -10)), None),
      check("margin", margin(books(120, 500, 700), "2026-09-30"), 15.0),          # 30 on 200
      check("bank sales", bank_revenue({t: {"units": {"USD": [row("2026-07-01", "2026-09-30", v, "2026-10-20", "q")]}} for t, v in
            (("InterestIncomeExpenseNet", 260), ("NoninterestIncome", 20))})["BankRevenue"]["units"]["USD"][0]["val"], 280),
      check("growth file", grown, {"cols": ["eq", "eq1", "sq", "sq1", "ey", "sy", "roe", "m", "ud", "end", "fn", "fc", "fq"], "fend": "2026-09-30", "soon": {}, "hol": [],
            "rows": {"X": [50, None, None, None, None, None, 20, 15, 1.2, "2026-09-30", 120, 20, 2], "Y": [None] * 8 + [0.8, None, None, None, None]}})]
print("all passed" if all(ok) else "FAILED")
sys.exit(not all(ok))

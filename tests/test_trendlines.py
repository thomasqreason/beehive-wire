"""Trendline Breaks cases (trendlines.py). Run: python tests/test_trendlines.py
Every misread Todd reports becomes a case here, like tests/test_patterns.py.

KEYS, Dec 17, 2026 (Todd's model case): broke a steep line Oct 6 -> Nov 19 on Dec 1, rested, set a lower high Dec 3,
and broke the flatter Oct 6 -> Dec 3 line on Dec 14. The screen must call it "near" before Dec 14, "breaking" on
Dec 14, "just broke" Dec 15-16, and drop it on Dec 17 (14% past the line: the obvious day)."""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from trendlines import DEFAULTS, classify, find_line  # noqa: E402

FAILS = 0


def check(name, ok, got=None):
    global FAILS
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else f"  (got {got})"))
    FAILS += 0 if ok else 1


def status_on(d, H, C, day):
    t = d.index(day)
    ln = find_line(H, C, t - 1, DEFAULTS)
    if not ln:
        return None, None
    lt = H[ln["a"]] + ln["slope"] * (t - ln["a"])
    return classify(C[t], lt, ln["broke"], DEFAULTS), ln


fx = json.loads((ROOT / "tests/fixtures/keys_2026-12-17.json").read_text())
d, H, C = fx["d"], np.array(fx["h"], dtype=float), np.array(fx["c"], dtype=float)
for day, want in (("2026-12-11", "near"), ("2026-12-14", "breaking"), ("2026-12-15", "just_broke"),
                  ("2026-12-16", "just_broke"), ("2026-12-17", None)):
    st, ln = status_on(d, H, C, day)
    check(f"KEYS {day}: {want}", st == want, st)
st, ln = status_on(d, H, C, "2026-12-14")
check("KEYS Dec 14 line runs Oct 6 -> Dec 3", ln and d[ln["a"]] == "2026-10-06" and d[ln["touch"]] == "2026-12-03",
      ln and (d[ln["a"]], d[ln["touch"]]))

# A steady downtrend: lower highs all the way, price never crosses -> never breaking or just broke
n = 200
x = np.arange(n)
Hs = 200 - 0.5 * x + 4 * np.abs(np.sin(x / 3))
Cs = Hs - 3
ln = find_line(Hs, Cs, n - 2, DEFAULTS)
st = classify(Cs[-1], Hs[ln["a"]] + ln["slope"] * (n - 1 - ln["a"]), ln["broke"], DEFAULTS) if ln else None
check("steady downtrend: not breaking", st not in ("breaking", "just_broke"), st)

# An uptrend at new highs: no falling line at all
Hu = 100 + 0.5 * x + 2 * np.abs(np.sin(x / 3))
check("uptrend: no line", find_line(Hu, Hu - 1, n - 2, DEFAULTS) is None)

print("all passed" if not FAILS else f"{FAILS} failed")
sys.exit(1 if FAILS else 0)

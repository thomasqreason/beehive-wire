#!/usr/bin/env python3
"""Pattern-engine tests (Dec 4, 2026).   python tests/test_patterns.py

1. Real chart: ULTA on Dec 4, 2026 must read as a cup with handle, buy point 674.14, breakout today.
2. Textbook shapes built from price paths: cup with handle, cup without handle, double bottom, flat base,
   ascending base, high tight flag — each must be found with the right pivot — and charts that must show NO base
   (a stock deep in a base, a steady downtrend).
Every miss Todd reports belongs here as a new case."""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import markets  # noqa: E402

CFG = markets.load_cfg()
FAILS = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not cond:
        FAILS.append(name)


def frame(rows):
    idx = pd.to_datetime([r[0] for r in rows])
    return pd.DataFrame({"Open": [r[1] for r in rows], "High": [r[2] for r in rows], "Low": [r[3] for r in rows],
                         "Close": [r[4] for r in rows], "Volume": [float(r[5]) for r in rows]}, index=idx)


def path(points, seed=1, noise=0.004):
    """Daily bars along straight segments between (session, price) points, with small noise."""
    rng = np.random.default_rng(seed)
    c = []
    for (i0, p0), (i1, p1) in zip(points, points[1:]):
        for i in range(i0, i1):
            c.append(p0 + (p1 - p0) * (i - i0) / (i1 - i0))
    c.append(points[-1][1])
    c = np.array(c) * (1 + rng.normal(0, noise, len(c)))
    o = np.concatenate([[c[0]], c[:-1]])
    h = np.maximum(o, c) * 1.004
    l = np.minimum(o, c) * 0.996
    idx = pd.bdate_range("2025-01-02", periods=len(c))
    return pd.DataFrame({"Open": o, "High": h, "Low": l, "Close": c, "Volume": np.full(len(c), 1e6)}, index=idx)


def run(df):
    return markets.analyze("T", df, None, CFG)


def main():
    # ── 1. ULTA, Dec 4, 2026
    fx = json.loads((ROOT / "tests" / "fixtures" / "ULTA-2026-12-04.json").read_text())
    f = run(frame(fx["rows"]))
    b = f["base"] or {}
    check("ULTA: cup with handle", b.get("kind") == "cup with handle", b.get("kind"))
    check("ULTA: buy point 674.14", b.get("buy_point") == 674.14, b.get("buy_point"))
    check("ULTA: breakout today", f["status"] == "breakout" and b.get("breakout_date") == "2026-12-04",
          f"{f['status']} {b.get('breakout_date')}")
    check("ULTA: handle low 613.30 on Nov 23", (b.get("handle") or {}).get("low") == 613.3, b.get("handle"))
    # the day before (Dec 3): same base, setting up under the handle's high
    f3 = run(frame(fx["rows"][:-1]))
    b3 = f3["base"] or {}
    check("ULTA Dec 3: same base, under 674.14", b3.get("buy_point") == 674.14 and f3["status"] in ("setting_up", "in_base"),
          f"{b3.get('kind')} {b3.get('buy_point')} {f3['status']} {f3['from_pivot']}")

    # ── 2. textbook shapes (session, price). Each starts with a 40%+ prior advance.
    lead = [(0, 30), (100, 40)]          # 100 sessions of history first, so no case reads as a new issue
    up = lead + [(160, 80)]
    cases = [
        ("cup with handle", up + [(180, 100), (215, 72), (250, 97), (257, 89), (265, 95)], 97, None),
        ("cup with handle (breakout)", up + [(180, 100), (215, 72), (250, 97), (257, 89), (265, 95), (268, 101)], 97, "breakout"),
        ("cup", up + [(180, 100), (215, 72), (252, 99)], 100, None),
        ("double bottom", up + [(180, 100), (200, 75), (215, 88), (230, 72), (250, 92)], 88, None),
        ("flat base", up + [(180, 100), (190, 91), (200, 98), (210, 92), (218, 99)], 100, None),
        ("ascending base", up + [(180, 100), (188, 88), (200, 106), (208, 94), (220, 112), (228, 99), (234, 109)], 112, None),
        ("high tight flag", lead + [(120, 42), (155, 90), (160, 95), (170, 80), (180, 92)], 95, None),
    ]
    for name, pts, pivot, want_status in cases:
        kind = name.split(" (")[0]
        f = run(path(pts, seed=len(name)))
        b = f["base"] or {}
        got = b.get("kind")
        ok_kind = got == kind
        ok_piv = b.get("pivot") is not None and abs(b["pivot"] / pivot - 1) < 0.02
        ok_st = want_status is None or f["status"] == want_status
        check(f"textbook {name}", ok_kind and ok_piv and ok_st,
              f"got {got} pivot {b.get('pivot') and round(b['pivot'], 2)} status {f['status']} alts {b.get('alts')}")

    # ── 3. no buy point
    f = run(path(up + [(180, 100), (210, 70), (225, 78)], seed=7))
    check("deep in a base: no buy point", f["base"] is None and f["status"] == "no_base", f"{f['status']} {f['base'] and f['base']['kind']}")
    f = run(path([(0, 100), (250, 45)], seed=8))
    check("downtrend: no base", f["base"] is None, f["base"] and f["base"]["kind"])

    print(f"\n{len(FAILS)} failed" if FAILS else "\nall passed")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())

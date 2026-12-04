#!/usr/bin/env python3
"""Before/after check of the base finder on the desk's real universe (Dec 4, 2026).
    python tests/compare_bases.py OLD_MARKETS_DIR
OLD_MARKETS_DIR holds the previous markets.py (and desk_extras.py). Downloads two years of daily bars for the broad
universe, runs both analyze() versions, and prints how the reads changed: pattern counts, status counts, every name
whose buy point moved, and the breakouts each version sees today."""
import importlib.util
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import markets  # noqa: E402


def load_old(d):
    sys.path.insert(0, d)
    spec = importlib.util.spec_from_file_location("markets_old", str(Path(d) / "markets.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    sys.path.remove(d)
    return m


def main():
    old = load_old(sys.argv[1])
    cfg = markets.load_cfg()
    syms = markets.broad_universe(cfg)
    cache = Path("prices.pkl")
    if cache.exists():
        import pickle
        prices = pickle.loads(cache.read_bytes())
    else:
        prices = markets.download(syms, "2y")
        import pickle
        cache.write_bytes(pickle.dumps(prices))
    rows, kinds_new, kinds_old, st_new, st_old = [], Counter(), Counter(), Counter(), Counter()
    for sym, df in prices.items():
        if sym.startswith("^") or len(df) < 30:
            continue
        try:
            a, b = old.analyze(sym, df, None, cfg), markets.analyze(sym, df, None, cfg)
        except Exception as e:  # noqa: BLE001
            print("ERR", sym, e)
            continue
        if not a or not b:
            continue
        ba, bb = a.get("base") or {}, b.get("base") or {}
        kinds_old[ba.get("kind")] += 1
        kinds_new[bb.get("kind")] += 1
        st_old[a["status"]] += 1
        st_new[b["status"]] += 1
        rows.append({"sym": sym, "close": b["close"], "old": [ba.get("kind"), ba.get("buy_point"), a["status"], a["from_pivot"]],
                     "new": [bb.get("kind"), bb.get("buy_point"), b["status"], b["from_pivot"], bb.get("pivot_date"), bb.get("alts")],
                     "from_hi52": b["from_hi52"], "dsb": b["days_since_breakout"], "q": bb.get("quality"),
                     "bo": bb.get("breakout_date")})
    print(f"\n{len(rows)} names, data through {max(r for r in [df.index[-1].date().isoformat() for df in prices.values()])}")
    print("\nPATTERNS  old:", dict(kinds_old.most_common()), "\n          new:", dict(kinds_new.most_common()))
    print("\nSTATUS    old:", dict(st_old.most_common()), "\n          new:", dict(st_new.most_common()))
    print("\nBREAKOUTS TODAY (new):")
    for r in rows:
        if r["new"][2] == "breakout":
            print(f"  {r['sym']:6} {r['new'][0]:16} bp {r['new'][1]}  {r['new'][3]:+.1f}%   old: {r['old']}")
    print("\nBREAKOUTS TODAY (old) the new read disagrees with:")
    for r in rows:
        if r["old"][2] == "breakout" and r["new"][2] != "breakout":
            print(f"  {r['sym']:6} old {r['old']}  new {r['new'][:4]}")
    print("\nSETTING UP within 5% (new):")
    for r in sorted(rows, key=lambda r: -(r["new"][3] or -99)):
        if r["new"][2] == "setting_up":
            print(f"  {r['sym']:6} {r['new'][0]:16} bp {r['new'][1]}  {r['new'][3]:+.1f}%  pivot {r['new'][4]}")
    print("\nRETEST (new):")
    for r in rows:
        if r["new"][2] == "retest":
            print(f"  {r['sym']:6} {r['new'][0]:16} bp {r['new'][1]} {r['new'][3]:+.1f}% pivot {r['new'][4]} breakout {r['bo']} ({r['dsb']} sessions) q{r['q']}  old {r['old'][:3]}")
    print("\nNO BASE but within 10% of the 52-week high:")
    for r in rows:
        if r["new"][0] is None and (r["from_hi52"] or -99) >= -10:
            print(f"  {r['sym']:6} {r['from_hi52']:+.1f}% off high  old {r['old'][:4]}")
    print("\nBUY POINT CHANGED (first 80):")
    n = 0
    for r in rows:
        if r["old"][1] != r["new"][1] and n < 80:
            n += 1
            print(f"  {r['sym']:6} old {r['old'][0]} {r['old'][1]} {r['old'][2]}  ->  new {r['new'][0]} {r['new'][1]} {r['new'][2]} {r['new'][3]}")
    import os
    from patterns import candidates
    for sym in (os.environ.get("DEBUG_SYMS") or "").split():
        df = prices.get(sym)
        if df is None:
            continue
        H, L, C = (df[k].to_numpy(dtype=float) for k in ("High", "Low", "Close"))
        t = len(C) - 1
        d = [x.date().isoformat() for x in df.index]
        print(f"\nCANDIDATES {sym} close {C[t]:.2f}")
        for x in sorted(candidates(H, L, C, t), key=lambda x: -x["quality"]):
            print(f"   {x['kind']:16} q{x['quality']:3} rim {d[x['rim']]} {H[x['rim']]:.2f} pivot {d[x['pivot_i']]} {x['pivot']:.2f} "
                  f"low {d[x['low_i']]} {x['low']:.2f} bo {d[x['breakout']] if x['breakout'] is not None else '-'} depth {x['depth']} len {x['length']}")
        print("   last 60 sessions (date H L C):", [(d[i][5:], round(H[i], 2), round(L[i], 2), round(C[i], 2)) for i in range(t - 59, t + 1)])
    Path("compare.json").write_text(json.dumps(rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""
Base pattern recognition for the Market Desk (Dec 4, 2026).

Todd's order: catch every cup with handle, double bottom, flat base, ascending base and high tight flag, and catch
the breakout at the RIGHT pivot — the handle's high or the W's middle peak, not the old high of the left side.
The old finder took the highest high in the window as the pivot and named the base by depth alone, so it read
ULTA's 40-week cup with handle (handle high 674.04, Nov 12, 2026) as a "deep cup" with a 715.07 buy point and
missed the Dec 4 earnings breakout.

How it works: every detector runs on every stock and returns candidates; each candidate carries its pivot, its
breakout (first close above the pivot, if any) and a quality score. A candidate whose breakout came before another
candidate's left-side high has been superseded by that newer base. Of the rest, the highest quality wins and the
others are kept as alternates.

templates/markets_analyze.js is a line-for-line port of this file (the quote box runs it in the browser). Change
one, change the other, and run python relay/parity_test.py and python tests/test_patterns.py.
"""
from __future__ import annotations

import numpy as np

MIN_PRIOR_UPTREND = 0.20     # a base needs an advance of 20%+ into its left-side high (when there is history to tell)
MAX_DEPTH = 0.50             # deeper than this is a broken chart, not a base


def _argmax(a, i, j):
    """Index of the first maximum of a[i:j]."""
    return int(i + np.argmax(a[i:j]))


def _argmin(a, i, j):
    return int(i + np.argmin(a[i:j]))


def _first_close_above(C, level, start, t):
    for j in range(start, t + 1):
        if C[j] > level:
            return j
    return None


def _prior_uptrend(H, L, r):
    """The advance into the high at r: H[r] over the lowest low of the 130 sessions before it. None = too little history."""
    lo = max(0, r - 130)
    if r - lo < 30:
        return None
    return float(H[r] / np.min(L[lo:r]) - 1)


def _cand(kind, rim, pivot_i, pivot, breakout, low, low_i, end, depth, quality, extra=None):
    c = {"kind": kind, "rim": int(rim), "pivot_i": int(pivot_i), "pivot": float(pivot), "breakout": breakout,
         "low": float(low), "low_i": int(low_i), "length": int(end - rim), "depth": round(float(depth) * 100, 1),
         "quality": int(round(quality))}
    if extra:
        c.update(extra)
    return c


def _rims(H, t):
    """Left-side highs to try: the highest high of several look-back windows, each ending a few sessions back."""
    out = []
    for w in (320, 200, 120, 65):
        lo = max(0, t - w)
        for k in (5, 10, 15, 25, 40, 60):
            hi = t - k
            if hi <= lo + 3:
                continue
            r = _argmax(H, lo, hi + 1)
            # a true high, not the window's first bar on the way down from a higher one
            if r > 0 and H[r] < np.max(H[max(0, r - 10):r]):
                continue
            if r not in out:
                out.append(r)
    # and every swing high: the highest high of the ten sessions either side of it
    for i in range(max(10, t - 320), t - 4):
        if H[i] >= np.max(H[i - 10:i]) and H[i] >= np.max(H[i + 1:min(t + 1, i + 11)]) and i not in out:
            out.append(i)
    return out


def _cup_family(H, L, C, t, r):
    """Flat base, cup, and cup with handle off the left-side high at r."""
    out = []
    rim_hi = float(H[r])
    b0 = _first_close_above(C, rim_hi, r + 1, t)
    end = b0 if b0 is not None else t
    if end - r < 20:
        return out
    low_i = _argmin(L, r, end + 1)
    low = float(L[low_i])
    depth = (rim_hi - low) / rim_hi
    if depth < 0.03 or depth > MAX_DEPTH:
        return out
    # no prior advance into the left side: still a base (bottoming charts break out too), but a weaker one
    weak = 20 if (_prior_uptrend(H, L, r) is not None and _prior_uptrend(H, L, r) < MIN_PRIOR_UPTREND) else 0
    if depth <= 0.15:
        out.append(_cand("flat base", r, r, rim_hi, b0, low, low_i, end, depth, 70 - weak - (5 if end - r < 25 else 0)))
        return out
    if end - r < 30:
        # 4-5 weeks and deeper than a flat base: too short for a cup, still a consolidation with a pivot
        if depth <= 0.35:
            out.append(_cand("consolidation", r, r, rim_hi, b0, low, low_i, end, depth, 55 - weak))
        return out
    deep = max(0.0, depth - 0.33) * 100 + weak
    out.append(_cand("cup", r, r, rim_hi, b0, low, low_i, end, depth, 62 - deep))
    # the handle: the right side's high (at least 5 sessions before the rim breakout, or before today), within 15% of
    # the rim, then a 3-15% drift down for 5+ sessions in the upper half of the base. Its high is the buy point.
    lim = end - 5
    if lim > low_i + 5:
        p = _argmax(H, low_i + 3, lim + 1)
        hp = float(H[p])
        if rim_hi * 0.85 <= hp < rim_hi and p > low_i + 5:
            hb = _first_close_above(C, hp, p + 1, t)
            he = hb - 1 if hb is not None else t
            hlen = (hb if hb is not None else t) - p
            if 5 <= hlen <= 35 and he > p:
                hl_i = _argmin(L, p + 1, he + 1)
                hl = float(L[hl_i])
                hdepth = (hp - hl) / hp
                # in the upper half of the base; a handle of 12% or less may dip a little lower (to 35% up the base)
                upper = hl > (rim_hi + low) / 2
                if 0.03 <= hdepth <= 0.15 and (upper or (hdepth <= 0.12 and hl > low + 0.35 * (rim_hi - low))):
                    hend = hb if hb is not None else t
                    q = 80 - deep - (5 if hdepth > 0.12 else 0) - (0 if upper else 5)
                    out.append(_cand("cup with handle", r, p, hp, hb, low, low_i, hend, depth, q,
                                     {"handle": {"high_i": p, "low_i": hl_i, "low": hl, "depth": round(hdepth * 100, 1)}}))
    return out


def _double_bottom(H, L, C, t, r):
    out = []
    rim_hi = float(H[r])
    b0 = _first_close_above(C, rim_hi, r + 1, t)
    end = b0 if b0 is not None else t
    if end - r < 35:
        return out
    i_min = _argmin(L, r, end + 1)
    low = float(L[i_min])
    depth = (rim_hi - low) / rim_hi
    if depth < 0.12 or depth > MAX_DEPTH:
        return out
    up = _prior_uptrend(H, L, r)
    deep = max(0.0, depth - 0.33) * 100 + (20 if up is not None and up < MIN_PRIOR_UPTREND else 0)
    pairs = []
    # the classic W: the second low undercuts the first
    if i_min - 10 > r + 3:
        i1 = _argmin(L, r + 3, i_min - 9)
        if L[i1] <= L[i_min] * 1.10:
            pairs.append((i1, i_min, 75))
    # an even W: the second low holds within 3% of the first
    if end - 2 > i_min + 10:
        i2 = _argmin(L, i_min + 10, end - 1)
        if L[i2] <= L[i_min] * 1.03:
            pairs.append((i_min, i2, 60))
    for i1, i2, q in pairs:
        m = _argmax(H, i1 + 1, i2)
        hm = float(H[m])
        # the middle peak rallies 8%+ and tops out in the upper half of the base, below the left-side high
        if hm / float(L[i1]) - 1 < 0.08 or hm >= rim_hi * 0.97 or hm < (rim_hi + low) / 2 or m - i1 < 3 or i2 - m < 3:
            continue
        bo = _first_close_above(C, hm, i2 + 1, t)
        stop = bo if bo is not None else t
        out.append(_cand("double bottom", r, m, hm, bo, low, i_min, stop, depth, q - deep,
                         {"lows": [i1, i2]}))
    return out


def _zigzag(H, L, s, e, th):
    """Swing points between s and e (inclusive): [(index, +1 high / -1 low)], reversals of th or more."""
    pts = []
    trend, hi_i, lo_i, ext = 0, s, s, s
    for i in range(s + 1, e + 1):
        if trend == 0:
            if H[i] > H[hi_i]:
                hi_i = i
            if L[i] < L[lo_i]:
                lo_i = i
            if hi_i > lo_i and H[hi_i] >= L[lo_i] * (1 + th):
                pts.append((lo_i, -1))
                trend, ext = 1, hi_i
            elif lo_i > hi_i and L[lo_i] <= H[hi_i] * (1 - th):
                pts.append((hi_i, 1))
                trend, ext = -1, lo_i
        elif trend == 1:
            if H[i] >= H[ext]:
                ext = i
            elif L[i] <= H[ext] * (1 - th):
                pts.append((ext, 1))
                trend, ext = -1, i
        else:
            if L[i] <= L[ext]:
                ext = i
            elif H[i] >= L[ext] * (1 + th):
                pts.append((ext, -1))
                trend, ext = 1, i
    if trend != 0:
        pts.append((ext, trend))
    return pts


def _ascending_base(H, L, C, t):
    """Three pullbacks of 8-25%, each high and each low higher than the last, over 8-17 weeks. Pivot: the third high."""
    out = []
    s = max(0, t - 100)
    if t - s < 45:
        return out
    pts = _zigzag(H, L, s, t, 0.07)
    highs = [k for k in range(len(pts)) if pts[k][1] == 1]
    for a in range(len(highs) - 1, -1, -1):
        k3 = highs[a]
        if k3 - 4 < 0 or k3 + 1 >= len(pts):
            continue
        p1, l1, p2, l2, p3 = (pts[k3 - 4][0], pts[k3 - 3][0], pts[k3 - 2][0], pts[k3 - 1][0], pts[k3][0])
        if pts[k3 - 4][1] != 1:
            continue
        l3_end_bo = _first_close_above(C, H[p3], p3 + 1, t)
        stop = l3_end_bo if l3_end_bo is not None else t
        if stop - p3 < 3:
            continue
        l3 = _argmin(L, p3 + 1, stop + 1)
        if not (H[p1] < H[p2] < H[p3] and L[l1] < L[l2] < L[l3]):
            continue
        dips = [(H[p1] - L[l1]) / H[p1], (H[p2] - L[l2]) / H[p2], (H[p3] - L[l3]) / H[p3]]
        if not all(0.08 <= d <= 0.25 for d in dips):
            continue
        if not (40 <= stop - p1 <= 85):
            continue
        up = _prior_uptrend(H, L, p1)
        depth = max(dips)
        q = 72 - (20 if up is not None and up < MIN_PRIOR_UPTREND else 0)
        out.append(_cand("ascending base", p1, p3, float(H[p3]), l3_end_bo, float(L[l1]), l1, stop, depth, q,
                         {"lows": [l1, l2, l3]}))
        break
    return out


def _high_tight_flag(H, L, C, t):
    """A 90%+ run in eight weeks or less, then a 5-25% flag for 2-6 weeks. Pivot: the flag's high."""
    out = []
    if t < 30:
        return out
    p = _argmax(H, max(0, t - 30), t - 4)
    lo0 = max(0, p - 45)
    if p - lo0 < 10:
        return out
    run = float(H[p] / np.min(L[lo0:p]) - 1)
    if run < 0.90:
        return out
    bo = _first_close_above(C, H[p], p + 1, t)
    end = bo if bo is not None else t
    if not (10 <= end - p <= 30):
        return out
    fl_i = _argmin(L, p, end + 1)
    depth = float((H[p] - L[fl_i]) / H[p])
    if not (0.05 <= depth <= 0.25):
        return out
    out.append(_cand("high tight flag", p, p, float(H[p]), bo, float(L[fl_i]), fl_i, end, depth, 78))
    return out


def ipo_base(H, L, C, t, start=0, ks=(5, 10, 15, 25, 40), min_len=8):
    """A new issue's base: the highest high, a 3%+ dip and 8+ sessions to the breakout or today."""
    for k in ks:
        lo_i, hi_i = max(start, t - 320), t - k
        if hi_i <= lo_i + 3:
            continue
        r = _argmax(H, lo_i, hi_i + 1)
        pivot = float(H[r])
        b = _first_close_above(C, pivot, r + 1, t)
        end = b if b is not None else t
        depth = (pivot - float(np.min(L[r:end + 1]))) / pivot if end > r else 0.0
        if end - r >= min_len and depth >= 0.03:
            low_i = _argmin(L, r, end + 1)
            return _cand("IPO base", r, r, pivot, b, float(L[low_i]), low_i, end, depth, 60)
    return None


def candidates(H, L, C, t):
    out = []
    for r in _rims(H, t):
        out += _cup_family(H, L, C, t, r)
        out += _double_bottom(H, L, C, t, r)
    out += _ascending_base(H, L, C, t)
    out += _high_tight_flag(H, L, C, t)
    # a pivot far under the stock's earlier highs is a base inside a bigger one (the cheat area), not the main base
    # (until it breaks out: a breakout from it is an actionable early entry in the bigger base's right side)
    keep = []
    for c in out:
        prior = float(np.max(H[max(0, c["pivot_i"] - 252):c["pivot_i"] + 1]))
        if c["pivot"] < prior * 0.70:      # a bounce in a collapsed chart, not a base
            continue
        if c["pivot"] < prior * 0.85 and c["breakout"] is None:
            c["quality"] -= 25
        keep.append(c)
    return keep


def best_base(H, L, C, t):
    """The base the desk reports, plus the runners-up. None when no pattern qualifies."""
    cs = candidates(H, L, C, t)
    if not cs:
        return None
    # drop a base that broke out before a newer base began: that newer base is the one the chart is in now
    live = [c for c in cs if not any(c["breakout"] is not None and c["breakout"] <= d["rim"] for d in cs)]
    if not live:
        live = cs
    # only a base with a usable buy point: price within 15% under the pivot, and not a breakout that failed more
    # than five weeks ago (the stock is back under the pivot; the next base hasn't formed yet)
    live = [c for c in live if C[t] >= c["pivot"] * 0.85
            and not (c["breakout"] is not None and t - c["breakout"] > 25 and C[t] < c["pivot"])]
    if not live:
        return None
    # ties: the base with the latest breakout (or none yet) is the chart's current story, then the newest pivot
    live.sort(key=lambda c: (-c["quality"], -(c["breakout"] if c["breakout"] is not None else t + 1), -c["pivot_i"], c["pivot"]))
    best = dict(live[0])
    alts, seen = [], {(best["kind"], round(best["pivot"], 2))}
    for c in live[1:]:
        key = (c["kind"], round(c["pivot"], 2))
        if key not in seen:
            seen.add(key)
            alts.append({"kind": c["kind"], "pivot": round(c["pivot"], 2), "quality": c["quality"]})
    best["alts"] = alts[:3]
    return best

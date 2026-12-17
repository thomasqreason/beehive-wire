"""Trendline Breaks (Todd, Dec 17, 2026): stocks breaking, or a session or three past breaking, the downtrend line
across their highs, early enough to buy before the move is obvious. KEYS on Dec 17 is the model case: an October
high, a line through the lower highs after it, price through the line, RS strong, the 200-day under it.

The line: anchor A = the highest high of the last 250 / 120 / 60 sessions (ending 15 before the screened session).
The line from A is the upper tangent across every later high (the steepest-up line from A that no later high
crosses), so it is the line a chartist draws: through A and the highest lower high after it, nothing above it.
It must fall (slope < 0), span 20+ sessions, have its touch 8+ sessions after A, and drop 5%+ from A to today.

Each pass (premarket, every Volume Surges pass, the after-the-close pass) writes data/markets/trendlines.json: per
name, the line's value for the session being screened and the session before, the prior close, how many sessions
ago the line broke (0 = not yet), and the quality numbers. The page's markets_trend.js re-sorts the names into
Breaking now / Just broke / Nearing the line from live quotes every minute of the session, and from the pass's own
price (the premarket print before the open, the close after it) the rest of the time. Volume is shown nowhere and
required nowhere (Todd's rule, Oct 24, 2026).

Quality bar (markets.yaml `trendlines`): price $10+, $20M+ a day traded (liquidity, not a breakout test), RS rank
70+, within 3% of the 200-day line or above it, 35% or less off the 52-week high, and no more than 10% past the line (KEYS was 9% past it
the day Todd asked; the % past the line is printed so the reader judges the chase). Just broke = 1-5 sessions ago.
"""
from __future__ import annotations

import json
from datetime import datetime

import numpy as np

DEFAULTS = {"min_price": 10.0, "min_dollar_volume": 20e6, "min_rs_rank": 70, "max_under_200d_pct": 3.0,
            "max_off_high_pct": 35.0, "max_past_line_pct": 10.0, "near_pct": 3.0, "keep_under_pct": 10.0,
            "just_broke_sessions": 5, "min_span": 20, "min_drop_pct": 5.0}


def _swings(H):
    """Confirmed swing highs: a high at least as high as the two sessions on each side."""
    n = len(H)
    sw = np.zeros(n, dtype=bool)
    for j in range(2, n - 2):
        sw[j] = H[j] >= H[j - 2:j + 3].max()
    return sw


def _tangent(H, sw, a: int, lo: int, hi: int):
    """Upper tangent from bar a across the confirmed swing highs in lo..hi: (slope, touch index) or (None, None)."""
    js = [j for j in range(lo, hi + 1) if sw[j]]
    if not js:
        return None, None
    j = np.array(js)
    s = (H[j] - H[a]) / (j - a)
    k = int(np.argmax(s))
    return float(s[k]), int(j[k])


def find_line(H, C, e: int, cfg: dict | None = None) -> dict | None:
    """The downtrend line as of bar e (the last bar BEFORE the session being screened, index e + 1).
    The line runs from the anchor high through the confirmed swing highs after it (a swing high is confirmed two
    sessions later, so a breakout's own high never bends the line it broke). Returns {a, touch, slope, broke, span}:
    broke = sessions since the first close above the line, counting the screened session (1 = broke on bar e),
    0 = not broken yet. A line broken more than 10 sessions ago is no longer an entry and returns None."""
    c = {**DEFAULTS, **(cfg or {})}
    sw = _swings(H)
    best = None
    seen = set()
    for lb in (250, 120, 60):
        lo_w, hi_w = max(0, e - lb), e - 15
        if hi_w - lo_w < 10:
            continue
        a = int(lo_w + np.argmax(H[lo_w:hi_w + 1]))
        if a in seen:
            continue
        seen.add(a)
        found = None
        # Every close across the line in the last 10 sessions, each line drawn only from the swing highs confirmed
        # before that close; the most recent one that price still holds wins. A stock can break a steep line, rest,
        # set a new lower high and break the flatter line through it (KEYS: Dec 1, then Dec 14, 2026).
        for b in range(max(a + 10, e - 9), e + 1):
            slope, tch = _tangent(H, sw, a, a + 5, b - 3)
            if slope is None or slope >= 0:
                continue
            line = lambda i: H[a] + slope * (i - a)  # noqa: E731
            if C[b - 1] <= line(b - 1) and C[b] > line(b) and C[e] > line(e):
                found = {"a": a, "touch": tch, "slope": slope, "broke": e + 1 - b}
        # The line as it stands now, through every swing high confirmed so far. Price closed under it on the last bar:
        # that line is the one to watch, whatever older line broke before it (KEYS Dec 14: the Dec 1 break is spent).
        slope, tch = _tangent(H, sw, a, a + 5, e - 2)
        if slope is not None and slope < 0 and C[e] <= H[a] + slope * (e - a):
            found = {"a": a, "touch": tch, "slope": slope, "broke": 0}
        if found is None:
            continue                      # no line, or price above it since a break more than 10 sessions back
        span = e + 1 - found["a"]
        lt = H[a] + found["slope"] * (e + 1 - a)
        if span < c["min_span"] or found["touch"] - a < 8 or (H[a] - lt) / H[a] * 100 < c["min_drop_pct"] or lt <= 0:
            continue
        found["span"] = span
        if best is None or (found["broke"] > 0, span) > (best["broke"] > 0, best["span"]):
            best = found     # a broken line outranks an unbroken one; then the longer line
    return best


def classify(price: float, lt: float, broke: int, c: dict) -> str | None:
    """breaking (crosses the line in the screened session) / just_broke / near / None."""
    if price is None or not lt:
        return None
    past = (price / lt - 1) * 100
    if past > c["max_past_line_pct"]:
        return None
    if broke:
        return "just_broke" if broke <= c["just_broke_sessions"] and past >= -1.0 else None
    if past > 0:
        return "breaking"
    if past >= -c["near_pct"]:
        return "near"
    return None


def screen(prices: dict, rs_rank_of, cfg: dict, now: datetime, today: str, live: bool, out_path,
           ext: dict | None = None, kind: str = "pass", earnings=None, names: dict | None = None) -> dict:
    """Build trendlines.json. `prices` = {sym: daily bars}; when the last bar is dated `today` it is the screened
    session (live, or closed after the bell) and the line is drawn from the bars before it. `ext` = {sym: price} for
    the premarket pass (bars end yesterday; the screened session is today, priced at the premarket print)."""
    c = {**DEFAULTS, **(cfg.get("trendlines") or {})}
    rows, counts = [], {"breaking": 0, "just_broke": 0, "near": 0}
    for sym, d in prices.items():
        if sym.startswith("^") or d is None or len(d) < 80:
            continue
        try:
            H, L, C, V = (d[k].to_numpy(dtype=float) for k in ("High", "Low", "Close", "Volume"))
        except Exception:  # noqa: BLE001
            continue
        in_today = d.index[-1].date().isoformat() == today and ext is None
        e = len(C) - 2 if in_today else len(C) - 1       # last bar before the screened session
        if e < 80 or np.isnan(C[e]):
            continue
        price = float(C[-1]) if in_today else float((ext or {}).get(sym) or C[e])
        priced_by = "live" if (in_today and live) else ("close" if in_today else ("pre" if ext and sym in ext else "prior close"))
        # quality, from the bars before the screened session
        if C[e] < c["min_price"]:
            continue
        dv = float(np.nanmean(C[e - 49:e + 1] * V[e - 49:e + 1]))
        if not dv or dv < c["min_dollar_volume"]:
            continue
        rs = rs_rank_of(sym)
        if rs is None or rs < c["min_rs_rank"]:
            continue
        s200 = float(np.mean(C[e - 199:e + 1])) if e >= 199 else None
        s50 = float(np.mean(C[e - 49:e + 1]))
        if s200 and price < s200 * (1 - c["max_under_200d_pct"] / 100):
            continue
        hi52 = float(np.nanmax(H[max(0, e - 251):e + 1]))
        if (1 - price / hi52) * 100 > c["max_off_high_pct"]:
            continue
        ln = find_line(H, C, e, c)
        if not ln:
            continue
        a, slope = ln["a"], ln["slope"]
        lt = H[a] + slope * (e + 1 - a)       # the line in the screened session
        ly = H[a] + slope * (e - a)
        past = (price / lt - 1) * 100
        if past < -c["keep_under_pct"] or past > c["max_past_line_pct"] + 3:
            continue                          # too far under to cross today, or long gone
        dates = [x.date().isoformat() for x in d.index]
        st = classify(price, lt, ln["broke"], c)
        if st:
            counts[st] += 1
        rows.append([sym, round(lt, 4), round(ly, 4), round(float(C[e]), 4), ln["broke"],
                     dates[a], round(float(H[a]), 2), dates[ln["touch"]], round(float(H[ln["touch"]]), 2), round(slope, 5),
                     ln["span"], rs, round(s50, 2), round(s200, 2) if s200 else None, round(hi52, 2),
                     round(price, 2), priced_by, st,
                     earnings(sym) if earnings else None,
                     (names or {}).get(sym, {}).get("name") if names else None])
    out = {"built": now.isoformat(timespec="seconds"), "kind": kind, "session": today, "live": live,
           "criteria": c, "universe_size": len(prices),
           "cols": ["sym", "lt", "ly", "pc", "broke", "a_d", "a_p", "t_d", "t_p", "slope", "span", "rs", "s50", "s200", "hi52",
                    "price", "priced_by", "status", "ne", "name"],
           "rows": rows, "counts": counts}
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return out


def _md(ds: str, year: str | None = None) -> str:
    y, m, d = ds.split("-")
    return f"{int(m)}/{int(d)}" + (f"/{y[2:]}" if year and y != year else "")


def alerts(out: dict, site_url: str, cap: int = 8) -> list[dict]:
    """Phone pushes for names breaking their line in the screened session: over it at the premarket print, live in the
    session, or at the close. Keyed per name per session, so each break pushes once however many passes see it.
    Strongest RS first, at most `cap` a pass."""
    recs = [dict(zip(out["cols"], r)) for r in out["rows"]]
    hits = sorted((r for r in recs if r["status"] == "breaking"), key=lambda r: -(r["rs"] or 0))[:cap]
    when = {"premarket": "premarket", "close": "at the close"}.get(out.get("kind"), "today")
    items, yr = [], str(out.get("session", ""))[:4]
    for r in hits:
        past = (r["price"] / r["lt"] - 1) * 100
        items.append({"key": f"tl:{r['sym']}:{out['session']}",
                      "title": f"{r['sym']} breaking its trend line {when}",
                      "body": f"{r['sym']} {r['price']:.2f}, {past:+.1f}% over the line at {r['lt']:.2f}. Line from the {_md(r['a_d'], yr)} high "
                              f"{r['a_p']:.2f} through {_md(r['t_d'], yr)} {r['t_p']:.2f}. RS {r['rs']}."
                              + (f" Earnings {_md(r['ne'])}." if r.get("ne") else ""),
                      "url": f"{site_url}markets/#chart={r['sym']}", "tag": "chart_with_upwards_trend"})
    return items

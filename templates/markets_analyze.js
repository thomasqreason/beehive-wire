/* Beehive Wire Market Desk — chart analysis in the browser, for the quote box.
   A line-for-line port of analyze(), rs_score() and angle() in markets.py, so any ticker typed into the box gets
   the same base, buy point, buy range, status and RS rank the desk's tables show. If you change the rules in
   markets.py, change them here too (test: python relay/parity_test.py). */
(function (root) {
  var NaN_ = NaN;
  function isnan(x) { return x == null || x !== x; }
  // Python's round(x, n): correctly rounded on the binary value (ties are vanishingly rare with real prices).
  function rnd(x, n) { if (isnan(x)) return null; var s = Number(x).toFixed(n); return Number(s); }
  function pct(a, b) { return (a != null && b) ? rnd((a / b - 1) * 100, 1) : null; }
  function mean(a, i, j) { var s = 0, n = 0; for (var k = i; k < j; k++) { s += a[k]; n++; } return n ? s / n : NaN_; }
  function maxOf(a, i, j) { var m = -Infinity; for (var k = i; k < j; k++) if (a[k] > m) m = a[k]; return m; }
  function minOf(a, i, j) { var m = Infinity; for (var k = i; k < j; k++) if (a[k] < m) m = a[k]; return m; }
  function argmax(a, i, j) { var m = -Infinity, w = i; for (var k = i; k < j; k++) if (a[k] > m) { m = a[k]; w = k; } return w; }
  function argmin(a, i, j) { var m = Infinity, w = i; for (var k = i; k < j; k++) if (a[k] < m) { m = a[k]; w = k; } return w; }

  function sma(x, n) {
    var out = x.map(function () { return NaN_; });
    if (x.length >= n) { var s = 0; for (var i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; } }
    return out;
  }
  function ema(x, n) {
    var out = x.map(function () { return NaN_; });
    if (x.length < n) return out;
    var k = 2 / (n + 1); out[n - 1] = mean(x, 0, n);
    for (var i = n; i < x.length; i++) out[i] = x[i] * k + out[i - 1] * (1 - k);
    return out;
  }
  function atr(h, l, c, n) {
    n = n || 14;
    var out = c.map(function () { return NaN_; });
    if (c.length < n + 1) return out;
    var tr = c.map(function (_, i) {
      var pc = i === 0 ? c[0] : c[i - 1];
      return Math.max(h[i] - l[i], Math.abs(h[i] - pc), Math.abs(l[i] - pc));
    });
    out[n] = mean(tr, 1, n + 1);
    for (var i = n + 1; i < c.length; i++) out[i] = (out[i - 1] * (n - 1) + tr[i]) / n;
    return out;
  }
  function rsScore(c) {
    var n = c.length; if (n < 30) return null;
    function r(a, b) { if (n < a) return null; var end = b === 0 ? c[n - 1] : c[n - b]; return end / c[n - a] - 1; }
    var terms = [[3.0, r(26, 0)], [2.0, r(64, 26)], [1.0, r(127, 64)], [1.0, r(190, 127)], [0.5, r(253, 190)]].filter(function (t) { return t[1] != null; });
    if (!terms.length) return null;
    return terms.reduce(function (s, t) { return s + t[0] * t[1]; }, 0);
  }
  // RS rank 1-99 against the desk's latest universe (rs_dist.json, saved every pass): same formula as markets.py.
  function rsRank(score, ordered) {
    if (score == null || !ordered || !ordered.length) return null;
    var lo = 0, hi = ordered.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (ordered[mid] < score) lo = mid + 1; else hi = mid; }
    return Math.max(1, Math.min(99, Math.round(100 * (lo + 1) / (ordered.length + 1))));
  }

  var STATUS_LABEL = { breakout: "Breakout", buy_zone: "In buy range", extended: "Extended", retest: "Back below buy point",
                       setting_up: "Setting up", in_base: "In base", no_base: "No base" };

  // ── Base patterns (Dec 4, 2026): a line-for-line port of patterns.py — cup with handle, cup, double bottom, flat
  //    base, ascending base, high tight flag; the pivot is the handle's high or the W's middle peak, not the old high.
  var PAT = (function () {
    var MIN_UP = 0.20, MAX_DEPTH = 0.50;
    function firstAbove(C, level, start, t) { for (var j = start; j <= t; j++) if (C[j] > level) return j; return null; }
    function priorUp(H, L, r) { var lo = Math.max(0, r - 130); if (r - lo < 30) return null; return H[r] / minOf(L, lo, r) - 1; }
    function pyRound(x) { var f = Math.floor(x), d = x - f; if (d > 0.5) return f + 1; if (d < 0.5) return f; return (f % 2 === 0) ? f : f + 1; }
    function cand(kind, rim, pivI, pivot, bo, low, lowI, end, depth, q, extra) {
      var c = { kind: kind, rim: rim, pivot_i: pivI, pivot: pivot, breakout: bo, low: low, low_i: lowI, length: end - rim,
                depth: rnd(depth * 100, 1), quality: pyRound(q) };
      if (extra) for (var k in extra) c[k] = extra[k];
      return c;
    }
    function rims(H, t) {
      var out = [], ws = [320, 200, 120, 65], ks = [5, 10, 15, 25, 40, 60];
      for (var a = 0; a < ws.length; a++) {
        var lo = Math.max(0, t - ws[a]);
        for (var b = 0; b < ks.length; b++) {
          var hi = t - ks[b]; if (hi <= lo + 3) continue;
          var r = argmax(H, lo, hi + 1);
          if (r > 0 && H[r] < maxOf(H, Math.max(0, r - 10), r)) continue;
          if (out.indexOf(r) < 0) out.push(r);
        }
      }
      for (var i = Math.max(10, t - 320); i < t - 4; i++)
        if (H[i] >= maxOf(H, i - 10, i) && H[i] >= maxOf(H, i + 1, Math.min(t + 1, i + 11)) && out.indexOf(i) < 0) out.push(i);
      return out;
    }
    function cupFamily(H, L, C, t, r) {
      var out = [], rimHi = H[r], b0 = firstAbove(C, rimHi, r + 1, t), end = b0 != null ? b0 : t;
      if (end - r < 20) return out;
      var lowI = argmin(L, r, end + 1), low = L[lowI], depth = (rimHi - low) / rimHi;
      if (depth < 0.03 || depth > MAX_DEPTH) return out;
      var up = priorUp(H, L, r), weak = (up != null && up < MIN_UP) ? 20 : 0;
      if (depth <= 0.15) { out.push(cand("flat base", r, r, rimHi, b0, low, lowI, end, depth, 70 - weak - (end - r < 25 ? 5 : 0))); return out; }
      if (end - r < 30) {
        if (depth <= 0.35) out.push(cand("consolidation", r, r, rimHi, b0, low, lowI, end, depth, 55 - weak));
        return out;
      }
      var deep = Math.max(0, depth - 0.33) * 100 + weak;
      out.push(cand("cup", r, r, rimHi, b0, low, lowI, end, depth, 62 - deep));
      var lim = end - 5;
      if (lim > lowI + 5) {
        var p = argmax(H, lowI + 3, lim + 1), hp = H[p];
        if (hp >= rimHi * 0.85 && hp < rimHi && p > lowI + 5) {
          var hb = firstAbove(C, hp, p + 1, t), he = hb != null ? hb - 1 : t, hlen = (hb != null ? hb : t) - p;
          if (hlen >= 5 && hlen <= 35 && he > p) {
            var hlI = argmin(L, p + 1, he + 1), hl = L[hlI], hd = (hp - hl) / hp;
            var upper = hl > (rimHi + low) / 2;
            if (hd >= 0.03 && hd <= 0.15 && (upper || (hd <= 0.12 && hl > low + 0.35 * (rimHi - low))))
              out.push(cand("cup with handle", r, p, hp, hb, low, lowI, hb != null ? hb : t, depth, 80 - deep - (hd > 0.12 ? 5 : 0) - (upper ? 0 : 5),
                            { handle: { high_i: p, low_i: hlI, low: hl, depth: rnd(hd * 100, 1) } }));
          }
        }
      }
      return out;
    }
    function doubleBottom(H, L, C, t, r) {
      var out = [], rimHi = H[r], b0 = firstAbove(C, rimHi, r + 1, t), end = b0 != null ? b0 : t;
      if (end - r < 35) return out;
      var iMin = argmin(L, r, end + 1), low = L[iMin], depth = (rimHi - low) / rimHi;
      if (depth < 0.12 || depth > MAX_DEPTH) return out;
      var up = priorUp(H, L, r);
      var deep = Math.max(0, depth - 0.33) * 100 + ((up != null && up < MIN_UP) ? 20 : 0), pairs = [];
      if (iMin - 10 > r + 3) { var i1 = argmin(L, r + 3, iMin - 9); if (L[i1] <= L[iMin] * 1.10) pairs.push([i1, iMin, 75]); }
      if (end - 2 > iMin + 10) { var i2 = argmin(L, iMin + 10, end - 1); if (L[i2] <= L[iMin] * 1.03) pairs.push([iMin, i2, 60]); }
      for (var q = 0; q < pairs.length; q++) {
        var a = pairs[q][0], b = pairs[q][1], m = argmax(H, a + 1, b), hm = H[m];
        if (hm / L[a] - 1 < 0.08 || hm >= rimHi * 0.97 || hm < (rimHi + low) / 2 || m - a < 3 || b - m < 3) continue;
        var bo = firstAbove(C, hm, b + 1, t);
        out.push(cand("double bottom", r, m, hm, bo, low, iMin, bo != null ? bo : t, depth, pairs[q][2] - deep, { lows: [a, b] }));
      }
      return out;
    }
    function zigzag(H, L, s, e, th) {
      var pts = [], trend = 0, hiI = s, loI = s, ext = s;
      for (var i = s + 1; i <= e; i++) {
        if (trend === 0) {
          if (H[i] > H[hiI]) hiI = i;
          if (L[i] < L[loI]) loI = i;
          if (hiI > loI && H[hiI] >= L[loI] * (1 + th)) { pts.push([loI, -1]); trend = 1; ext = hiI; }
          else if (loI > hiI && L[loI] <= H[hiI] * (1 - th)) { pts.push([hiI, 1]); trend = -1; ext = loI; }
        } else if (trend === 1) {
          if (H[i] >= H[ext]) ext = i;
          else if (L[i] <= H[ext] * (1 - th)) { pts.push([ext, 1]); trend = -1; ext = i; }
        } else {
          if (L[i] <= L[ext]) ext = i;
          else if (H[i] >= L[ext] * (1 + th)) { pts.push([ext, -1]); trend = 1; ext = i; }
        }
      }
      if (trend !== 0) pts.push([ext, trend]);
      return pts;
    }
    function ascending(H, L, C, t) {
      var out = [], s = Math.max(0, t - 100);
      if (t - s < 45) return out;
      var pts = zigzag(H, L, s, t, 0.07), highs = [];
      for (var k = 0; k < pts.length; k++) if (pts[k][1] === 1) highs.push(k);
      for (var a = highs.length - 1; a >= 0; a--) {
        var k3 = highs[a];
        if (k3 - 4 < 0 || k3 + 1 >= pts.length) continue;
        var p1 = pts[k3 - 4][0], l1 = pts[k3 - 3][0], p2 = pts[k3 - 2][0], l2 = pts[k3 - 1][0], p3 = pts[k3][0];
        if (pts[k3 - 4][1] !== 1) continue;
        var bo = firstAbove(C, H[p3], p3 + 1, t), stop = bo != null ? bo : t;
        if (stop - p3 < 3) continue;
        var l3 = argmin(L, p3 + 1, stop + 1);
        if (!(H[p1] < H[p2] && H[p2] < H[p3] && L[l1] < L[l2] && L[l2] < L[l3])) continue;
        var dips = [(H[p1] - L[l1]) / H[p1], (H[p2] - L[l2]) / H[p2], (H[p3] - L[l3]) / H[p3]];
        if (!dips.every(function (d) { return d >= 0.08 && d <= 0.25; })) continue;
        if (!(stop - p1 >= 40 && stop - p1 <= 85)) continue;
        var up = priorUp(H, L, p1);
        out.push(cand("ascending base", p1, p3, H[p3], bo, L[l1], l1, stop, Math.max(dips[0], dips[1], dips[2]), 72 - ((up != null && up < MIN_UP) ? 20 : 0), { lows: [l1, l2, l3] }));
        break;
      }
      return out;
    }
    function htf(H, L, C, t) {
      var out = []; if (t < 30) return out;
      var p = argmax(H, Math.max(0, t - 30), t - 4), lo0 = Math.max(0, p - 45);
      if (p - lo0 < 10) return out;
      if (H[p] / minOf(L, lo0, p) - 1 < 0.90) return out;
      var bo = firstAbove(C, H[p], p + 1, t), end = bo != null ? bo : t;
      if (!(end - p >= 10 && end - p <= 30)) return out;
      var flI = argmin(L, p, end + 1), depth = (H[p] - L[flI]) / H[p];
      if (!(depth >= 0.05 && depth <= 0.25)) return out;
      out.push(cand("high tight flag", p, p, H[p], bo, L[flI], flI, end, depth, 78));
      return out;
    }
    function best(H, L, C, t) {
      var cs = [], rs = rims(H, t);
      for (var i = 0; i < rs.length; i++) { cs = cs.concat(cupFamily(H, L, C, t, rs[i])); cs = cs.concat(doubleBottom(H, L, C, t, rs[i])); }
      cs = cs.concat(ascending(H, L, C, t)).concat(htf(H, L, C, t));
      cs = cs.filter(function (c) {
        var prior = maxOf(H, Math.max(0, c.pivot_i - 252), c.pivot_i + 1);
        if (c.pivot < prior * 0.70) return false;
        if (c.pivot < prior * 0.85 && c.breakout == null) c.quality -= 25;
        return true;
      });
      if (!cs.length) return null;
      var live = cs.filter(function (c) { return !cs.some(function (d) { return c.breakout != null && c.breakout <= d.rim; }); });
      if (!live.length) live = cs;
      live = live.filter(function (c) { return C[t] >= c.pivot * 0.85 && !(c.breakout != null && t - c.breakout > 25 && C[t] < c.pivot); });
      if (!live.length) return null;
      live = live.map(function (c, i) { return [c, i]; });
      live.sort(function (x, y) { var a = x[0], b = y[0]; var ba = a.breakout != null ? a.breakout : t + 1, bb = b.breakout != null ? b.breakout : t + 1;
        return (b.quality - a.quality) || (bb - ba) || (b.pivot_i - a.pivot_i) || (a.pivot - b.pivot) || (x[1] - y[1]); });
      live = live.map(function (x) { return x[0]; });
      var top = {}; for (var k in live[0]) top[k] = live[0][k];
      var alts = [], seen = [top.kind + "|" + rnd(top.pivot, 2)];
      for (var j = 1; j < live.length; j++) {
        var key = live[j].kind + "|" + rnd(live[j].pivot, 2);
        if (seen.indexOf(key) < 0) { seen.push(key); alts.push({ kind: live[j].kind, pivot: rnd(live[j].pivot, 2), quality: live[j].quality }); }
      }
      top.alts = alts.slice(0, 3);
      return top;
    }
    return { best: best };
  })();

  function analyze(sym, bars, opt) {
    opt = opt || {};
    var O = bars.o, H = bars.h, L = bars.l, C = bars.c, V = bars.v, dates = bars.d;
    var t = C.length - 1; if (t < 7) return null;   // eight sessions: a new issue (ANT, Dec 2026)
    var ipo = C.length < 130 ? C.length : null;
    var s21 = ema(C, 21), s50 = sma(C, 50), s200 = sma(C, 200);
    var avgv50 = t >= 10 ? mean(V, Math.max(0, t - 50), t) : V[t];
    var volRatio = avgv50 ? rnd(V[t] / avgv50, 2) : null;
    var hi252 = maxOf(H, Math.max(0, t - 252), t + 1), lo252 = minOf(L, Math.max(0, t - 252), t + 1);

    function findBase(start, minLen, ks) {
      for (var q = 0; q < ks.length; q++) {
        var k = ks[q], loI = Math.max(start, t - 320), hiI = t - k;
        if (hiI <= loI + 3) continue;
        var r = argmax(H, loI, hiI + 1), pivot = H[r], b = null;
        for (var j = r + 1; j <= t; j++) if (C[j] > pivot) { b = j; break; }
        var end = b != null ? b : t, length = end - r;
        var low = minOf(L, r, end + 1), depth = end > r ? (pivot - low) / pivot : 0;
        if (length >= minLen && depth >= 0.03)
          return { rim: r, pivot: pivot, breakout: b, length: length, depth: rnd(depth * 100, 1), low: low, low_i: argmin(L, r, end + 1) };
      }
      return null;
    }
    var base;
    if (ipo) {
      base = findBase(0, 8, [5, 10, 15, 25, 40]);
      if (base && base.breakout == null && C[t] < base.pivot * 0.90) {
        var inner = findBase(base.low_i + 1, 8, [5, 10, 15, 25, 40]);
        if (inner && inner.rim > base.low_i) {
          inner.inside = { high: rnd(base.pivot, 2), high_date: dates[base.rim], low: rnd(base.low, 2), low_date: dates[base.low_i] };
          base = inner;
        }
      }
      if (base) base.kind = "IPO base";
    } else {
      base = PAT.best(H, L, C, t);
    }
    if (base && C[t] < base.pivot * 0.85) base = null;   // no buy point until price is back within 15% of the pivot
    var zone = opt.buyZonePct != null ? opt.buyZonePct : 5;
    var status = "no_base", fromPivot = null, daysSince = null, boVol = null;
    if (base) {
      var buyPoint = rnd(base.pivot + 0.10, 2);
      fromPivot = pct(C[t], buyPoint);
      if (base.breakout != null) {
        var bi = base.breakout; daysSince = t - bi;
        var pv = mean(V, Math.max(0, bi - 50), bi) || 1.0;
        boVol = rnd(V[bi] / pv, 2);
        status = fromPivot < 0 ? "retest" : fromPivot <= zone ? (daysSince <= 5 ? "breakout" : "buy_zone") : "extended";
      } else status = fromPivot >= -5 ? "setting_up" : "in_base";
      base.buy_point = buyPoint;
      base.buy_max = rnd(buyPoint * (1 + zone / 100), 2);
      base.weeks = Math.max(1, Math.round(base.length / 5));
    }
    var chg = rnd(C[t] - C[t - 1], 2), chgPct = pct(C[t], C[t - 1]);
    var above50 = 0;
    if (!isnan(s50[t])) { var n50 = 0, a50 = 0; for (var i = Math.max(0, t - 50); i <= t; i++) { n50++; if (C[i] > s50[i]) a50++; } above50 = a50 / n50; }
    var bounce50 = !isnan(s50[t]) && L[t] <= s50[t] * 1.02 && C[t] > s50[t] && C[t] > C[t - 1] && above50 >= 0.7;
    var nmC = -Infinity, nmS = -Infinity;
    for (var i2 = t - 5; i2 < t; i2++) { if (!isnan(C[i2]) && C[i2] > nmC) nmC = C[i2]; if (!isnan(s50[i2]) && s50[i2] > nmS) nmS = s50[i2]; }
    var breakdown50 = !isnan(s50[t]) && C[t] < s50[t] * 0.98 && nmS > -Infinity && nmC > nmS && above50 >= 0.6;
    var newHigh = H[t] >= hi252;
    var rs = rsScore(C);

    var a14 = atr(H, L, C, 14);
    // Distance from the 21-day EMA in ATRs: positive when the session's low held above
    // the line, negative when its high stayed under. Mirrors analyze() in markets.py.
    var extAtr = null;
    if (!isnan(s21[t]) && !isnan(a14[t]) && a14[t] > 0) {
      if (L[t] > s21[t]) extAtr = rnd((L[t] - s21[t]) / a14[t], 2);
      else if (H[t] < s21[t]) extAtr = rnd((H[t] - s21[t]) / a14[t], 2);
      else extAtr = 0;
    }

    var nb = opt.chartBars || 130, s0 = Math.max(0, t - nb + 1);
    function sl(a, f) { return a.slice(s0).map(f); }
    var series = { d: dates.slice(s0), o: sl(O, function (x) { return rnd(x, 2); }), h: sl(H, function (x) { return rnd(x, 2); }),
                   l: sl(L, function (x) { return rnd(x, 2); }), c: sl(C, function (x) { return rnd(x, 2); }), v: sl(V, function (x) { return Math.trunc(x); }),
                   e21: sl(s21, function (x) { return isnan(x) ? null : rnd(x, 2); }), s50: sl(s50, function (x) { return isnan(x) ? null : rnd(x, 2); }),
                   s200: sl(s200, function (x) { return isnan(x) ? null : rnd(x, 2); }), avgv50: Math.round(avgv50) };
    var baseOut = null;
    if (base) {
      var pivI = base.pivot_i != null ? base.pivot_i : base.rim;
      series.rim_i = base.rim - s0; series.low_i = base.low_i - s0; series.piv_i = pivI - s0; series.bo_i = base.breakout != null ? base.breakout - s0 : null;
      baseOut = { pivot: base.pivot, breakout: base.breakout, length: base.length, depth: base.depth, low: base.low, buy_point: base.buy_point,
                  buy_max: base.buy_max, kind: base.kind, weeks: base.weeks, rim_date: dates[base.rim], low_date: dates[base.low_i],
                  breakout_date: base.breakout != null ? dates[base.breakout] : null, pivot_date: dates[pivI] };
      if (base.quality != null) { baseOut.quality = base.quality; baseOut.alts = base.alts; }
      if (base.handle) baseOut.handle = { high: rnd(H[base.handle.high_i], 2), high_date: dates[base.handle.high_i], low: rnd(base.handle.low, 2),
                                          low_date: dates[base.handle.low_i], depth: base.handle.depth };
      if (base.inside) baseOut.inside = base.inside;
    }
    var f = { sym: sym, date: dates[t], close: rnd(C[t], 2), chg: chg, chg_pct: chgPct, volume: Math.trunc(V[t]), avg_vol50: Math.round(avgv50),
              vol_ratio: volRatio, hi52: rnd(hi252, 2), lo52: rnd(lo252, 2), from_hi52: pct(C[t], hi252),
              ema21: isnan(s21[t]) ? null : rnd(s21[t], 2), sma50: isnan(s50[t]) ? null : rnd(s50[t], 2), sma200: isnan(s200[t]) ? null : rnd(s200[t], 2),
              atr14: isnan(a14[t]) ? null : rnd(a14[t], 2), vs_ema21: isnan(s21[t]) ? null : pct(C[t], s21[t]), ext_atr: extAtr,
              vs_sma50: isnan(s50[t]) ? null : pct(C[t], s50[t]), vs_sma200: isnan(s200[t]) ? null : pct(C[t], s200[t]),
              rs_score: rs, base: baseOut, status: status, from_pivot: fromPivot, days_since_breakout: daysSince, breakout_vol_ratio: boVol,
              new_high: newHigh, bounce50: bounce50, breakdown50: breakdown50, ipo_sessions: ipo, series: series };
    try { f.aggressive = earlyEntries(H, L, C, t, base, s21, s50, status, dates); } catch (e) { f.aggressive = []; }
    f.angle = angle(f);
    return f;
  }

  // Early entries (Dec 3, 2026): a line-for-line port of aggressive_entries() in desk_extras.py, so a typed ticker or
  // ETF gets the same early signals the desk's names do: 21-/10-day line reclaims, undercut & rally, the downtrend
  // line (broken or still to break, with the line itself for the chart), handle high, 50/21-day bounces, the shelf.
  function earlyEntries(H, L, C, t, base, s21, s50, status, dates) {
    var out = [];
    if ((base && base.breakout != null) || status === "extended" || t < 9) return out;
    var close = C[t];
    function add(kind, price, note, where, today, line) {
      price = rnd(price, 2);
      var rel = (close / price - 1) * 100;
      var e = { kind: kind, price: price, note: note, from_price: rnd(rel, 1), live: rel >= -6 && rel <= 3,
                date: where != null ? dates[where] : null, today: !!today };
      if (line) e.line = line;
      out.push(e);
    }
    var s10 = C.map(function () { return NaN_; });
    if (C.length >= 10) { var acc = 0; for (var i = 0; i < C.length; i++) { acc += C[i]; if (i >= 10) acc -= C[i - 10]; if (i >= 9) s10[i] = acc / 10; } }
    var mas = [["21-day line reclaim", s21], ["10-day line reclaim", s10]];
    for (var q = 0; q < mas.length; q++) {
      var name = mas[q][0], ln = mas[q][1];
      if (isnan(ln[t]) || isnan(ln[t - 1])) continue;
      var below = 0; for (var k = Math.max(1, t - 5); k < t; k++) if (!isnan(ln[k]) && C[k] < ln[k]) below++;
      if (close > ln[t] && C[t - 1] <= ln[t - 1] && below && (isnan(s50[t]) || close > s50[t] * 0.97)) {
        add(name, close, "closed back above the " + name.split(" line")[0] + " line after " + below + " session" + (below === 1 ? "" : "s") +
            " under it — an early entry; a close back under the line is the stop", t, true);
        break;
      }
    }
    var loFrom = Math.max(1, t - 25);
    if (t - loFrom >= 8) {
      var kL = argmin(L, loFrom, t - 2), priorLow = L[kL];
      if (L[t] < priorLow && close > priorLow && close > C[t - 1] && close >= (H[t] + L[t]) / 2)
        add("undercut & rally", H[t] + 0.10, "undercut the " + dates[kL] + " low of " + priorLow.toFixed(2) +
            " and closed back above it near the day's high; the entry is over today's high, today's low is the stop", t, true);
    }
    if (!base || status === "no_base") return out.slice(0, 3);
    var pivot = base.pivot, rim = base.rim, lowI = base.low_i;
    // handle high
    var loW = Math.max(rim + 3, t - 25), best = null;
    for (var i3 = t - 3; i3 > loW; i3--) {
      if (i3 < 3) break;
      if (H[i3] >= maxOf(H, i3 - 3, i3) && H[i3] >= maxOf(H, i3 + 1, i3 + 4) && H[i3] >= pivot * 0.85 && H[i3] < pivot * 0.97) {
        if ((H[i3] - minOf(L, i3, t + 1)) / H[i3] <= 0.15) { best = i3; break; }
      }
    }
    if (best != null) add("handle high", H[best] + 0.10, "the handle's high from " + dates[best] + "; clearing it is the early entry, the standard buy point is " + (pivot + 0.10).toFixed(2), best);
    // downtrend line
    if (t - rim >= 10) {
      var jLo = rim + 4, jHi = t - 2;
      if (jHi > jLo) {
        var j = argmax(H, jLo, jHi + 1);
        if (H[j] < pivot && j > rim) {
          var slope = (H[j] - H[rim]) / (j - rim);
          if (slope < 0) {
            var lineT = H[rim] + slope * (t - rim), lineP = H[rim] + slope * (t - 1 - rim);
            var crossed = close > lineT && C[t - 1] <= lineP, recent = false;
            for (var k2 = Math.max(rim + 2, t - 3); k2 <= t; k2++) { var lv = H[rim] + slope * (k2 - rim); if (C[k2] > lv && lv >= C[k2 - 1]) recent = true; }
            var tl = { d0: dates[rim], p0: rnd(H[rim], 2), d1: dates[t], p1: rnd(lineT, 2), n: t - rim };
            if (close > lineT && (crossed || recent) && close < pivot)
              add("downtrend line break", lineT, "closed above the line drawn from the " + dates[rim] + " high through the " + dates[j] + " high; an early entry while the base finishes", null, crossed, tl);
            else if (close <= lineT && close >= lineT * 0.92 && lineT < pivot)
              add("downtrend line", lineT, "the line from the " + dates[rim] + " high through the " + dates[j] + " high sits at " + lineT.toFixed(2) + " today; a close above it is the early entry", null, false, tl);
          }
        }
      }
    }
    // 50-/21-day bounce
    if (!(isnan(s50[t]) || isnan(s21[t])) && close > s50[t] && C[t] > C[t - 1]) {
      if (L[t] <= s50[t] * 1.02 && close > s50[t]) add("50-day bounce", H[t] + 0.10, "today's low touched the 50-day line and the stock closed above it; the entry is above today's high, the line is the stop", t);
      else if (L[t] <= s21[t] * 1.01 && close > s21[t] && close > s50[t] * 1.03) add("21-day bounce", H[t] + 0.10, "pullback to the 21-day line and a close above it; the entry is above today's high", t);
    }
    // shelf
    if (t - lowI >= 8) {
      var ns = [5, 6, 7, 8, 10];
      for (var z = 0; z < ns.length; z++) {
        var nn = ns[z]; if (t - nn + 1 <= lowI) break;
        var hh = maxOf(H, t - nn + 1, t + 1), ll = minOf(L, t - nn + 1, t + 1);
        if (hh && (hh - ll) / hh <= 0.06 && hh < pivot * 0.95 && close >= (hh + ll) / 2) {
          add("shelf", hh + 0.10, "a " + nn + "-session shelf (" + ll.toFixed(2) + "–" + hh.toFixed(2) + ") in the right side of the base, " + Math.round((1 - hh / pivot) * 100) + "% under the buy point; clearing it is the 'cheat' entry");
          break;
        }
      }
    }
    return out.slice(0, 3);
  }

  function angle(f) {
    var ds = f.days_since_breakout != null ? f.days_since_breakout : 99;
    if (f.status === "breakout") return "breakout past buy point";
    if (f.status === "extended" && ds <= 3) return "breakout past buy point, already extended";
    if (f.bounce50) return "bounce off 50-day line";
    if (f.breakdown50) return "breaks 50-day line";
    if (f.status === "buy_zone") return "still in buy range after breakout";
    if (f.status === "retest") return "slips back below buy point";
    if (f.status === "setting_up") return "nearing buy point";
    if (f.ipo_sessions && f.new_high) return "new issue at a new high";
    if (f.new_high) return "new 52-week high";
    if (Math.abs(f.chg_pct || 0) >= 4) return "big move on the day";
    return STATUS_LABEL[f.status].toLowerCase();
  }

  // Accumulation / distribution over 65 sessions, -100..100; `m` = how many bars count. Port of markets.py acc_dist().
  function accDist(h, l, c, v, m) {
    var n = 65, i, avg = 0, num = 0, den = 0;
    if (m == null) m = c.length;
    if (m < n + 1) return null;
    for (i = m - n; i < m; i++) avg += Math.abs(c[i] / c[i - 1] - 1);
    avg = avg / n || 1e-9;
    for (i = m - n; i < m; i++) {
      var r = h[i] - l[i], loc = r > 0 ? (2 * c[i] - h[i] - l[i]) / r : 0;
      num += v[i] * (Math.max(-1, Math.min(1, (c[i] / c[i - 1] - 1) / avg)) + loc) / 2; den += v[i];
    }
    return den > 0 ? Math.round(1000 * num / den) / 10 : null;
  }

  // Twelve-month sales and earnings per share for the EPS + Sales strip under the chart (Dec 29, 2026), from one
  // quarters.json record: [{t: ms, e, s}] oldest first. The quarters give a figure at each quarter's end (a missing
  // year-ago quarter is worked back from the change column); the fiscal years carry it further back.
  function trailing(rec) {
    var DAY = 864e5, ms = function (d) { return Date.parse(d + "T12:00:00Z"); };
    function near(a, t, n) { for (var i = 0; i < a.length; i++) if (Math.abs(a[i].t - t) <= n * DAY) return a[i]; return null; }
    function back(v, ch) { return v != null && typeof ch === "number" && ch > -99 ? v / (1 + ch / 100) : null; }
    // A whole split ratio between two readings of the same earnings, or 1.
    function split(a, b) { if (!(a > 0.2 && b > 0.2)) return 1; var r = a / b, k = r >= 1 ? Math.round(r * 2) / 2 : 1 / (Math.round(2 / r) / 2); return k !== 1 && Math.abs(r / k - 1) < 0.06 && (r > 1.4 || r < 0.7) ? k : 1; }
    var q = (rec && rec.q || []).map(function (r) { return { t: ms(r[0]), e: r[1], s: r[3], ec: r[2], sc: r[4] }; }).sort(function (a, b) { return b.t - a.t; });
    q.slice().forEach(function (r) {
      var t0 = r.t - 365 * DAY, o = near(q, t0, 20), e = back(r.e, r.ec), s = back(r.s, r.sc);
      if (!o) { if (e != null || s != null) q.push({ t: t0, e: e, s: s, ec: null, sc: null }); return; }
      if (o.e == null) o.e = e; if (o.s == null) o.s = s;
      if (e != null && o.e != null) { var k = split(o.e, e); if (k !== 1) o.e /= k; }
    });
    q.sort(function (a, b) { return b.t - a.t; });
    var out = [];
    for (var i = 0; i + 3 < q.length; i++) {
      var w = q.slice(i, i + 4), span = (w[0].t - w[3].t) / DAY;
      if (span < 245 || span > 300) continue;
      var add = function (k) { return w.every(function (x) { return x[k] != null; }) ? w.reduce(function (a, x) { return a + x[k]; }, 0) : null; };
      var p = { t: w[0].t, e: add("e"), s: add("s") };
      if (p.e != null || p.s != null) out.push(p);
    }
    var f = 1;
    (rec && rec.y || []).forEach(function (y) {
      var t = ms(y[0]), o = near(out, t, 20);
      if (o && o.e != null && y[1] != null && f === 1) f = split(y[1], o.e);
      var e = y[1] == null ? null : y[1] / f;
      if (!o) { if (e != null || y[3] != null) out.push({ t: t, e: e, s: y[3] }); }
      else { if (o.e == null) o.e = e; if (o.s == null) o.s = y[3]; }
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  // The strip's per-bar arrays: fe/fs = the last twelve-month figure at each bar, fey/fsy = its change on a year
  // earlier (percent), fle/fls = the line between figures (even growth between two; none while earnings are at or
  // under zero), fdot = bars where a new figure lands.
  function strip(pts, dates) {
    var DAY = 864e5, o = { fe: [], fs: [], fey: [], fsy: [], fle: [], fls: [], fdot: [] };
    function one(k, val, yoy, line) {
      var p = pts.filter(function (x) { return x[k] != null; }), j = -1;
      dates.forEach(function (d) {
        var t = Date.parse(d.slice(0, 10) + "T12:00:00Z"), was = j; while (j + 1 < p.length && p[j + 1].t <= t) j++;
        if (j < 0) { o[val].push(null); o[yoy].push(null); o[line].push(null); if (k === "s") o.fdot.push(0); return; }
        var a = p[j], b = p[j + 1], y = null, i;
        for (i = 0; i < j; i++) if (Math.abs(a.t - p[i].t - 365 * DAY) <= 20 * DAY) y = p[i];
        o[val].push(a[k]); o[yoy].push(y && y[k] > 0 ? (a[k] / y[k] - 1) * 100 : null);
        var gap = b ? b.t - a.t : 0;
        o[line].push(a[k] <= 0 ? null : !b ? a[k] : b[k] <= 0 || gap > 400 * DAY ? null : a[k] * Math.pow(b[k] / a[k], (t - a.t) / gap));
        if (k === "s") o.fdot.push(j !== was && was >= 0 ? 1 : 0);
      });
    }
    one("e", "fe", "fey", "fle"); one("s", "fs", "fsy", "fls");
    return o;
  }

  root.BWA = { trailing: trailing, strip: strip, analyze: analyze, earlyEntries: earlyEntries, rsScore: rsScore, rsRank: rsRank, angle: angle, accDist: accDist };
})(typeof window !== "undefined" ? window : globalThis);

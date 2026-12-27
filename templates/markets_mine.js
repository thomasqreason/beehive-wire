/* "I bought this" and "Picks for you" (Todd, Dec 26, 2026).
   I bought this: a button on every chart. Shares and price are both optional; a blank price takes the middle of that
   day's range and is marked est. until it is typed in. The purchases show in My Positions.
   Picks for you: learns from what the reader buys, puts on a watchlist, sets an alert on, or keeps open for 4+ seconds.
   Each stock is described by the numbers in TRAITS; a pick is a stock whose numbers look like the reader's stocks and
   unlike the average stock on the desk. All arithmetic in the browser: no AI calls, no cost.
   Kept in this browser (localStorage bw-mine) and, for an access code the relay knows, on the relay (/me/mine). */
(function (root) {
  'use strict';
  var WEIGHT = { buy: 5, alert: 3, list: 3, open: 1 }, NEED = 8, PRIOR = 12;

  // ── the model (plain functions, tested by tests/test_mine.js)
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  var TRAITS = [
    { k: 'rs', name: 'relative strength', say: function (v) { return 'RS ' + Math.round(v); } },
    { k: 'eps', name: 'earnings growth', say: function (v) { return 'EPS ' + (v > 0 ? '+' : '') + Math.round(v) + '%' + (v >= 200 ? ' or more' : ''); } },
    { k: 'rev', name: 'sales growth', say: function (v) { return 'sales ' + (v > 0 ? '+' : '') + Math.round(v) + '%' + (v >= 150 ? ' or more' : ''); } },
    { k: 'piv', name: 'distance from the buy point', say: function (v) { return Math.abs(v).toFixed(1) + '% ' + (v >= 0 ? 'above' : 'below') + ' the buy point'; } },
    { k: 'high', name: 'distance from the 52-week high', say: function (v) { return Math.abs(v).toFixed(0) + '% off the high'; } },
    { k: 'ma', name: 'distance from the 50-day line', say: function (v) { return Math.abs(v).toFixed(0) + '% ' + (v >= 0 ? 'above' : 'below') + ' the 50-day'; } },
    { k: 'liq', name: 'dollars traded a day', say: function (v) { var d = Math.pow(10, v); return '$' + (d >= 1e9 ? (d / 1e9).toFixed(1) + 'B' : Math.round(d / 1e6) + 'M') + ' traded a day'; } }
  ];
  function traits(row, q) {      // row = one screen.json row as an object; q = the newest quarter from quarters.json
    var t = {}, c = row.prev;
    t.rs = row.rs;
    t.eps = q && typeof q[2] === 'number' ? clamp(q[2], -100, 200) : null;
    t.rev = q && typeof q[4] === 'number' ? clamp(q[4], -50, 150) : null;
    t.piv = row.bp ? clamp((c / row.bp - 1) * 100, -25, 25) : null;
    t.high = row.hip ? clamp((c / row.hip - 1) * 100, -60, 0) : null;
    t.ma = row.s49 ? clamp((c / ((row.s49 + c) / 50) - 1) * 100, -30, 50) : null;
    t.liq = row.avgv && c ? Math.log(row.avgv * c) / Math.LN10 : null;
    return t;
  }
  function stats(list, wts, k) {
    var n = 0, m = 0, s = 0, i, v;
    for (i = 0; i < list.length; i++) { v = list[i][k]; if (v != null) { n += wts ? wts[i] : 1; m += (wts ? wts[i] : 1) * v; } }
    if (!n) return null;
    m /= n;
    for (i = 0; i < list.length; i++) { v = list[i][k]; if (v != null) s += (wts ? wts[i] : 1) * (v - m) * (v - m); }
    return { n: n, m: m, sd: Math.sqrt(s / n) };
  }
  // The reader's stocks are blended with PRIOR points of the average stock, so a handful of clicks cannot swing it.
  function learn(mine, wts, all) {
    var out = {};
    TRAITS.forEach(function (T) {
      var u = stats(all, null, T.k), p = stats(mine, wts, T.k);
      if (!u || !u.sd || !p) return;
      var w = p.n / (p.n + PRIOR), m = w * p.m + (1 - w) * u.m;
      var v = w * (p.sd * p.sd + (p.m - m) * (p.m - m)) + (1 - w) * (u.sd * u.sd + (u.m - m) * (u.m - m));
      out[T.k] = { u: u, m: m, sd: Math.max(Math.sqrt(v), u.sd * 0.25), raw: p.m, lean: (p.m - u.m) / u.sd };
    });
    return out;
  }
  function score(t, model) {
    var s = 0, why = [];
    TRAITS.forEach(function (T) {
      var M = model[T.k], v = t[T.k]; if (!M || v == null) return;
      var a = (v - M.m) / M.sd, b = (v - M.u.m) / M.u.sd, d = clamp(-0.5 * a * a - Math.log(M.sd) + 0.5 * b * b + Math.log(M.u.sd), -3, 3);
      s += d; why.push([d, T.say(v)]);
    });
    why.sort(function (x, y) { return y[0] - x[0]; });
    return { s: s, why: why.filter(function (w) { return w[0] > 0.03; }).slice(0, 3).map(function (w) { return w[1]; }) };
  }
  // Two copies of one reader's record (phone, laptop) are joined, never overwritten: purchases by id, the later edit wins.
  function merge(a, b) {
    var by = {}, seen = {}, tx = {}, ck = '';
    [a, b].forEach(function (d) {
      ((d && d.buys) || []).forEach(function (x) { var o = by[x.id]; if (!o || String(x.at) > String(o.at)) by[x.id] = x; });
      var s = (d && d.seen) || {};
      for (var k in s) if (!seen[k] || s[k][0] > seen[k][0]) seen[k] = s[k];
      var x = (d && d.tx) || {}; for (var i in x) if (!tx[i] || x[i][3] > tx[i][3]) tx[i] = x[i];
      if (d && d.checked > ck) ck = d.checked;
    });
    return { buys: Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1; }), seen: sorted(trim(seen)), tx: sorted(tx), checked: ck };
  }
  // A broker's trade history file (Dec 26, 2026), read by its column names, not by broker: a header line that carries a
  // date, an action, a ticker, shares and a price. Layouts it is tested on: Fidelity, Schwab, Vanguard, Robinhood,
  // E*Trade (old and new), Interactive Brokers, Webull, tastytrade, Merrill (tests/test_mine.js). One record per stock,
  // day and side, so loading files that overlap changes nothing. Only stocks: options, crypto, dividends, transfers and
  // unfilled orders are skipped. The account number is never kept. {id: [sym, date, 'B' or 'S', shares, average price]}
  function csvLine(l, sep) {
    sep = sep || ',';
    var out = [], cur = '', q = false;
    for (var i = 0; i < l.length; i++) { var ch = l[i]; if (ch === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    out.push(cur.trim()); return out;
  }
  var COLS = {      // first match wins, so a trade date beats a posting date and a fill price beats an order's price
    date: [/^filled time$/, /^(activity\/)?trade ?date$/, /^run date$/, /^activity date$/, /^transaction ?date$/, /^date\/time$/, /^date( ?& ?time)?$/, /^time$/, /^executed at$/],
    act: [/^side$/, /^trans code$/, /^buy\/sell$/, /^action$/, /^transaction ?type$/, /^activity type$/, /^type$/, /^description ?1?$/],
    sym: [/^symbol$/, /^symbol ?\/ ?cusip/, /^ticker( symbol)?$/, /^instrument$/, /^security (id|symbol)$/],
    sh: [/^filled( qty| quantity)?$/, /^quantity( #)?$/, /^shares$/, /^qty$/, /^units$/],
    px: [/^avg\.? price$/, /^average (fill )?price$/, /^t\. price$/, /^trade ?price$/, /^share price$/, /^(unit )?price( per share)?( ?\(?(\$|usd)\)?)?$/, /^fill price$/],
    amt: [/^(net |principal )?amount( ?\(?\$\)?)?$/, /^proceeds$/, /^value$/],
    kind: [/^asset category$/, /^asset ?class$/, /^instrument type$/, /^security ?type$/], status: [/^status$/], disc: [/^datadiscriminator$/], desc: [/^(transaction )?description ?1?$/], cur: [/^currency$/]
  };
  function heads(c) {
    var h = {}, n = c.map(function (x) { return x.toLowerCase().replace(/\s+/g, ' ').trim(); });
    for (var k in COLS) { h[k] = -1; COLS[k].some(function (re) { for (var i = 0; i < n.length; i++) if (re.test(n[i])) { h[k] = i; return true; } return false; }); }
    return h.date >= 0 && (h.act >= 0 || c[0] === 'Trades') &&      // Interactive Brokers signs the share count instead
       h.sym >= 0 && h.sh >= 0 && h.px >= 0 ? h : null;
  }
  function amount(x) { x = String(x == null ? '' : x).replace(/[$,\s@]/g, ''); return parseFloat(/^\(.*\)$/.test(x) ? '-' + x.slice(1, -1) : x); }
  function dayFrom(x) {            // "12/24/2026 as of 12/23/2026": the trade was on the second date
    x = String(x || ''); var o = /as of (.+)$/i.exec(x); if (o) x = o[1];
    var m = /^\s*(\d{4})-?(\d\d)-?(\d\d)(?!\d)/.exec(x), y; if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^\s*(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d\d)(?!\d)/.exec(x); if (!m || +m[1] > 12 || +m[2] > 31) return null;
    y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  }
  function sideOf(x) {
    x = String(x || '').trim().toLowerCase().replace(/_/g, ' ');
    if (/^(you )?(buy|bought|sell|sold) (to cover|short)\b/.test(x)) return null;      // a short sale and its cover are not a buy; a fund NAMED Short is
    if (/^(you )?(buy|bought|purchased?|bot|b)\b/.test(x)) return /\bto (open|close)\b/.test(x) && /option|call|put/.test(x) ? null : 'B';
    if (/^(you )?(sell|sold|sale|sld|s)\b/.test(x)) return 'S';
    return null;
  }
  // Robinhood puts a line break inside a quoted description: a line with an open quote is joined to the next few.
  function csvRows(text) {
    var L = String(text).replace(/^\uFEFF/, '').split(/\r?\n/), out = [], odd = function (x) { return (x.match(/"/g) || []).length % 2; };
    for (var i = 0; i < L.length; i++) {
      var r = L[i], k = i; while (odd(r) && k < i + 4 && k + 1 < L.length) r += ' ' + L[++k];
      if (odd(r)) out.push(L[i]); else { out.push(r); i = k; }
    }
    return out;
  }
  function brokerFile(text) {
    var sep = null, at = null, seen = false, ib = false, tx = {}, n = 0, skipped = 0;
    csvRows(text).forEach(function (l) {
      if (!l.trim()) return;
      if (!at && !seen) sep = (l.match(/\t/g) || []).length > 3 ? '\t' : (l.match(/;/g) || []).length > 4 && (l.match(/,/g) || []).length < 3 ? ';' : ',';
      var c = csvLine(l, sep), h = heads(c);
      if (h) { at = h; seen = true; ib = c[0] === 'Trades'; return; }        // a file can hold several tables
      if (ib && c[0] !== 'Trades') { at = null; return; }
      if (!at) return;
      var g = function (k) { return at[k] < 0 ? '' : c[at[k]] || ''; }, q = amount(g('sh')), side = ib ? (q > 0 ? 'B' : 'S') : sideOf(g('act')), ds = dayFrom(g('date'));
      if (ib && !/^order$/i.test(g('disc'))) return;
      if (!ib && !side && at.desc >= 0 && /^(purchase|sale)\b/i.test(g('desc'))) side = sideOf(g('desc'));
      if (!side || !ds) return;
      var s = g('sym').toUpperCase().trim().replace(/[.\/ ]/, '-'), sh = Math.abs(q), px = Math.abs(amount(g('px')));
      if ((at.status >= 0 && !/filled|executed/i.test(g('status'))) || !(sh > 0)) return;
      if ((g('kind') && !/stock|equit|^eq$|etf/i.test(g('kind'))) || /option/i.test(g('kind')) || !/^[A-Z]{1,5}(-[A-Z])?$/.test(s) || (g('cur') && !/^usd$/i.test(g('cur'))) || /\b(call|put)\b.*\d/i.test(g('desc'))) { skipped++; return; }
      // tastytrade prints the average price as the money moved per share; the size is the same. A blank price comes from the amount.
      if (!(px > 0) && Math.abs(amount(g('amt'))) > 0) px = Math.abs(amount(g('amt'))) / sh;
      if (!(px > 0)) return;
      var id = s + '|' + ds + '|' + side, o = tx[id] || [s, ds, side, 0, 0];
      o[4] = (o[4] * o[3] + px * sh) / (o[3] + sh); o[3] += sh; tx[id] = o; n++;
    });
    for (var k in tx) { tx[k][3] = Math.round(tx[k][3] * 1e4) / 1e4; tx[k][4] = Math.round(tx[k][4] * 1e4) / 1e4; }
    return seen ? { tx: tx, rows: n, skipped: skipped } : null;
  }
  function lots(tx) { return trips(tx).filter(function (b) { return b.left > 1e-6; }).map(function (b) { return { id: b.id, sym: b.sym, date: b.date, sh: b.left, price: b.price, est: 0, fid: 1 }; }); }
  // Every buy and what became of it: first bought, first sold; within a day buys count before sells (the file's order is not
  // reliable). A sale of shares bought before the file starts has nothing to match and is skipped.
  function trips(tx) {
    var open = {}, all = [], L = Object.keys(tx || {}).map(function (k) { return tx[k]; });
    L.sort(function (a, b) { return a[1] !== b[1] ? (a[1] < b[1] ? -1 : 1) : a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0; });
    L.forEach(function (t) {
      var q = open[t[0]] || (open[t[0]] = []);
      if (t[2] === 'B') { var b = { id: 't|' + t[0] + '|' + t[1], sym: t[0], date: t[1], sh: t[3], left: t[3], price: t[4], out: [] }; q.push(b); all.push(b); return; }
      var left = t[3];
      while (left > 1e-6 && q.length) { var use = Math.min(left, q[0].left); q[0].left = Math.round((q[0].left - use) * 1e4) / 1e4; q[0].out.push([t[1], t[4], use]); left -= use; if (q[0].left <= 1e-6) q.shift(); }
    });
    return all;
  }
  // The look back: the desk's own chart reading (BWA.analyze) run on the bars as they stood the night BEFORE the buy,
  // against the price paid. The price history is split-adjusted and a broker's fill is not, so a fill that sits
  // outside that day's range is tried at the usual split ratios; one that still does not fit is left out.
  function fit(p, bars, i) {
    if (i < 0 || !(p > 0)) return null;
    var lo = bars.l[i] * 0.97, hi = bars.h[i] * 1.03, R = [1, 2, 3, 4, 5, 10, 1.5, 20, 25, 50, 0.5, 0.25, 0.2, 0.1, 0.05];
    for (var k = 0; k < R.length; k++) if (p / R[k] >= lo && p / R[k] <= hi) return p / R[k];
    return null;
  }
  // The desk's trend line: trendlines.py find_line(), line for line (checked against it on 432 random stock-days).
  // As of bar e: {a, touch, slope, broke, span}; broke = sessions since the first close over the line, 0 = not yet.
  function trendLine(H, C, e) {
    function swing(j) { return j >= 2 && j <= e - 2 && H[j] >= H[j - 2] && H[j] >= H[j - 1] && H[j] >= H[j + 1] && H[j] >= H[j + 2]; }
    function tangent(a, lo, hi) { var m = -Infinity, k = -1; for (var j = lo; j <= hi; j++) if (swing(j)) { var s = (H[j] - H[a]) / (j - a); if (s > m) { m = s; k = j; } } return k < 0 ? null : [m, k]; }
    var best = null, seen = [];
    [250, 120, 60].forEach(function (lb) {
      var lo = Math.max(0, e - lb), hi = e - 15, a = lo, f = null, t, b; if (hi - lo < 10) return;
      for (var i = lo; i <= hi; i++) if (H[i] > H[a]) a = i;
      if (seen.indexOf(a) >= 0) return; seen.push(a);
      function at(s, x) { return H[a] + s * (x - a); }
      for (b = Math.max(a + 10, e - 9); b <= e; b++) {
        t = tangent(a, a + 5, b - 3); if (!t || t[0] >= 0) continue;
        if (C[b - 1] <= at(t[0], b - 1) && C[b] > at(t[0], b) && C[e] > at(t[0], e)) f = { a: a, touch: t[1], slope: t[0], broke: e + 1 - b };
      }
      t = tangent(a, a + 5, e - 2);
      if (t && t[0] < 0 && C[e] <= at(t[0], e)) f = { a: a, touch: t[1], slope: t[0], broke: 0 };
      if (!f) return;
      var span = e + 1 - a, lt = at(f.slope, e + 1);
      if (span < 20 || f.touch - a < 8 || (H[a] - lt) / H[a] * 100 < 5 || lt <= 0) return;
      f.span = span; f.lt = lt;
      if (!best || (f.broke > 0) > (best.broke > 0) || ((f.broke > 0) === (best.broke > 0) && span > best.span)) best = f;
    });
    return best;
  }
  function lookback(b, bars, A) {
    var i = bars && bars.d ? bars.d.indexOf(b.date) : -1, n = bars && bars.c ? bars.c.length : 0;
    if (i < 0) return { skip: 'no price history for that day' };
    var young = new Date(bars.d[n - 1]) - new Date(bars.d[0]) < 690 * 864e5;   // the relay sends two years; less means a new issue
    if (i < 8 || (i < 130 && !young)) return { skip: 'not enough history before the buy' };
    var p = fit(b.price, bars, i); if (!p) return { skip: 'the price paid does not match that day' };
    var cut = {}; ['d', 'o', 'h', 'l', 'c', 'v'].forEach(function (k) { cut[k] = bars[k].slice(0, i); });
    var a = A.analyze(b.sym, cut, {}); if (!a) return { skip: 'not enough history before the buy' };
    var base = a.base, r = { p: p, notes: [] }, from = base ? (p / base.buy_point - 1) * 100 : null;
    r.kind = !base ? 'nobase' : from > 5 ? 'late' : from >= 0 ? 'range' : 'early';
    if (!base) r.notes.push('no base the desk could find');
    else {
      r.base = base.weeks + '-week ' + base.kind; r.bp = base.buy_point;
      r.notes.push(from > 5 ? from.toFixed(1) + '% past the ' + base.buy_point.toFixed(2) + ' buy point, over the 5% limit' : from >= 0 ? 'in the buy range, ' + from.toFixed(1) + '% past ' + base.buy_point.toFixed(2) : Math.abs(from).toFixed(1) + '% under the ' + base.buy_point.toFixed(2) + ' buy point, before the breakout');
      if (base.depth > 33) r.notes.push('deep base, ' + Math.round(base.depth) + '%');
      if (base.kind === 'consolidation') r.notes.push('short, loose base');
      else if (base.quality != null && base.quality < 55) r.notes.push('weak base, graded ' + base.quality + ' of 100');
    }
    // An early entry is its own way to buy, not a fault: a trend line break counts as one, by the desk's own line.
    var tl = r.kind === 'range' ? null : trendLine(cut.h, cut.c, i - 1), past = tl ? (p / tl.lt - 1) * 100 : null;
    if (tl && tl.broke <= 5 && past >= -1 && past <= 10) {      // the same limits as the Trendline Breaks list
      r.kind = 'trend';
      r.notes.unshift((tl.broke ? 'trend line broken ' + tl.broke + ' session' + (tl.broke > 1 ? 's' : '') + ' before' : 'breaking its trend line') + ', bought ' + Math.abs(past).toFixed(1) + '% ' + (past >= 0 ? 'over' : 'under') + ' the line at ' + tl.lt.toFixed(2));
    }
    var e = r.kind !== 'early' && r.kind !== 'nobase' ? null : (a.aggressive || []).filter(function (x) { var g = (p / x.price - 1) * 100; return g >= -1 && g <= 5; })[0];
    if (e) { if (/^downtrend line/.test(e.kind)) { r.kind = 'trend'; r.notes.unshift('trend line break, line at ' + e.price.toFixed(2)); } else r.notes.unshift('early entry: ' + e.kind); }
    var ma = a.sma50 ? (p / a.sma50 - 1) * 100 : null;
    if (ma != null && ma < 0) r.notes.push('under the 50-day line');
    else if (ma != null && ma > 25) r.notes.push(Math.round(ma) + '% above the 50-day line');
    var got = 0, sh = 0, bad = false;
    (b.out || []).forEach(function (s) { var x = fit(s[1], bars, bars.d.indexOf(s[0])); if (!x) { bad = true; return; } got += x * s[2]; sh += s[2]; });
    if (b.left > 1e-6 || !sh) { var w = b.left > 1e-6 ? b.left : 1; if (!bad) { got += bars.c[n - 1] * w; sh += w; } r.open = true; }
    if (sh && !bad) r.res = (got / sh / p - 1) * 100;
    if (r.res != null && r.res <= -8.5) r.notes.push(r.open ? 'past the 8% stop' : 'sold past the 8% stop');
    return r;
  }
  // A purchase clicked by hand gives way to the broker's own record of it (same stock, within three days).
  function covered(b, tx) {
    for (var k in tx || {}) { var t = tx[k]; if (t[2] === 'B' && t[0] === b.sym && Math.abs(new Date(t[1]) - new Date(b.date)) <= 3 * 864e5) return true; }
    return false;
  }
  function trim(seen) {          // the 300 stocks looked at most recently
    var ks = Object.keys(seen); if (ks.length <= 300) return seen;
    ks.sort(function (x, y) { return seen[x][1] < seen[y][1] ? 1 : -1; });
    var o = {}; ks.slice(0, 300).forEach(function (k) { o[k] = seen[k]; }); return o;
  }
  function sorted(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { r[k] = o[k]; }); return r; }
  root.BWMODEL = { brokerFile: brokerFile, lots: lots, trips: trips, lookback: lookback, trendLine: trendLine, fit: fit, covered: covered, traits: traits, learn: learn, score: score, merge: merge, TRAITS: TRAITS, NEED: NEED };
  if (typeof document === 'undefined') return;

  // ── storage and sync
  var CFG = root.BWMINE_CFG || {}, RELAY = String(CFG.relay || '').replace(/\/+$/, ''), MBASE = CFG.mbase || '', P = root.BWPOP;
  if (!P) return;
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function f2(x) { return x == null || isNaN(x) ? '–' : Number(x).toFixed(2); }
  function get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function num(v) { v = parseFloat(String(v).replace(/[$,\s]/g, '')); return v > 0 ? v : null; }
  function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
  var ME = merge(get('bw-mine'), null), CODE = null, SYNC, REV = null, timer = null;
  try { CODE = localStorage.getItem('bw-desk-code'); } catch (e) {}
  SYNC = !!(RELAY && CODE);
  function call(method, body) {
    return fetch(RELAY + '/me/mine', { method: method, headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(Object.assign({ code: CODE }, body || {})) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.__s = r.status; return j; }); });
  }
  function took(j) {             // the relay's copy joins ours
    var before = JSON.stringify(ME); REV = (j.mine && j.mine.updated) || null; ME = merge(ME, j.mine); set('bw-mine', ME);
    if (JSON.stringify(ME) !== before) tell();
    return JSON.stringify(merge(j.mine, null)) !== JSON.stringify(ME);
  }
  function pull() { if (SYNC) call('POST').then(function (j) { if (j.__s !== 200) { SYNC = false; tell(); return; } if (took(j)) push(0); }).catch(function () {}); }
  function push(wait) {
    if (!SYNC) return; clearTimeout(timer);
    timer = setTimeout(function () {
      call('PUT', { base: REV, mine: ME }).then(function (j) {
        if (j.__s === 409) { took(j); push(300); } else if (j.__s === 200) REV = j.mine.updated; else SYNC = false;
      }).catch(function () {});
    }, wait);
  }
  function tell() { try { root.dispatchEvent(new CustomEvent('bw-mine')); } catch (e) {} }
  function saved(wait) { set('bw-mine', ME); push(wait); tell(); }
  function held(sym) {
    return ME.buys.filter(function (b) { return !b.gone && !b.sold && !covered(b, ME.tx); }).concat(lots(ME.tx)).filter(function (b) { return !sym || b.sym === sym; });
  }
  root.BWMINE = {
    held: held,
    load: function (text) { var r = brokerFile(text); if (!r) return null; ME = merge(ME, { tx: r.tx, checked: today() }); saved(300); return r; },
    due: function () { return (held().length > 0 || Object.keys(ME.tx).length > 0) && (!ME.checked || new Date(today()) - new Date(ME.checked) >= 7 * 864e5); },
    ok: function () { ME.checked = today(); saved(300); },
    price: function (id, p) { p = num(p); if (!p) return; ME.buys.forEach(function (b) { if (b.id === id) { b.price = p; b.est = 0; b.at = new Date().toISOString(); } }); saved(300); },
    edit: function (id, how) { ME.buys.forEach(function (b) { if (b.id === id) { if (how === 'sold') b.sold = today(); else b.gone = 1; b.at = new Date().toISOString(); } }); saved(300); }
  };

  // ── the button and its little form on the chart
  var CUR = null, OPEN = false, dwell = null, DRAFT = {};
  function dayOf(d, ds) { var s = d.series, i = s && s.d ? s.d.indexOf(ds) : -1; return i < 0 ? null : { lo: s.l[i], hi: s.h[i] }; }
  function lastDay(d) { var s = d.series; return s && s.d && s.d.length ? s.d[s.d.length - 1] : today(); }
  function paint() {
    if (!CUR) return; var n = held(CUR.d.sym).length;
    CUR.b.innerHTML = n ? '&#10003; Bought' : 'I bought this'; CUR.b.classList.toggle('on2', !!n);
    var old = P.body.querySelector('.buypanel'); if (old) old.parentNode.removeChild(old);
    if (!OPEN) return;
    var d = CUR.d, box = document.createElement('div'); box.className = 'alpanel buypanel';
    box.innerHTML = held(d.sym).map(function (b) {
      return '<div class="alr"><b>' + (b.sh ? b.sh + ' shares' : 'Bought') + (b.price ? ' at ' + (b.est ? 'about ' : '') + f2(b.price) : '') + '</b> <span class="st">' + esc(b.date) + (b.est ? ', price is an estimate' : b.fid ? ', from your broker' : '') + '</span> '
        + (b.fid ? '' : '<button type="button" data-do="sold" data-id="' + esc(b.id) + '">Sold it</button> <button type="button" data-do="gone" data-id="' + esc(b.id) + '" aria-label="Delete">&times;</button>') + '</div>';
    }).join('')
      + '<div class="alc"><label>Shares <input class="alin" data-f="sh" inputmode="decimal" autocomplete="off"></label> <label>Date <input class="alin bdate" data-f="date" type="date" max="' + today() + '" value="' + lastDay(d) + '"></label> '
      + '<label>Price <input class="alin" data-f="price" inputmode="decimal" autocomplete="off" placeholder="optional"></label> <button type="button" data-do="save">Save</button></div><div class="sub brange"></div>'
      + (SYNC ? '' : '<div class="sub">Saved in this browser only.</div>');
    CUR.wrap.parentNode.insertBefore(box, CUR.wrap.nextSibling);
    var F = function (k) { return box.querySelector('[data-f=' + k + ']'); };
    function range() {
      var r = dayOf(d, F('date').value);
      box.querySelector('.brange').textContent = r ? 'That day it traded from ' + f2(r.lo) + ' to ' + f2(r.hi) + '. Leave the price blank and it uses the middle, marked est.' : 'No trading that day on this chart. Type the price you paid, or leave it blank.';
    }
    ['sh', 'date', 'price'].forEach(function (k) { if (DRAFT[k]) F(k).value = DRAFT[k]; });      // a repaint keeps what was typed
    box.addEventListener('input', function (e) { var k = e.target.getAttribute('data-f'); if (k) DRAFT[k] = e.target.value; });
    range(); F('date').addEventListener('change', range);
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); box.querySelector('[data-do=save]').click(); } });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var how = b.getAttribute('data-do');
      if (how !== 'save') { root.BWMINE.edit(b.getAttribute('data-id'), how); return; }
      var ds = F('date').value || lastDay(d), p = num(F('price').value), r = dayOf(d, ds);
      ME.buys.push({ id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sym: d.sym, sh: num(F('sh').value), date: ds,
        price: p || (r ? Math.round((r.lo + r.hi) * 50) / 100 : null), est: p ? 0 : 1, at: new Date().toISOString() });
      if (!ME.checked) ME.checked = today();
      snap(d.sym, ME.buys[ME.buys.length - 1]); OPEN = false; DRAFT = {}; saved(300);
    });
  }
  root.addEventListener('bw-chart', function (e) {
    var d = e.detail, tabs = P.body.querySelector('.tabs'); if (!tabs) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'act buyb'; tabs.appendChild(b);
    if (!CUR || CUR.d.sym !== d.sym || !P.isOpen()) { OPEN = false; DRAFT = {}; }
    CUR = { d: d, b: b, wrap: tabs.closest('.tabsw') || tabs }; paint();
    b.addEventListener('click', function () { OPEN = !OPEN; paint(); });
    clearTimeout(dwell);
    dwell = setTimeout(function () {      // looked at for four seconds: counts once a day
      if (document.hidden || !P.isOpen() || !CUR || CUR.d !== d) return;
      var s = ME.seen[d.sym], t = today(); if (s && s[1] === t) return;
      ME.seen[d.sym] = [Math.min((s ? s[0] : 0) + 1, 50), t]; ME.seen = trim(ME.seen); set('bw-mine', ME); push(20000);
    }, 4000);
  });

  // ── Picks for you
  var FILES = null;
  function files() {
    function j(n) { return fetch(MBASE + n, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
    return FILES || (FILES = Promise.all([j('screen.json'), j('quarters.json')]));
  }
  function rowOf(S, r) { var o = {}; S.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }
  function snap(sym, b) {        // what the stock looked like when it was bought
    files().then(function (x) {
      var S = x[0], Q = x[1] || {}, r = S && S.rows && S.rows.filter(function (y) { return y[0] === sym; })[0]; if (!r) return;
      b.t = traits(rowOf(S, r), Q[sym] && Q[sym].q && Q[sym].q[0]); saved(300);
    });
  }
  function signals(strong) {
    var w = {}, add = function (s, n) { w[s] = Math.min((w[s] || 0) + n, 8); };
    ME.buys.forEach(function (b) { if (!b.gone && !covered(b, ME.tx)) add(b.sym, WEIGHT.buy); });
    var since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);    // a stock bought long ago no longer looks the way it did
    for (var k in ME.tx) if (ME.tx[k][2] === 'B' && ME.tx[k][1] >= since) add(ME.tx[k][0], WEIGHT.buy);
    ((get('bw-watchlists') || {}).lists || []).forEach(function (l) { (l.syms || []).forEach(function (s) { add(s, WEIGHT.list); }); });
    ((get('bw-alerts') || {}).rules || []).forEach(function (r) { add(r.sym, WEIGHT.alert); });
    if (!strong) for (var s in ME.seen) add(s, WEIGHT.open * Math.min(ME.seen[s][0], 4) * 0.75);
    return w;
  }
  function picks() {
    return files().then(function (x) {
      var S = x[0], Q = x[1] || {}; if (!S || !S.rows) return null;
      var w = signals(), known = signals(true), all = [], mine = [], wt = [], asBought = {};
      ME.buys.forEach(function (b) { if (!b.gone && b.t) asBought[b.sym] = b.t; });
      S.rows.forEach(function (r) {
        var o = rowOf(S, r);
        o.t = traits(o, Q[o.sym] && Q[o.sym].q && Q[o.sym].q[0]); all.push(o);
        if (w[o.sym]) { mine.push(asBought[o.sym] || o.t); wt.push(w[o.sym]); }
      });
      var res = { n: mine.length, total: all.length };
      if (mine.length < NEED) return res;
      var model = learn(mine, wt, all.map(function (o) { return o.t; }));
      var minRs = (S.criteria && S.criteria.min_rs_rank) || 70;      // the desk's own floor: a laggard is never a pick
      res.minRs = minRs;
      res.lean = TRAITS.filter(function (T) { return model[T.k] && Math.abs(model[T.k].lean) >= 0.35; })
        .sort(function (a, b) { return Math.abs(model[b.k].lean) - Math.abs(model[a.k].lean); }).slice(0, 3)
        .map(function (T) { return T.say(model[T.k].raw); });
      res.rows = all.filter(function (o) { return !known[o.sym] && o.rs >= minRs; }).map(function (o) { var z = score(o.t, model); return { sym: o.sym, close: o.prev, s: z.s, why: z.why }; })
        .sort(function (a, b) { return b.s - a.s; }).slice(0, 20);
      return res;
    });
  }
  root.BWPICKS = picks;

  // ── the look back at every buy, on a press of the button in My Positions (one price-history call per stock)
  var HIST = {}, GROUPS = [['range', 'In the buy range'], ['late', 'Past the buy range'], ['trend', 'On a trend line break'], ['early', 'Before the breakout'], ['nobase', 'No base']];
  function hist(sym) {
    return HIST[sym] || (HIST[sym] = fetch(RELAY + '/?hist=' + encodeURIComponent(sym), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { delete HIST[sym]; return null; }));
  }
  function review(onStep) {
    var L = trips(ME.tx).concat(ME.buys.filter(function (b) { return !b.gone && b.price && !b.est && !covered(b, ME.tx); }).map(function (b) { return { sym: b.sym, date: b.date, sh: b.sh, price: b.price, left: b.sold ? 0 : 1, out: [], nosale: !!b.sold }; }));
    L.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }); L = L.slice(0, 150);
    var syms = L.map(function (b) { return b.sym; }).filter(function (s, i, a) { return a.indexOf(s) === i; }), H = {}, at = 0, done = 0;
    function next() { if (at >= syms.length) return Promise.resolve(); var s = syms[at++]; return hist(s).then(function (j) { H[s] = j; done++; if (onStep) onStep(done, syms.length); return next(); }); }
    return Promise.all([next(), next(), next(), next()]).then(function () {
      return L.map(function (b) { var r = lookback(b, H[b.sym], root.BWA); if (b.nosale) { r.res = null; r.open = false; } r.b = b; return r; });
    });
  }
  root.BWREVIEW = review;
  var rb = document.getElementById('look-btn'), ro = document.getElementById('look-out');
  function pc(x) { return x == null ? '–' : (x >= 0 ? '+' : '') + x.toFixed(1) + '%'; }
  function cls(x) { return (x || 0) >= 0 ? 'pos' : 'neg'; }
  if (rb && ro && root.BWA && RELAY) rb.addEventListener('click', function () {
    rb.disabled = true; ro.innerHTML = '<div class="sum">Loading&hellip;</div>';
    review(function (a, n) { ro.innerHTML = '<div class="sum">Reading charts: ' + a + ' of ' + n + '</div>'; }).then(function (R) {
      rb.disabled = false;
      if (!R.length) { ro.innerHTML = '<div class="sum">No buys with a typed price yet. Load your brokerage history, or use I bought this on a chart.</div>'; return; }
      var ok = R.filter(function (r) { return !r.skip; }), h = '<div class="tblwrap"><table class="board"><tr><th>How it was bought</th><th>Buys</th><th>Winners</th><th>Average result</th></tr>';
      GROUPS.forEach(function (g) {
        var x = ok.filter(function (r) { return r.kind === g[0] && r.res != null; }); if (!x.length) return;
        var m = x.reduce(function (s, r) { return s + r.res; }, 0) / x.length;
        h += '<tr><td class="sym">' + g[1] + '</td><td>' + x.length + '</td><td>' + x.filter(function (r) { return r.res > 0; }).length + '</td><td class="' + cls(m) + '"><b>' + pc(m) + '</b></td></tr>';
      });
      h += '</table></div><div class="tblwrap"><table class="board" data-label="Look back"><tr><th>Sym</th><th>Bought</th><th>Paid</th><th>Result</th><th>Base</th><th>What the chart said the night before</th></tr>';
      R.forEach(function (r) {
        h += '<tr><td class="sym"><a class="tk" href="#chart=' + esc(r.b.sym) + '" data-sym="' + esc(r.b.sym) + '">' + esc(r.b.sym) + '</a></td><td>' + esc(r.b.date) + '</td><td>' + f2(r.b.price) + '</td>'
          + (r.skip ? '<td>–</td><td>–</td><td class="st">' + esc(r.skip) + '</td>' : '<td class="' + cls(r.res) + '"><b>' + pc(r.res) + '</b>' + (r.open ? ' <span class="st">open</span>' : '') + '</td><td class="st">' + esc(r.base || 'none') + '</td><td class="st note">' + esc(r.notes.join('; ')) + '</td>') + '</tr>';
      });
      ro.innerHTML = h + '</table></div>';
    });
  });
  var btn = document.getElementById('picks-btn'), pane = document.getElementById('picks-pane');
  function show() {
    pane.hidden = false; btn.setAttribute('aria-expanded', 'true'); pane.innerHTML = '<div class="st">Working&hellip;</div>';
    picks().then(function (r) {
      var h = '<div class="ph"><b>Picks for you</b><button type="button" class="px" aria-label="Close">&times;</button></div>';
      if (!r) h += '<p>The desk\'s stock list did not load. Try again in a minute.</p>';
      else if (!r.rows) h += '<p>Still learning: ' + r.n + ' of ' + NEED + ' stocks so far. It counts the ones you buy, put on a watchlist, set an alert on, or study for a few seconds.</p>';
      else {
        h += '<p class="st">Learned from ' + r.n + ' of your stocks.' + (r.lean && r.lean.length ? ' On average they are at ' + esc(r.lean.join(', ')) + '.' : '') + ' RS ' + r.minRs + ' or better, best match first, as of the last scan.</p>'
          + '<table class="mini" data-label="Picks for you">' + r.rows.map(function (o) {
            return '<tr><td class="sym"><a class="tk" href="#chart=' + esc(o.sym) + '" data-sym="' + esc(o.sym) + '">' + esc(o.sym) + '</a></td><td>' + f2(o.close) + '</td><td class="st">' + esc(o.why.join(' · ')) + '</td></tr>';
          }).join('') + '</table>';
      }
      pane.innerHTML = h;
    });
  }
  function hide() { pane.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  if (btn && pane) {
    btn.addEventListener('click', function () { if (pane.hidden) show(); else hide(); });
    pane.addEventListener('click', function (e) { if (e.target.closest('.px')) hide(); else if (e.target.closest('a.tk')) setTimeout(hide, 0); });
  }
  root.addEventListener('bw-mine', paint);
  tell(); pull();
})(typeof window !== 'undefined' ? window : globalThis);

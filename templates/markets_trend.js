/* Beehive Wire Market Desk — Trendline Breaks (Todd, Dec 17, 2026: "show stocks premarket, intraday and at day's end
   that are breaking or just broke trend lines so I can buy them before it's obvious to everyone").
   trendlines.json (trendlines.py, every pass) holds each name's downtrend line: its value today and yesterday, the
   prior close, how many sessions ago it broke. During the regular session this file prices every name from the relay
   each minute and sorts it into Breaking now / Just broke / Nearing the line; before the open it shows the premarket
   pass's read (priced at the premarket print), after the close the closing pass's. Volume is not a condition. */
(function () {
  if (typeof document === 'undefined') return;
  var G = window, RELAY = G.BW_RELAY, BASE = G.BW_MBASE || '';
  var box = document.getElementById('tl-out');
  if (!box) return;
  var D = null, busy = false;

  function f2(x) { return Number(x).toFixed(2); }
  function sg(x) { return (x >= 0 ? '+' : '') + Number(x).toFixed(1) + '%'; }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function md(ds) {   // 12/3; a date from another year gets its year (a year-long line starts last December)
    if (!ds) return '–'; var p = ds.split('-'), y = D && D.session ? D.session.slice(0, 4) : p[0];
    return (+p[1]) + '/' + (+p[2]) + (p[0] !== y ? '/' + p[0].slice(2) : '');
  }
  function et(now) {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' })
      .formatToParts(now).reduce(function (o, x) { o[x.type] = x.value; return o; }, {});
    return { date: p.year + '-' + p.month + '-' + p.day, mins: (+p.hour % 24) * 60 + (+p.minute), wd: p.weekday };
  }
  function inSession(now) { var e = et(now); return e.wd !== 'Sat' && e.wd !== 'Sun' && e.mins >= 9 * 60 + 31 && e.mins < 16 * 60; }
  function clock(d) { return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Denver' }) + ' MT'; }

  // trendlines.py classify(), line for line
  function classify(price, lt, broke, c) {
    if (price == null || !lt) return null;
    var past = (price / lt - 1) * 100;
    if (past > c.max_past_line_pct) return null;
    if (broke) return (broke <= c.just_broke_sessions && past >= -1) ? 'just_broke' : null;
    if (past > 0) return 'breaking';
    if (past >= -c.near_pct) return 'near';
    return null;
  }

  function load() {
    return fetch(BASE + 'trendlines.json', { cache: 'no-cache' }).then(function (x) { return x.ok ? x.json() : null; }).then(function (j) {
      if (!j || !j.rows) return null;
      j.recs = j.rows.map(function (a) { var o = {}; j.cols.forEach(function (k, i) { o[k] = a[i]; }); return o; });
      G.BW_TL = {}; j.recs.forEach(function (r) { G.BW_TL[r.sym] = r; });
      j.loaded = Date.now();
      return (D = j);
    });
  }
  function quotes(syms) {
    var batches = [];
    for (var i = 0; i < syms.length; i += 100) batches.push(syms.slice(i, i + 100));
    return Promise.all(batches.map(function (b) {
      return fetch(RELAY + (RELAY.indexOf('?') < 0 ? '?' : '&') + 'q=' + b.join(',')).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; });
    })).then(function (rs) {
      var out = {}, reg = 0, n = 0;
      rs.forEach(function (j) {
        if (!j || !j.quotes) return; n++; if (j.marketState === 'REGULAR') reg++;
        Object.keys(j.quotes).forEach(function (s) { var a = j.quotes[s]; out[s] = { p: a[0], pc: a[1], t: a[5] }; });
      });
      return { q: out, regular: n > 0 && reg >= n / 2 };
    });
  }

  function table(rows, title, note) {
    if (!rows.length) return '<div class="list"><b>' + title + '</b><div class="none" style="font-size:13px;color:var(--mut)">None right now.</div></div>';
    var h = '<div class="list"><b>' + title + '</b>' + (note ? ' <div class="legend">' + note + '</div>' : '') +
      '<div class="tblwrap"><table class="board mv"><tr><th>Sym</th><th>Price</th><th>Chg</th><th>Line today</th><th>vs line</th><th>Broke</th>' +
      '<th>Line drawn</th><th>RS</th><th>vs 200d</th><th>Earnings</th></tr>';
    rows.forEach(function (r) {
      var chg = r.prev ? (r.px / r.prev - 1) * 100 : null, v200 = r.s200 ? (r.px / r.s200 - 1) * 100 : null;
      var broke = r.st === 'breaking' ? '<b>today</b>' : (r.broke ? (r.broke === 1 ? 'yesterday' : r.broke + ' sessions ago') : '–');
      h += '<tr><td class="sym"><a class="tk" href="#chart=' + esc(r.sym) + '" data-sym="' + esc(r.sym) + '"' + (r.name ? ' title="' + esc(r.name) + '"' : '') + '>' + esc(r.sym) + '</a></td>' +
        '<td>' + f2(r.px) + '</td>' +
        '<td class="' + ((chg || 0) >= 0 ? 'pos' : 'neg') + '">' + (chg == null ? '–' : sg(chg)) + '</td>' +
        '<td>' + f2(r.lt) + '</td>' +
        '<td class="' + (r.past >= 0 ? 'pos' : 'neg') + '"><b>' + sg(r.past) + '</b></td>' +
        '<td class="st">' + broke + '</td>' +
        '<td class="st">' + md(r.a_d) + ' high ' + f2(r.a_p) + ' &rarr; ' + md(r.t_d) + ' ' + f2(r.t_p) + ' &middot; ' + Math.round(r.span / 5) + 'w</td>' +
        '<td>' + (r.rs == null ? '–' : r.rs) + '</td>' +
        '<td class="' + ((v200 || 0) >= 0 ? 'pos' : 'neg') + '">' + (v200 == null ? '–' : sg(v200)) + '</td>' +
        '<td class="st">' + md(r.ne) + '</td></tr>';
    });
    return h + '</table></div></div>';
  }

  function paint(price, when, how) {
    var c = D.criteria, g = { breaking: [], just_broke: [], near: [] };
    D.recs.forEach(function (r) {
      var p = price(r);
      if (p == null) return;
      var st = classify(p.px, r.lt, r.broke, c);
      if (!st) return;
      g[st].push({ sym: r.sym, name: r.name, px: p.px, prev: p.prev, lt: r.lt, past: (p.px / r.lt - 1) * 100, broke: r.broke, st: st,
                   a_d: r.a_d, a_p: r.a_p, t_d: r.t_d, t_p: r.t_p, span: r.span, rs: r.rs, s200: r.s200, ne: r.ne });
    });
    var byRs = function (a, b) { return (b.rs || 0) - (a.rs || 0); };
    g.breaking.sort(byRs); g.near.sort(function (a, b) { return b.past - a.past; });
    g.just_broke.sort(function (a, b) { return a.broke - b.broke || byRs(a, b); });
    box.innerHTML = '<div class="legend">' + how + ' ' + when + '. ' + D.recs.length + ' downtrend lines tracked across ' + D.universe_size +
      ' names (S&amp;P 500, Nasdaq-100, the desk list). The line runs from the high of the last year (or six or three months) through the ' +
      'highest lower high after it. To show: price $' + c.min_price + '+, RS rank ' + c.min_rs_rank + '+, no more than ' + c.max_under_200d_pct +
      '% under the 200-day line, ' + c.max_off_high_pct + '% or less off the 52-week high, no more than ' + c.max_past_line_pct +
      '% past the line. Tap a ticker for the chart with the line drawn.</div>' +
      table(g.breaking, 'Breaking now', 'over the line today, closed under it yesterday') +
      table(g.just_broke, 'Just broke', 'first close over the line 1&ndash;' + c.just_broke_sessions + ' sessions ago, still over it') +
      table(g.near, 'Nearing the line', 'within ' + c.near_pct + '% under it');
  }

  function fromFile(note) {
    var b = new Date(D.built), how = D.kind === 'premarket' ? 'Premarket read, priced at the premarket print where one traded (prior close otherwise), as of'
      : D.kind === 'close' ? 'Closing read, as of' : 'Read from the pass at';
    paint(function (r) { return { px: r.price, prev: r.pc }; }, clock(b) + ' on ' + md(D.session) + (note || ''), how);
  }

  function run() {
    if (busy || document.hidden) return;
    busy = true;
    if (D && Date.now() - D.loaded > 10 * 60000) D = null;   // pick up the next pass's file
    (D ? Promise.resolve(D) : load()).then(function (S) {
      if (!S) { box.innerHTML = '<div class="none" style="font-size:13px;color:var(--mut)">The trendline read prints with the next pass.</div>'; return null; }
      var now = new Date();
      if (!RELAY || !inSession(now)) { fromFile(); return null; }
      // The lines are priced for the file's own session; until today's first pass prints, show that read as it stands.
      if (S.session !== et(now).date) { fromFile(' (today\'s first pass has not printed yet)'); return null; }
      return quotes(S.recs.map(function (r) { return r.sym; })).then(function (Q) {
        if (!Q.regular) { fromFile(); return; }
        paint(function (r) { var q = Q.q[r.sym]; return q && q.p != null ? { px: q.p, prev: q.pc || r.pc } : null; },
              clock(now) + ', refreshed every minute', 'Live prices as of');
      });
    }).catch(function () { if (D) fromFile(); }).then(function () { busy = false; });
  }
  run();
  setInterval(run, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) run(); });
})();

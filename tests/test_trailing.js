// node tests/test_trailing.js: the twelve-month EPS and sales behind the chart's EPS + Sales strip (BWA.trailing, BWA.strip).
const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '..', 'templates', 'markets_analyze.js'), 'utf8'));
let bad = 0;
const check = (n, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(got) + ' want ' + JSON.stringify(want)); };
const Q = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31'];
const r = t => t.map(p => [new Date(p.t).toISOString().slice(0, 10), p.e == null ? null : +p.e.toFixed(2), p.s]);
const plain = { q: Q.map(d => [d, 1, 100, 200, 100]), y: [['2025-12-31', 2.5, 100, 500, 25], ['2024-12-31', 2, null, 400, null]] };
check('sum of four quarters, year-ago quarters worked back', r(globalThis.BWA.trailing(plain)).slice(-1), [['2026-09-30', 4, 800]]);
check('fiscal years carry it back', r(globalThis.BWA.trailing(plain))[0], ['2024-12-31', 2, 400]);
check('a missing quarter gives no figure', r(globalThis.BWA.trailing({ q: [Q[0], Q[1], Q[3]].map(d => [d, 1, null, 200, null]) })), []);
const split = { q: Q.map(d => [d, 1, null, 200, null]).concat([['2025-09-30', 1, null, 200, null]]), y: [['2025-09-30', 20, null, 700, null]] };
check('no quarter figure on that date: the year stands', r(globalThis.BWA.trailing(split))[0], ['2025-09-30', 20, 700]);
const both = { q: Q.map(d => [d, 1, null, 200, null]), y: [['2026-09-30', 40, null, 800, null], ['2025-09-30', 20, null, 700, null]] };
check('years on a pre-split share count are put on today\'s', r(globalThis.BWA.trailing(both))[0], ['2025-09-30', 2, 700]);
const st = globalThis.BWA.strip([{ t: Date.parse('2026-01-01T12:00:00Z'), e: -1, s: 100 }, { t: Date.parse('2026-04-01T12:00:00Z'), e: 2, s: 121 }], ['2025-12-01', '2026-01-01', '2026-04-01', '2026-05-01']);
check('no line through a loss', st.fle, [null, null, 2, 2]); check('the loss still reads', st.fe, [null, -1, 2, 2]); check('sales line', st.fls, [null, 100, 121, 121]);
process.exit(bad ? 1 : 0);

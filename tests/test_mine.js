/* node tests/test_mine.js — the reader's purchases, Fidelity file, look back and Picks for you (templates/markets_mine.js) */
const assert = require("assert"), path = require("path"), fs = require("fs"), vm = require("vm");
for (const f of ["markets_analyze.js", "markets_mine.js"]) vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../templates", f), "utf8"));
const M = globalThis.BWMODEL, A = globalThis.BWA;
const head = 'Run Date,Account,Account Number,Action,Symbol,Description,Type,Price ($),Quantity,Commission ($),Fees ($),Accrued Interest ($),Amount ($),Settlement Date';
const row = (d, side, s, p, q) => `${d},ROTH IRA,<acct>,"YOU ${side} ${s}, INC (${s}) (Cash)",${s},"${s}, INC",Cash,${p},"${q}","","","",1,${d}`;
const csv = ["\uFEFF", "", head, row("11/05/2026", "SOLD", "AAA", 12, "-60"), row("11/05/2026", "BOUGHT", "AAA", 10, 100), row("11/05/2026", "BOUGHT", "AAA", 11, 100),
  row("11/06/2026", "SOLD", "BBB", 50, "-10"), row("11/06/2026", "BOUGHT", "-AAPL261218C200", 5, 1), '11/06/2026,ROTH IRA,x,DIVIDEND RECEIVED,AAA,AAA,Cash,,,,,,3,', "", '"The data and information..."'].join("\r\n");
const f = M.fidelity(csv);
assert.equal(f.rows, 4); assert.deepEqual(f.tx["AAA|2026-11-05|B"], ["AAA", "2026-11-05", "B", 200, 10.5]);
assert.ok(!JSON.stringify(f).includes("acct"), "account number is never kept");
assert.equal(M.fidelity("hello,world"), null);
let l = M.lots(f.tx); assert.equal(l.length, 1); assert.equal(l[0].sh, 140); // buys before sells within a day; the BBB sale matches nothing
const m1 = M.merge({ tx: f.tx }, { tx: f.tx }); assert.deepEqual(m1.tx, M.merge({ tx: f.tx }, null).tx); // the same file twice changes nothing
assert.ok(M.covered({ sym: "AAA", date: "2026-11-04" }, f.tx)); assert.ok(!M.covered({ sym: "AAA", date: "2026-10-01" }, f.tx));
const two = M.merge({ buys: [{ id: "1", sym: "A", date: "2026-01-02", at: "1" }] }, { buys: [{ id: "1", sym: "A", date: "2026-01-02", at: "2", gone: 1 }, { id: "2", sym: "B", date: "2026-01-01", at: "1" }] });
assert.deepEqual(two.buys.map(b => [b.id, b.gone || 0]), [["2", 0], ["1", 1]]);
// a flat base at 100 after a climb, then a run: the same stock bought in range, late, and across a 2-for-1 split
const bars = { d: [], o: [], h: [], l: [], c: [], v: [] }; let day = new Date("2025-01-01");
for (let i = 0; i < 520; i++) {
  const c = i < 300 ? 60 + i * 0.13 : i < 340 ? 95 + 3 * Math.sin(i / 3) : 100.5 + (i - 340) * 0.6;
  bars.d.push(day.toISOString().slice(0, 10)); day = new Date(+day + 864e5 * 1.4);
  bars.o.push(c); bars.h.push(c + 0.5); bars.l.push(c - 0.5); bars.c.push(c); bars.v.push(1e6);
}
const buy = i => ({ sym: "X", date: bars.d[i], price: bars.c[i], sh: 10, left: 10, out: [] });
const good = M.lookback(buy(341), bars, A), late = M.lookback(buy(365), bars, A);
assert.equal(good.kind, "range", JSON.stringify(good)); assert.equal(late.kind, "late", JSON.stringify(late)); assert.ok(good.res > late.res);
const split = M.lookback({ ...buy(341), price: bars.c[341] * 2, left: 0, out: [[bars.d[360], bars.c[360], 10]] }, bars, A);
assert.equal(split.kind, "range"); assert.ok(split.res > 0 && split.res < 20, "a split is not a loss: " + split.res);
assert.ok(M.lookback({ ...buy(341), price: 7 }, bars, A).skip); assert.ok(M.lookback(buy(50), bars, A).skip);
const cut = {}; for (const k in bars) cut[k] = bars[k].slice(0, 342); // nothing after the buy may change what the chart said then
assert.deepEqual(M.lookback(buy(341), cut, A).notes, good.notes);
// picks: a reader of high-growth leaders is shown the high-growth leader, not the laggard
const mk = (rs, eps) => ({ rs, eps, rev: eps / 2, piv: 0, high: -5, ma: 5, liq: 8 }); const all = []; for (let i = 0; i < 200; i++) all.push(mk(i % 100, (i * 37) % 120 - 40));
const mine = Array.from({ length: 10 }, (_, i) => mk(90 + i % 5, 80 + i * 4)), mod = M.learn(mine, mine.map(() => 5), all);
assert.ok(M.score(mk(94, 90), mod).s > M.score(mk(20, -20), mod).s + 1); assert.ok(M.score(mk(94, 90), mod).why.length);
assert.ok(isFinite(M.score({ rs: 90 }, mod).s));
// a year-high, lower highs under a straight line, then a close through it: bought that day = a trend line buy
{ const H = [], C = []; for (let i = 0; i < 300; i++) { const c = i < 240 ? 50 + i * 0.2 : 98 - (i - 240) * 0.2 + ((i % 10) === 0 ? 0 : -3); H.push(c + 0.2); C.push(c); }
  const f = M.trendLine(H, C, 299); assert.ok(f && f.broke === 0 && f.slope < 0, JSON.stringify(f)); C.push(f.lt + 1); H.push(f.lt + 1.2);
  assert.equal(M.trendLine(H, C, 300).broke, 1); }
console.log("all passed");

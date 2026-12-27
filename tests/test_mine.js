/* node tests/test_mine.js — the reader's purchases, Fidelity file, look back and Picks for you (templates/markets_mine.js) */
const assert = require("assert"), path = require("path"), fs = require("fs"), vm = require("vm");
for (const f of ["markets_analyze.js", "markets_mine.js"]) vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../templates", f), "utf8"));
const M = globalThis.BWMODEL, A = globalThis.BWA;
const head = 'Run Date,Account,Account Number,Action,Symbol,Description,Type,Price ($),Quantity,Commission ($),Fees ($),Accrued Interest ($),Amount ($),Settlement Date';
const row = (d, side, s, p, q) => `${d},ROTH IRA,<acct>,"YOU ${side} ${s}, INC (${s}) (Cash)",${s},"${s}, INC",Cash,${p},"${q}","","","",1,${d}`;
const csv = ["\uFEFF", "", head, row("11/05/2026", "SOLD", "AAA", 12, "-60"), row("11/05/2026", "BOUGHT", "AAA", 10, 100), row("11/05/2026", "BOUGHT", "AAA", 11, 100),
  row("11/06/2026", "SOLD", "BBB", 50, "-10"), row("11/06/2026", "BOUGHT", "-AAPL261218C200", 5, 1), '11/06/2026,ROTH IRA,x,DIVIDEND RECEIVED,AAA,AAA,Cash,,,,,,3,', "", '"The data and information..."'].join("\r\n");
const f = M.brokerFile(csv);
assert.equal(f.rows, 4); assert.deepEqual(f.tx["AAA|2026-11-05|B"], ["AAA", "2026-11-05", "B", 200, 10.5]);
assert.ok(!JSON.stringify(f).includes("acct"), "account number is never kept");
assert.equal(M.brokerFile("hello,world"), null);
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
// every broker's layout: 10 AAPL bought at 100, 4 sold at 110, plus rows that must be ignored
const files = {
  schwab: `"Transactions  for account XXXX-1234 as of 12/24/2026"\n"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"\n"12/22/2026","Sell","AAPL","APPLE INC","4","$110.00","$0.01","$439.99"\n"12/21/2026 as of 12/18/2026","Buy","AAPL","APPLE INC","10","$100.00","","-$1,000.00"\n"12/20/2026","Buy to Open","AAPL 01/15/2027 100.00 C","CALL APPLE INC","1","$5.00","$0.65","-$500.65"\n"12/19/2026","Qualified Dividend","AAPL","APPLE INC","","","","$4.00"\n"Transactions Total","","","","","","","$1"`,
  vanguard: `Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,\n1,APPLE,AAPL,6,110,660,\n\n\nAccount Number,Trade Date,Settlement Date,Transaction Type,Transaction Description,Investment Name,Symbol,Shares,Share Price,Principal Amount,Commission Fees,Net Amount,Accrued Interest,Account Type,\n1,12/22/2026,12/23/2026,Sell,Sell,APPLE,AAPL,-4.0,110.00,440.00,0.0,440.00,0.0,CASH,\n1,2026-12-18,12/21/2026,Buy,Buy,APPLE,AAPL,10.0,100.00,-1000.00,0.0,-1000.00,0.0,CASH,\n1,12/18/2026,12/18/2026,Reinvestment,Dividend Reinvestment,APPLE,AAPL,0.1,100,-10,0,-10,0,CASH,`,
  robinhood: `"Activity Date","Process Date","Settle Date","Instrument","Description","Trans Code","Quantity","Price","Amount"\n"12/22/2026","12/22/2026","12/23/2026","AAPL","Apple\nCUSIP: 037833100","Sell","4","$110.00","$440.00"\n"12/18/2026","12/18/2026","12/21/2026","AAPL","Apple","Buy","10","$100.00","($1,000.00)"\n"12/17/2026","12/17/2026","12/18/2026","AAPL","AAPL 1/15/2027 Call $100.00","BTO","1","$5.00","($500.04)"\n"12/17/2026","12/17/2026","12/18/2026","AAPL","Cash Div","CDIV","","","$4.00"`,
  etradeOld: `For Account:,#####1234\n\nTransactionDate,TransactionType,SecurityType,Symbol,Quantity,Amount,Price,Commission,Description\n12/22/26,Sold,EQ,AAPL,-4,440.00,110.00,0,APPLE\n12/18/26,Bought,EQ,AAPL,10,-1000.00,100.00,0,APPLE\n12/17/26,Bought To Open,OPTN,AAPL Jan 15 '27 $100 Call,1,-500,5,0.65,CALL\n12/17/26,Dividend,EQ,AAPL,0,4,0,0,APPLE`,
  etradeNew: `Activity/Trade Date,Transaction Date,Settlement Date,Activity Type,Description,Symbol,Cusip,Quantity #,Price $,Amount $,Commission,Category,Note\n12/22/26,12/22/26,12/23/26,Sold,APPLE,AAPL,037833100,-4.0,110.00,440.00,0.0,--,--\n12/18/26,12/18/26,12/21/26,Bought,APPLE,AAPL,037833100,10.0,100.00,-1000.00,0.0,--,--`,
  ibkr: `Statement,Header,Field Name,Field Value\nTrades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code\nTrades,Data,Order,Stocks,USD,AAPL,"2026-12-18, 10:30:00",10,100,101,-1000,-1,1001,0,10,O\nTrades,Data,Order,Stocks,USD,AAPL,"2026-12-22, 09:52:00",-4,110,111,440,-0.35,0,0,0,C\nTrades,SubTotal,,Stocks,USD,AAPL,,6,,,,,,,,\nTrades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code\nTrades,Data,Order,Equity and Index Options,USD,AAPL 15JAN27 100 C,"2026-12-18, 10:30:00",1,5,5,-500,-1,501,0,0,O\nDividends,Header,Currency,Date,Description,Amount\nDividends,Data,USD,2026-12-18,AAPL,4`,
  webull: `Name,Symbol,Side,Status,Filled,Total Qty,Price,Avg Price,Time-in-Force,Placed Time,Filled Time\nApple,AAPL,Sell,Filled,4,4,109.00,110.00,DAY,12/21/2026 10:00:00 EST,12/22/2026 10:00:01 EST\nApple,AAPL,Buy,Filled,10,10,@101,100.00,DAY,12/18/2026 10:00:00 EST,12/18/2026 10:00:01 EST\nApple,AAPL,Buy,Cancelled,0,10,90.00,,GTC,12/17/2026 10:00:00 EST,\n,AAPL270115C00100000,Buy,Filled,1,1,5,5,DAY,12/18/2026 10:00:00 EST,12/18/2026 10:00:00 EST`,
  tastytrade: `Date,Type,Sub Type,Action,Symbol,Instrument Type,Description,Value,Quantity,Average Price,Commissions,Fees,Multiplier,Root Symbol,Underlying Symbol,Expiration Date,Strike Price,Call or Put,Order #,Total,Currency\n2026-12-22T09:39:10-0500,Trade,Sell to Close,SELL_TO_CLOSE,AAPL,Equity,Sold 4 AAPL @ 110.00,440.00,4,110.00,0,0,,,,,,,1,440,USD\n2026-12-18T09:39:10-0500,Trade,Buy to Open,BUY_TO_OPEN,AAPL,Equity,Bought 10 AAPL @ 100.00,"-1,000.00",10,-100.00,0,0,,,,,,,1,-1000,USD\n2026-12-18T09:39:10-0500,Trade,Buy to Open,BUY_TO_OPEN,AAPL  270115C00100000,Equity Option,Bought 1 AAPL,-500,1,-500,-1,0,100,AAPL,AAPL,1/15/27,100,CALL,1,-501,USD`,
  merrill: `"Trade Date","Settlement Date","Account","Description","Type","Symbol/ CUSIP","Quantity","Price","Amount"\n"12/22/2026","12/23/2026","CMA 1234","Sale APPLE INC","SecurityTransactions","AAPL","-4","$110.00","$440.00"\n"12/18/2026","12/21/2026","CMA 1234","Purchase APPLE INC","SecurityTransactions","AAPL","10","$100.00","($1,000.00)"`,
};
for (const [k, v] of Object.entries(files)) assert.deepEqual(M.brokerFile(v)?.tx, { "AAPL|2026-12-18|B": ["AAPL", "2026-12-18", "B", 10, 100], "AAPL|2026-12-22|S": ["AAPL", "2026-12-22", "S", 4, 110] }, k);
assert.equal(M.brokerFile(head + "\n" + row("11/05/2026", "SOLD", "SQQQ", 12, "-60").replace("SQQQ, INC (SQQQ)", "PROSHARES ULTRAPRO SHORT QQQ (SQQQ)")).rows, 1);
assert.equal(M.brokerFile('Date,Action,Symbol,Quantity,Price\n12/18/2026,Sell Short,AAPL,5,100\n12/18/2026,Buy to Cover,AAPL,5,100').rows, 0);
assert.equal(M.brokerFile('Date,Description,Amount\n12/18/2026,Coffee,4'), null);
console.log(Object.keys(files).length + " broker layouts read");
console.log("all passed");

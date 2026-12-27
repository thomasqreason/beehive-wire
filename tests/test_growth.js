// node tests/test_growth.js: sort values, sort order and the trading-day count behind the E (templates/markets_growth.html)
const fs = require("fs"), vm = require("vm"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../templates/markets_growth.html"), "utf8").replace(/^[\s\S]*?<script>/, "").replace(/<\/script>[\s\S]*$/, "").replace(/\{\{[^}]*\}\}/g, '"/"');
const c = vm.createContext({ Intl }); vm.runInContext(src, c);
const { sessions, val, order } = c.BWGROW, T = "2026-12-26", v = (t) => Array.from(val(t, T));
assert.equal(sessions("2026-12-26", "2027-01-06", ["2027-01-01"]), 7);          // Sat to Wed after next, New Year's Day closed
assert.equal(sessions("2026-12-28", "2026-12-28", []), 0); assert.equal(sessions("2026-12-28", "2026-12-24", []), null);
assert.deepEqual(v("+12.5%"), [1, 12.5]); assert.deepEqual(v("−3.2%"), [1, -3.2]); assert.deepEqual(v("$1.2B"), [1, 1.2e9]); assert.deepEqual(v("1,234.50"), [1, 1234.5]);
assert.deepEqual(v("+120% (2.2x)"), [1, 120]); assert.deepEqual(v("101.10–106.15"), [1, 101.1]); assert.deepEqual(v("–"), [9, 0]); assert.deepEqual(v(""), [9, 0]);
assert.deepEqual(v("7w flat base"), [1, 7]); assert.equal(v("In buy range")[0], 2); assert.deepEqual(v("5d ago"), [1, -5]);
assert.ok(v("Jan 7")[1] > v("Dec 28")[1]); assert.ok(v("30% off high")[1] < v("-9%")[1]);
assert.ok(v("2/10/27")[1] > v("12/28/26")[1]); assert.ok(v("2/10")[1] > v("12/28")[1]);
const cells = ["+5%", "–", "+40%", "-2%", "+5%"].map((t) => val(t, T));
assert.deepEqual(Array.from(order(cells, -1)), [2, 0, 4, 3, 1]); assert.deepEqual(Array.from(order(cells, 1)), [3, 0, 4, 2, 1]);   // blanks last both ways, ties in place
console.log("all passed");

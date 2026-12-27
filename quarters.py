"""
Quarterly sales and earnings per share against the same quarter a year earlier (the C in O'Neil's CAN SLIM), for the
chart pop-up (Dec 26, 2026). Source: SEC filings (data.sec.gov companyfacts), GAAP diluted EPS. Yahoo keeps only five
quarters, which is one comparison; the filings go back years.

data/markets/quarters.json: {"SYM": {"at": iso, "cik": [47217], "q": [[end, eps, eps_yoy, sales, sales_yoy], ...]}}
newest first, up to 8 quarters, and "y" the same for up to 5 fiscal years (the A in CAN SLIM). eps_yoy is a percent, "loss" when the year-ago quarter lost money, or null.
A company with no quarterly SEC data (foreign filers) has "q": [].
"m" is the after-tax margin of the newest quarter (profit over sales, percent), "roe" the return on equity of the last
fiscal year (profit over the average of its opening and closing equity, percent; null when equity is negative).
growth_file() cuts the book down to the site's growth.json, the small file behind the growth columns on the lists.

python quarters.py            refresh everything that is due
python quarters.py HPQ NVDA   refresh these now
"""
from __future__ import annotations

import json
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data" / "markets"
FILE = DATA / "quarters.json"
UA = {"User-Agent": "Mozilla/5.0 (compatible; financial-data-reader/1.0)"}
EPS_TAGS = ("EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic")
REV_TAGS = ("BankRevenue", "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenuesNetOfInterestExpense",
            "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet")
SHARE_TAGS = ("WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic")
NI_TAGS = ("NetIncomeLoss", "ProfitLoss")
EQ_TAGS = ("StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest")
KEEP, KEEP_Y = 8, 5
_lock, _next = threading.Lock(), [0.0]


def _sec(url: str):
    """SEC asks for no more than 10 requests a second; this stays at 5 across all threads."""
    import requests
    with _lock:
        wait = max(0.0, _next[0] - time.monotonic())
        _next[0] = time.monotonic() + wait + 0.2
    time.sleep(wait)
    r = requests.get(url, headers=UA, timeout=20)
    r.raise_for_status()
    return r.json()


OTHER_CLASS = {"GOOGL": "GOOG", "BRK-B": "BRK-A", "BF-B": "BF-A", "FOXA": "FOX", "NWSA": "NWS"}   # Yahoo files the links under one class


def find_ciks(sym: str) -> list[int]:
    """The filer numbers behind the company's 10-Qs and 10-Ks, read from the links in Yahoo's filings list. More than
    one after a reorganization (BlackRock, Exxon): the old number holds the history, the new one the latest quarters."""
    import yfinance as yf
    for s in [sym] + ([OTHER_CLASS[sym]] if sym in OTHER_CLASS else []):
        rows = yf.Ticker(s).sec_filings
        out: list[int] = []
        for r in rows if isinstance(rows, list) else []:
            m = re.search(r"_(\d{3,10})$", str(r.get("edgarUrl") or ""))
            if m and str(r.get("type", "")).startswith(("10-Q", "10-K")) and int(m.group(1)) not in out:
                out.append(int(m.group(1)))
        if out:
            return out[:3]
    return []


def facts_of(ciks: list[int]) -> dict:
    """The us-gaap facts of every filer number, joined."""
    gaap: dict = {}
    for cik in ciks:
        try:
            doc = _sec(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json")
        except Exception as e:  # noqa: BLE001
            if getattr(getattr(e, "response", None), "status_code", None) == 404:   # files nothing machine-readable
                continue
            raise
        for tag, body in ((doc.get("facts") or {}).get("us-gaap") or {}).items():
            units = gaap.setdefault(tag, {}).setdefault("units", {})
            for u, rows in (body.get("units") or {}).items():
                units.setdefault(u, []).extend(rows)
    return {"facts": {"us-gaap": bank_revenue(gaap)}}


def bank_revenue(gaap: dict) -> dict:
    """A bank's sales are net interest income plus noninterest income. Many regional banks tag no total, only their fee
    contracts, which made BankUnited's sales $6M a quarter against $280M (Dec 26, 2026). Adds the sum as "BankRevenue"."""
    rows = lambda t: ((gaap.get(t) or {}).get("units") or {}).get("USD", [])   # noqa: E731
    fee = {(r.get("start"), r["end"], r["accn"]): r["val"] for r in rows("NoninterestIncome") if r.get("val") is not None}
    out = [{**r, "val": r["val"] + fee[k]} for r in rows("InterestIncomeExpenseNet")
           if r.get("val") is not None and (k := (r.get("start"), r["end"], r["accn"])) in fee]
    if out:
        gaap["BankRevenue"] = {"units": {"USD": out}}
    return gaap


def yahoo_fill(sym: str, rows: list[list]) -> tuple[list[list], str | None]:
    """Yahoo's last five quarters, used only for what the filings leave blank: a newer quarter, a missing number, or a
    company with no quarterly SEC data (foreign filers, new issues). Returns the rows and the currency if not USD."""
    import yfinance as yf
    from markets import EPS_ROWS, REV_ROWS, stmt_val
    tk = yf.Ticker(sym)
    q = tk.quarterly_income_stmt
    if q is None or q.empty:
        return rows, None
    cur = None
    if not rows:
        cur = (tk.info or {}).get("financialCurrency")
    have = {c.date(): (stmt_val(q, c, EPS_ROWS), stmt_val(q, c, REV_ROWS)) for c in q.columns}
    near = lambda d, ds, n=12: next((x for x in ds if abs((x - d).days) <= n), None)   # noqa: E731
    rows = [list(r) for r in rows]
    top = date.fromisoformat(rows[0][0]) if rows else date.min
    for d, (e, v) in sorted(have.items()):
        mine = {date.fromisoformat(r[0]): r for r in rows}
        k = near(d, mine)
        if k is None:
            if d <= top or (e is None and v is None):
                continue
            r = [d.isoformat(), None, None, None, None]
            rows.append(r)
        else:
            r = mine[k]
        ago = d - timedelta(days=365)
        y0, r0 = have.get(near(ago, have)) or (None, None), mine.get(near(ago, mine)) or [None] * 5
        for a, b, now, old in ((1, 2, e, y0[0] if y0[0] is not None else r0[1]), (3, 4, v, y0[1] if y0[1] is not None else r0[3])):
            if r[a] is None and now is not None:
                r[a], r[b] = (round(now, 2), _chg((now, old))) if a == 1 else _sales((now, old))
    return sorted(rows, key=lambda r: r[0], reverse=True)[:KEEP], cur if cur and cur != "USD" else None


def _periods(gaap: dict, tags, unit_is: str = "USD") -> list[dict]:
    """Per tag, {(end, kind): {accession: (value, filed)}}; kind = Q (a quarter), 9 (nine months), Y (a year)."""
    out = []
    for tag in tags:
        for unit, rows in (gaap.get(tag) or {}).get("units", {}).items():
            if not unit.startswith(unit_is):
                continue
            got: dict = {}
            for r in rows:
                if not r.get("start") or r.get("val") is None:
                    continue
                n = (date.fromisoformat(r["end"]) - date.fromisoformat(r["start"])).days
                k = "Q" if 80 <= n <= 100 else "9" if 260 <= n <= 285 else "Y" if 350 <= n <= 380 else None
                if k == "Y" and not str(r.get("form") or "10-K").startswith("10-K"):
                    continue   # some utilities print trailing twelve months in every 10-Q; only a 10-K is a fiscal year
                if k:
                    got.setdefault((date.fromisoformat(r["end"]), k), {})[r["accn"]] = (float(r["val"]), r["filed"])
            if got:
                out.append(got)
    return out


def _ago(got: dict, end: date, kind: str):
    return next((e for (e, k) in got if k == kind and 350 <= (end - e).days <= 380), None)


def _pair(got: dict, end: date, kind: str):
    """(value, year-ago value), both from the latest filing that prints the two side by side, so a stock split
    between the two years cannot skew the change."""
    now = got.get((end, kind))
    if not now:
        return None
    e0 = _ago(got, end, kind)
    old = got.get((e0, kind), {}) if e0 else {}
    both = [a for a in now if a in old]
    if both:
        a = max(both, key=lambda x: now[x][1])
        return now[a][0], old[a][0]
    v = max(now.values(), key=lambda x: x[1])[0]
    return v, None


def _nine(got: dict, end: date):
    """End of the nine months inside the fiscal year that ends on `end`."""
    return next((e for (e, k) in got if k == "9" and 80 <= (end - e).days <= 105), None)


def _quarter(sets: list[dict], end: date, ni=None):
    """The quarter ending `end`: as filed, else the year less its first nine months (no 10-Q covers a fourth quarter).
    With `ni`, a share split between the two filings is taken out of the nine-month EPS."""
    for got in sets:
        p = _pair(got, end, "Q")
        if p:
            return p
    for got in sets:
        y, e9 = _pair(got, end, "Y"), _nine(got, end)
        n = _pair(got, e9, "9") if e9 else None
        if not y or not n:
            continue
        f = 1.0
        for s in ni or []:
            ny, n9 = _pair(s, end, "Y"), _pair(s, e9, "9")
            if ny and n9 and abs(y[0]) >= 0.05 and abs(n[0]) >= 0.05 and n9[0]:
                r = (ny[0] / y[0]) / (n9[0] / n[0])       # shares behind the year / shares behind the nine months
                if r > 1.4 or 0 < r < 0.7:
                    f = 1 / r
                break
        q = y[0] - n[0] * f
        q0 = y[1] - n[1] * f if y[1] is not None and n[1] is not None else None
        return q, q0
    return None


def _per_share(ni: list[dict], sh: list[dict], end: date, kind: str):
    """EPS as profit over diluted shares, for filers whose EPS is tagged by share class only (Airbnb, Visa's peers)."""
    p = _quarter(ni, end) if kind == "Q" else next((x for g in ni if (x := _pair(g, end, "Y"))), None)
    n = next((x for k in (kind, "Y") for g in sh if (x := _pair(g, end, k))), None)
    if not p or not n or not n[0]:
        return None
    return p[0] / n[0], p[1] / n[1] if p[1] is not None and n[1] else None


def _chg(p):
    if not p or p[1] is None:
        return None
    if p[1] <= 0:
        return "loss" if p[0] > 0 else None
    return round((p[0] / p[1] - 1) * 100, 1)


def split_adjust(rows: list[list]) -> list[list]:
    """A 10-K restates only the last few years, so older amounts can sit on a pre-split share count. The change
    column is split-proof; where a year's amount disagrees with it by a whole split ratio, that year and the ones
    before it are put on today's share count."""
    f = 1.0
    for new, old in zip(rows, rows[1:]):
        if old[1] is None:
            continue
        raw, old[1] = old[1], round(old[1] * f, 2)
        if new[1] and isinstance(new[2], float) and new[2] > -99:
            want = new[1] / (1 + new[2] / 100)
            r = raw * f / want if want else 1
            if r > 1.4 or 0 < r < 0.7:
                k = round(r * 2) / 2 if r > 1 else 1 / (round(2 / r) / 2)
                f /= k
                old[1] = round(raw * f, 2)
    return rows


def years(doc: dict, today: date | None = None) -> list[list]:
    """Fiscal years, newest first: [end, eps, eps change, sales, sales change]."""
    gaap = (doc.get("facts") or {}).get("us-gaap") or {}
    eps, rev = _periods(gaap, EPS_TAGS), _periods(gaap, REV_TAGS)
    ni, sh = _periods(gaap, NI_TAGS), _periods(gaap, SHARE_TAGS, "shares")
    floor = (today or date.today()) - timedelta(days=366 * 7)
    rows: list = []
    for e in sorted({e for got in eps + rev for (e, k) in got if k == "Y" and e >= floor}, reverse=True):
        if rows and (date.fromisoformat(rows[-1][0]) - e).days < 300:
            continue
        a, b = (next((p for g in s if (p := _pair(g, e, "Y"))), None) for s in (eps, rev))
        a = a or _per_share(ni, sh, e, "Y")
        shown = next((max(g[(e, "Y")].values(), key=lambda x: x[1])[0] for g in eps if (e, "Y") in g), a[0] if a else None)
        rows.append([e.isoformat(), round(shown, 2) if shown is not None else None, _chg(a), *_sales(b)])
    return split_adjust(rows[:KEEP_Y])


def parse(doc: dict, today: date | None = None) -> list[list]:
    gaap = (doc.get("facts") or {}).get("us-gaap") or {}
    eps, rev, ni = (_periods(gaap, t) for t in (EPS_TAGS, REV_TAGS, NI_TAGS))
    sh = _periods(gaap, SHARE_TAGS, "shares")
    floor = (today or date.today()) - timedelta(days=30 * 28)
    ends = sorted({e for got in eps + rev for (e, k) in got if k in "QY" and e >= floor}, reverse=True)
    rows: list = []
    for e in ends:
        if rows and (date.fromisoformat(rows[-1][0]) - e).days < 60:   # the same quarter under a slightly different end date
            continue
        a, b = _quarter(eps, e, ni) or _per_share(ni, sh, e, "Q"), _quarter(rev, e)
        if a or b:
            shown = next((max(g[(e, "Q")].values(), key=lambda x: x[1])[0] for g in eps if (e, "Q") in g), a[0] if a else None)
            # the amount shown is the latest print of that quarter, so it is on today's share count after a split
            rows.append([e.isoformat(), round(shown, 2) if shown is not None else None, _chg(a), *_sales(b)])
    return rows[:KEEP]


def margin(doc: dict, end: str | None):
    """After-tax margin of the quarter ending `end`: net income over sales, percent."""
    if not end:
        return None
    gaap = (doc.get("facts") or {}).get("us-gaap") or {}
    e = date.fromisoformat(end)
    p, s = _quarter(_periods(gaap, NI_TAGS), e), _quarter(_periods(gaap, REV_TAGS), e)
    if not p or not s or s[0] <= 0 or p[0] > s[0]:       # profit over 100% of sales is a one-time gain, not a margin
        return None
    return round(p[0] / s[0] * 100, 1)


def roe(doc: dict):
    """Return on equity of the newest fiscal year, percent: net income over the average of opening and closing equity."""
    gaap = (doc.get("facts") or {}).get("us-gaap") or {}
    bal: dict = {}
    for tag in EQ_TAGS:                                  # the first tag that covers a date wins; the latest filing of it
        got: dict = {}
        for r in ((gaap.get(tag) or {}).get("units") or {}).get("USD", []):
            if r.get("val") is not None and not r.get("start"):
                d = date.fromisoformat(r["end"])
                if d not in got or r["filed"] >= got[d][1]:
                    got[d] = (float(r["val"]), r["filed"])
        for d, v in got.items():
            bal.setdefault(d, v[0])
    at = lambda d: next((bal[x] for x in sorted(bal, key=lambda x: abs((x - d).days)) if abs((x - d).days) <= 10), None)   # noqa: E731
    sets = _periods(gaap, NI_TAGS)
    ends = sorted({e for g in sets for (e, k) in g if k == "Y"}, reverse=True)
    if not ends or (date.today() - ends[0]).days > 500:
        return None
    p = next((x for g in sets if (x := _pair(g, ends[0], "Y"))), None)
    now, ago = at(ends[0]), at(ends[0] - timedelta(days=365))
    if not p or now is None or now <= 0 or (ago is not None and ago <= 0):
        return None
    r = round(p[0] / ((now + ago) / 2 if ago else now) * 100, 1)
    return r if r <= 300 else None                       # equity bought back to almost nothing (Colgate): the ratio says nothing


def yahoo_quality(sym: str) -> tuple:
    """(margin, return on equity) from Yahoo's trailing year, for companies whose filings carry neither."""
    import yfinance as yf
    i = yf.Ticker(sym).info or {}
    pct = lambda v: round(v * 100, 1) if isinstance(v, (int, float)) and abs(v) < 20 else None   # noqa: E731
    return pct(i.get("profitMargins")), pct(i.get("returnOnEquity"))


def growth_file(path: Path, book: dict | None = None, ud: dict | None = None, soon: dict | None = None, hol=(), funds: dict | None = None) -> int:
    """growth.json, written into the site at every render: {"cols": [...], "rows": {SYM: [...]}}. Changes are percents against the same period a
    year earlier, "loss" when that period lost money. ud = {SYM: up/down volume ratio};
    soon = {SYM: [date, "before the open"/"after the close"/"", the other calendar's date if it differs]}."""
    from funds import trend
    own = (funds or {}).get("n") or {}                   # funds.json: owners by quarter
    book, ud = load() if book is None else book, ud or {}
    rnd = lambda v: round(v) if isinstance(v, (int, float)) else v   # noqa: E731
    rows = {}
    for s in sorted(set(book) | set(ud) | set(own)):
        r = book.get(s) or {}
        q, y = r.get("q") or [], r.get("y") or []
        a, b, c = (q + [[None] * 5] * 2)[0], (q + [[None] * 5] * 2)[1], (y + [[None] * 5])[0]
        row = [rnd(a[2]), rnd(b[2]), rnd(a[4]), rnd(b[4]), rnd(c[2]), rnd(c[4]), rnd(r.get("roe")), rnd(r.get("m")), ud.get(s), a[0], *trend(own.get(s) or [])]
        if any(v is not None for v in row[:9] + row[10:]):
            rows[s] = row
    path.write_text(json.dumps({"cols": ["eq", "eq1", "sq", "sq1", "ey", "sy", "roe", "m", "ud", "end", "fn", "fc", "fq"], "fend": ((funds or {}).get("q") or [None])[0], "soon": soon or {}, "hol": list(hol), "rows": rows},
                                                separators=(",", ":")).replace('],"', '],\n"'), encoding="utf-8", newline="\n")
    return len(rows)


def _sales(p):
    """Sales and their change; a zero is a blank, and there is no "from a loss" in sales."""
    if not p or p[0] <= 0:
        return None, None
    return round(p[0]), _chg(p) if p[1] is not None and p[1] > 0 else None


def load() -> dict:
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def due(rec: dict | None, today: date) -> bool:
    """Weekly at least; daily once a new quarter's filing could be out (newest quarter over 100 days old)."""
    if not rec or "y" not in rec or "roe" not in rec:
        return True
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(rec["at"])).total_seconds() / 86400
    q = rec.get("q")
    return age >= 7 or bool(q and age >= 0.9 and (today - date.fromisoformat(q[0][0])).days > 100)


def update(syms, limit: int = 60, seconds: float = 60, force: bool = False, log=print) -> int:
    """Refresh the due names, never-fetched first, then oldest. Stops at `limit` names or `seconds`."""
    book, today = load(), date.today()
    todo = [s for s in dict.fromkeys(syms) if re.fullmatch(r"[A-Z][A-Z.\-]{0,6}", s) and (force or due(book.get(s), today))]
    todo = sorted(todo, key=lambda s: (book.get(s) or {}).get("at", ""))[:limit]
    stop, fails = time.monotonic() + seconds, []

    def one(s):
        if time.monotonic() > stop:
            return None
        try:
            held = (book.get(s) or {}).get("cik") or []
            ciks = find_ciks(s) or (held if isinstance(held, list) else [held])
            doc = facts_of(ciks)
            rows, yrs, cur = parse(doc), years(doc), None
            if not rows or rows[0][1] is None or rows[0][3] is None or (today - date.fromisoformat(rows[0][0])).days > 130:
                rows, cur = yahoo_fill(s, rows)
            mg, re_ = margin(doc, rows[0][0] if rows else None), roe(doc)
            if mg is None and re_ is None and rows:
                mg, re_ = yahoo_quality(s)
            rec = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "cik": ciks, "q": rows, "y": yrs, "m": mg, "roe": re_}
            return s, {**rec, "cur": cur} if cur else rec
        except Exception as e:  # noqa: BLE001
            fails.append(f"{s} ({str(e)[:60]})")
            return None

    with ThreadPoolExecutor(6) as ex:
        got = [r for r in ex.map(one, todo) if r]
    for s, rec in got:
        if rec["q"] or not (book.get(s) or {}).get("q"):   # an empty answer never wipes out numbers already held
            book[s] = rec
    if got:
        FILE.write_text("{" + ",\n".join(json.dumps(k) + ":" + json.dumps(book[k], separators=(",", ":")) for k in sorted(book)) + "}",
                        encoding="utf-8", newline="\n")
    log(f"quarters: {len(got)} of {len(todo)} due names refreshed, {len(book)} held" + (f"; failed: {', '.join(fails[:5])}" if fails else ""))
    return len(got)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        update([s.upper() for s in sys.argv[1:]], limit=999, seconds=600, force=True)
    else:
        names = sorted(p.stem for p in (DATA / "series").glob("*.json"))
        for i in range(0, len(names), 60):          # saved batch by batch
            update(names[i:i + 60], limit=60, seconds=120)

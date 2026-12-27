"""How many institutions own each stock, by quarter: the "I" in CAN SLIM.

Source: the SEC's free Form 13F data sets (every manager with $100M+ in US stocks: mutual fund companies, pensions, banks, hedge funds).
Tickers come from the SEC's fails-to-deliver files, which carry CUSIP and symbol side by side.
One ~95 MB file per quarter, read once; data/markets/funds.json keeps {"q": [quarter ends, newest first], "n": {SYM: [count or null, ...]}}.
Filings are due 45 days after a quarter ends and the SEC posts the file a few weeks later, so the count always trails.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import sys
import tempfile
import time
import zipfile
from datetime import date, datetime
from pathlib import Path

import requests

# www.sec.gov refuses automated readers that do not name a contact. "Company name email" goes in the SEC_CONTACT secret, never in this public repo.
UA = {"User-Agent": os.environ.get("SEC_CONTACT", "")}
SEC = "https://www.sec.gov"
LIST_13F = SEC + "/data-research/sec-markets-data/form-13f-data-sets"
LIST_FTD = SEC + "/data-research/sec-markets-data/fails-deliver-data"
BOOK = Path(__file__).parent / "data" / "markets" / "funds.json"
KEEP = 8
MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}


def key(sym: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(sym).upper())


def quarter_of(url: str) -> str | None:
    """The quarter end a data set reports on: 01jun2026-31aug2026 holds the June 30 filings; 2023q4 (filed Oct-Dec) holds September 30."""
    if m := re.search(r"01([a-z]{3})(\d{4})-\d\d[a-z]{3}\d{4}_form13f", url):
        mo, y = MON[m[1]], int(m[2])
        return {12: f"{y}-12-31", 3: f"{y}-03-31", 6: f"{y}-06-30", 9: f"{y}-09-30"}.get(mo)
    if m := re.search(r"(\d{4})q([1-4])_form13f", url):
        y, q = int(m[1]), int(m[2])
        return [f"{y - 1}-12-31", f"{y}-03-31", f"{y}-06-30", f"{y}-09-30"][q - 1]
    return None


def get(url: str, dest: Path | None = None):
    r = requests.get(url, headers=UA, timeout=120, stream=dest is not None)
    r.raise_for_status()
    if dest is None:
        if "Request Rate Threshold" in r.text[:3000]:
            raise RuntimeError("the SEC asked us to slow down")
        return r.text
    with open(dest, "wb") as f:
        for part in r.iter_content(1 << 20):
            f.write(part)
    return dest


def table(z: zipfile.ZipFile, name: str):
    f = next(n for n in z.namelist() if n.upper().endswith(name))
    return csv.DictReader(io.TextIOWrapper(z.open(f), encoding="utf-8", errors="replace"), delimiter="\t", quoting=csv.QUOTE_NONE)


def holders(path: Path, qend: str) -> dict:
    """{CUSIP: how many managers held shares of it at the quarter end}. Options and bonds are left out; an amended filing counts once."""
    with zipfile.ZipFile(path) as z:
        who = {}
        for r in table(z, "SUBMISSION.TSV"):
            if datetime.strptime(r["PERIODOFREPORT"].title(), "%d-%b-%Y").date().isoformat() == qend:
                who[r["ACCESSION_NUMBER"]] = r["CIK"]
        own: dict = {}
        for r in table(z, "INFOTABLE.TSV"):
            cik = who.get(r["ACCESSION_NUMBER"])
            if cik and not (r.get("PUTCALL") or "").strip() and (r.get("SSHPRNAMTTYPE") or "SH").strip().upper() == "SH" and (r.get("SSHPRNAMT") or "0") != "0":
                own.setdefault(r["CUSIP"].strip().upper().zfill(9), set()).add(cik)
    return {c: len(s) for c, s in own.items()}


def tickers(path: Path) -> dict:
    """{ticker key: {CUSIPs}} from one fails-to-deliver file (SETTLEMENT DATE|CUSIP|SYMBOL|...)."""
    out = {}
    with zipfile.ZipFile(path) as z:
        for line in io.TextIOWrapper(z.open(z.namelist()[0]), encoding="latin-1"):
            p = line.split("|")
            if len(p) > 3 and p[0].isdigit():
                out.setdefault(key(p[2]), set()).add(p[1].strip().upper().zfill(9))
    return out


def most(own: dict, ids) -> int | None:
    """Owners under every CUSIP the ticker had around the quarter end. Exxon's changed in July 2026 and its June owners filed under both."""
    n = [own[c] for c in ids or () if c in own]
    return sum(n) if n else None


def one_company(row: list) -> list:
    """Blank every quarter before a tenfold jump: a new listing, or an old fund that had the ticker first (SPCX before SpaceX)."""
    for i in range(1, len(row)):
        if row[i - 1] is not None and row[i] is not None and row[i] * 10 < row[i - 1]:
            return row[:i] + [None] * (len(row) - i)
    return row


def trend(counts: list) -> tuple:
    """(owners now, change from the quarter before, quarters in a row it has risen); None where a quarter is missing."""
    now = counts[0] if counts else None
    if now is None:
        return None, None, None
    chg = now - counts[1] if len(counts) > 1 and counts[1] is not None else None
    run = 0
    for a, b in zip(counts, counts[1:]):
        if a is None or b is None or a <= b:
            break
        run += 1
    return now, chg, run if chg is not None else None


def load() -> dict:
    try:
        return json.loads(BOOK.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"q": [], "n": {}}


def ftd_links(html: str) -> dict:
    """{"202609a": url}, both halves of every month listed."""
    return {m[2]: (SEC if m[1].startswith("/") else "") + m[1] for m in re.finditer(r'href="([^"]*cnsfails(\d{6}[ab])[^"]*\.zip)"', html)}


def update(syms, quarters: int = KEEP, log=print, pause: float = 1.0) -> bool:
    """Read any quarter not held yet. Asks the SEC at most once a day; a day with nothing new costs one page."""
    book, today = load(), date.today().isoformat()
    if not UA["User-Agent"]:
        return False
    if book.get("checked") == today and len(book["q"]) >= quarters:
        return False
    sets = {}
    for u in re.findall(r'href="([^"]*form13f\.zip)"', get(LIST_13F)):
        if q := quarter_of(u):
            sets.setdefault(q, (SEC if u.startswith("/") else "") + u)
    want = [q for q in sorted(sets, reverse=True)[:quarters] if q not in book["q"]]
    new = {}
    if want:
        time.sleep(pause)
        ftd = ftd_links(get(LIST_FTD))
        with tempfile.TemporaryDirectory() as tmp:
            for q in want:
                y, m = int(q[:4]), int(q[5:7])
                after = [f"{y + (m + k - 1) // 12}{(m + k - 1) % 12 + 1:02d}{h}" for k in (0, 1) for h in "ab"]
                cus = {}
                for tag in after:                      # the quarter's last month and the next: a ticker keeps the CUSIP it had then
                    if tag in ftd:
                        time.sleep(pause)
                        for t, ids in tickers(get(ftd[tag], Path(tmp) / "f.zip")).items():
                            cus.setdefault(t, set()).update(ids)
                time.sleep(pause)
                own = holders(get(sets[q], Path(tmp) / "h.zip"), q)
                new[q] = (cus, own)
                log(f"funds: {q}: {len(own)} securities, {len(cus)} tickers")
    qs = sorted(set(book["q"]) | set(new), reverse=True)[:quarters]
    every = {}
    for q in sorted(new):
        every.update(new[q][0])                        # a ticker with no fails that quarter: its CUSIP from another one
    out = {}
    for s in sorted(set(syms) | set(book["n"])):
        old = dict(zip(book["q"], book["n"].get(s, [])))
        row = []
        for q in qs:
            if q in new:
                cus, own = new[q]
                n = most(own, cus.get(key(s)))
                row.append(n if n is not None else most(own, every.get(key(s))))
            else:
                row.append(old.get(q))
        row = one_company(row)
        if any(v is not None for v in row):
            out[s] = row
    BOOK.write_text(json.dumps({"checked": today, "q": qs, "n": out}, separators=(",", ":")).replace("],", "],\n"), encoding="utf-8", newline="\n")
    return bool(new)


if __name__ == "__main__":
    scr = json.loads((BOOK.parent / "screen.json").read_text(encoding="utf-8"))
    print(update(sys.argv[1:] or [r[0] for r in scr["rows"]]))

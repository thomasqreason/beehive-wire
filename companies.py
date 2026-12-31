"""
Company website and short interest for the chart pop-up (Todd, Dec 31, 2026). Source: Yahoo's company record. The
exchanges publish short interest twice a month, so each name is looked up again every four days, oldest first.
Runs at night in .github/workflows/names.yml, on a fresh connection: Yahoo refuses company lookups right after a pass's
bulk price download.

data/markets/companies.json: {"SYM": {"at": day, "w": website, "dc": days to cover, "ss": shares short,
"sp": shares short a month earlier, "pf": percent of the float, "d": settlement day}}; a missing key = Yahoo has none.
Days to cover = shares short over average daily volume, as Yahoo states it (else worked out from its own volume).

python companies.py                refresh everything that is due
python companies.py OKTA NVDA      refresh these now
"""
from __future__ import annotations

import json
import re
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data" / "markets"
FILE = DATA / "companies.json"
EVERY = 4


def record(info: dict, today: date) -> dict:
    """One saved row from Yahoo's company record."""
    num = lambda k: v if isinstance(v := info.get(k), (int, float)) and not isinstance(v, bool) and v == v and v > 0 else None   # noqa: E731
    out: dict = {"at": today.isoformat()}
    w = str(info.get("website") or "").strip()
    if re.fullmatch(r"https?://[A-Za-z0-9.\-]+\.[A-Za-z]{2,}(:\d+)?(/[^\s\"'<>]*)?", w):   # it becomes a link: nothing but a web address
        out["w"] = w
    ss, dc, vol = num("sharesShort"), num("shortRatio"), num("averageVolume")
    if dc is None and ss and vol:
        dc = ss / vol
    if ss and dc:
        out["ss"], out["dc"] = int(ss), round(dc, 1)
        if num("sharesShortPriorMonth"):
            out["sp"] = int(num("sharesShortPriorMonth"))
        if num("shortPercentOfFloat"):
            out["pf"] = round(num("shortPercentOfFloat") * 100, 1)
        if num("dateShortInterest"):
            out["d"] = datetime.fromtimestamp(num("dateShortInterest"), timezone.utc).date().isoformat()
    return out


def load() -> dict:
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def names() -> list[str]:
    """Every stock with a chart: the live screen, strongest first, then any other saved chart."""
    scr = json.loads((DATA / "screen.json").read_text(encoding="utf-8"))
    rs = scr["cols"].index("rs")
    syms = [r[0] for r in sorted(scr["rows"], key=lambda r: -(r[rs] or 0))] + sorted(p.stem for p in (DATA / "series").glob("*.json"))
    return [s for s in dict.fromkeys(syms) if re.fullmatch(r"[A-Z][A-Z.\-]{0,6}", s)]


def update(syms: list[str], seconds: float = 1500, force: bool = False) -> int:
    import yfinance as yf
    book, today = load(), date.today()
    todo = [s for s in syms if force or s not in book or (today - date.fromisoformat(book[s]["at"])).days >= EVERY]
    todo.sort(key=lambda s: (book.get(s) or {}).get("at", ""))
    n, misses, t0 = 0, 0, time.monotonic()

    def save():
        FILE.write_text("{" + ",\n".join(json.dumps(k) + ":" + json.dumps(book[k], separators=(",", ":")) for k in sorted(book)) + "}",
                        encoding="utf-8", newline="\n")
    for s in todo:
        if misses >= 12 or time.monotonic() - t0 > seconds:      # Yahoo is refusing this process, or time is up
            break
        try:
            info = yf.Ticker(s).info or {}
            if not (info.get("longName") or info.get("shortName")):
                raise ValueError("empty record")
            new, old = record(info, today), book.get(s) or {}
            if "w" not in new and "w" in old:                    # a blank answer never wipes out a known site
                new["w"] = old["w"]
            book[s], n, misses = new, n + 1, 0
            if n % 200 == 0:
                save()
        except Exception as e:  # noqa: BLE001
            misses += 1
            print(f"companies: {s} failed ({str(e)[:80]})")
        time.sleep(0.15)
    if n:
        save()
    print(f"companies: {n} of {len(todo)} due refreshed, {len(book)} held, {sum('w' in r for r in book.values())} with a website, "
          f"{sum('dc' in r for r in book.values())} with short interest")
    return n


if __name__ == "__main__":
    update([s.upper() for s in sys.argv[1:]] or names(), force=len(sys.argv) > 1)

"""python tests/test_funds.py: counting owners from made-up filings (funds.py)"""
import sys
import tempfile
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from funds import ftd_links, holders, key, most, one_company, quarter_of, tickers, trend  # noqa: E402


def check(name, got, want):
    print("PASS" if got == want else "FAIL", name, "" if got == want else (got, want))
    return got == want


sub = "ACCESSION_NUMBER\tFILING_DATE\tSUBMISSIONTYPE\tCIK\tPERIODOFREPORT\n" + "".join(f"{a}\t10-NOV-2026\t13F-HR\t{c}\t{p}\n" for a, c, p in
    (("a1", "1", "30-SEP-2026"), ("a2", "1", "30-SEP-2026"), ("b1", "2", "30-SEP-2026"), ("c1", "3", "30-JUN-2026"), ("d1", "4", "30-SEP-2026")))
info = "ACCESSION_NUMBER\tCUSIP\tSSHPRNAMT\tSSHPRNAMTTYPE\tPUTCALL\n" + "".join(f"{a}\t{c}\t{n}\t{t}\t{p}\n" for a, c, n, t, p in
    (("a1", "037833100", 5, "SH", ""), ("a2", "037833100", 6, "SH", ""), ("b1", "37833100", 9, "SH", ""), ("c1", "037833100", 9, "SH", ""),
     ("d1", "037833100", 9, "SH", "Call"), ("d1", "594918104", 9, "PRN", ""), ("b1", "594918104", 3, "SH", "")))
with tempfile.TemporaryDirectory() as tmp:
    a, b = Path(tmp) / "a.zip", Path(tmp) / "b.zip"
    with zipfile.ZipFile(a, "w") as z:
        z.writestr("SUBMISSION.tsv", sub); z.writestr("INFOTABLE.tsv", info)
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("cnsfails202609b.txt", "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20260930|084670702|BRKB|10|BERKSHIRE|500\nTrailer record count 1\n")
    ok = [check("owners: amendments once, late filings, options and bonds out", holders(a, "2026-09-30"), {"037833100": 2, "594918104": 1}),
          check("ticker to CUSIP", tickers(b).get(key("BRK-B")), {"084670702"}),
          check("CUSIP changed after the quarter", most({"A": 400, "B": 4700}, {"A", "B", "C"}), 4700)]
ok += [check("new file name", quarter_of("/files/01sep2026-30nov2026_form13f.zip"), "2026-09-30"),
       check("December file", quarter_of("/x/01dec2025-28feb2026_form13f.zip"), "2025-12-31"),
       check("old file name", quarter_of("/x/2023q4_form13f.zip"), "2023-09-30"),
       check("fails files", ftd_links('<a href="/files/data/cnsfails202609a.zip">'), {"202609a": "https://www.sec.gov/files/data/cnsfails202609a.zip"}),
       check("rising three quarters", trend([130, 120, 110, 100, 105]), (130, 10, 3)),
       check("fell", trend([110, 120]), (110, -10, 0)),
       check("new listing", trend([50, None]), (50, None, None)), check("old fund had the ticker", one_company([2769, 1746, 4, 5]), [2769, 1746, None, None]), check("none", trend([]), (None, None, None))]
print("all passed" if all(ok) else "FAILED"); sys.exit(not all(ok))

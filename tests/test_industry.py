"""python tests/test_industry.py: the Industry button's groups, and acc_dist() against its port in markets_analyze.js."""
import json
import subprocess
import sys
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from markets import acc_dist, industry_book

cols = ["sym", "prev", "rs", "bp", "bm", "ad"]
rows = [["A", 10, 90, 9, 9.5, 12], ["B", 20, 80, None, None, -3], ["C", 30, 40, None, None, None], ["D", 5, 99, None, None, 1], ["E", 5, 50, None, None, 1],
        ["F", 5, 95, None, None, 1], ["G", 5, 94, None, None, 1], ["H", 5, 93, None, None, 1]]
who = {**{s: {"name": s, "industry": "Marine Shipping"} for s in "ABC"}, "D": {"name": "D", "industry": "Steel"},
       **{s: {"name": s, "industry": "Software\u2014Application"} for s in "FG"}, "H": {"name": "H", "industry": "Software - Application"}}
b = industry_book({"built": "x", "cols": cols, "rows": rows}, who)
assert b["unfiled"] == 1 and b["of"] == 2
assert [m[0] for m in b["groups"]["Marine Shipping"]["m"]] == ["A", "B", "C"]
assert b["groups"]["Software - Application"]["rank"] == 1 and b["groups"]["Marine Shipping"]["rank"] == 2 and "rank" not in b["groups"]["Steel"]
old = industry_book({"built": "x", "cols": cols[:-1], "rows": [r[:-1] for r in rows]}, who)      # a screen.json from before `ad`
assert old["groups"]["Steel"]["m"][0][6] is None

up = np.linspace(10, 20, 80)
assert acc_dist(up + .1, up - 1, up, np.full(80, 1e6)) > 50 > -50 > acc_dist(up[::-1] + 1, up[::-1] - .1, up[::-1], np.full(80, 1e6))
assert acc_dist(up[:65], up[:65], up[:65], up[:65]) is None
js = """const fs=require('fs');eval(fs.readFileSync('templates/markets_analyze.js','utf8'));
const o={};for(const p of process.argv.slice(1)){const s=JSON.parse(fs.readFileSync(p)).series;o[p]=BWA.accDist(s.h,s.l,s.c,s.v);}console.log(JSON.stringify(o));"""
files = [str(p) for p in sorted((ROOT / "data/markets/series").glob("*.json"))[:300]]
got, bad = json.loads(subprocess.check_output(["node", "-e", js, *files], cwd=ROOT)), []
for p in files:
    s = json.loads(Path(p).read_text(encoding="utf-8"))["series"]
    py = acc_dist(*(np.array(s[k], dtype=float) for k in "hlcv"))
    if (py is None) != (got[p] is None) or py is not None and abs(py - got[p]) > 0.11:
        bad.append((p, py, got[p]))
assert not bad, bad[:3]
print("all passed", len(files), "charts agree")

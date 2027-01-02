"""The stale-story guard: python tests/test_dates.py (no network; every answer comes from the cache)."""
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build

cfg = build.load_yaml(build.ROOT / "config.yaml")
now = build.utcnow()
G = "https://news.google.com/rss/articles/"


def kept(url: str, days_old: float | None) -> bool:
    p = None if days_old is None else build.iso(now - timedelta(days=days_old))
    cache = {"x": {"p": p, "t": build.iso(now), "pw": 0, "v": 0}}
    story = {"id": "x", "url": url, "title": "t", "source": "KSDK", "published": build.iso(now)}
    return bool(build.drop_stale([story], 50, cfg, now, cache, "test"))


assert not kept(G + "a", None)                       # Google News, no publisher date: dropped (Jan 2, 2027)
assert not kept(G + "a", 110)                        # Google News, publisher says old: dropped
assert kept(G + "a", 0.5)                            # Google News, publisher confirms it is new: kept
assert kept("https://www.example.com/story", None)   # a direct feed with no date still passes
assert not kept("https://www.example.com/story", 110)
print("ok")

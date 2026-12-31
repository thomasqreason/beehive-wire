# Working in this repo

## Session titles (Todd's standing order, Oct 28, 2026)

At the end of every piece of work, rename the session so it can be found later in the claude.ai/code
list. Always put the date first, then the repo, then what was done and anything still waiting on Todd:

    Oct 28, 2026 — Beehive Wire: two columns + switch, Intraday chart tab (relay paste still needed)

Use the `set_session_title` tool when it is available. Rename again if the session's work changes.

## How Todd wants to work (Oct 31, 2026)

- If a task can be done without Todd clicking through a website by hand, do it, or say so before asking him
  to do anything by hand. Stripe, Cloudflare and GitHub all have APIs: ask for the credential to be put in
  the environment's secrets (never pasted into chat) and do the work from here. Walking him through screens
  one screenshot at a time is the last resort, not the first.
- The Claude in Chrome extension lets a session drive his browser (Chrome, not Edge). Offer it when a job
  needs his logged-in accounts and no API credential is available.

## How the site goes live

- A push to `main` that touches anything outside `data/` and `archive/` redeploys the site within a few
  minutes (`.github/workflows/build.yml`). Editorial and template changes go live that way.
- `relay/quote-worker.js` is NOT deployed by a push. Todd pastes it into the Cloudflare Worker by hand
  (see `relay/README.md`). Say so whenever that file changes.
- Local test renders (`python build.py --render-only`) rewrite files under `archive/`; revert those
  before committing rather than committing a hand-run render.

## Market Desk preferences (Todd)

- Volume is not a read-out Todd cares much about. Don't add volume columns to the lists; the distance from
  the pivot (buy point) is what he wants to see at a glance (Oct 29, 2026).
- The Beehive 100 and the Big Cap 40 are always full. The Big Cap 40 keeps its $40B floor; if fewer than 40
  companies over the floor sit among the strongest names, search further down the universe for more until
  there are 40 (Oct 29, 2026). Both sizes live in markets.yaml (leaders.list_size, leaders.big_cap_size).

## Bases and buy points (Dec 4, 2026)

- `patterns.py` finds every base (cup with handle, cup, double bottom, flat base, ascending base, high tight flag,
  consolidation; new issues keep the IPO-base finder in markets.py). The pivot is the handle's high or the W's middle
  peak, not the old left-side high. `templates/markets_analyze.js` is its line-for-line port: change both, then run
  `python tests/test_patterns.py` and `python relay/parity_test.py`. Every misread Todd reports becomes a case in
  tests/test_patterns.py (ULTA Dec 4, 2026 is the first).
- No buy point unless price is within 15% under the pivot. A stock with no base shows "% off high", never
  "% below buy point" (Todd, Dec 4, 2026).
- `tests/compare_bases.py OLD_DIR` compares the old and new reads on real prices (needs Yahoo, so run it in Actions).

## Trendline Breaks (Dec 17, 2026)

- `trendlines.py` draws each name's downtrend line (the high of the last 250/120/60 sessions through the confirmed swing
  highs after it) and runs on every pass: premarket (at the premarket print), every Volume Surges pass, the close.
  Output `data/markets/trendlines.json`; the page section `#trendlines` (templates/markets_trend.js) re-prices it from
  the relay every minute of the session. `classify()` exists in both files: change both, then run
  `python tests/test_trendlines.py`. KEYS Dec 2026 is the model case (near Dec 9-11, breaking Dec 14, just broke Dec 15-16).
- Volume is never a condition here either. Thresholds live in markets.yaml `trendlines`.

## Crosshair and the EPS + Sales strip (Dec 29, 2026)

- Nothing the crosshair says may sit on the chart (Todd). The read-out takes the place of the At close / After hours
  lines, or sits just above the chart when those are scrolled off. Touch: tap = on, drag = move, tap = off; hold-and-drag works.
- Every line on the pop-up chart is named in the key under it (`key()` in markets_popup.html). A new line needs a key entry.
- EPS and sales are trailing twelve months from quarters.json (`BWA.trailing`, `BWA.strip`), in their own panel under the
  volume, each on its own log scale. Test: `node tests/test_trailing.js`.
- Check chart changes at phone portrait, phone landscape and desktop before pushing (Todd: "work on each type of device").

## Company website and short interest (Dec 31, 2026)

- The line under the name on the chart pop-up. `companies.py` reads both from Yahoo's company record at night (names.yml) into
  `data/markets/companies.json`; each name is refreshed every four days (the exchanges publish short interest twice a month).
  First full run Dec 31, 2026: 1,889 names in about 9 minutes. A names.yml run only commits data; the next pass or push shows it.
  A typed ticker outside the saved names shows neither. Test: `python tests/test_companies.py`.

## Industry groups and accumulation/distribution (Dec 29, 2026)

- The chart pop-up's Industry button reads `site/markets/industry.json`, built at render by `markets.py industry_book()` from
  screen.json plus the name caches (Yahoo's industry labels). Groups of 3+ are ranked by median RS.
  Labels are fetched nightly by names.yml (`markets.py names`): Yahoo refuses them right after a pass's price download.
- The A-E accumulation/distribution grade is the desk's own formula, not IBD's: `acc_dist()` in markets.py and its port
  `BWA.accDist` in templates/markets_analyze.js. Change both, then run `python tests/test_industry.py`. It is shown on the
  chart and in the Industry table only; it feeds no screen, score or buy point.

## The Market Desk gate (Oct 30, 2026)

- `/markets/` is for readers with a code. `desk_gate.py` seals every desk page at render time. Codes are
  hand codes in the `MARKETS_ACCESS_CODES` secret, codes Todd mints on /markets/keys/, or codes Stripe buyers
  claim after paying ($9.99 for the first 21 days, then $49.99 a month; relay/quote-worker.js `/gate/`).
  Never add any other way to get a code, and never publish the desk pages unsealed while the gate is on.
- A local `python build.py --render-only` with the variable unset seals the desk with no codes (locked for
  everyone); set `MARKETS_ACCESS_CODES=test` to look at it locally.
- Todd does not give out free codes. The only hand-minted code is his own; every other reader pays through
  Stripe. Don't suggest comp codes or a "request a code" path as the way in (Oct 31, 2026).

## Open items (keep this list current)

- Stripe still shows the business name "Daily Page" on the Market Desk checkout page. Rename to Beehive Wire
  at https://dashboard.stripe.com/acct_1QWsjRREcbwAJF8r/settings/public (Todd, by hand; no API for it).
- The promo video (promo.py) is rendered but not yet uploaded; `desk.gate.video_id` in markets.yaml is empty.
  A better one, a visitor preview and an IBD-name re-check are briefed in docs/HANDOFF-market-desk-promo.md.
- The free daily market wrap (market_video.py, market-video.yml) is built and dry-run (Oct 31, 2026); it posts to
  BoringMoney until a Beehive Wire channel exists (README "The daily market wrap" says how to move it). Still open:
  the Beehive Wire channel itself (Todd, by hand: a Google Brand Account), whether the edition videos move with it,
  a link to the latest wrap on the Market Desk gate page (left out while another session was editing desk_gate.py),
  and the handoff's 4:30 p.m. Eastern time: the wrap needs the desk edition, which prints about 5:20 p.m. Eastern.
- The desk runs five passes a day since Nov 5, 2026 (docs/HANDOFF-market-desk-passes.md). Typed tickers get an
  earnings date on their chart only once Todd pastes relay/quote-worker.js (the `earnings` field in merge()) into the
  Cloudflare Worker. Nothing pings 15:50-20:50 UTC, so the 11:05 midday pass leans on GitHub's own cron.
- Watchlists and alerts in the chart pop-up (docs/HANDOFF-market-desk-watchlist-alerts.md): sync and push need the
  same worker paste plus, in Cloudflare, the `ALERT_SALT` secret and a `*/5 * * * 1-5` Cron Trigger (relay/README.md
  "Watchlists and alerts"). Until then lists and alerts stay in each browser and alerts fire only on an open page.
- Dec 3, 2026: relay/quote-worker.js (today's-bar fix, 8-session new issues) is deployed to Cloudflare (version c7a00b04),
  pasted by Claude through Todd's Chrome (ERDNA browser, signed in to Cloudflare). Verified: TQQQ history ends 2026-12-03.

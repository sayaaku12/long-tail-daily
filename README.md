# Long Tail Daily

**One command generates a publish-ready Solana long-tail market brief** — a
self-contained HTML page (inline CSS + SVG charts, zero external assets) and a
Markdown edition for newsletters/repos. It is a *periodic publication*, not a
per-token verdict tool: breadth of the long tail, top movers, liquidity and
volume shifts, new pools, tokenized stocks & commodities, risk flags with
evidence, and onchain verification of featured mints.

Built for the **Long Tail hackathon — Analytics, Data & Media track**
(Superteam Earn × CoinGecko). Every number is sourced and timestamped in a
provenance table; when a source fails, the section is omitted and labelled —
never estimated.

## Run it (30 seconds, no key, no install)

Requires Node.js ≥ 18. **Zero dependencies** — nothing to `npm install`.

```bash
node src/cli.mjs
# → reports/long-tail-daily-<date>.html  (open in any browser, publish as-is)
# → reports/long-tail-daily-<date>.md    (paste into a newsletter / repo)
```

Options:

```bash
node src/cli.mjs --offline tests/fixtures/sample-day.json   # render the captured sample edition, no network
node src/cli.mjs --no-cache                                # bypass the 10-minute disk cache
node src/cli.mjs --out ./my-briefs                         # output directory
npm test                                                   # 13 fixture/unit tests, deterministic
```

A real generated edition is committed at
[`reports/long-tail-daily-2026-12-11.html`](reports/long-tail-daily-2026-12-11.html)
(+ `.md`). Each live run also saves a snapshot under `reports/snapshots/`;
from the second day on, the brief reports reserve deltas vs the previous
edition (liquidity dropping/growing ≥25%).

## What a reader gets

1. **The day in one paragraph** — auto-written lede + breadth stats
   (share of eligible tokens up, median move, total volume/reserve).
2. **Market backdrop** — SOL/BTC, total market cap, BTC dominance.
3. **Top movers** — gainers/losers with a diverging-bar SVG chart, filtered
   (reserve ≥ $10k, 24h volume ≥ $10k) so dust pools can't print fake
   +5,000% headlines. One row per token (deepest pool), impostor tickers
   excluded by mint.
4. **Featured charts** — 24h hourly-close sparklines (inline SVG) for the
   top gainers.
5. **Liquidity & volume shifts** — deepest pools, turnover and buy-share
   proxies (labelled derived), volume acceleration, day-over-day reserve
   deltas from saved snapshots.
6. **New pools** — largest-reserve pools from the freshest creation page.
7. **Tokenized stocks & commodities** — CoinGecko category markets
   (xStocks/bStocks, tokenized gold/silver) with 24h chart + table.
8. **Risk flags** — threshold observations (sharp drawdown, volume dwarfing
   liquidity, sell pressure, thin backing), each with the number that
   triggered it. Observations, not verdicts.
9. **Onchain verification** — featured mints read directly from Solana
   mainnet: existence, decimals, supply, mint/freeze authority, slot.
10. **Data quality & provenance** — completeness %, every endpoint called,
    fetch timestamp, live/cache/failed status.

## How CoinGecko API is used

CoinGecko is the editorial backbone; GeckoTerminal (CoinGecko's onchain
product) supplies pool-level Solana data. All calls are **keyless by
default**; optional env keys raise rate limits (see `.env.example`).

| Endpoint | Used for |
|---|---|
| `GET api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token,dex` | Mover universe |
| `GET …/networks/solana/pools?sort=h24_volume_usd_desc&include=base_token,dex` | Top-volume pools (liquidity leaders) |
| `GET …/networks/solana/new_pools?include=base_token,dex` | New-pool scan |
| `GET …/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=24` | Featured sparkline charts |
| `GET api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin&…` | Market backdrop |
| `GET /api/v3/global` | Total market cap, dominance |
| `GET /api/v3/coins/markets?category=tokenized-stock` | Tokenized-stocks section |
| `GET /api/v3/coins/markets?category=tokenized-commodities` | Tokenized-commodities section |
| `GET /api/v3/search/trending` | Attention check |

Keyless public limits are ~5 calls/min/IP, so calls are throttled per host,
`Retry-After` is honoured, and responses are cached on disk for 10 minutes
(cache age is printed in the provenance table). With a free Demo key
(`COINGECKO_DEMO_API_KEY`) or the hackathon Analyst key
(`COINGECKO_ANALYST_API_KEY`, switches to `pro-api.coingecko.com`) the same
code runs at plan limits — no code change.

Attribution, printed in every edition: *Data provided by CoinGecko ·
Onchain pool data via GeckoTerminal.*

## Solana integration

Market APIs can be spoofed by impostor tickers (we found dust-reserve
"Punch" clones in the live scan), so featured mints are verified against
the chain itself via public RPC (`https://api.mainnet-beta.solana.com`,
keyless, failover to a second public endpoint):

- `getMultipleAccounts` (jsonParsed) — mint existence, owning program,
  decimals, supply, **mint authority / freeze authority** status;
- `getSlot` — the exact slot the verification was read at;
- `getTokenLargestAccounts` — top-10 concentration proxy (labelled as a
  proxy because pool vaults sit inside the top-10). This heavy method
  rate-limits hard on keyless RPC; a circuit breaker records one labelled
  failure instead of stalling the brief.

Every token row links to its GeckoTerminal pool and Solscan mint page.
Wrapped SOL and dollar stablecoins are excluded from the long-tail
universe (they are the quote side, and skew breadth/volume).

## Honest limits

- **Universe is a scan, not the chain**: one page each of trending,
  top-volume, and new pools (~37 tokens after dedupe). Quiet tokens are
  invisible by design — this brief covers what is moving.
- **Derived figures are proxies**: turnover, buy share, volume
  acceleration, breadth and top-10 share are computed from source data
  and marked as such wherever they appear.
- **Keyless rate limits** make a cold run take ~35s; the cache makes
  re-runs ~15s and offline rendering instant.
- **Concentration data** (`getTokenLargestAccounts`) frequently 429s on
  public RPC from shared IPs; the column then shows `—` with the failure
  in the provenance table rather than a guessed number.
- Prices move after publication; every figure carries its fetch time.
  Not financial advice.

## Project layout

```
src/cli.mjs       orchestration: collect → analyze → verify → render → snapshot
src/fetchers.mjs  throttled/cached/provenance-tracked CoinGecko, GeckoTerminal, Solana RPC
src/analyze.mjs   pure analysis (movers, breadth, flags, deltas) — deterministic, fixture-tested
src/render.mjs    self-contained HTML + Markdown, inline SVG charts
src/format.mjs    number formatting (gaps render as —, never 0)
tests/            node:test suite + captured real sample-day fixture
reports/          generated editions + snapshots
```

MIT licensed.

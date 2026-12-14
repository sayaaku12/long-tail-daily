# Demo script — Long Tail Daily (≤ 180 seconds)

Record at 1080p, terminal font large. Total spoken script ≈ 2:40.

## 0:00–0:20 — Hook (show `reports/long-tail-daily-2026-12-11.html` already open)

> "This is Long Tail Daily — a publish-ready Solana long-tail market brief.
> One command, no API key, no dependencies. Every number sourced and
> timestamped, every gap labelled instead of guessed."

Scroll slowly: masthead → lede → breadth stats → backdrop.

## 0:20–0:55 — The brief (keep scrolling)

> "Breadth first: how many liquid-enough tokens are actually up, the median
> move — not just the loudest pump. Top movers are filtered — reserve and
> volume floors — because dust pools and impostor tickers print fake
> percentages. We found clone 'Punch' tokens with cents of reserve in the
> live scan; they're excluded by mint."

Show movers chart + table, sparkline, liquidity table.

## 0:55–1:25 — CoinGecko at work (tokenized sections + provenance)

> "Tokenized stocks and commodities come from CoinGecko category markets —
> xStocks, bStocks, tokenized gold. Pool data is GeckoTerminal, CoinGecko's
> onchain product. And this provenance table lists every endpoint, when it
> was fetched, live or cached or failed. Completeness is printed, not hidden."

Show tokenized stocks chart/table, then provenance table.

## 1:25–1:55 — Solana verification (onchain table)

> "Featured mints are verified against Solana mainnet itself — supply,
> decimals, mint and freeze authority, read at a named slot. A market API
> can be spoofed; the chain is the referee."

## 1:55–2:35 — Live run (terminal)

```bash
node src/cli.mjs
```

> "Zero dependencies, keyless. It throttles itself inside CoinGecko's public
> limits and caches for ten minutes. About 35 seconds cold…" (cut to
> finished output) "…93% completeness — the one failure is a rate-limited
> RPC method, recorded in the brief, rendered as a dash, not invented.
> Same command also writes a Markdown edition for newsletters, and saves a
> snapshot so tomorrow's brief reports liquidity deltas day-over-day."

Open the fresh HTML, show date + lede.

## 2:35–2:50 — Close

> "Long Tail Daily: the Solana long tail, read in five minutes — sourced,
> timestamped, and honest about what it couldn't fetch. `npm test` runs
> thirteen deterministic tests; the sample edition renders offline from a
> captured fixture if the network dies on demo day."

## Fallbacks

- **Network down / rate-limited**: `node src/cli.mjs --offline tests/fixtures/sample-day.json`
  renders the captured real edition in <1s (labelled offline fixture).
- **Terminal run too slow for the cut**: pre-run once so the cache is warm
  (~15s), and say so — the provenance table shows cache ages anyway.

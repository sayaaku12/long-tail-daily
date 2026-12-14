# Measurement — Long Tail Daily (Analytics, Data & Media track)

All runs 2026-12-11, keyless (no API key), Node v24.22.1, from this VM.
Numbers below are observed outputs, not estimates.

## Round 1 — first live build

- `node src/cli.mjs --save-fixture`: **28.5s**, completeness **72% (13/18)**.
- Universe: 38 pools after dedupe, 21 eligible movers, 8 new pools, 12 risk flags.
- Failures: all 5 `getTokenLargestAccounts` calls HTTP 429 (public RPC
  per-method limit) → top-10 share column all `—`.
- Defects found by reading the generated brief:
  1. Risk table flooded by impostor/dust pools: "FDV is 19,964,375× its
     reserve" (clone tickers with cents of reserve, huge wash volume).
  2. Wrapped SOL in losers/liquidity skewed breadth volume ($127.7M total,
     $55.2M of it SOL itself).
  3. Lede missing a full stop; BTC rendered "$46.6k", gold "$3.7k"
     (over-compacted prices).
  4. New-pool table all minutes-old dust sorted by recency.

## Round 2 — fixes, re-measured

Fixes: exclude wSOL/USDC/USDT from universe; risk-flag reserve floors
(sub-$1k pools ignored, turnover/new-pool flags need ≥$10k reserve,
symbol+flag dedupe, evidence carries real reserve/volume figures);
new pools sorted by reserve; price formatting full-precision under $1M;
RPC failover + circuit breaker for concentration.

- Intermediate regression caught by measurement: naive RPC retry made the
  run **183.7s** at the same 72% — replaced with circuit breaker (one
  labelled failure, remaining mints skipped).
- Final round-2 run: **14.0s warm-cache**, completeness **93% (13/14)** —
  sole failure is the rate-limited concentration call, labelled in the
  provenance table. 37 pools, 20 eligible, 10 risk flags, all with sane
  evidence (e.g. bob turnover 110.6×, QEPE −66.3% drawdown).
- Breadth after wSOL exclusion: 13/20 up, median +4.8%, volume $72.52M
  (vs $127.72M skewed) — the exclusion materially changed the story.

## Fresh-clone test (judge simulation)

Copied only `src/ tests/ package.json` to a clean directory (no cache, no
node_modules — there are no dependencies):

- Offline fixture render: **0.25s**, complete brief, 93% completeness label.
- Live keyless run: **36.2s**, completeness **93% (13/14, 0 cached)**,
  identical universe (37 pools / 20 eligible / 10 flags).
- HTML is 44KB, zero external assets (no external CSS/JS/img references).

## Tests

`npm test` — **13/13 pass** (~0.3s): number formatting (compact USD,
sub-dollar precision, gaps never render as 0), dedupe-by-deepest-pool,
editorial filter + exact mover sorting, derived-proxy math, breadth,
risk-flag firing/quiet + impostor-dust regression, snapshot deltas,
chart cap markers, labelled-gap rendering, HTML escaping of
attacker-controlled token names, byte-identical determinism, and the
captured live fixture rendering offline.

## Sample edition (real, generated 2026-12-11)

`reports/long-tail-daily-2026-12-11.html` / `.md` — SOL $56.95 (−5.5%),
Punch +969.4% leading gainers, QEPE −66.3% deepest liquid loser,
tokenized stocks led by NVDAB ($197.95M mcap), tokenized gold XAUT
$3,707.12. Featured mints verified onchain at slot 480,236,456
(all five: mint + freeze authority revoked).

## Known ceiling

Top-10 concentration remains `—` keyless from this IP
(`getTokenLargestAccounts` 429 on both public endpoints, verified by
direct curl). With any non-shared RPC endpoint or a free Helius key in
`SOLANA_RPC_URL` it populates with no code change; until then the brief
labels the gap rather than estimating it.

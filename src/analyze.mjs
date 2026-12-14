// Pure analysis: raw API payloads in, brief model out. No I/O, no clock
// except the injected `nowMs`, so fixture tests are fully deterministic.
import { num } from "./format.mjs";

// Editorial filters, disclosed in the brief's methodology footer. They exist
// because the raw long tail is dominated by dust pools where a $50 trade
// prints +900%: a mover only counts if real money could enter and exit.
export const FILTERS = { minReserveUsd: 10_000, minVolume24hUsd: 10_000, newPoolMinReserveUsd: 1_000 };

const QUOTE_SUFFIX = /\s*\/\s*(SOL|USDC|USDT|WSOL)$/i;

export function normalizePool(raw, includedById) {
  const a = raw?.attributes ?? {};
  const baseRef = raw?.relationships?.base_token?.data?.id;
  const dexRef = raw?.relationships?.dex?.data?.id;
  const base = includedById?.get(baseRef)?.attributes ?? {};
  const pc = a.price_change_percentage ?? {};
  const vol = a.volume_usd ?? {};
  const tx = a.transactions?.h24 ?? {};
  return {
    pool: a.address ?? null,
    name: a.name ?? base.symbol ?? "Unknown",
    symbol: base.symbol ?? (a.name ?? "").replace(QUOTE_SUFFIX, "").trim() ?? "—",
    mint: base.address ?? null,
    coingeckoId: base.coingecko_coin_id ?? null,
    dex: dexRef ?? null,
    createdAt: a.pool_created_at ?? null,
    priceUsd: num(a.base_token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    change: { m5: num(pc.m5), h1: num(pc.h1), h6: num(pc.h6), h24: num(pc.h24) },
    volume: { h1: num(vol.h1), h6: num(vol.h6), h24: num(vol.h24) },
    tx24: { buys: num(tx.buys), sells: num(tx.sells), buyers: num(tx.buyers), sellers: num(tx.sellers), traders: num(tx.unique_traders) },
  };
}

export function normalizePools(payload) {
  const includedById = new Map((payload?.included ?? []).map((i) => [i.id, i]));
  return (payload?.data ?? []).map((p) => normalizePool(p, includedById)).filter((p) => p.pool);
}

// One row per token: when a mint trades in several pools, keep the deepest
// pool (its price is the one a reader could actually trade at size).
export function dedupeByMint(pools) {
  const best = new Map();
  for (const p of pools) {
    const key = p.mint ?? p.pool;
    const cur = best.get(key);
    if (!cur || (p.reserveUsd ?? 0) > (cur.reserveUsd ?? 0)) best.set(key, p);
  }
  return [...best.values()];
}

const byDesc = (f) => (x, y) => (f(y) ?? -Infinity) - (f(x) ?? -Infinity);
const byAsc = (f) => (x, y) => (f(x) ?? Infinity) - (f(y) ?? Infinity);

export function eligibleMovers(pools, filters = FILTERS) {
  return pools.filter(
    (p) => (p.reserveUsd ?? 0) >= filters.minReserveUsd && (p.volume.h24 ?? 0) >= filters.minVolume24hUsd && p.change.h24 !== null,
  );
}

export function topMovers(pools, n = 8) {
  const eligible = eligibleMovers(pools);
  return {
    eligibleCount: eligible.length,
    gainers: [...eligible].filter((p) => p.change.h24 > 0).sort(byDesc((p) => p.change.h24)).slice(0, n),
    losers: [...eligible].filter((p) => p.change.h24 < 0).sort(byAsc((p) => p.change.h24)).slice(0, n),
  };
}

// Derived, clearly-labelled proxies (never presented as source data):
// turnover = 24h volume / pool reserve; acceleration = last hour's volume
// vs the average hour of the last 6; buyShare = buys / (buys+sells).
export function withDerived(p) {
  const turnover = p.reserveUsd > 0 && p.volume.h24 !== null ? p.volume.h24 / p.reserveUsd : null;
  const accel = p.volume.h1 !== null && p.volume.h6 > 0 ? p.volume.h1 / (p.volume.h6 / 6) : null;
  const totalTx = (p.tx24.buys ?? 0) + (p.tx24.sells ?? 0);
  const buyShare = totalTx > 0 ? p.tx24.buys / totalTx : null;
  const fdvToReserve = p.reserveUsd > 0 && p.fdvUsd !== null ? p.fdvUsd / p.reserveUsd : null;
  return { ...p, turnover, accel, buyShare, fdvToReserve };
}

export function liquidityLeaders(pools, n = 8) {
  return [...pools].filter((p) => p.reserveUsd !== null).sort(byDesc((p) => p.reserveUsd)).slice(0, n).map(withDerived);
}

export function volumeShifts(pools, n = 6) {
  return eligibleMovers(pools).map(withDerived).filter((p) => p.accel !== null).sort(byDesc((p) => p.accel)).slice(0, n);
}

export function newPools(pools, nowMs, n = 8) {
  // Largest-reserve first: the freshest page is all minutes-old dust;
  // reserve is what separates a launch with backing from a name squat.
  return [...pools]
    .filter((p) => (p.reserveUsd ?? 0) >= FILTERS.newPoolMinReserveUsd)
    .sort(byDesc((p) => p.reserveUsd))
    .slice(0, n)
    .map((p) => ({ ...withDerived(p), ageMs: nowMs - (Date.parse(p.createdAt ?? "") || nowMs) }));
}

// Risk flags are observations with thresholds, not verdicts. Each flag
// carries the number that triggered it so a reader can audit the call.
export function riskFlags(pools, nowMs) {
  const flags = [];
  for (const raw of pools) {
    // Dust pools (incl. impostor tickers with cents of reserve) would flood
    // the table with meaningless ratios; flags need a real market behind them.
    if ((raw.reserveUsd ?? 0) < FILTERS.newPoolMinReserveUsd) continue; // sub-$1k reserve = dust/impostor, ratios are noise
    const p = withDerived(raw);
    const ageH = (nowMs - (Date.parse(p.createdAt ?? "") || nowMs)) / 3.6e6;
    if (p.change.h24 !== null && p.change.h24 <= -50 && (p.volume.h24 ?? 0) >= FILTERS.minVolume24hUsd)
      flags.push({ symbol: p.symbol, mint: p.mint, flag: "Sharp 24h drawdown", detail: `${p.change.h24.toFixed(1)}% in 24h on real volume`, severity: "high" });
    if (p.turnover !== null && p.turnover >= 20 && (p.reserveUsd ?? 0) >= FILTERS.minReserveUsd)
      flags.push({ symbol: p.symbol, mint: p.mint, flag: "Volume dwarfs liquidity", detail: `24h volume is ${p.turnover.toFixed(1)}× pool reserve (wash/churn proxy)`, severity: "medium" });
    if (p.buyShare !== null && p.buyShare <= 0.35 && (p.tx24.buys ?? 0) + (p.tx24.sells ?? 0) >= 200)
      flags.push({ symbol: p.symbol, mint: p.mint, flag: "Sell-side pressure", detail: `only ${(p.buyShare * 100).toFixed(0)}% of 24h trades were buys`, severity: "medium" });
    if (ageH < 24 && (p.reserveUsd ?? 0) >= FILTERS.minReserveUsd && p.fdvToReserve !== null && p.fdvToReserve >= 100)
      flags.push({ symbol: p.symbol, mint: p.mint, flag: "New pool, thin backing", detail: `pool <24h old, FDV is ${p.fdvToReserve.toFixed(0)}× its reserve`, severity: "high" });
    if ((p.reserveUsd ?? Infinity) < FILTERS.minReserveUsd && (p.volume.h24 ?? 0) >= 50_000)
      flags.push({ symbol: p.symbol, mint: p.mint, flag: "Thin exit liquidity", detail: `reserve $${Math.round(p.reserveUsd).toLocaleString("en-US")} against $${Math.round(p.volume.h24).toLocaleString("en-US")} of 24h volume`, severity: "medium" });
  }
  const seen = new Set();
  const unique = flags.filter((f) => { const k = `${f.symbol}|${f.flag}`; return seen.has(k) ? false : seen.add(k); });
  const rank = { high: 0, medium: 1 };
  return unique.sort((a, b) => rank[a.severity] - rank[b.severity] || a.symbol.localeCompare(b.symbol)).slice(0, 12);
}

// Breadth: share of eligible tokens up on the day — the one-number mood of
// the long tail, computed only over pools that passed the editorial filter.
export function breadth(pools) {
  const e = eligibleMovers(pools);
  if (!e.length) return null;
  const up = e.filter((p) => p.change.h24 > 0).length;
  const median = [...e].sort(byAsc((p) => p.change.h24))[Math.floor(e.length / 2)].change.h24;
  return {
    eligible: e.length,
    up,
    down: e.length - up,
    upShare: up / e.length,
    medianChange24h: median,
    totalVolume24h: e.reduce((s, p) => s + (p.volume.h24 ?? 0), 0),
    totalReserve: e.reduce((s, p) => s + (p.reserveUsd ?? 0), 0),
  };
}

// Day-over-day deltas vs the previous saved snapshot (same mint, deepest pool).
export function snapshotDeltas(current, previous) {
  if (!previous?.pools?.length) return null;
  const prev = new Map(previous.pools.map((p) => [p.mint, p]));
  const rows = [];
  for (const p of current) {
    const q = prev.get(p.mint);
    if (!q || !q.reserveUsd || !p.reserveUsd) continue;
    rows.push({
      symbol: p.symbol, mint: p.mint,
      reserveDeltaPct: ((p.reserveUsd - q.reserveUsd) / q.reserveUsd) * 100,
      reserveUsd: p.reserveUsd, prevReserveUsd: q.reserveUsd,
    });
  }
  return {
    comparedAt: previous.generatedAt,
    liquidityDropping: rows.filter((r) => r.reserveDeltaPct <= -25).sort(byAsc((r) => r.reserveDeltaPct)).slice(0, 6),
    liquidityGrowing: rows.filter((r) => r.reserveDeltaPct >= 25).sort(byDesc((r) => r.reserveDeltaPct)).slice(0, 6),
    matched: rows.length,
  };
}

export function normalizeMarkets(rows) {
  return (rows ?? []).map((r) => ({
    id: r.id, symbol: (r.symbol ?? "").toUpperCase(), name: r.name,
    priceUsd: num(r.current_price), marketCapUsd: num(r.market_cap),
    volume24hUsd: num(r.total_volume), change24h: num(r.price_change_percentage_24h),
    lastUpdated: r.last_updated ?? null,
  })).filter((r) => r.priceUsd !== null);
}

// Wrapped SOL and dollar stablecoins are the quote side of this market, not
// the long tail; including them skews breadth and volume totals.
export const EXCLUDED_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
export const longTailOnly = (pools) => pools.filter((p) => !EXCLUDED_MINTS.has(p.mint));

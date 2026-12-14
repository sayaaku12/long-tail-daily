#!/usr/bin/env node
// Long Tail Daily — one command, one publish-ready brief.
//   node src/cli.mjs                      live brief into reports/
//   node src/cli.mjs --offline <file>     render from a saved fixture bundle
//   node src/cli.mjs --no-cache           bypass the 10-minute disk cache
//   node src/cli.mjs --out <dir>          output directory
// Zero dependencies; Node >= 18. No API key required (env slots optional).
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  breadth, dedupeByMint, liquidityLeaders, newPools as pickNewPools, normalizeMarkets,
  longTailOnly, normalizePools, riskFlags, snapshotDeltas, topMovers, volumeShifts,
} from "./analyze.mjs";
import { Fetcher, concentration, keyMode, verifyMints } from "./fetchers.mjs";
import { fmtPct, fmtUsd } from "./format.mjs";
import { renderHtml, renderMarkdown } from "./render.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const argVal = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const outDir = path.resolve(argVal("--out") ?? path.join(root, "reports"));
const offlineFile = argVal("--offline");

async function collectLive(fetcher) {
  // Sequential per host (throttled inside Fetcher) to respect keyless limits:
  // 3 GeckoTerminal + up to 3 OHLCV, 5 CoinGecko, then RPC verification.
  const trending = await fetcher.gt("/networks/solana/trending_pools?include=base_token,dex&page=1");
  const topVolume = await fetcher.gt("/networks/solana/pools?include=base_token,dex&page=1&sort=h24_volume_usd_desc");
  const fresh = await fetcher.gt("/networks/solana/new_pools?include=base_token,dex&page=1");
  const backdropPrice = await fetcher.cg("/simple/price?ids=solana,bitcoin&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true");
  const global = await fetcher.cg("/global");
  const stocks = await fetcher.cg("/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=10&page=1&price_change_percentage=24h");
  const commodities = await fetcher.cg("/coins/markets?vs_currency=usd&category=tokenized-commodities&order=market_cap_desc&per_page=10&page=1&price_change_percentage=24h");
  const trendingCg = await fetcher.cg("/search/trending");
  return { trending, topVolume, fresh, backdropPrice, global, stocks, commodities, trendingCg };
}

function poolsFrom(bundle) {
  const scanned = longTailOnly(dedupeByMint([
    ...normalizePools(bundle.trending?.data),
    ...normalizePools(bundle.topVolume?.data),
  ]));
  const fresh = dedupeByMint(normalizePools(bundle.fresh?.data));
  return { scanned, fresh };
}

function buildLede({ breadth: b, gainers, losers, backdrop, freshCount, flags }) {
  const parts = [];
  if (b) parts.push(`The Solana long tail ${b.upShare >= 0.5 ? "leaned green" : "leaned red"} today: ${b.up} of ${b.eligible} liquid-enough tokens closed the last 24h higher, with a median move of ${fmtPct(b.medianChange24h)} across ${fmtUsd(b.totalVolume24h)} of volume.`);
  if (gainers[0]) parts.push(`${gainers[0].symbol} led the board at ${fmtPct(gainers[0].change.h24)} on ${fmtUsd(gainers[0].volume.h24)} of volume against ${fmtUsd(gainers[0].reserveUsd)} of reserve.`);
  if (losers[0]) parts.push(`${losers[0].symbol} was the deepest liquid loser at ${fmtPct(losers[0].change.h24)}.`);
  if (backdrop) parts.push(`SOL itself traded at ${fmtUsd(backdrop.sol.price)} (${fmtPct(backdrop.sol.change24h)} 24h), so ${backdrop.sol.change24h >= 0 ? "the tail had a tailwind" : "the tail was swimming against the current"}.`);
  if (freshCount) parts.push(`${freshCount} new pools cleared the $1k-reserve bar in the latest scan.`);
  if (flags.length) parts.push(`${flags.length} risk flag${flags.length === 1 ? "" : "s"} fired — see the evidence table before chasing any mover.`);
  return parts.join(" ") || "Today's scan returned too little data for a summary — see the provenance table for what failed.";
}

async function previousSnapshot(snapshotDir, todayStamp) {
  try {
    const files = (await readdir(snapshotDir)).filter((f) => f.endsWith(".json") && !f.startsWith(todayStamp)).sort();
    if (!files.length) return null;
    return JSON.parse(await readFile(path.join(snapshotDir, files[files.length - 1]), "utf8"));
  } catch { return null; }
}

async function main() {
  const started = Date.now();
  await mkdir(outDir, { recursive: true });
  const snapshotDir = path.join(outDir, "snapshots");
  await mkdir(snapshotDir, { recursive: true });

  let bundle, fetcher = null, offlineMeta = null;
  if (offlineFile) {
    offlineMeta = JSON.parse(await readFile(path.resolve(offlineFile), "utf8"));
    bundle = offlineMeta.bundle;
  } else {
    fetcher = new Fetcher({ cacheDir: path.join(root, ".cache"), useCache: !args.includes("--no-cache") });
    bundle = await collectLive(fetcher);
  }

  const nowMs = offlineMeta ? Date.parse(offlineMeta.generatedAt) : Date.now();
  const generatedAt = new Date(nowMs).toISOString();
  const dateLabel = new Date(nowMs).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) + " (UTC)";
  const stamp = generatedAt.slice(0, 10);

  const { scanned, fresh } = poolsFrom(bundle);
  const movers = topMovers(scanned);
  const b = breadth(scanned);
  const flags = riskFlags(scanned, nowMs);
  const freshPicks = pickNewPools(fresh, nowMs);

  const backdrop = bundle.backdropPrice?.ok && bundle.backdropPrice.data?.solana
    ? {
        sol: { price: bundle.backdropPrice.data.solana.usd, change24h: bundle.backdropPrice.data.solana.usd_24h_change },
        btc: { price: bundle.backdropPrice.data.bitcoin?.usd, change24h: bundle.backdropPrice.data.bitcoin?.usd_24h_change },
        global: bundle.global?.ok ? {
          totalMcapUsd: bundle.global.data?.data?.total_market_cap?.usd,
          mcapChange24h: bundle.global.data?.data?.market_cap_change_percentage_24h_usd,
          btcDominance: bundle.global.data?.data?.market_cap_percentage?.btc,
        } : null,
      }
    : null;

  // Featured = top gainers + deepest loser; verify their mints onchain and
  // pull hourly OHLCV for charts (live mode only; fixture carries its own).
  const featured = [...movers.gainers.slice(0, 3), ...movers.losers.slice(0, 2)];
  let verification = [], slot = null, sparklines = [];
  if (offlineMeta) {
    verification = offlineMeta.verification ?? [];
    slot = offlineMeta.slot ?? null;
    sparklines = offlineMeta.sparklines ?? [];
  } else {
    const { slot: s, byMint } = await verifyMints(fetcher, featured.map((p) => p.mint));
    slot = s;
    for (const p of featured) {
      const v = byMint.get(p.mint) ?? { exists: false };
      const conc = v.exists ? await concentration(fetcher, p.mint, v.supplyUi) : null;
      verification.push({ symbol: p.symbol, mint: p.mint, ...v, concentration: conc });
    }
    for (const p of movers.gainers.slice(0, 3)) {
      const ohlcv = await fetcher.gt(`/networks/solana/pools/${p.pool}/ohlcv/hour?aggregate=1&limit=24`);
      const candles = ohlcv.data?.data?.attributes?.ohlcv_list ?? [];
      if (candles.length >= 2) sparklines.push({ symbol: p.symbol, poolName: p.name, candles });
    }
  }

  const prev = offlineMeta ? null : await previousSnapshot(snapshotDir, stamp);
  const deltas = snapshotDeltas(scanned, prev);

  const provenance = offlineMeta
    ? [{ source: "Offline fixture bundle", url: path.basename(offlineFile), fetchedAt: generatedAt, ok: true, fromCache: false, error: null },
       ...(offlineMeta.provenance ?? [])]
    : fetcher.provenance;
  const okCount = provenance.filter((r) => r.ok).length;
  const completeness = {
    ok: okCount, total: provenance.length,
    cached: provenance.filter((r) => r.fromCache).length,
    pct: provenance.length ? Math.round((okCount / provenance.length) * 100) : 0,
  };
  const failWhy = (r) => (r && !r.ok ? r.error : null);

  const model = {
    nowMs, generatedAt, dateLabel,
    fetchedAtLabel: `${generatedAt.replace("T", " ").slice(0, 16)} UTC`,
    keyMode: offlineMeta ? `offline fixture (captured ${generatedAt.slice(0, 10)})` : keyMode,
    lede: buildLede({ breadth: b, gainers: movers.gainers, losers: movers.losers, backdrop, freshCount: freshPicks.length, flags }),
    breadth: b, backdrop,
    gainers: movers.gainers, losers: movers.losers,
    eligibleCount: movers.eligibleCount, poolCount: scanned.length,
    liquidity: liquidityLeaders(scanned), volumeShifts: volumeShifts(scanned), deltas,
    newPools: freshPicks,
    tokenizedStocks: bundle.stocks?.ok ? normalizeMarkets(bundle.stocks.data) : null,
    tokenizedCommodities: bundle.commodities?.ok ? normalizeMarkets(bundle.commodities.data) : null,
    riskFlags: flags, verification, slot, sparklines,
    trending: bundle.trendingCg?.ok
      ? (bundle.trendingCg.data?.coins ?? []).slice(0, 8).map((c) => ({
          id: c.item.id, symbol: c.item.symbol,
          change24h: c.item.data?.price_change_percentage_24h?.usd ?? null,
        }))
      : null,
    provenance, completeness,
    gaps: {
      breadth: failWhy(bundle.trending) ?? failWhy(bundle.topVolume),
      backdrop: failWhy(bundle.backdropPrice),
      movers: failWhy(bundle.trending) ?? failWhy(bundle.topVolume),
      newPools: failWhy(bundle.fresh),
      tokenizedStocks: failWhy(bundle.stocks),
      tokenizedCommodities: failWhy(bundle.commodities),
      verification: verification.length ? null : "no featured mints to verify",
    },
  };

  const htmlPath = path.join(outDir, `long-tail-daily-${stamp}.html`);
  const mdPath = path.join(outDir, `long-tail-daily-${stamp}.md`);
  await writeFile(htmlPath, renderHtml(model));
  await writeFile(mdPath, renderMarkdown(model));
  if (!offlineMeta) {
    await writeFile(path.join(snapshotDir, `${stamp}.json`),
      JSON.stringify({ generatedAt, pools: scanned.map((p) => ({ mint: p.mint, symbol: p.symbol, reserveUsd: p.reserveUsd, volume24h: p.volume.h24, change24h: p.change.h24 })) }, null, 2));
    // A fixture bundle of today's real payloads: deterministic tests + a
    // judge-proof offline demo if the network is down on demo day.
    if (args.includes("--save-fixture")) {
      await writeFile(path.join(root, "tests/fixtures/sample-day.json"),
        JSON.stringify({ generatedAt, bundle, verification, slot, sparklines, provenance: fetcher.provenance }, null, 2));
    }
  }

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`Long Tail Daily — ${dateLabel}`);
  console.log(`  pools scanned: ${scanned.length} (${movers.eligibleCount} eligible) · new pools: ${freshPicks.length} · risk flags: ${flags.length}`);
  console.log(`  completeness: ${completeness.pct}% (${completeness.ok}/${completeness.total} calls, ${completeness.cached} cached) · mode: ${model.keyMode}`);
  console.log(`  wrote ${htmlPath}`);
  console.log(`  wrote ${mdPath}  (${secs}s)`);
}

main().catch((e) => { console.error(`Long Tail Daily failed: ${e.message}`); process.exit(1); });

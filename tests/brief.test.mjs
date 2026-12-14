import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  breadth, dedupeByMint, normalizePools, riskFlags, snapshotDeltas, topMovers, withDerived,
} from "../src/analyze.mjs";
import { fmtPct, fmtUsd } from "../src/format.mjs";
import { barChart, renderHtml, renderMarkdown, sparkline } from "../src/render.mjs";

const pool = (symbol, mint, { reserve = 50000, vol = 80000, change = 10, created = "2026-01-01T00:00:00Z", fdv = 1e6, buys = 600, sells = 400 } = {}) => ({
  data: undefined, // placeholder removed below
  attributes: {
    address: `pool-${mint}`, name: `${symbol} / SOL`, pool_created_at: created,
    base_token_price_usd: "0.001", reserve_in_usd: String(reserve), fdv_usd: String(fdv), market_cap_usd: null,
    price_change_percentage: { m5: "0", h1: "1", h6: "2", h24: String(change) },
    volume_usd: { h1: String(vol / 12), h6: String(vol / 2), h24: String(vol) },
    transactions: { h24: { buys, sells, buyers: 100, sellers: 80, unique_traders: 170 } },
  },
  relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } },
});
const payload = (rows) => ({
  data: rows.map((r) => { const { data, ...rest } = r; return rest; }),
  included: rows.map((r) => {
    const mint = r.relationships.base_token.data.id.replace("solana_", "");
    return { id: `solana_${mint}`, type: "token", attributes: { address: mint, symbol: r.attributes.name.split(" ")[0], coingecko_coin_id: null } };
  }),
});
const NOW = Date.parse("2026-12-11T14:00:00Z");

test("formatting: compact USD, sub-dollar precision, gaps never render as 0", () => {
  assert.equal(fmtUsd(1_730_000_000_000), "$1.73T");
  assert.equal(fmtUsd(56.98), "$56.98");
  assert.equal(fmtUsd(0.000001874), "$0.00000187");
  assert.equal(fmtUsd(null), "—");
  assert.equal(fmtUsd(NaN), "—");
  assert.equal(fmtPct(-5.534), "-5.5%");
  assert.equal(fmtPct(955.996), "+956.0%");
  assert.equal(fmtPct(null), "—");
});

test("dedupe keeps deepest pool per mint", () => {
  const pools = normalizePools(payload([pool("AAA", "mintA", { reserve: 1000 }), pool("AAA", "mintA", { reserve: 90000 })]));
  const deduped = dedupeByMint(pools);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].reserveUsd, 90000);
});

test("movers: editorial filter excludes dust, sorting is exact", () => {
  const pools = normalizePools(payload([
    pool("DUST", "m1", { reserve: 500, vol: 999999, change: 5000 }),
    pool("UP2", "m2", { change: 40 }),
    pool("UP1", "m3", { change: 120 }),
    pool("DOWN", "m4", { change: -60 }),
    pool("THINVOL", "m5", { vol: 100, change: 300 }),
  ]));
  const { gainers, losers, eligibleCount } = topMovers(pools);
  assert.equal(eligibleCount, 3);
  assert.deepEqual(gainers.map((p) => p.symbol), ["UP1", "UP2"]);
  assert.deepEqual(losers.map((p) => p.symbol), ["DOWN"]);
});

test("derived proxies: turnover, acceleration, buy share", () => {
  const [p] = normalizePools(payload([pool("AAA", "m1", { reserve: 40000, vol: 80000, buys: 750, sells: 250 })]));
  const d = withDerived(p);
  assert.equal(d.turnover, 2);
  assert.equal(d.buyShare, 0.75);
  assert.ok(Math.abs(d.accel - 1) < 1e-9); // h1 = vol/12, avg hour of h6 = vol/12
});

test("breadth counts only eligible pools", () => {
  const pools = normalizePools(payload([
    pool("A", "m1", { change: 10 }), pool("B", "m2", { change: -5 }),
    pool("C", "m3", { change: 20 }), pool("DUST", "m4", { reserve: 10, change: -99 }),
  ]));
  const b = breadth(pools);
  assert.equal(b.eligible, 3);
  assert.equal(b.up, 2);
  assert.equal(b.medianChange24h, 10);
});

test("risk flags fire with evidence, quiet tokens stay quiet", () => {
  const pools = normalizePools(payload([
    pool("CRASH", "m1", { change: -80 }),
    pool("CHURN", "m2", { reserve: 10000, vol: 500000 }),
    pool("CALM", "m3", { change: 3, reserve: 500000, vol: 60000 }),
  ]));
  const flags = riskFlags(pools, NOW);
  assert.ok(flags.some((f) => f.symbol === "CRASH" && f.severity === "high"));
  assert.ok(flags.some((f) => f.symbol === "CHURN"));
  assert.ok(!flags.some((f) => f.symbol === "CALM"));
  for (const f of flags) assert.ok(f.detail.length > 10);
});

test("snapshot deltas: liquidity dropping/growing vs previous edition", () => {
  const current = normalizePools(payload([pool("A", "m1", { reserve: 50000 }), pool("B", "m2", { reserve: 200000 })]));
  const prev = { generatedAt: "2026-12-10T14:00:00Z", pools: [
    { mint: "m1", symbol: "A", reserveUsd: 100000 }, { mint: "m2", symbol: "B", reserveUsd: 100000 },
  ] };
  const d = snapshotDeltas(current, prev);
  assert.equal(d.matched, 2);
  assert.equal(d.liquidityDropping[0].symbol, "A");
  assert.equal(d.liquidityDropping[0].reserveDeltaPct, -50);
  assert.equal(d.liquidityGrowing[0].symbol, "B");
  assert.equal(snapshotDeltas(current, null), null);
});

test("charts: bar cap marker and sparkline geometry", () => {
  const svg = barChart([{ label: "AAA", value: 956 }, { label: "BBB", value: -40 }], { cap: 100 });
  assert.ok(svg.includes("+956.0%▸"));
  assert.ok(svg.includes("-40.0%"));
  const spark = sparkline([[2, 0, 0, 0, 2, 1], [1, 0, 0, 0, 1, 1]]);
  assert.ok(spark.includes("polyline"));
  assert.equal(sparkline([[1, 0, 0, 0, 1, 1]]), "");
});

const model = (overrides = {}) => ({
  nowMs: NOW, generatedAt: "2026-12-11T14:00:00.000Z", dateLabel: "Friday, 11 December 2026 (UTC)",
  fetchedAtLabel: "2026-12-11 14:00 UTC", keyMode: "keyless (no API key)",
  lede: "Test lede.", breadth: null, backdrop: null, gainers: [], losers: [],
  eligibleCount: 0, poolCount: 0, liquidity: [], volumeShifts: [], deltas: null,
  newPools: [], tokenizedStocks: null, tokenizedCommodities: null, riskFlags: [],
  verification: [], slot: null, sparklines: [], trending: null,
  provenance: [{ source: "GeckoTerminal (keyless)", url: "https://api.geckoterminal.com/x", fetchedAt: "2026-12-11T14:00:00Z", ok: false, fromCache: false, error: "HTTP 429" }],
  completeness: { ok: 0, total: 1, cached: 0, pct: 0 },
  gaps: { movers: "HTTP 429", tokenizedStocks: "HTTP 429" },
  ...overrides,
});

test("rendering: failed sources become labelled gaps, never invented numbers", () => {
  const html = renderHtml(model());
  assert.ok(html.includes("unavailable this edition (HTTP 429)"));
  assert.ok(html.includes("Data provided by"));
  assert.ok(!html.includes("NaN") && !html.includes("undefined"));
  const md = renderMarkdown(model());
  assert.ok(md.includes("omitted rather than estimated"));
  assert.ok(!md.includes("NaN") && !md.includes("undefined"));
});

test("rendering: token names are escaped (pool names are attacker-controlled)", () => {
  const evil = normalizePools(payload([pool("<script>alert(1)</script>", "m1", { change: 50 })]));
  const html = renderHtml(model({ gainers: evil, eligibleCount: 1, poolCount: 1 }));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("determinism: same model renders byte-identical output", () => {
  const m = model();
  assert.equal(renderHtml(m), renderHtml(m));
  assert.equal(renderMarkdown(m), renderMarkdown(m));
});

test("saved live fixture (if present) renders a complete brief offline", async () => {
  let raw;
  try { raw = await readFile(new URL("./fixtures/sample-day.json", import.meta.url), "utf8"); }
  catch { return; } // fixture is captured by the first live run
  const fixture = JSON.parse(raw);
  const pools = dedupeByMint(normalizePools(fixture.bundle.trending.data));
  assert.ok(pools.length >= 10, "fixture should carry a real trending page");
  assert.ok(pools.every((p) => p.mint && p.pool));
});

test("risk flags: impostor dust pools cannot flood the table", () => {
  const pools = normalizePools(payload([
    pool("Punch", "realMint", { reserve: 466000, vol: 10_000_000, change: 900, created: "2026-12-11T10:00:00Z", fdv: 4_900_000 }),
    pool("Punch", "fakeMint", { reserve: 0.002, vol: 5_000_000, change: 900, created: "2026-12-11T10:00:00Z", fdv: 120_000 }),
  ]));
  const flags = riskFlags(pools, NOW);
  assert.ok(!flags.some((f) => /19964375|× its reserve/.test(f.detail) && f.mint === "fakeMint"));
});

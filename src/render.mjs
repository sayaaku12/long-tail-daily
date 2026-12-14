// Rendering: one brief model -> self-contained HTML (inline CSS + SVG, no
// external assets, publishable as-is) and Markdown (for newsletters/repos).
import { esc, fmtAge, fmtInt, fmtPct, fmtPrice, fmtRatio, fmtUsd, mdCell, shortAddr } from "./format.mjs";

const gtPool = (p) => `https://www.geckoterminal.com/solana/pools/${p.pool}`;
const cgCoin = (id) => `https://www.coingecko.com/en/coins/${id}`;
const solscan = (a) => `https://solscan.io/token/${a}`;
const upDown = (v) => (v === null ? "" : v >= 0 ? "up" : "down");

// --- inline SVG charts (deterministic, no JS) ---
export function barChart(rows, { width = 720, rowH = 26, cap = null, unit = "%" } = {}) {
  const vals = rows.map((r) => r.value).filter((v) => v !== null);
  if (!vals.length) return "";
  const max = cap ?? Math.max(...vals.map(Math.abs), 1);
  const labelW = 110, valW = 86, plotW = width - labelW - valW, mid = labelW + plotW / 2;
  const h = rows.length * rowH + 8;
  const bars = rows.map((r, i) => {
    const y = i * rowH + 4;
    const v = r.value ?? 0;
    const w = Math.min(Math.abs(v), max) / max * (plotW / 2);
    const x = v >= 0 ? mid : mid - w;
    const color = v >= 0 ? "#0a7d4f" : "#c0392b";
    const capped = cap && Math.abs(v) > cap ? "▸" : "";
    return `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" class="cl">${esc(r.label)}</text>` +
      `<rect x="${x.toFixed(1)}" y="${y + 4}" width="${Math.max(w, 1).toFixed(1)}" height="${rowH - 9}" rx="2" fill="${color}"/>` +
      `<text x="${width - 4}" y="${y + rowH / 2 + 4}" text-anchor="end" class="cv">${esc(fmtPct(r.value))}${capped}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${width} ${h}" role="img" aria-label="bar chart" class="chart"><line x1="${mid}" y1="0" x2="${mid}" y2="${h}" stroke="#bbb" stroke-dasharray="3 3"/>${bars}</svg>`;
}

export function sparkline(candles, { width = 720, height = 120 } = {}) {
  // candles: [[ts, o, h, l, c, vol], ...] newest first (GeckoTerminal order)
  const pts = [...(candles ?? [])].reverse().filter((c) => Number.isFinite(c?.[4]));
  if (pts.length < 2) return "";
  const closes = pts.map((c) => c[4]);
  const min = Math.min(...closes), max = Math.max(...closes), span = max - min || max || 1;
  const X = (i) => (i / (pts.length - 1)) * (width - 8) + 4;
  const Y = (v) => height - 8 - ((v - min) / span) * (height - 20);
  const line = pts.map((c, i) => `${X(i).toFixed(1)},${Y(c[4]).toFixed(1)}`).join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  const color = up ? "#0a7d4f" : "#c0392b";
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="price sparkline" class="chart">` +
    `<polygon points="4,${height - 4} ${line} ${width - 4},${height - 4}" fill="${color}" opacity="0.12"/>` +
    `<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2"/>` +
    `<text x="6" y="14" class="cv">high ${esc(fmtPrice(max))}</text>` +
    `<text x="${width - 6}" y="14" text-anchor="end" class="cv">last ${esc(fmtPrice(closes[closes.length - 1]))}</text></svg>`;
}

const gap = (what, why) => `<p class="gap">⚠ ${esc(what)} unavailable this edition${why ? ` (${esc(why)})` : ""} — section omitted rather than estimated.</p>`;

function poolTable(rows, cols) {
  const head = cols.map((c) => `<th>${esc(c.label)}</th>`).join("");
  const body = rows.map((p) => `<tr>${cols.map((c) => `<td class="${c.cls?.(p) ?? ""}">${c.html(p)}</td>`).join("")}</tr>`).join("");
  return `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
const symCell = (p) => `<a href="${gtPool(p)}"><strong>${esc(p.symbol)}</strong></a> <span class="muted">${esc(p.dex ?? "")}</span><br><a class="addr" href="${solscan(p.mint)}">${esc(shortAddr(p.mint))}</a>`;

export function renderHtml(m) {
  const b = m.breadth;
  const moverRows = [...m.gainers.slice(0, 5), ...m.losers.slice(0, 5)].map((p) => ({ label: p.symbol, value: p.change.h24 }));
  const sections = [];

  sections.push(`<section><h2>The day in one paragraph</h2><p class="lede">${esc(m.lede)}</p>
    ${b ? `<div class="stats">
      <div><span>${b.up}/${b.eligible}</span><label>eligible tokens up 24h</label></div>
      <div><span>${fmtPct(b.medianChange24h)}</span><label>median 24h move</label></div>
      <div><span>${fmtUsd(b.totalVolume24h)}</span><label>24h volume, eligible pools</label></div>
      <div><span>${fmtUsd(b.totalReserve)}</span><label>reserve in eligible pools</label></div>
    </div>` : gap("Breadth statistics", m.gaps.breadth)}</section>`);

  if (m.backdrop) {
    const d = m.backdrop;
    sections.push(`<section><h2>Market backdrop</h2><p>SOL <strong>${fmtPrice(d.sol.price)}</strong> (<span class="${upDown(d.sol.change24h)}">${fmtPct(d.sol.change24h)}</span> 24h) · BTC <strong>${fmtPrice(d.btc.price)}</strong> (<span class="${upDown(d.btc.change24h)}">${fmtPct(d.btc.change24h)}</span>)${d.global ? ` · total crypto market cap <strong>${fmtUsd(d.global.totalMcapUsd)}</strong> (<span class="${upDown(d.global.mcapChange24h)}">${fmtPct(d.global.mcapChange24h)}</span>), BTC dominance ${d.global.btcDominance?.toFixed(1)}%` : ""}.</p><p class="src">Source: CoinGecko API, fetched ${esc(m.fetchedAtLabel)}.</p></section>`);
  } else sections.push(`<section><h2>Market backdrop</h2>${gap("CoinGecko backdrop", m.gaps.backdrop)}</section>`);

  if (m.gainers.length || m.losers.length) {
    const cols = [
      { label: "Token / pool", html: symCell },
      { label: "Price", html: (p) => fmtPrice(p.priceUsd) },
      { label: "24h", cls: (p) => upDown(p.change.h24), html: (p) => fmtPct(p.change.h24) },
      { label: "1h", cls: (p) => upDown(p.change.h1), html: (p) => fmtPct(p.change.h1) },
      { label: "Volume 24h", html: (p) => fmtUsd(p.volume.h24) },
      { label: "Reserve", html: (p) => fmtUsd(p.reserveUsd) },
      { label: "FDV", html: (p) => fmtUsd(p.fdvUsd) },
      { label: "Traders 24h", html: (p) => fmtInt(p.tx24.traders) },
    ];
    sections.push(`<section><h2>Top movers — Solana long tail</h2>
      <p>Ranked by 24h price change among pools passing the editorial filter (reserve ≥ $10k and 24h volume ≥ $10k; ${m.eligibleCount} of ${m.poolCount} scanned pools qualified). Chart axis capped at ±100% (▸ = beyond cap); table shows true values.</p>
      ${barChart(moverRows, { cap: 100 })}
      <h3>Gainers</h3>${poolTable(m.gainers, cols)}
      <h3>Losers</h3>${poolTable(m.losers, cols)}
      <p class="src">Source: GeckoTerminal Solana trending + top-volume pools, fetched ${esc(m.fetchedAtLabel)}. One row per token (deepest pool).</p></section>`);
  } else sections.push(`<section><h2>Top movers</h2>${gap("Mover rankings", m.gaps.movers)}</section>`);

  if (m.sparklines.length) {
    sections.push(`<section><h2>Featured charts — 24h hourly closes</h2>${m.sparklines.map((s) =>
      `<h3>${esc(s.symbol)} <span class="muted">${esc(s.poolName)}</span></h3>${sparkline(s.candles)}<p class="src">Source: GeckoTerminal pool OHLCV (hourly, ${s.candles.length} candles).</p>`).join("")}</section>`);
  }

  if (m.liquidity.length) {
    const cols = [
      { label: "Token / pool", html: symCell },
      { label: "Reserve", html: (p) => fmtUsd(p.reserveUsd) },
      { label: "Volume 24h", html: (p) => fmtUsd(p.volume.h24) },
      { label: "Turnover*", html: (p) => fmtRatio(p.turnover) },
      { label: "Buy share*", html: (p) => (p.buyShare === null ? "—" : `${(p.buyShare * 100).toFixed(0)}%`) },
      { label: "24h", cls: (p) => upDown(p.change.h24), html: (p) => fmtPct(p.change.h24) },
    ];
    sections.push(`<section><h2>Liquidity &amp; volume shifts</h2>
      <p>Deepest pools in today's scan. *Turnover (24h volume ÷ reserve) and buy share are derived proxies computed by Long Tail Daily from the source figures, not source data.</p>
      ${poolTable(m.liquidity, cols)}
      ${m.volumeShifts.length ? `<h3>Volume acceleration</h3><p>Last hour's volume vs the average hour of the last six (derived): ${m.volumeShifts.map((p) => `<strong>${esc(p.symbol)}</strong> ${fmtRatio(p.accel)}`).join(" · ")}.</p>` : ""}
      ${m.deltas ? `<h3>Since the previous edition (${esc(m.deltas.comparedAt)})</h3>
        ${m.deltas.liquidityDropping.length ? `<p>Reserve down ≥25%: ${m.deltas.liquidityDropping.map((r) => `<strong>${esc(r.symbol)}</strong> ${fmtPct(r.reserveDeltaPct, 0)} (now ${fmtUsd(r.reserveUsd)})`).join(" · ")}.</p>` : "<p>No matched pool lost ≥25% of its reserve.</p>"}
        ${m.deltas.liquidityGrowing.length ? `<p>Reserve up ≥25%: ${m.deltas.liquidityGrowing.map((r) => `<strong>${esc(r.symbol)}</strong> ${fmtPct(r.reserveDeltaPct, 0)} (now ${fmtUsd(r.reserveUsd)})`).join(" · ")}.</p>` : ""}
        <p class="src">Compared ${m.deltas.matched} mints present in both editions.</p>`
      : `<p class="src">No previous edition on disk yet — reserve deltas start tomorrow (each run saves a snapshot).</p>`}
      </section>`);
  }

  if (m.newPools.length) {
    const cols = [
      { label: "Token / pool", html: symCell },
      { label: "Age", html: (p) => fmtAge(p.createdAt, m.nowMs) },
      { label: "Reserve", html: (p) => fmtUsd(p.reserveUsd) },
      { label: "FDV", html: (p) => fmtUsd(p.fdvUsd) },
      { label: "Volume 24h", html: (p) => fmtUsd(p.volume.h24) },
      { label: "24h", cls: (p) => upDown(p.change.h24), html: (p) => fmtPct(p.change.h24) },
    ];
    sections.push(`<section><h2>New pools</h2><p>Largest-reserve pools from the freshest page of Solana pool creations (≥ $1k reserve). New ≠ good: most new pools die within days, and FDV on a minutes-old pool is arithmetic, not value.</p>${poolTable(m.newPools, cols)}<p class="src">Source: GeckoTerminal new_pools, fetched ${esc(m.fetchedAtLabel)}.</p></section>`);
  } else sections.push(`<section><h2>New pools</h2>${gap("New-pool scan", m.gaps.newPools)}</section>`);

  const rwa = (title, rows, gapWhy) => rows?.length
    ? `<section><h2>${title}</h2>${barChart(rows.slice(0, 8).map((r) => ({ label: r.symbol, value: r.change24h })), { cap: 25 })}
       <div class="tw"><table><thead><tr><th>Asset</th><th>Price</th><th>24h</th><th>Market cap</th><th>Volume 24h</th></tr></thead><tbody>
       ${rows.map((r) => `<tr><td><a href="${cgCoin(r.id)}"><strong>${esc(r.symbol)}</strong></a> <span class="muted">${esc(r.name)}</span></td><td>${fmtPrice(r.priceUsd)}</td><td class="${upDown(r.change24h)}">${fmtPct(r.change24h)}</td><td>${fmtUsd(r.marketCapUsd)}</td><td>${fmtUsd(r.volume24hUsd)}</td></tr>`).join("")}
       </tbody></table></div><p class="src">Source: CoinGecko API category markets, fetched ${esc(m.fetchedAtLabel)}.</p></section>`
    : `<section><h2>${title}</h2>${gap(title, gapWhy)}</section>`;
  sections.push(rwa("Tokenized stocks", m.tokenizedStocks, m.gaps.tokenizedStocks));
  sections.push(rwa("Tokenized commodities", m.tokenizedCommodities, m.gaps.tokenizedCommodities));

  if (m.riskFlags.length) {
    sections.push(`<section><h2>Risk flags</h2><p>Threshold observations, not verdicts — each flag shows the number that triggered it. Absence of a flag is not a safety claim.</p>
      <div class="tw"><table><thead><tr><th>Token</th><th>Flag</th><th>Evidence</th><th>Severity</th></tr></thead><tbody>
      ${m.riskFlags.map((f) => `<tr><td><a href="${solscan(f.mint)}"><strong>${esc(f.symbol)}</strong></a></td><td>${esc(f.flag)}</td><td>${esc(f.detail)}</td><td class="${f.severity === "high" ? "down" : ""}">${esc(f.severity)}</td></tr>`).join("")}
      </tbody></table></div></section>`);
  }

  if (m.verification.length) {
    sections.push(`<section><h2>Onchain verification — featured mints</h2>
      <p>Read directly from Solana mainnet${m.slot ? ` at slot ${fmtInt(m.slot)}` : ""} (getMultipleAccounts, jsonParsed). This is the chain's word on whether a featured mint exists, who can mint more, and who can freeze holders — independent of any market-data API.</p>
      <div class="tw"><table><thead><tr><th>Token</th><th>Mint</th><th>Decimals</th><th>Supply</th><th>Mint authority</th><th>Freeze authority</th><th>Top-10 share*</th></tr></thead><tbody>
      ${m.verification.map((v) => `<tr><td><strong>${esc(v.symbol)}</strong></td><td><a class="addr" href="${solscan(v.mint)}">${esc(shortAddr(v.mint))}</a></td>
        <td>${v.exists ? v.decimals ?? "—" : "not found"}</td><td>${v.exists ? fmtInt(v.supplyUi) : "—"}</td>
        <td>${v.exists ? (v.mintAuthority ? `<span class="down">active</span> ${esc(shortAddr(v.mintAuthority))}` : "revoked") : "—"}</td>
        <td>${v.exists ? (v.freezeAuthority ? `<span class="down">active</span> ${esc(shortAddr(v.freezeAuthority))}` : "revoked") : "—"}</td>
        <td>${v.concentration ? `${(v.concentration.top10Share * 100).toFixed(1)}%` : "—"}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="src">*Top-10 share = supply in the 10 largest token accounts (getTokenLargestAccounts). Pool vaults sit inside that top-10, so treat it as a concentration proxy, not a holder count.</p></section>`);
  } else sections.push(`<section><h2>Onchain verification</h2>${gap("Solana RPC verification", m.gaps.verification)}</section>`);

  if (m.trending?.length) {
    sections.push(`<section><h2>Attention check — CoinGecko trending</h2><p>${m.trending.map((t) => `<a href="${cgCoin(t.id)}"><strong>${esc(t.symbol)}</strong></a> <span class="${upDown(t.change24h)}">${fmtPct(t.change24h)}</span>`).join(" · ")}</p><p class="src">Source: CoinGecko search/trending (24h search attention), fetched ${esc(m.fetchedAtLabel)}.</p></section>`);
  }

  sections.push(`<section><h2>Data quality &amp; provenance</h2>
    <p>Completeness this edition: <strong>${m.completeness.pct}%</strong> (${m.completeness.ok}/${m.completeness.total} source calls succeeded${m.completeness.cached ? `, ${m.completeness.cached} served from cache with age labelled below` : ""}). Mode: ${esc(m.keyMode)}.</p>
    <div class="tw"><table><thead><tr><th>Source</th><th>Endpoint</th><th>Fetched (UTC)</th><th>Status</th></tr></thead><tbody>
    ${m.provenance.map((r) => `<tr><td>${esc(r.source)}</td><td class="addr">${esc(r.method ? `${r.method} · ` : "")}${esc(r.url.replace(/^https:\/\//, ""))}</td><td>${esc(r.fetchedAt)}</td><td>${r.ok ? (r.fromCache ? `cache (${r.cacheAgeSec}s old)` : "live") : `<span class="down">failed: ${esc(r.error)}</span>`}</td></tr>`).join("")}
    </tbody></table></div></section>`);

  sections.push(`<section class="method"><h2>Methodology &amp; limits</h2>
    <ul>
      <li>Universe: GeckoTerminal Solana trending pools + top-volume pools + new pools (one page each, deepest pool per mint). This is a scan of what is moving, not the whole chain — quiet tokens are invisible here by design.</li>
      <li>Mover filter: reserve ≥ $10k and 24h volume ≥ $10k, disclosed because dust pools print meaningless percentages.</li>
      <li>Derived figures (turnover, buy share, volume acceleration, breadth, top-10 share) are computed by Long Tail Daily from source data and marked with * or named as proxies.</li>
      <li>Every figure is as fetched at the timestamps above; prices move after publication. Missing data renders as — or an omitted section, never as an estimate.</li>
      <li>Not financial advice. Long-tail tokens can go to zero; verify mints onchain before any transaction.</li>
    </ul>
    <p>Data provided by <a href="https://www.coingecko.com/en/api">CoinGecko</a> · Onchain pool data via <a href="https://www.geckoterminal.com">GeckoTerminal</a> · Mint verification via Solana public RPC. Generated by Long Tail Daily, ${esc(m.generatedAt)}.</p></section>`);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Long Tail Daily — ${esc(m.dateLabel)}</title>
<style>
:root{--ink:#16130e;--paper:#fbf8f1;--accent:#0a7d4f;--rule:#16130e;--muted:#6b6557}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 Georgia,'Times New Roman',serif}
main{max-width:820px;margin:0 auto;padding:28px 20px 64px}
.masthead{text-align:center;border-bottom:4px double var(--rule);padding-bottom:14px;margin-bottom:8px}
.masthead h1{font-size:52px;margin:0;letter-spacing:-.5px}
.masthead .tag{font-style:italic;color:var(--muted)}
.dateline{display:flex;justify-content:space-between;border-bottom:1px solid var(--rule);padding:6px 2px;font-size:13px;text-transform:uppercase;letter-spacing:.08em}
h2{font-size:26px;border-bottom:2px solid var(--rule);padding-bottom:4px;margin:34px 0 10px}
h3{font-size:18px;margin:20px 0 6px}
.lede{font-size:19px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:16px 0}
.stats div{border:1px solid var(--rule);padding:10px;text-align:center;background:#fff8}
.stats span{display:block;font-size:24px;font-weight:bold}
.stats label{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.tw{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14.5px;font-family:ui-sans-serif,system-ui,sans-serif}
th{text-align:left;border-bottom:2px solid var(--rule);padding:6px 8px;white-space:nowrap}
td{border-bottom:1px solid #ddd3bf;padding:6px 8px;white-space:nowrap}
a{color:var(--accent)} .muted{color:var(--muted);font-size:12.5px}
.addr{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;white-space:normal}
.up{color:#0a7d4f;font-weight:600}.down{color:#c0392b;font-weight:600}
.src{font-size:13px;color:var(--muted);font-style:italic}
.gap{background:#fdf0ec;border:1px solid #e0a899;padding:10px 12px}
.chart{width:100%;height:auto}.cl{font:13px ui-sans-serif,system-ui,sans-serif;fill:var(--ink)}
.cv{font:12.5px ui-sans-serif,system-ui,sans-serif;fill:var(--muted)}
.method{font-size:14.5px}
@media(max-width:560px){.masthead h1{font-size:36px}}
</style></head><body><main>
<header class="masthead"><h1>Long Tail Daily</h1><div class="tag">The Solana long tail, read in five minutes — every number sourced, every gap labelled.</div></header>
<div class="dateline"><span>${esc(m.dateLabel)}</span><span>Solana edition</span><span>${esc(m.keyMode)}</span></div>
${sections.join("\n")}
</main></body></html>`;
}

// --- Markdown edition (same model, newsletter/repo friendly) ---
const mdTable = (head, rows) =>
  `| ${head.join(" | ")} |\n| ${head.map(() => "---").join(" | ")} |\n${rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`).join("\n")}`;

export function renderMarkdown(m) {
  const out = [`# Long Tail Daily — ${m.dateLabel}`, "", `*The Solana long tail, read in five minutes — every number sourced, every gap labelled. Generated ${m.generatedAt} (${m.keyMode}).*`, ""];
  out.push("## The day in one paragraph", "", m.lede, "");
  if (m.breadth) out.push(`- Eligible tokens up 24h: **${m.breadth.up}/${m.breadth.eligible}** · median move **${fmtPct(m.breadth.medianChange24h)}** · 24h volume **${fmtUsd(m.breadth.totalVolume24h)}** · reserve **${fmtUsd(m.breadth.totalReserve)}**`, "");
  if (m.backdrop) {
    const d = m.backdrop;
    out.push("## Market backdrop", "", `SOL **${fmtPrice(d.sol.price)}** (${fmtPct(d.sol.change24h)} 24h) · BTC **${fmtPrice(d.btc.price)}** (${fmtPct(d.btc.change24h)})${d.global ? ` · total market cap **${fmtUsd(d.global.totalMcapUsd)}** (${fmtPct(d.global.mcapChange24h)}), BTC dominance ${d.global.btcDominance?.toFixed(1)}%` : ""}.`, "", `_Source: CoinGecko API, fetched ${m.fetchedAtLabel}._`, "");
  }
  const moverCols = (rows) => mdTable(["Token", "Price", "24h", "1h", "Volume 24h", "Reserve", "FDV", "Traders"],
    rows.map((p) => [`[${p.symbol}](${gtPool(p)})`, fmtPrice(p.priceUsd), fmtPct(p.change.h24), fmtPct(p.change.h1), fmtUsd(p.volume.h24), fmtUsd(p.reserveUsd), fmtUsd(p.fdvUsd), fmtInt(p.tx24.traders)]));
  if (m.gainers.length || m.losers.length) {
    out.push("## Top movers — Solana long tail", "",
      `Ranked by 24h change among pools with reserve ≥ $10k and 24h volume ≥ $10k (${m.eligibleCount} of ${m.poolCount} scanned pools qualified; deepest pool per mint).`, "",
      "### Gainers", "", moverCols(m.gainers), "", "### Losers", "", moverCols(m.losers), "",
      `_Source: GeckoTerminal Solana trending + top-volume pools, fetched ${m.fetchedAtLabel}._`, "");
  } else out.push("## Top movers", "", `⚠ Unavailable this edition${m.gaps.movers ? ` (${m.gaps.movers})` : ""} — omitted rather than estimated.`, "");
  if (m.liquidity.length) {
    out.push("## Liquidity & volume shifts", "",
      mdTable(["Token", "Reserve", "Volume 24h", "Turnover*", "Buy share*", "24h"],
        m.liquidity.map((p) => [`[${p.symbol}](${gtPool(p)})`, fmtUsd(p.reserveUsd), fmtUsd(p.volume.h24), fmtRatio(p.turnover), p.buyShare === null ? "—" : `${(p.buyShare * 100).toFixed(0)}%`, fmtPct(p.change.h24)])), "",
      "*Derived proxies computed from source figures.*", "");
    if (m.volumeShifts.length) out.push(`Volume acceleration (last hour vs avg hour of last six): ${m.volumeShifts.map((p) => `**${p.symbol}** ${fmtRatio(p.accel)}`).join(" · ")}.`, "");
    if (m.deltas) {
      out.push(`Since the previous edition (${m.deltas.comparedAt}, ${m.deltas.matched} mints matched):`, "");
      if (m.deltas.liquidityDropping.length) out.push(`- Reserve down ≥25%: ${m.deltas.liquidityDropping.map((r) => `**${r.symbol}** ${fmtPct(r.reserveDeltaPct, 0)} (now ${fmtUsd(r.reserveUsd)})`).join(" · ")}`);
      if (m.deltas.liquidityGrowing.length) out.push(`- Reserve up ≥25%: ${m.deltas.liquidityGrowing.map((r) => `**${r.symbol}** ${fmtPct(r.reserveDeltaPct, 0)} (now ${fmtUsd(r.reserveUsd)})`).join(" · ")}`);
      out.push("");
    }
  }
  if (m.newPools.length) {
    out.push("## New pools", "", "Largest-reserve pools from the freshest creation page (≥ $1k reserve). New ≠ good.", "",
      mdTable(["Token", "Age", "Reserve", "FDV", "Volume 24h", "24h"],
        m.newPools.map((p) => [`[${p.symbol}](${gtPool(p)})`, fmtAge(p.createdAt, m.nowMs), fmtUsd(p.reserveUsd), fmtUsd(p.fdvUsd), fmtUsd(p.volume.h24), fmtPct(p.change.h24)])), "",
      `_Source: GeckoTerminal new_pools, fetched ${m.fetchedAtLabel}._`, "");
  }
  const rwa = (title, rows, why) => {
    out.push(`## ${title}`, "");
    if (rows?.length) out.push(mdTable(["Asset", "Price", "24h", "Market cap", "Volume 24h"],
      rows.map((r) => [`[${r.symbol}](${cgCoin(r.id)}) ${r.name}`, fmtPrice(r.priceUsd), fmtPct(r.change24h), fmtUsd(r.marketCapUsd), fmtUsd(r.volume24hUsd)])), "",
      `_Source: CoinGecko API category markets, fetched ${m.fetchedAtLabel}._`, "");
    else out.push(`⚠ Unavailable this edition${why ? ` (${why})` : ""} — omitted rather than estimated.`, "");
  };
  rwa("Tokenized stocks", m.tokenizedStocks, m.gaps.tokenizedStocks);
  rwa("Tokenized commodities", m.tokenizedCommodities, m.gaps.tokenizedCommodities);
  if (m.riskFlags.length) {
    out.push("## Risk flags", "", "Threshold observations with evidence, not verdicts.", "",
      mdTable(["Token", "Flag", "Evidence", "Severity"], m.riskFlags.map((f) => [f.symbol, f.flag, f.detail, f.severity])), "");
  }
  if (m.verification.length) {
    out.push("## Onchain verification — featured mints", "",
      `Read from Solana mainnet${m.slot ? ` at slot ${fmtInt(m.slot)}` : ""} via public RPC.`, "",
      mdTable(["Token", "Mint", "Decimals", "Supply", "Mint authority", "Freeze authority", "Top-10 share*"],
        m.verification.map((v) => [v.symbol, shortAddr(v.mint), v.exists ? String(v.decimals ?? "—") : "not found",
          v.exists ? fmtInt(v.supplyUi) : "—",
          v.exists ? (v.mintAuthority ? `active ${shortAddr(v.mintAuthority)}` : "revoked") : "—",
          v.exists ? (v.freezeAuthority ? `active ${shortAddr(v.freezeAuthority)}` : "revoked") : "—",
          v.concentration ? `${(v.concentration.top10Share * 100).toFixed(1)}%` : "—"])), "",
      "*Top-10 share includes pool vaults — a concentration proxy, not a holder count.*", "");
  }
  out.push("## Data quality & provenance", "",
    `Completeness: **${m.completeness.pct}%** (${m.completeness.ok}/${m.completeness.total} source calls succeeded${m.completeness.cached ? `, ${m.completeness.cached} from cache` : ""}). Mode: ${m.keyMode}.`, "",
    mdTable(["Source", "Endpoint", "Fetched (UTC)", "Status"],
      m.provenance.map((r) => [r.source, `${r.method ? `${r.method} · ` : ""}${r.url.replace(/^https:\/\//, "")}`, r.fetchedAt,
        r.ok ? (r.fromCache ? `cache (${r.cacheAgeSec}s old)` : "live") : `failed: ${r.error}`])), "",
    "## Methodology & limits", "",
    "- Universe: GeckoTerminal Solana trending + top-volume + new pools (one page each, deepest pool per mint) — a scan of what is moving, not the whole chain.",
    "- Mover filter: reserve ≥ $10k and 24h volume ≥ $10k; dust pools print meaningless percentages.",
    "- Derived figures (turnover, buy share, acceleration, breadth, top-10 share) are computed from source data and marked as proxies.",
    "- Missing data renders as — or an omitted section, never as an estimate. Not financial advice.",
    "",
    `Data provided by [CoinGecko](https://www.coingecko.com/en/api) · Onchain pool data via [GeckoTerminal](https://www.geckoterminal.com) · Mint verification via Solana public RPC.`);
  return out.join("\n") + "\n";
}

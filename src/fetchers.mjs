// Data layer: keyless-first, cached, throttled, and honest about provenance.
// Every fetch returns { ok, data, source, url, fetchedAt, fromCache, error }
// so the brief can print exactly where each figure came from and when —
// and mark the gap instead of inventing a number when a source fails.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const GT_BASE = "https://api.geckoterminal.com/api/v2";
const CG_BASE = process.env.COINGECKO_ANALYST_API_KEY
  ? "https://pro-api.coingecko.com/api/v3"
  : "https://api.coingecko.com/api/v3";
export const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
export const keyMode = process.env.COINGECKO_ANALYST_API_KEY
  ? "CoinGecko Analyst key (env)"
  : process.env.COINGECKO_DEMO_API_KEY
    ? "CoinGecko Demo key (env)"
    : "keyless (no API key)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Keyless public limits are ~5 calls/min/IP (CoinGecko docs); spacing calls
// per host keeps a full brief inside budget, and the cache makes re-runs free.
const lastCallAt = new Map();
async function throttle(host, gapMs) {
  const wait = (lastCallAt.get(host) ?? 0) + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt.set(host, Date.now());
}

export class Fetcher {
  constructor({ cacheDir, cacheTtlMs = 10 * 60_000, useCache = true, gapMs = 2600 } = {}) {
    this.cacheDir = cacheDir;
    this.cacheTtlMs = cacheTtlMs;
    this.useCache = useCache;
    this.gapMs = gapMs;
    this.provenance = [];
  }

  async #cachePath(url) {
    return path.join(this.cacheDir, `${createHash("sha256").update(url).digest("hex").slice(0, 24)}.json`);
  }

  async getJson(source, url, headers = {}) {
    const record = { source, url, fetchedAt: new Date().toISOString(), fromCache: false, ok: false, error: null };
    if (this.useCache && this.cacheDir) {
      try {
        const cached = JSON.parse(await readFile(await this.#cachePath(url), "utf8"));
        if (Date.now() - cached.fetchedAtMs < this.cacheTtlMs) {
          Object.assign(record, { ok: true, fromCache: true, fetchedAt: new Date(cached.fetchedAtMs).toISOString(), cacheAgeSec: Math.round((Date.now() - cached.fetchedAtMs) / 1000) });
          this.provenance.push(record);
          return { ...record, data: cached.data };
        }
      } catch { /* cache miss is normal */ }
    }
    await throttle(new URL(url).host, this.gapMs);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(20_000) });
        if (res.status === 429 && attempt < 2) {
          const retryAfter = Math.min(65, Number(res.headers.get("retry-after")) || 15);
          await sleep(retryAfter * 1000);
          continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        record.ok = true;
        record.fetchedAt = new Date().toISOString();
        if (this.useCache && this.cacheDir) {
          await mkdir(this.cacheDir, { recursive: true });
          await writeFile(await this.#cachePath(url), JSON.stringify({ fetchedAtMs: Date.now(), url, data }));
        }
        this.provenance.push(record);
        return { ...record, data };
      } catch (e) {
        record.error = e.name === "TimeoutError" ? "timeout after 20s" : e.message;
        if (attempt < 2 && !/^HTTP 4/.test(record.error)) await sleep(1500 * (attempt + 1));
        else break;
      }
    }
    this.provenance.push(record);
    return { ...record, data: null };
  }

  gt(pathname) {
    return this.getJson("GeckoTerminal (keyless)", `${GT_BASE}${pathname}`, { accept: "application/json;version=20230302" });
  }

  cg(pathname) {
    const headers = {};
    if (process.env.COINGECKO_ANALYST_API_KEY) headers["x-cg-pro-api-key"] = process.env.COINGECKO_ANALYST_API_KEY;
    else if (process.env.COINGECKO_DEMO_API_KEY) headers["x-cg-demo-api-key"] = process.env.COINGECKO_DEMO_API_KEY;
    return this.getJson(`CoinGecko API (${keyMode})`, `${CG_BASE}${pathname}`, headers);
  }

  async rpc(method, params) {
    // Public RPC rate-limits per method (getTokenLargestAccounts 429s first);
    // retry with backoff, then fail over to a second keyless endpoint.
    const endpoints = process.env.SOLANA_RPC_URL ? [RPC_URL] : [RPC_URL, "https://solana-rpc.publicnode.com"];
    const record = { source: "Solana RPC (public mainnet-beta)", url: RPC_URL, fetchedAt: new Date().toISOString(), fromCache: false, ok: false, error: null, method };
    for (const endpoint of endpoints) {
      for (let attempt = 0; attempt < 2; attempt++) {
        await throttle(new URL(endpoint).host, method === "getTokenLargestAccounts" ? 1200 : 400);
        try {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            signal: AbortSignal.timeout(20_000),
          });
          if (res.status === 429) { record.error = "HTTP 429"; await sleep(1200); continue; }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const body = await res.json();
          if (body.error) throw new Error(`RPC error ${body.error.code}: ${body.error.message}`);
          record.ok = true; record.error = null; record.url = endpoint;
          record.fetchedAt = new Date().toISOString();
          this.provenance.push(record);
          return { ...record, data: body.result };
        } catch (e) {
          record.error = e.name === "TimeoutError" ? "timeout after 20s" : e.message;
          break; // non-429: try next endpoint
        }
      }
    }
    this.provenance.push(record);
    return { ...record, data: null };
  }
}

// Onchain verification of featured mints: existence, owning program,
// decimals, supply, mint/freeze authority — straight from the chain, so a
// spoofed ticker in a pool name cannot pass as the real token.
export async function verifyMints(fetcher, mints) {
  const unique = [...new Set(mints.filter(Boolean))].slice(0, 25);
  if (!unique.length) return { slot: null, byMint: new Map() };
  const [accounts, slot] = await Promise.all([
    fetcher.rpc("getMultipleAccounts", [unique, { encoding: "jsonParsed", commitment: "confirmed" }]),
    fetcher.rpc("getSlot", [{ commitment: "confirmed" }]),
  ]);
  const byMint = new Map();
  unique.forEach((mint, i) => {
    const acc = accounts.data?.value?.[i] ?? null;
    const info = acc?.data?.parsed?.info ?? null;
    byMint.set(mint, acc
      ? {
          exists: true,
          ownerProgram: acc.owner,
          decimals: info?.decimals ?? null,
          supplyRaw: info?.supply ?? null,
          supplyUi: info && info.decimals !== undefined ? Number(info.supply) / 10 ** info.decimals : null,
          mintAuthority: info?.mintAuthority ?? null,
          freezeAuthority: info?.freezeAuthority ?? null,
          isMint: acc.data?.parsed?.type === "mint",
        }
      : { exists: false });
  });
  return { slot: slot.data ?? null, byMint, rpcOk: accounts.ok };
}

// Concentration proxy: share of supply in the 10 largest token accounts.
// Labelled a proxy because pool vaults sit inside that top-10 — the brief
// says so wherever the number appears.
let concentrationBlocked = false;
export async function concentration(fetcher, mint, supplyUi) {
  if (!mint || !supplyUi || concentrationBlocked) return null;
  const res = await fetcher.rpc("getTokenLargestAccounts", [mint, { commitment: "confirmed" }]);
  // Circuit breaker: this heavy method 429s hard on keyless public RPC.
  // One labelled failure in the provenance table beats five slow retries;
  // the brief prints — for top-10 share instead of stalling for minutes.
  if (!res.ok) concentrationBlocked = true;
  const rows = res.data?.value ?? null;
  if (!rows?.length) return null;
  const top10 = rows.slice(0, 10).reduce((s, r) => s + (r.uiAmount ?? 0), 0);
  const top1 = rows[0]?.uiAmount ?? 0;
  return { top1Share: top1 / supplyUi, top10Share: top10 / supplyUi, accountsSeen: rows.length };
}

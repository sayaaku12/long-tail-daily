// Deterministic number formatting. Every formatter returns "—" for
// missing/non-finite input so a gap can never render as a fake 0.

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function fmtUsd(v, { compact = true } = {}) {
  if (!isNum(v)) return "—";
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (compact && a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)}T`;
  if (compact && a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (compact && a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (compact && a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`;
  if (a >= 1) return `${sign}$${a.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (a === 0) return "$0";
  // Sub-dollar token prices: keep 3 significant figures, never round to $0.00.
  const digits = Math.min(12, Math.max(4, Math.ceil(-Math.log10(a)) + 2));
  return `${sign}$${a.toFixed(digits).replace(/0+$/, "").replace(/\.$/, ".0")}`;
}

export function fmtPct(v, digits = 1) {
  if (!isNum(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(digits)}%`;
}

export function fmtInt(v) {
  if (!isNum(v)) return "—";
  return Math.round(v).toLocaleString("en-US");
}

export function fmtRatio(v, digits = 2) {
  if (!isNum(v)) return "—";
  return `${v.toFixed(digits)}×`;
}

export function fmtAge(iso, nowMs) {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "—";
  const mins = Math.max(0, (nowMs - t) / 60000);
  if (mins < 60) return `${Math.floor(mins)}m`;
  if (mins < 60 * 24) return `${(mins / 60).toFixed(1)}h`;
  if (mins < 60 * 24 * 30) return `${(mins / 1440).toFixed(1)}d`;
  return `${(mins / 43200).toFixed(1)}mo`;
}

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Markdown table cell: pipes and newlines in token names must not break tables.
export const mdCell = (s) => String(s ?? "—").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export const shortAddr = (a) => (typeof a === "string" && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a ?? "—");

// Prices (not aggregates): full precision up to $1M so gold reads $3,707.12, not $3.7k.
export const fmtPrice = (v) => fmtUsd(v, { compact: isNum(v) && Math.abs(v) >= 1e6 });

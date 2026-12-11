/**
 * Formatting helpers for Indian equities, INR currency, percentages, and ISO dates.
 */

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const intFormatter = new Intl.NumberFormat("en-IN");

export function formatINR(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return compact ? inrCompactFormatter.format(value) : inrFormatter.format(value);
}

export function formatIndianNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return intFormatter.format(value);
}

export function formatPercent(
  value: number | null | undefined,
  decimals = 2,
  includeSign = true
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const pct = value * 100;
  const sign = includeSign && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(decimals)}%`;
}

export function formatPercentagePoints(
  value: number | null | undefined,
  decimals = 2,
  includeSign = true
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const pp = value * 100;
  const sign = includeSign && pp > 0 ? "+" : "";
  return `${sign}${pp.toFixed(decimals)} pp`;
}

export function formatRatio(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${value.toFixed(decimals)}x`;
}

export function formatDateISO(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  return isoDate.slice(0, 10);
}

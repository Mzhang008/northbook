import type { CurrencyCode, Minor } from './types';

const decimalsCache = new Map<string, number>();

/** Number of minor-unit decimals for a currency (USD → 2, JPY → 0, KWD → 3). */
export function currencyDecimals(currency: CurrencyCode): number {
  const cached = decimalsCache.get(currency);
  if (cached !== undefined) return cached;
  let d = 2;
  try {
    d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    d = 2;
  }
  decimalsCache.set(currency, d);
  return d;
}

export function minorFactor(currency: CurrencyCode): number {
  return 10 ** currencyDecimals(currency);
}

/** Round half away from zero to an integer, with a guard for float noise (1.005 * 100). */
export function roundHalfAway(n: number): number {
  const fixed = Number(n.toPrecision(15));
  return Math.sign(fixed) * Math.round(Math.abs(fixed));
}

/** Convert a decimal major amount (e.g. 12.34) to integer minor units. */
export function toMinor(major: number, currency: CurrencyCode): Minor {
  if (!Number.isFinite(major)) return 0;
  return roundHalfAway(major * minorFactor(currency));
}

/** Convert integer minor units to a major decimal number (for inputs and charts only). */
export function toMajor(minor: Minor, currency: CurrencyCode): number {
  return minor / minorFactor(currency);
}

/** Parse user input like "1,234.50" or "€ 99" into minor units. Returns null if invalid. */
export function parseMoney(input: string, currency: CurrencyCode): Minor | null {
  const cleaned = input.replace(/[^0-9.,-]/g, '');
  if (!cleaned || cleaned === '-') return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized: string;
  if (lastComma !== -1 && lastDot !== -1) {
    // Whichever separator comes last is the decimal separator.
    normalized = lastComma > lastDot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastComma !== -1) {
    const decimals = cleaned.length - lastComma - 1;
    const single = cleaned.indexOf(',') === lastComma;
    normalized = single && decimals > 0 && decimals <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else {
    normalized = cleaned;
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return toMinor(n, currency);
}

/** Multiply minor amount by a factor (quantity, rate, percent) and round to minor units. */
export function mulRound(minor: Minor, factor: number): Minor {
  return roundHalfAway(minor * factor);
}

/** Percentage of an amount, rounded. `pct` like 20 for 20%. */
export function percentOf(minor: Minor, pct: number): Minor {
  return roundHalfAway((minor * pct) / 100);
}

/** Convert minor units between currencies using `rate` = units of `to` per unit of `from`. */
export function convertMinor(minor: Minor, from: CurrencyCode, to: CurrencyCode, rate: number): Minor {
  if (from === to) return minor;
  const major = toMajor(minor, from) * rate;
  return toMinor(major, to);
}

/**
 * Split `total` into parts proportional to `weights`, using the largest-remainder
 * method so the parts always sum exactly to `total`.
 */
export function allocate(total: Minor, weights: number[]): Minor[] {
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sumW);
  const floored = raw.map((r) => Math.trunc(r));
  let remainder = total - floored.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: Math.abs(r - Math.trunc(r)) }))
    .sort((a, b) => b.frac - a.frac);
  const step = remainder >= 0 ? 1 : -1;
  for (let k = 0; remainder !== 0 && k < order.length; k++) {
    floored[order[k].i] += step;
    remainder -= step;
  }
  return floored;
}

export function sumMinor(values: Minor[]): Minor {
  let s = 0;
  for (const v of values) s += v;
  return s;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function getFormatter(locale: string, currency: CurrencyCode, opts: { compact?: boolean; sign?: boolean }): Intl.NumberFormat {
  const key = `${locale}|${currency}|${opts.compact ? 1 : 0}|${opts.sign ? 1 : 0}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: opts.compact ? 'compact' : 'standard',
      maximumFractionDigits: opts.compact ? 1 : undefined,
      signDisplay: opts.sign ? 'exceptZero' : 'auto',
    });
    fmtCache.set(key, f);
  }
  return f;
}

export interface FormatMoneyOptions {
  locale?: string;
  compact?: boolean;
  /** Always show + or − sign. */
  sign?: boolean;
}

/** Format integer minor units as a localized currency string. */
export function formatMoney(minor: Minor, currency: CurrencyCode, opts: FormatMoneyOptions = {}): string {
  const locale = opts.locale ?? 'en-US';
  return getFormatter(locale, currency, opts).format(toMajor(minor, currency)).replace('-', '−');
}

export function formatNumber(n: number, locale = 'en-US', maxFrac = 2): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFrac }).format(n);
}

export function formatPercent(n: number, locale = 'en-US', opts: { sign?: boolean; digits?: number } = {}): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: opts.digits ?? 1,
    minimumFractionDigits: 0,
    signDisplay: opts.sign ? 'exceptZero' : 'auto',
  })
    .format(n)
    .replace('-', '−');
}

export const SUPPORTED_CURRENCIES: CurrencyCode[] = [
  'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'NZD', 'SGD', 'HKD', 'INR', 'MXN', 'BRL', 'PLN', 'CZK', 'ZAR', 'CNY', 'KRW',
];

export function currencyName(code: CurrencyCode, locale = 'en'): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

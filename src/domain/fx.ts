import type { CurrencyCode, ExchangeRate, ISODate, RateSource } from './types';

const SOURCE_PRIORITY: Record<RateSource, number> = { seed: 0, api: 1, manual: 2 };

/**
 * Merged, date-sorted view over cached rate snapshots. All rates are quoted
 * per 1 USD. For each date and currency, manual overrides beat API rates,
 * which beat seeded rates.
 */
export interface RateIndex {
  dates: ISODate[];
  byDate: Map<ISODate, Record<CurrencyCode, number>>;
}

export function buildRateIndex(rows: ExchangeRate[]): RateIndex {
  const sorted = [...rows].sort((a, b) => SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source]);
  const byDate = new Map<ISODate, Record<CurrencyCode, number>>();
  for (const row of sorted) {
    const existing = byDate.get(row.date) ?? { USD: 1 };
    for (const [code, rate] of Object.entries(row.rates)) {
      if (Number.isFinite(rate) && rate > 0) existing[code] = rate;
    }
    existing.USD = 1;
    byDate.set(row.date, existing);
  }
  const dates = [...byDate.keys()].sort();
  return { dates, byDate };
}

/** Index of the last date <= target, or -1. */
function floorIndex(dates: ISODate[], target: ISODate): number {
  let lo = 0;
  let hi = dates.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= target) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** USD-quoted rate for `code` on `date`: the most recent known rate on or before the date, else the earliest after. */
function usdRate(index: RateIndex, code: CurrencyCode, date: ISODate): number | null {
  if (code === 'USD') return 1;
  const i = floorIndex(index.dates, date);
  for (let k = i; k >= 0; k--) {
    const r = index.byDate.get(index.dates[k])?.[code];
    if (r) return r;
  }
  for (let k = i + 1; k < index.dates.length; k++) {
    const r = index.byDate.get(index.dates[k])?.[code];
    if (r) return r;
  }
  return null;
}

/** Units of `to` per 1 unit of `from` on `date`. Returns null when either currency is unknown. */
export function getRate(index: RateIndex, from: CurrencyCode, to: CurrencyCode, date: ISODate): number | null {
  if (from === to) return 1;
  const f = usdRate(index, from, date);
  const t = usdRate(index, to, date);
  if (f === null || t === null) return null;
  return roundRate(t / f);
}

export function roundRate(r: number): number {
  return Number(r.toPrecision(10));
}

export function latestRateDate(index: RateIndex): ISODate | null {
  return index.dates.length ? index.dates[index.dates.length - 1] : null;
}

/** Realistic reference rates per 1 USD, used for seeding and offline fallback. */
export const REFERENCE_USD_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 151.2,
  CAD: 1.37,
  AUD: 1.52,
  CHF: 0.88,
  SEK: 10.6,
  NOK: 10.8,
  DKK: 6.87,
  NZD: 1.66,
  SGD: 1.35,
  HKD: 7.82,
  INR: 83.4,
  MXN: 17.9,
  BRL: 5.1,
  PLN: 3.98,
  CZK: 23.1,
  ZAR: 18.6,
  CNY: 7.24,
  KRW: 1365,
};

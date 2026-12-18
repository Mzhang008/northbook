import { db } from './db';
import { buildRateIndex, getRate, REFERENCE_USD_RATES, type RateIndex } from '@/domain/fx';
import type { CurrencyCode, ExchangeRate, ISODate } from '@/domain/types';
import { addDaysISO, todayISO } from '@/domain/dates';
import { nowISO } from '@/lib/id';

const FRANKFURTER = 'https://api.frankfurter.dev/v1';

let cached: { index: RateIndex; stamp: number } | null = null;
let stamp = 0;

export function invalidateRates(): void {
  stamp++;
  cached = null;
}

export async function loadRateIndex(): Promise<RateIndex> {
  if (cached && cached.stamp === stamp) return cached.index;
  const rows = await db.exchangeRates.toArray();
  const index = buildRateIndex(rows.length ? rows : [fallbackSnapshot()]);
  cached = { index, stamp };
  return index;
}

function fallbackSnapshot(): ExchangeRate {
  return { id: 'fallback', date: '2000-01-01', source: 'seed', rates: { ...REFERENCE_USD_RATES }, fetchedAt: nowISO() };
}

/** Rate from → to on `date` (historical), falling back to reference rates when nothing is cached. */
export async function resolveRate(from: CurrencyCode, to: CurrencyCode, date: ISODate): Promise<number> {
  if (from === to) return 1;
  const index = await loadRateIndex();
  const r = getRate(index, from, to, date);
  if (r !== null) return r;
  const fb = buildRateIndex([fallbackSnapshot()]);
  return getRate(fb, from, to, date) ?? 1;
}

export async function setManualRate(date: ISODate, code: CurrencyCode, perUsd: number): Promise<void> {
  const id = `${date}:manual`;
  const existing = await db.exchangeRates.get(id);
  const rates = { ...(existing?.rates ?? {}), [code]: perUsd };
  await db.exchangeRates.put({ id, date, source: 'manual', rates, fetchedAt: nowISO() });
  invalidateRates();
}

export async function removeManualRate(date: ISODate, code: CurrencyCode): Promise<void> {
  const id = `${date}:manual`;
  const existing = await db.exchangeRates.get(id);
  if (!existing) return;
  const rates = { ...existing.rates };
  delete rates[code];
  if (Object.keys(rates).length === 0) await db.exchangeRates.delete(id);
  else await db.exchangeRates.put({ ...existing, rates });
  invalidateRates();
}

interface FrankfurterSeries {
  base: string;
  start_date?: string;
  end_date?: string;
  rates: Record<string, Record<string, number>>;
}
interface FrankfurterLatest {
  base: string;
  date: string;
  rates: Record<string, number>;
}

function isSeries(x: unknown): x is FrankfurterSeries {
  return typeof x === 'object' && x !== null && 'rates' in x && typeof (x as { rates: unknown }).rates === 'object';
}

export type RateSyncResult = { status: 'ok'; added: number; latest: ISODate } | { status: 'offline' | 'error'; message: string } | { status: 'fresh' };

/**
 * Fetch daily rates from Frankfurter (ECB reference rates) since the last cached
 * API date and cache them. Silently degrades to cached/seeded rates offline.
 */
export async function syncRates(fetchImpl: typeof fetch = fetch, today: ISODate = todayISO()): Promise<RateSyncResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'offline', message: 'You are offline. Using cached rates.' };
  const apiRows = await db.exchangeRates.where('source').equals('api').sortBy('date');
  const last = apiRows.length ? apiRows[apiRows.length - 1].date : null;
  if (last && last >= addDaysISO(today, -1)) {
    const lastFetch = await db.settings.get('rates.lastSync');
    if (lastFetch && lastFetch.value.slice(0, 10) === today) return { status: 'fresh' };
  }
  const start = last ? addDaysISO(last, 1) : addDaysISO(today, -400);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const url = start <= today ? `${FRANKFURTER}/${start}..${today}?base=USD` : `${FRANKFURTER}/latest?base=USD`;
    const res = await fetchImpl(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { status: 'error', message: `Rate service responded ${res.status}` };
    const json: unknown = await res.json();
    if (!isSeries(json)) return { status: 'error', message: 'Unexpected response from rate service' };
    const rows: ExchangeRate[] = [];
    const fetchedAt = nowISO();
    const maybeLatest = json as unknown as Partial<FrankfurterLatest>;
    if (typeof maybeLatest.date === 'string' && !('start_date' in json)) {
      const latest = json as unknown as FrankfurterLatest;
      rows.push({ id: `${latest.date}:api`, date: latest.date, source: 'api', rates: { ...latest.rates, USD: 1 }, fetchedAt });
    } else {
      for (const [date, rates] of Object.entries(json.rates)) rows.push({ id: `${date}:api`, date, source: 'api', rates: { ...rates, USD: 1 }, fetchedAt });
    }
    if (rows.length) await db.exchangeRates.bulkPut(rows);
    await db.settings.put({ key: 'rates.lastSync', value: fetchedAt });
    invalidateRates();
    const latest = rows.length ? rows[rows.length - 1].date : (last ?? today);
    return { status: 'ok', added: rows.length, latest };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Network error';
    return { status: 'offline', message: `Could not reach the rate service (${message}). Using cached rates.` };
  }
}

import { buildRateIndex, getRate } from './fx';
import type { ExchangeRate } from './types';

const row = (date: string, source: ExchangeRate['source'], rates: Record<string, number>): ExchangeRate => ({ id: `${date}:${source}`, date, source, rates, fetchedAt: '' });

describe('exchange rates', () => {
  const index = buildRateIndex([
    row('2026-01-02', 'seed', { EUR: 0.9, JPY: 150, GBP: 0.8 }),
    row('2026-01-05', 'api', { EUR: 0.92, JPY: 152 }),
    row('2026-01-05', 'seed', { EUR: 0.5 }),
    row('2026-01-06', 'manual', { EUR: 0.95 }),
  ]);

  it('uses the rate from the record date, not today', () => {
    expect(getRate(index, 'USD', 'EUR', '2026-01-02')).toBe(0.9);
    expect(getRate(index, 'USD', 'EUR', '2026-01-04')).toBe(0.9); // weekend → last known
    expect(getRate(index, 'USD', 'EUR', '2026-01-05')).toBe(0.92);
  });

  it('prefers manual over api over seed', () => {
    expect(getRate(index, 'USD', 'EUR', '2026-01-05')).toBe(0.92); // api beats seed
    expect(getRate(index, 'USD', 'EUR', '2026-01-06')).toBe(0.95); // manual
  });

  it('crosses through USD and falls back to earlier dates per currency', () => {
    expect(getRate(index, 'EUR', 'USD', '2026-01-02')).toBeCloseTo(1 / 0.9, 8);
    // GBP has no rate on 01-06, so the 01-02 rate is used
    expect(getRate(index, 'GBP', 'EUR', '2026-01-06')).toBeCloseTo(0.95 / 0.8, 8);
    // before the first date → earliest known
    expect(getRate(index, 'USD', 'JPY', '2025-12-01')).toBe(150);
    expect(getRate(index, 'USD', 'XXX', '2026-01-02')).toBeNull();
  });
});

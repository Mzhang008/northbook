import { agingBucket, agingTotals } from './aging';

describe('receivables aging', () => {
  it('buckets by days past due', () => {
    expect(agingBucket('2026-06-30', '2026-06-30')).toBe('current');
    expect(agingBucket('2026-06-29', '2026-06-30')).toBe('d0_30');
    expect(agingBucket('2026-05-31', '2026-06-30')).toBe('d0_30'); // 30 days
    expect(agingBucket('2026-05-30', '2026-06-30')).toBe('d31_60');
    expect(agingBucket('2026-04-01', '2026-06-30')).toBe('d61_90'); // 90 days
    expect(agingBucket('2026-03-31', '2026-06-30')).toBe('d90_plus');
  });

  it('totals balances and ignores settled items', () => {
    const t = agingTotals(
      [
        { dueDate: '2026-07-10', balance: 100 },
        { dueDate: '2026-06-01', balance: 250 },
        { dueDate: '2026-01-01', balance: 400 },
        { dueDate: '2026-01-01', balance: 0 },
      ],
      '2026-06-30',
    );
    expect(t).toEqual({ current: 100, d0_30: 250, d31_60: 0, d61_90: 0, d90_plus: 400 });
  });
});

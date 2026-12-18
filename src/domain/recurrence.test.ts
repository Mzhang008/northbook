import { addMonthsAnchored, monthlyEquivalent, nextOccurrence, occurrencesBetween, renewalsDue } from './recurrence';

describe('recurring schedules', () => {
  it('keeps the anchor day across short months', () => {
    expect(addMonthsAnchored('2026-01-31', 1, 31)).toBe('2026-02-28');
    expect(addMonthsAnchored('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonthsAnchored('2024-01-31', 1, 31)).toBe('2024-02-29');
  });

  it('computes next occurrences for each frequency', () => {
    expect(nextOccurrence('2026-01-15', 'weekly')).toBe('2026-01-22');
    expect(nextOccurrence('2026-01-15', 'monthly')).toBe('2026-02-15');
    expect(nextOccurrence('2026-01-15', 'quarterly')).toBe('2026-04-15');
    expect(nextOccurrence('2026-01-15', 'yearly')).toBe('2027-01-15');
  });

  it('lists due occurrences without drift and respects end dates', () => {
    expect(occurrencesBetween('2026-01-31', 'monthly', '2026-02-01', '2026-05-31')).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(occurrencesBetween('2026-01-01', 'quarterly', '2026-01-01', '2026-12-31', '2026-08-01')).toEqual(['2026-01-01', '2026-04-01', '2026-07-01']);
    expect(occurrencesBetween('2026-03-02', 'weekly', '2026-03-10', '2026-03-24')).toEqual(['2026-03-16', '2026-03-23']);
  });

  it('rolls subscription renewals forward', () => {
    expect(renewalsDue('2026-01-10', 'monthly', 1, '2026-03-15')).toEqual({ due: ['2026-01-10', '2026-02-10', '2026-03-10'], next: '2026-04-10' });
    expect(renewalsDue('2026-06-01', 'annual', 1, '2026-05-01')).toEqual({ due: [], next: '2026-06-01' });
    expect(renewalsDue('2026-01-05', 'custom', 3, '2026-04-05').next).toBe('2026-07-05');
  });

  it('normalizes costs to monthly', () => {
    expect(monthlyEquivalent(12000, 'annual', 1)).toBe(1000);
    expect(monthlyEquivalent(4900, 'monthly', 1)).toBe(4900);
    expect(monthlyEquivalent(9000, 'custom', 3)).toBe(3000);
  });
});

import { projectGoal } from './goals';

describe('goal projections', () => {
  const g = { type: 'savings' as const, target: 1_000_000, startDate: '2026-12-14', deadline: '2027-12-31' };

  it('new $10,000 savings goal due end of next year', () => {
    const p = projectGoal(g, 0, '2026-12-14');
    expect(p.progress).toBe(0);
    expect(p.status).toBe('on_track');
    expect(p.projectedDate).toBeNull();
    // 382 days left = 12.55 months → $796.79 per month
    expect(p.monthsRemaining).toBeCloseTo(382 / (365.25 / 12), 6);
    expect(p.requiredMonthly).toBe(79679);
  });

  it('projects completion from the average pace so far', () => {
    // 100 days in, $3,000 saved → $30/day → $10,000 after 334 days
    const p = projectGoal(g, 300_000, '2027-03-24');
    expect(p.daysElapsed).toBe(100);
    expect(p.projectedDate).toBe('2027-11-13');
    expect(p.status).toBe('on_track');
    expect(p.progress).toBeCloseTo(0.3, 5);
  });

  it('flags at-risk and behind goals', () => {
    // expected by day 191 of 382 = 50%
    expect(projectGoal(g, 400_000, '2027-06-23').status).toBe('at_risk'); // 80% of expected
    expect(projectGoal(g, 200_000, '2027-06-23').status).toBe('behind');
    expect(projectGoal(g, 1_000_000, '2027-06-23').status).toBe('completed');
    expect(projectGoal(g, 900_000, '2028-01-02').status).toBe('behind');
  });

  it('treats spending caps as limits', () => {
    const cap = { type: 'spending_cap' as const, target: 600_000, startDate: '2026-01-01', deadline: '2026-12-31' };
    const ok = projectGoal(cap, 250_000, '2026-07-01'); // 181 days, pace → ~503k
    expect(ok.status).toBe('on_track');
    expect(projectGoal(cap, 320_000, '2026-07-01').status).toBe('at_risk');
    expect(projectGoal(cap, 400_000, '2026-07-01').status).toBe('behind');
    expect(projectGoal(cap, 650_000, '2026-07-01').status).toBe('over_budget');
  });
});

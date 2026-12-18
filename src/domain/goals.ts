import { addDaysISO, daysBetween } from './dates';
import type { Goal, GoalType, ISODate, Minor } from './types';

export const GOAL_TYPE_LABEL: Record<GoalType, string> = {
  revenue: 'Revenue target',
  savings: 'Savings / emergency fund',
  tax_reserve: 'Tax reserve',
  debt_payoff: 'Debt payoff',
  spending_cap: 'Spending cap',
};

export type GoalStatus = 'completed' | 'on_track' | 'at_risk' | 'behind' | 'over_budget';
export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  completed: 'Completed',
  on_track: 'On track',
  at_risk: 'At risk',
  behind: 'Behind',
  over_budget: 'Over budget',
};

export const DAYS_PER_MONTH = 365.25 / 12;

export interface GoalProjection {
  current: Minor;
  target: Minor;
  /** 0..1+ share of target reached (for spending caps: share of cap used). */
  progress: number;
  remaining: Minor;
  status: GoalStatus;
  /** Date the target is projected to be reached at the current average pace. Null when there is no pace yet. */
  projectedDate: ISODate | null;
  /** Amount needed per month from today to hit the target by the deadline (for caps: allowance per month left). */
  requiredMonthly: Minor;
  /** For spending caps: projected total spend by the deadline at the current pace. */
  projectedTotal: Minor | null;
  monthsRemaining: number;
  daysElapsed: number;
  expectedByNow: Minor;
}

export function goalUsesAutoTracking(type: GoalType): boolean {
  return type === 'revenue' || type === 'spending_cap';
}

/**
 * Project a goal from its current value. Status compares actual progress with
 * the straight-line progress expected by today: ≥ 95% of expected is On track,
 * ≥ 75% is At risk, below that is Behind. Spending caps invert this: the
 * projected spend at the current pace must stay within the cap.
 */
export function projectGoal(goal: Pick<Goal, 'type' | 'target' | 'startDate' | 'deadline'>, current: Minor, today: ISODate): GoalProjection {
  const target = Math.max(0, goal.target);
  const totalDays = Math.max(1, daysBetween(goal.startDate, goal.deadline));
  const daysElapsed = Math.min(totalDays, Math.max(0, daysBetween(goal.startDate, today)));
  const daysRemaining = Math.max(0, daysBetween(today, goal.deadline));
  const monthsRemaining = daysRemaining / DAYS_PER_MONTH;
  const expectedByNow = Math.round((target * daysElapsed) / totalDays);
  const progress = target > 0 ? current / target : 0;
  const remaining = Math.max(0, target - current);

  if (goal.type === 'spending_cap') {
    const pace = daysElapsed > 0 ? current / daysElapsed : 0;
    const projectedTotal = daysElapsed > 0 ? Math.round(pace * totalDays) : current;
    let status: GoalStatus = 'on_track';
    if (current > target) status = 'over_budget';
    else if (projectedTotal > target * 1.1) status = 'behind';
    else if (projectedTotal > target) status = 'at_risk';
    return {
      current,
      target,
      progress,
      remaining,
      status,
      projectedDate: null,
      requiredMonthly: Math.round(remaining / Math.max(1, monthsRemaining)),
      projectedTotal,
      monthsRemaining,
      daysElapsed,
      expectedByNow,
    };
  }

  let projectedDate: ISODate | null = null;
  if (current >= target) projectedDate = today;
  else if (current > 0 && daysElapsed > 0) {
    const perDay = current / daysElapsed;
    projectedDate = addDaysISO(goal.startDate, Math.ceil(target / perDay));
  }

  let status: GoalStatus;
  if (current >= target && target > 0) status = 'completed';
  else if (today > goal.deadline) status = 'behind';
  else if (expectedByNow <= 0) status = 'on_track';
  else {
    const ratio = current / expectedByNow;
    status = ratio >= 0.95 ? 'on_track' : ratio >= 0.75 ? 'at_risk' : 'behind';
  }

  const requiredMonthly = remaining === 0 ? 0 : Math.round(remaining / Math.max(1, monthsRemaining));
  return { current, target, progress, remaining, status, projectedDate, requiredMonthly, projectedTotal: null, monthsRemaining, daysElapsed, expectedByNow };
}

export const GOAL_MILESTONES = [0.25, 0.5, 0.75, 1] as const;

export function reachedMilestones(progress: number): number[] {
  return GOAL_MILESTONES.filter((m) => progress >= m);
}

import { daysBetween } from './dates';
import type { ISODate, Minor } from './types';

export type AgingBucket = 'current' | 'd0_30' | 'd31_60' | 'd61_90' | 'd90_plus';
export const AGING_BUCKETS: AgingBucket[] = ['current', 'd0_30', 'd31_60', 'd61_90', 'd90_plus'];
export const AGING_LABEL: Record<AgingBucket, string> = {
  current: 'Not yet due',
  d0_30: '0–30 days',
  d31_60: '31–60 days',
  d61_90: '61–90 days',
  d90_plus: '90+ days',
};

/** Bucket by days past the due date as of `asOf`. Invoices not yet due are "current". */
export function agingBucket(dueDate: ISODate, asOf: ISODate): AgingBucket {
  const days = daysBetween(dueDate, asOf);
  if (days <= 0) return 'current';
  if (days <= 30) return 'd0_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90_plus';
}

export interface AgingItem {
  dueDate: ISODate;
  balance: Minor;
}

export function agingTotals(items: AgingItem[], asOf: ISODate): Record<AgingBucket, Minor> {
  const out: Record<AgingBucket, Minor> = { current: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  for (const it of items) {
    if (it.balance <= 0) continue;
    out[agingBucket(it.dueDate, asOf)] += it.balance;
  }
  return out;
}

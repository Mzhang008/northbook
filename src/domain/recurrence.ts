import { addDays, getDaysInMonth, parseISO } from 'date-fns';
import { toISODate } from './dates';
import type { BillingCycle, Frequency, ISODate } from './types';

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

function monthsFor(freq: Frequency): number {
  switch (freq) {
    case 'monthly':
      return 1;
    case 'quarterly':
      return 3;
    case 'yearly':
      return 12;
    case 'weekly':
      return 0;
  }
}

/** Add whole months while keeping the anchor day (Jan 31 → Feb 28 → Mar 31). */
export function addMonthsAnchored(date: ISODate, months: number, anchorDay: number): ISODate {
  const d = parseISO(date);
  const total = d.getFullYear() * 12 + d.getMonth() + months;
  const y = Math.floor(total / 12);
  const m = total % 12;
  const day = Math.min(anchorDay, getDaysInMonth(new Date(y, m, 1)));
  return toISODate(new Date(y, m, day));
}

/** The n-th occurrence (0 = start) of a schedule. Computed from the start date to avoid drift. */
export function nthOccurrence(start: ISODate, freq: Frequency, n: number): ISODate {
  if (freq === 'weekly') return toISODate(addDays(parseISO(start), 7 * n));
  const anchor = parseISO(start).getDate();
  return addMonthsAnchored(start, monthsFor(freq) * n, anchor);
}

export function nextOccurrence(date: ISODate, freq: Frequency, anchorDay?: number): ISODate {
  if (freq === 'weekly') return toISODate(addDays(parseISO(date), 7));
  return addMonthsAnchored(date, monthsFor(freq), anchorDay ?? parseISO(date).getDate());
}

/**
 * All occurrences of a schedule from `from` (inclusive) up to `until` (inclusive),
 * bounded by an optional end date. Used by the recurring job; capped for safety.
 */
export function occurrencesBetween(start: ISODate, freq: Frequency, from: ISODate, until: ISODate, endDate: ISODate | null = null, cap = 520): ISODate[] {
  const out: ISODate[] = [];
  const limit = endDate && endDate < until ? endDate : until;
  for (let n = 0; n < 100000 && out.length < cap; n++) {
    const d = nthOccurrence(start, freq, n);
    if (d > limit) break;
    if (d >= from) out.push(d);
  }
  return out;
}

export function cycleMonths(cycle: BillingCycle, customMonths: number): number {
  if (cycle === 'monthly') return 1;
  if (cycle === 'annual') return 12;
  return Math.max(1, Math.round(customMonths));
}

/** Renewal dates from `nextRenewal` (inclusive) through `until`, advancing by the billing cycle. */
export function renewalsDue(nextRenewal: ISODate, cycle: BillingCycle, customMonths: number, until: ISODate, anchorDay?: number, cap = 240): { due: ISODate[]; next: ISODate } {
  const months = cycleMonths(cycle, customMonths);
  const anchor = anchorDay ?? parseISO(nextRenewal).getDate();
  const due: ISODate[] = [];
  let d = nextRenewal;
  while (d <= until && due.length < cap) {
    due.push(d);
    d = addMonthsAnchored(d, months, anchor);
  }
  return { due, next: d };
}

/** Monthly-equivalent cost (minor units) for a subscription price. */
export function monthlyEquivalent(cost: number, cycle: BillingCycle, customMonths: number): number {
  return Math.round(cost / cycleMonths(cycle, customMonths));
}

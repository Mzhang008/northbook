import { addDays, addMonths, addWeeks, addYears, differenceInCalendarDays, format, parseISO, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear, subMonths, isValid } from 'date-fns';
import type { ISODate } from './types';

export function toISODate(d: Date): ISODate {
  return format(d, 'yyyy-MM-dd');
}

export function parseDate(s: ISODate): Date {
  return parseISO(s);
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

export function isISODate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(parseISO(s));
}

export function addDaysISO(s: ISODate, days: number): ISODate {
  return toISODate(addDays(parseISO(s), days));
}

export function daysBetween(from: ISODate, to: ISODate): number {
  return differenceInCalendarDays(parseISO(to), parseISO(from));
}

export function monthKey(s: ISODate): string {
  return s.slice(0, 7);
}

export function formatDate(s: ISODate | null | undefined, locale = 'en-US', style: 'short' | 'medium' | 'long' = 'medium'): string {
  if (!s) return '—';
  const d = parseISO(s);
  if (!isValid(d)) return '—';
  const opts: Intl.DateTimeFormatOptions =
    style === 'short' ? { month: 'short', day: 'numeric' } : style === 'long' ? { dateStyle: 'long' } : { dateStyle: 'medium' };
  return new Intl.DateTimeFormat(locale, opts).format(d);
}

export function formatMonth(key: string, locale = 'en-US', withYear = true): string {
  const d = parseISO(`${key}-01`);
  return new Intl.DateTimeFormat(locale, withYear ? { month: 'short', year: '2-digit' } : { month: 'short' }).format(d);
}

export function formatRelative(iso: string, now: Date = new Date()): string {
  const d = parseISO(iso);
  const diffSec = Math.round((d.getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / (86400 * 30)), 'month');
  return rtf.format(Math.round(diffSec / (86400 * 365)), 'year');
}

export interface DateRange {
  from: ISODate;
  to: ISODate;
}

export type RangePreset = 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'ytd' | 'this_fy' | 'last_12m' | 'last_year' | 'all' | 'custom';

export const RANGE_PRESET_LABELS: Record<RangePreset, string> = {
  this_month: 'This month',
  last_month: 'Last month',
  this_quarter: 'This quarter',
  last_quarter: 'Last quarter',
  ytd: 'Year to date',
  this_fy: 'This fiscal year',
  last_12m: 'Last 12 months',
  last_year: 'Last calendar year',
  all: 'All time',
  custom: 'Custom range',
};

export function fiscalYearStart(date: Date, fyStartMonth: number): Date {
  const m = fyStartMonth - 1;
  const y = date.getMonth() >= m ? date.getFullYear() : date.getFullYear() - 1;
  return new Date(y, m, 1);
}

export function rangeForPreset(preset: RangePreset, now: Date, fyStartMonth = 1): DateRange {
  switch (preset) {
    case 'this_month':
      return { from: toISODate(startOfMonth(now)), to: toISODate(endOfMonth(now)) };
    case 'last_month': {
      const d = subMonths(now, 1);
      return { from: toISODate(startOfMonth(d)), to: toISODate(endOfMonth(d)) };
    }
    case 'this_quarter':
      return { from: toISODate(startOfQuarter(now)), to: toISODate(endOfQuarter(now)) };
    case 'last_quarter': {
      const d = subMonths(startOfQuarter(now), 1);
      return { from: toISODate(startOfQuarter(d)), to: toISODate(endOfQuarter(d)) };
    }
    case 'ytd':
      return { from: toISODate(startOfYear(now)), to: toISODate(now) };
    case 'this_fy': {
      const s = fiscalYearStart(now, fyStartMonth);
      return { from: toISODate(s), to: toISODate(addDays(addYears(s, 1), -1)) };
    }
    case 'last_12m':
      return { from: toISODate(startOfMonth(subMonths(now, 11))), to: toISODate(endOfMonth(now)) };
    case 'last_year': {
      const d = subMonths(startOfYear(now), 1);
      return { from: toISODate(startOfYear(d)), to: toISODate(endOfYear(d)) };
    }
    case 'all':
      return { from: '2000-01-01', to: toISODate(addYears(now, 5)) };
    case 'custom':
      return { from: toISODate(startOfMonth(now)), to: toISODate(endOfMonth(now)) };
  }
}

/** The equally long period immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const len = daysBetween(range.from, range.to) + 1;
  const to = addDaysISO(range.from, -1);
  return { from: addDaysISO(to, -(len - 1)), to };
}

export function inRange(date: ISODate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** Month keys (yyyy-MM) covering a range, inclusive. */
export function monthsInRange(range: DateRange): string[] {
  const out: string[] = [];
  let d = startOfMonth(parseISO(range.from));
  const end = parseISO(range.to);
  while (d <= end && out.length < 600) {
    out.push(format(d, 'yyyy-MM'));
    d = addMonths(d, 1);
  }
  return out;
}

export function lastNMonths(n: number, now: Date): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(format(subMonths(now, i), 'yyyy-MM'));
  return out;
}

export { addMonths, addWeeks, addYears, addDays, parseISO, format };

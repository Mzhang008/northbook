import { z } from 'zod';
import { parseMoney, toMajor } from '@/domain/money';
import { isISODate } from '@/domain/dates';

export const moneyString = (opts: { required?: boolean; positive?: boolean; allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .superRefine((s, ctx) => {
      if (!s) {
        if (opts.required) ctx.addIssue({ code: 'custom', message: 'Enter an amount' });
        return;
      }
      const v = parseMoney(s, 'USD');
      if (v === null) ctx.addIssue({ code: 'custom', message: 'Enter a valid amount, like 1,250.00' });
      else if (opts.positive && (v < 0 || (!opts.allowZero && v === 0))) ctx.addIssue({ code: 'custom', message: opts.allowZero ? 'Amount can’t be negative' : 'Amount must be greater than zero' });
    });

export const dateString = (required = true) =>
  z
    .string()
    .trim()
    .refine((s) => (!s && !required) || isISODate(s), { message: 'Enter a valid date' });

/** Format minor units for an input field (no currency symbol, no grouping). */
export function minorToInput(minor: number, currency: string): string {
  const v = toMajor(minor, currency);
  return Number.isInteger(v) ? String(v) : v.toFixed(Math.max(0, String(v).split('.')[1]?.length ?? 0));
}

export function parseOrZero(s: string, currency: string): number {
  return parseMoney(s, currency) ?? 0;
}

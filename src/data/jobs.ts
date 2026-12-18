import Dexie from 'dexie';
import { db } from './db';
import { buildExpense, getProfile, log } from './repo';
import { resolveRate } from './rates';
import { occurrencesBetween, renewalsDue, nthOccurrence } from '@/domain/recurrence';
import { formatInvoiceNumber, dueDateFromTerms } from '@/domain/invoice';
import { todayISO } from '@/domain/dates';
import { newId, nowISO } from '@/lib/id';
import type { Expense, Invoice, LineItem, RecurringRule, Subscription } from '@/domain/types';

export interface JobResult {
  invoices: number;
  expenses: number;
  renewals: number;
}

let running: Promise<JobResult> | null = null;

/**
 * Create every recurring invoice, recurring expense and subscription renewal
 * that is due up to `today`. Idempotent: each generated record carries a unique
 * `sourceKey` (rule + occurrence date), enforced by a unique index, so the job
 * can run any number of times (or concurrently) without duplicates.
 */
export function runRecurringJobs(today = todayISO()): Promise<JobResult> {
  if (!running) running = doRun(today).finally(() => (running = null));
  return running;
}

async function doRun(today: string): Promise<JobResult> {
  const result: JobResult = { invoices: 0, expenses: 0, renewals: 0 };
  const rules = await db.recurringRules.filter((r) => r.active && r.nextRunDate <= today).toArray();
  for (const rule of rules) {
    if (rule.kind === 'invoice') result.invoices += await runInvoiceRule(rule, today);
    else result.expenses += await runExpenseRule(rule, today);
  }
  const subs = await db.subscriptions.filter((s) => (s.status === 'active' || s.status === 'trial') && s.nextRenewal <= today).toArray();
  for (const sub of subs) result.renewals += await runSubscription(sub, today);
  return result;
}

async function prefetchRates(currency: string, base: string, dates: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const d of dates) m.set(d, await resolveRate(currency, base, d));
  return m;
}

async function runInvoiceRule(rule: RecurringRule, today: string): Promise<number> {
  const template = await db.invoices.get(rule.templateId);
  if (!template) {
    await db.recurringRules.update(rule.id, { active: false });
    return 0;
  }
  const dates = occurrencesBetween(rule.startDate, rule.frequency, rule.nextRunDate, today, rule.endDate);
  const profile = await getProfile();
  const client = await db.clients.get(template.clientId);
  const lines = await db.lineItems.where('invoiceId').equals(template.id).sortBy('position');
  const rates = await prefetchRates(template.currency, profile.baseCurrency, dates);
  let created = 0;
  try {
    await db.transaction('rw', [db.invoices, db.lineItems, db.recurringRules, db.profile, db.activity], async () => {
      let seq = (await db.profile.get('profile'))?.nextInvoiceSequence ?? profile.nextInvoiceSequence;
      for (const date of dates) {
        const sourceKey = `rule:${rule.id}:${date}`;
        if (await db.invoices.where('sourceKey').equals(sourceKey).count()) continue;
        let number = formatInvoiceNumber(profile.invoiceNumberFormat, seq, date);
        while (await db.invoices.where('number').equals(number).count()) number = formatInvoiceNumber(profile.invoiceNumberFormat, ++seq, date);
        seq++;
        const now = nowISO();
        const inv: Invoice = {
          ...template,
          id: newId(),
          number,
          issueDate: date,
          dueDate: dueDateFromTerms(date, client?.paymentTerms ?? profile.defaultPaymentTerms),
          status: 'draft',
          sentAt: null,
          fxRate: rates.get(date) ?? template.fxRate,
          baseCurrency: profile.baseCurrency,
          recurringRuleId: rule.id,
          sourceKey,
          createdAt: now,
          updatedAt: now,
        };
        await db.invoices.add(inv);
        const copies: LineItem[] = lines.map((l) => ({ ...l, id: newId(), invoiceId: inv.id, expenseId: null }));
        await db.lineItems.bulkAdd(copies);
        await log('invoice', inv.id, 'created', `Recurring invoice ${number} created as a draft${client ? ` for ${client.name}` : ''}`, inv.clientId);
        created++;
      }
      await db.profile.update('profile', { nextInvoiceSequence: seq });
      const next = nextAfter(rule, today);
      await db.recurringRules.update(rule.id, { nextRunDate: next, lastRunAt: nowISO(), active: rule.endDate ? next <= rule.endDate : true });
    });
  } catch (e) {
    if (!(e instanceof Dexie.ConstraintError)) throw e;
  }
  return created;
}

function nextAfter(rule: RecurringRule, today: string): string {
  for (let n = 0; n < 100000; n++) {
    const d = nthOccurrence(rule.startDate, rule.frequency, n);
    if (d > today) return d;
  }
  return today;
}

async function runExpenseRule(rule: RecurringRule, today: string): Promise<number> {
  const template = await db.expenses.get(rule.templateId);
  if (!template) {
    await db.recurringRules.update(rule.id, { active: false });
    return 0;
  }
  const dates = occurrencesBetween(rule.startDate, rule.frequency, rule.nextRunDate, today, rule.endDate);
  const built: Expense[] = [];
  for (const date of dates) {
    built.push(
      await buildExpense(
        { ...template, id: undefined, date, attachmentId: null, fxRate: undefined, subscriptionId: null },
        { sourceKey: `rule:${rule.id}:${date}`, recurringRuleId: rule.id },
      ),
    );
  }
  let created = 0;
  try {
    await db.transaction('rw', [db.expenses, db.recurringRules, db.activity], async () => {
      for (const e of built) {
        if (await db.expenses.where('sourceKey').equals(e.sourceKey ?? '').count()) continue;
        await db.expenses.add({ ...e, id: newId() });
        created++;
      }
      if (created) await log('expense', template.id, 'created', `Created ${created} recurring ${template.vendor} expense${created === 1 ? '' : 's'}`);
      const next = nextAfter(rule, today);
      await db.recurringRules.update(rule.id, { nextRunDate: next, lastRunAt: nowISO(), active: rule.endDate ? next <= rule.endDate : true });
    });
  } catch (e) {
    if (!(e instanceof Dexie.ConstraintError)) throw e;
  }
  return created;
}

/** Each renewal on or before today creates the matching expense and advances the renewal date. */
async function runSubscription(sub: Subscription, today: string): Promise<number> {
  // A trial that has not ended yet does not bill.
  if (sub.status === 'trial' && sub.trialEndDate && sub.trialEndDate > today) return 0;
  const anchor = Number(sub.startedAt.slice(8, 10)) || Number(sub.nextRenewal.slice(8, 10));
  const { due, next } = renewalsDue(sub.nextRenewal, sub.billingCycle, sub.customIntervalMonths, today, anchor);
  const built: Expense[] = [];
  for (const date of due) {
    built.push(
      await buildExpense(
        {
          date,
          vendor: sub.vendor || sub.name,
          amount: sub.cost,
          currency: sub.currency,
          categoryId: sub.categoryId,
          paymentMethod: sub.paymentMethod,
          taxDeductible: true,
          notes: `${sub.name} renewal`,
          attachmentId: null,
          billable: false,
          billableClientId: null,
          subscriptionId: sub.id,
        },
        { sourceKey: `sub:${sub.id}:${date}` },
      ),
    );
  }
  let created = 0;
  try {
    await db.transaction('rw', [db.expenses, db.subscriptions, db.activity], async () => {
      const fresh = await db.subscriptions.get(sub.id);
      if (!fresh || fresh.nextRenewal !== sub.nextRenewal) return; // another run already advanced it
      for (const e of built) {
        if (await db.expenses.where('sourceKey').equals(e.sourceKey ?? '').count()) continue;
        await db.expenses.add(e);
        created++;
      }
      await db.subscriptions.update(sub.id, { nextRenewal: next, status: sub.status === 'trial' ? 'active' : sub.status, updatedAt: nowISO() });
      if (created) await log('subscription', sub.id, 'renewed', `${sub.name} renewed${created > 1 ? ` ${created} times` : ''} and the expense was recorded`);
    });
  } catch (e) {
    if (!(e instanceof Dexie.ConstraintError)) throw e;
  }
  return created;
}

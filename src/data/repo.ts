/**
 * Typed data layer. UI code calls these functions (and the live-query hooks in
 * `data/hooks.ts`) instead of touching Dexie directly, so the storage backend
 * can be swapped for a hosted API later without rewriting screens.
 */
import { db, type TableName } from './db';
import { defaultCategories, defaultProfile, defaultTaxRates } from './defaults';
import { resolveRate, invalidateRates } from './rates';
import { newId, nowISO } from '@/lib/id';
import { formatInvoiceNumber, dueDateFromTerms } from '@/domain/invoice';
import { convertMinor } from '@/domain/money';
import { nextOccurrence } from '@/domain/recurrence';
import { todayISO } from '@/domain/dates';
import type {
  ActivityLog,
  Attachment,
  Budget,
  BusinessProfile,
  Category,
  Client,
  Contact,
  EntityType,
  Expense,
  Frequency,
  Goal,
  GoalContribution,
  ID,
  Invoice,
  LineItem,
  Payment,
  RecurringRule,
  Subscription,
  TaxRate,
} from '@/domain/types';

// ───────────────────────── undo snapshots ─────────────────────────

export type Snapshot = Partial<Record<TableName, unknown[]>>;

/** Restore records captured before a delete. Used by "Undo" toasts. */
export async function restoreSnapshot(snap: Snapshot): Promise<void> {
  const names = Object.keys(snap) as TableName[];
  await db.transaction('rw', names.map((n) => db.table(n)), async () => {
    for (const n of names) {
      const rows = snap[n];
      if (rows && rows.length) await db.table(n).bulkPut(rows);
    }
  });
  await log('system', null, 'restored', 'Restored deleted records');
}

// ───────────────────────── activity ─────────────────────────

export async function log(entityType: EntityType, entityId: ID | null, action: string, message: string, clientId: ID | null = null): Promise<void> {
  const entry: ActivityLog = { id: newId(), at: nowISO(), entityType, entityId, action, message, clientId };
  await db.activity.add(entry);
}

// ───────────────────────── profile & setup ─────────────────────────

export async function getProfile(): Promise<BusinessProfile> {
  const p = await db.profile.get('profile');
  return p ? { ...defaultProfile(), ...p } : defaultProfile();
}

export async function updateProfile(patch: Partial<BusinessProfile>): Promise<void> {
  const current = await getProfile();
  await db.profile.put({ ...current, ...patch, id: 'profile', updatedAt: nowISO() });
}

/** Ensure singleton/reference rows exist (first launch or after "clear all data"). */
export async function ensureBaseData(): Promise<void> {
  await db.transaction('rw', [db.profile, db.categories, db.taxRates], async () => {
    if (!(await db.profile.get('profile'))) await db.profile.put(defaultProfile());
    if ((await db.categories.count()) === 0) await db.categories.bulkPut(defaultCategories());
    if ((await db.taxRates.count()) === 0) await db.taxRates.bulkPut(defaultTaxRates());
  });
}

// ───────────────────────── clients ─────────────────────────

export type ClientInput = Omit<Client, 'id' | 'createdAt' | 'updatedAt'> & { id?: ID };
export type ContactInput = Omit<Contact, 'id' | 'clientId' | 'createdAt' | 'updatedAt'> & { id?: ID };

export async function saveClient(input: ClientInput, contacts: ContactInput[]): Promise<ID> {
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.clients.get(input.id) : undefined;
  const client: Client = { ...input, id, createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.transaction('rw', [db.clients, db.contacts, db.activity], async () => {
    await db.clients.put(client);
    const keep = new Set<ID>();
    for (const c of contacts) {
      const cid = c.id ?? newId();
      keep.add(cid);
      await db.contacts.put({ ...c, id: cid, clientId: id, createdAt: now, updatedAt: now });
    }
    const old = await db.contacts.where('clientId').equals(id).toArray();
    await db.contacts.bulkDelete(old.filter((o) => !keep.has(o.id)).map((o) => o.id));
    await log('client', id, existing ? 'updated' : 'created', `${existing ? 'Updated' : 'Added'} client ${client.name}`, id);
  });
  return id;
}

export async function deleteClients(ids: ID[]): Promise<Snapshot> {
  const snap: Snapshot = {};
  await db.transaction('rw', [db.clients, db.contacts, db.invoices, db.lineItems, db.payments, db.recurringRules, db.expenses, db.activity], async () => {
    const clients = await db.clients.bulkGet(ids);
    const invoices = await db.invoices.where('clientId').anyOf(ids).toArray();
    const invIds = invoices.map((i) => i.id);
    const contacts = await db.contacts.where('clientId').anyOf(ids).toArray();
    const lines = await db.lineItems.where('invoiceId').anyOf(invIds).toArray();
    const payments = await db.payments.where('invoiceId').anyOf(invIds).toArray();
    const rules = await db.recurringRules.where('templateId').anyOf(invIds).toArray();
    const billable = await db.expenses.where('billableClientId').anyOf(ids).toArray();
    Object.assign(snap, { clients: clients.filter(Boolean), contacts, invoices, lineItems: lines, payments, recurringRules: rules, expenses: billable });
    await db.clients.bulkDelete(ids);
    await db.contacts.bulkDelete(contacts.map((c) => c.id));
    await db.invoices.bulkDelete(invIds);
    await db.lineItems.bulkDelete(lines.map((l) => l.id));
    await db.payments.bulkDelete(payments.map((p) => p.id));
    await db.recurringRules.bulkDelete(rules.map((r) => r.id));
    for (const e of billable) await db.expenses.update(e.id, { billableClientId: null, billable: false, invoicedLineItemId: null });
    await log('client', null, 'deleted', `Deleted ${ids.length === 1 ? `client ${clients[0]?.name ?? ''}` : `${ids.length} clients`}`);
  });
  return snap;
}

// ───────────────────────── invoices ─────────────────────────

export async function nextInvoiceNumber(issueDate: string, bump = false): Promise<string> {
  const profile = await getProfile();
  let seq = profile.nextInvoiceSequence;
  let number = formatInvoiceNumber(profile.invoiceNumberFormat, seq, issueDate);
  while (await db.invoices.where('number').equals(number).count()) {
    seq++;
    number = formatInvoiceNumber(profile.invoiceNumberFormat, seq, issueDate);
  }
  if (bump) await db.profile.update('profile', { nextInvoiceSequence: seq + 1 });
  return number;
}

export type LineInputDraft = Omit<LineItem, 'id' | 'invoiceId' | 'position'> & { id?: ID };
export type InvoiceInput = Omit<Invoice, 'id' | 'createdAt' | 'updatedAt' | 'fxRate' | 'baseCurrency' | 'sourceKey' | 'recurringRuleId' | 'sentAt'> & {
  id?: ID;
  fxRate?: number;
};

export async function isInvoiceNumberTaken(number: string, exceptId?: ID): Promise<boolean> {
  const found = await db.invoices.where('number').equals(number).first();
  return !!found && found.id !== exceptId;
}

/** Create or update an invoice with its line items. Returns the invoice id. */
export async function saveInvoice(input: InvoiceInput, lines: LineInputDraft[], opts: { sourceKey?: string | null; recurringRuleId?: ID | null } = {}): Promise<ID> {
  const profile = await getProfile();
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.invoices.get(input.id) : undefined;
  const baseCurrency = existing?.baseCurrency ?? profile.baseCurrency;
  const fxRate = input.fxRate ?? (existing && existing.currency === input.currency && existing.issueDate === input.issueDate ? existing.fxRate : await resolveRate(input.currency, baseCurrency, input.issueDate));
  const client = await db.clients.get(input.clientId);
  const invoice: Invoice = {
    ...input,
    id,
    fxRate,
    baseCurrency,
    sentAt: existing?.sentAt ?? (input.status === 'sent' ? now : null),
    recurringRuleId: existing?.recurringRuleId ?? opts.recurringRuleId ?? null,
    sourceKey: existing?.sourceKey ?? opts.sourceKey ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.transaction('rw', [db.invoices, db.lineItems, db.expenses, db.profile, db.activity], async () => {
    await db.invoices.put(invoice);
    const keep = new Set<ID>();
    const rows: LineItem[] = lines.map((l, i) => {
      const lid = l.id ?? newId();
      keep.add(lid);
      return { ...l, id: lid, invoiceId: id, position: i };
    });
    await db.lineItems.bulkPut(rows);
    const old = await db.lineItems.where('invoiceId').equals(id).toArray();
    const removed = old.filter((o) => !keep.has(o.id));
    await db.lineItems.bulkDelete(removed.map((o) => o.id));
    for (const r of removed) if (r.expenseId) await db.expenses.update(r.expenseId, { invoicedLineItemId: null });
    for (const r of rows) if (r.expenseId) await db.expenses.update(r.expenseId, { invoicedLineItemId: r.id });
    if (!existing) {
      const p = await db.profile.get('profile');
      if (p) {
        // Advance the sequence when the number matches the configured format.
        for (let seq = p.nextInvoiceSequence; seq < p.nextInvoiceSequence + 200; seq++) {
          if (formatInvoiceNumber(p.invoiceNumberFormat, seq, invoice.issueDate) === invoice.number) {
            await db.profile.update('profile', { nextInvoiceSequence: seq + 1 });
            break;
          }
        }
      }
    }
    await log('invoice', id, existing ? 'updated' : 'created', `${existing ? 'Updated' : 'Created'} invoice ${invoice.number}${client ? ` for ${client.name}` : ''}`, invoice.clientId);
  });
  return id;
}

export async function setInvoiceStatus(id: ID, status: Invoice['status']): Promise<void> {
  const inv = await db.invoices.get(id);
  if (!inv) return;
  await db.invoices.update(id, { status, sentAt: status === 'sent' ? (inv.sentAt ?? nowISO()) : inv.sentAt, updatedAt: nowISO() });
  const verb = status === 'sent' ? 'Marked as sent' : status === 'void' ? 'Voided' : 'Reverted to draft';
  await log('invoice', id, status, `${verb} invoice ${inv.number}`, inv.clientId);
}

export async function duplicateInvoice(id: ID, issueDate = todayISO()): Promise<ID> {
  const inv = await db.invoices.get(id);
  if (!inv) throw new Error('Invoice not found');
  const lines = await db.lineItems.where('invoiceId').equals(id).sortBy('position');
  const client = await db.clients.get(inv.clientId);
  const terms = client?.paymentTerms ?? (await getProfile()).defaultPaymentTerms;
  const number = await nextInvoiceNumber(issueDate);
  return saveInvoice(
    {
      number,
      clientId: inv.clientId,
      currency: inv.currency,
      issueDate,
      dueDate: dueDateFromTerms(issueDate, terms),
      status: 'draft',
      discount: inv.discount,
      taxMode: inv.taxMode,
      notes: inv.notes,
      terms: inv.terms,
      reverseCharge: inv.reverseCharge,
    },
    lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: l.unit, rate: l.rate, discount: l.discount, taxRateIds: l.taxRateIds, expenseId: null })),
  );
}

export async function deleteInvoices(ids: ID[]): Promise<Snapshot> {
  const snap: Snapshot = {};
  await db.transaction('rw', [db.invoices, db.lineItems, db.payments, db.recurringRules, db.expenses, db.activity], async () => {
    const invoices = (await db.invoices.bulkGet(ids)).filter((x): x is Invoice => !!x);
    const lines = await db.lineItems.where('invoiceId').anyOf(ids).toArray();
    const payments = await db.payments.where('invoiceId').anyOf(ids).toArray();
    const rules = await db.recurringRules.where('templateId').anyOf(ids).toArray();
    const linkedExpenses = (await db.expenses.bulkGet(lines.map((l) => l.expenseId).filter((x): x is string => !!x))).filter((x): x is Expense => !!x);
    Object.assign(snap, { invoices, lineItems: lines, payments, recurringRules: rules, expenses: linkedExpenses });
    await db.invoices.bulkDelete(ids);
    await db.lineItems.bulkDelete(lines.map((l) => l.id));
    await db.payments.bulkDelete(payments.map((p) => p.id));
    await db.recurringRules.bulkDelete(rules.map((r) => r.id));
    for (const e of linkedExpenses) await db.expenses.update(e.id, { invoicedLineItemId: null });
    await log('invoice', null, 'deleted', ids.length === 1 ? `Deleted invoice ${invoices[0]?.number ?? ''}` : `Deleted ${ids.length} invoices`, ids.length === 1 ? (invoices[0]?.clientId ?? null) : null);
  });
  return snap;
}

// ───────────────────────── recurring rules ─────────────────────────

export async function getRuleForTemplate(templateId: ID): Promise<RecurringRule | undefined> {
  return db.recurringRules.where('templateId').equals(templateId).first();
}

/** Create, update or remove (frequency null) the recurring rule attached to an invoice or expense template. */
export async function setRecurrence(kind: RecurringRule['kind'], templateId: ID, templateDate: string, frequency: Frequency | null, endDate: string | null = null): Promise<void> {
  const existing = await getRuleForTemplate(templateId);
  if (!frequency) {
    if (existing) {
      await db.recurringRules.delete(existing.id);
      await log(kind, templateId, 'updated', `Stopped ${kind === 'invoice' ? 'recurring invoice' : 'recurring expense'}`);
    }
    return;
  }
  const now = nowISO();
  if (existing && existing.frequency === frequency && existing.endDate === endDate) return;
  const rule: RecurringRule = {
    id: existing?.id ?? newId(),
    kind,
    templateId,
    frequency,
    startDate: templateDate,
    nextRunDate: existing && existing.frequency === frequency ? existing.nextRunDate : nextOccurrence(templateDate, frequency),
    endDate,
    active: true,
    lastRunAt: existing?.lastRunAt ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.recurringRules.put(rule);
  if (!existing) await log(kind, templateId, 'updated', `Set up ${frequency} ${kind === 'invoice' ? 'recurring invoice' : 'recurring expense'}`);
}

export async function setRuleActive(ruleId: ID, active: boolean): Promise<void> {
  await db.recurringRules.update(ruleId, { active, updatedAt: nowISO() });
}

// ───────────────────────── payments ─────────────────────────

export type PaymentInput = Omit<Payment, 'id' | 'createdAt' | 'updatedAt' | 'baseCurrency' | 'fxRate'> & { id?: ID; fxRate?: number };

export async function savePayment(input: PaymentInput): Promise<ID> {
  const inv = await db.invoices.get(input.invoiceId);
  if (!inv) throw new Error('Invoice not found');
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.payments.get(input.id) : undefined;
  const fxRate = input.fxRate ?? (await resolveRate(inv.currency, inv.baseCurrency, input.date));
  const payment: Payment = { ...input, id, fxRate, baseCurrency: inv.baseCurrency, createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.transaction('rw', [db.payments, db.invoices, db.activity], async () => {
    await db.payments.put(payment);
    if (inv.status === 'draft') await db.invoices.update(inv.id, { status: 'sent', sentAt: inv.sentAt ?? now });
    await log('payment', id, existing ? 'updated' : 'created', `${existing ? 'Updated' : 'Recorded'} payment on ${inv.number}`, inv.clientId);
  });
  return id;
}

export async function deletePayments(ids: ID[]): Promise<Snapshot> {
  const payments = (await db.payments.bulkGet(ids)).filter((x): x is Payment => !!x);
  await db.payments.bulkDelete(ids);
  const inv = payments[0] ? await db.invoices.get(payments[0].invoiceId) : undefined;
  await log('payment', null, 'deleted', `Deleted ${ids.length === 1 ? 'a payment' : `${ids.length} payments`}${inv ? ` on ${inv.number}` : ''}`, inv?.clientId ?? null);
  return { payments };
}

// ───────────────────────── expenses ─────────────────────────

export type ExpenseInput = Omit<Expense, 'id' | 'createdAt' | 'updatedAt' | 'baseCurrency' | 'baseAmount' | 'fxRate' | 'sourceKey' | 'recurringRuleId' | 'subscriptionId' | 'invoicedLineItemId'> & {
  id?: ID;
  fxRate?: number;
  subscriptionId?: ID | null;
};

export async function buildExpense(input: ExpenseInput, extra: { sourceKey?: string | null; recurringRuleId?: ID | null } = {}): Promise<Expense> {
  const profile = await getProfile();
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.expenses.get(input.id) : undefined;
  const baseCurrency = existing?.baseCurrency ?? profile.baseCurrency;
  const fxRate = input.fxRate ?? (await resolveRate(input.currency, baseCurrency, input.date));
  return {
    ...input,
    id,
    fxRate,
    baseCurrency,
    baseAmount: convertMinor(input.amount, input.currency, baseCurrency, fxRate),
    subscriptionId: input.subscriptionId ?? existing?.subscriptionId ?? null,
    invoicedLineItemId: existing?.invoicedLineItemId ?? null,
    recurringRuleId: existing?.recurringRuleId ?? extra.recurringRuleId ?? null,
    sourceKey: existing?.sourceKey ?? extra.sourceKey ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export async function saveExpense(input: ExpenseInput): Promise<ID> {
  const expense = await buildExpense(input);
  const isNew = !input.id;
  await db.expenses.put(expense);
  await log('expense', expense.id, isNew ? 'created' : 'updated', `${isNew ? 'Added' : 'Updated'} expense ${expense.vendor}`, expense.billableClientId);
  return expense.id;
}

export async function importExpenses(inputs: ExpenseInput[]): Promise<number> {
  const rows: Expense[] = [];
  for (const i of inputs) rows.push(await buildExpense(i));
  await db.expenses.bulkAdd(rows);
  await log('expense', null, 'imported', `Imported ${rows.length} expenses from CSV`);
  return rows.length;
}

export async function bulkUpdateExpenses(ids: ID[], patch: Partial<Pick<Expense, 'categoryId' | 'paymentMethod' | 'taxDeductible' | 'billable' | 'billableClientId'>>): Promise<void> {
  await db.transaction('rw', [db.expenses, db.activity], async () => {
    for (const id of ids) await db.expenses.update(id, { ...patch, updatedAt: nowISO() });
    await log('expense', null, 'updated', `Bulk-edited ${ids.length} expenses`);
  });
}

export async function deleteExpenses(ids: ID[]): Promise<Snapshot> {
  const snap: Snapshot = {};
  await db.transaction('rw', [db.expenses, db.attachments, db.recurringRules, db.lineItems, db.activity], async () => {
    const expenses = (await db.expenses.bulkGet(ids)).filter((x): x is Expense => !!x);
    const attachments = (await db.attachments.bulkGet(expenses.map((e) => e.attachmentId).filter((x): x is string => !!x))).filter((x): x is Attachment => !!x);
    const rules = await db.recurringRules.where('templateId').anyOf(ids).toArray();
    const lines = await db.lineItems.where('expenseId').anyOf(ids).toArray();
    Object.assign(snap, { expenses, attachments, recurringRules: rules, lineItems: lines });
    await db.expenses.bulkDelete(ids);
    await db.attachments.bulkDelete(attachments.map((a) => a.id));
    await db.recurringRules.bulkDelete(rules.map((r) => r.id));
    for (const l of lines) await db.lineItems.update(l.id, { expenseId: null });
    await log('expense', null, 'deleted', ids.length === 1 ? `Deleted expense ${expenses[0]?.vendor ?? ''}` : `Deleted ${ids.length} expenses`);
  });
  return snap;
}

export async function addAttachment(file: File | Blob, name: string): Promise<ID> {
  const id = newId();
  await db.attachments.add({ id, name, type: file.type || 'application/octet-stream', size: file.size, blob: file, createdAt: nowISO() });
  return id;
}

export async function getAttachment(id: ID): Promise<Attachment | undefined> {
  return db.attachments.get(id);
}

export async function removeAttachment(id: ID): Promise<void> {
  await db.attachments.delete(id);
}

// ───────────────────────── categories, budgets, tax rates ─────────────────────────

export async function saveCategory(c: Omit<Category, 'id' | 'kind'> & { id?: ID }): Promise<ID> {
  const id = c.id ?? newId();
  await db.categories.put({ ...c, id, kind: 'expense' });
  return id;
}

export async function deleteCategory(id: ID, reassignTo: ID): Promise<void> {
  await db.transaction('rw', [db.categories, db.expenses, db.subscriptions, db.budgets, db.goals], async () => {
    await db.expenses.where('categoryId').equals(id).modify({ categoryId: reassignTo });
    await db.subscriptions.filter((s) => s.categoryId === id).modify({ categoryId: reassignTo });
    await db.goals.filter((g) => g.categoryId === id).modify({ categoryId: reassignTo });
    await db.budgets.where('categoryId').equals(id).delete();
    await db.categories.delete(id);
  });
}

export async function saveBudget(categoryId: ID, monthlyLimit: number, currency: string): Promise<void> {
  const existing = await db.budgets.where('categoryId').equals(categoryId).first();
  const now = nowISO();
  const b: Budget = { id: existing?.id ?? newId(), categoryId, monthlyLimit, currency, createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.budgets.put(b);
  await log('budget', b.id, existing ? 'updated' : 'created', `Set monthly budget`);
}

export async function deleteBudget(id: ID): Promise<Snapshot> {
  const b = await db.budgets.get(id);
  await db.budgets.delete(id);
  return { budgets: b ? [b] : [] };
}

export async function saveTaxRate(t: Omit<TaxRate, 'id'> & { id?: ID }): Promise<ID> {
  const id = t.id ?? newId();
  await db.taxRates.put({ ...t, id });
  return id;
}

// ───────────────────────── subscriptions ─────────────────────────

export type SubscriptionInput = Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'> & { id?: ID };

export async function saveSubscription(input: SubscriptionInput): Promise<ID> {
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.subscriptions.get(input.id) : undefined;
  await db.subscriptions.put({ ...input, id, createdAt: existing?.createdAt ?? now, updatedAt: now });
  await log('subscription', id, existing ? 'updated' : 'created', `${existing ? 'Updated' : 'Added'} subscription ${input.name}`);
  return id;
}

export async function deleteSubscriptions(ids: ID[]): Promise<Snapshot> {
  const subs = (await db.subscriptions.bulkGet(ids)).filter((x): x is Subscription => !!x);
  await db.subscriptions.bulkDelete(ids);
  await log('subscription', null, 'deleted', ids.length === 1 ? `Deleted subscription ${subs[0]?.name ?? ''}` : `Deleted ${ids.length} subscriptions`);
  return { subscriptions: subs };
}

// ───────────────────────── goals ─────────────────────────

export type GoalInput = Omit<Goal, 'id' | 'createdAt' | 'updatedAt'> & { id?: ID };

export async function saveGoal(input: GoalInput): Promise<ID> {
  const now = nowISO();
  const id = input.id ?? newId();
  const existing = input.id ? await db.goals.get(input.id) : undefined;
  await db.goals.put({ ...input, id, createdAt: existing?.createdAt ?? now, updatedAt: now });
  await log('goal', id, existing ? 'updated' : 'created', `${existing ? 'Updated' : 'Created'} goal ${input.name}`);
  return id;
}

export async function deleteGoals(ids: ID[]): Promise<Snapshot> {
  const goals = (await db.goals.bulkGet(ids)).filter((x): x is Goal => !!x);
  const contributions = await db.goalContributions.where('goalId').anyOf(ids).toArray();
  await db.transaction('rw', [db.goals, db.goalContributions], async () => {
    await db.goals.bulkDelete(ids);
    await db.goalContributions.bulkDelete(contributions.map((c) => c.id));
  });
  await log('goal', null, 'deleted', ids.length === 1 ? `Deleted goal ${goals[0]?.name ?? ''}` : `Deleted ${ids.length} goals`);
  return { goals, goalContributions: contributions };
}

export async function addContribution(input: Omit<GoalContribution, 'id' | 'createdAt' | 'updatedAt'>): Promise<ID> {
  const id = newId();
  const now = nowISO();
  await db.goalContributions.add({ ...input, id, createdAt: now, updatedAt: now });
  const goal = await db.goals.get(input.goalId);
  await log('goal', input.goalId, 'contribution', `${input.amount >= 0 ? 'Added a contribution to' : 'Recorded a withdrawal from'} ${goal?.name ?? 'goal'}`);
  return id;
}

export async function deleteContribution(id: ID): Promise<Snapshot> {
  const c = await db.goalContributions.get(id);
  await db.goalContributions.delete(id);
  return { goalContributions: c ? [c] : [] };
}

// ───────────────────────── notifications ─────────────────────────

export async function markNotifications(keys: string[], action: 'read' | 'dismiss'): Promise<void> {
  const now = nowISO();
  await db.transaction('rw', db.notificationState, async () => {
    for (const key of keys) {
      const cur = (await db.notificationState.get(key)) ?? { key, readAt: null, dismissedAt: null };
      await db.notificationState.put({ ...cur, readAt: cur.readAt ?? now, dismissedAt: action === 'dismiss' ? now : cur.dismissedAt });
    }
  });
}

// ───────────────────────── settings kv ─────────────────────────

export async function getSetting(key: string): Promise<string | undefined> {
  return (await db.settings.get(key))?.value;
}
export async function setSetting(key: string, value: string): Promise<void> {
  await db.settings.put({ key, value });
}

export { invalidateRates };

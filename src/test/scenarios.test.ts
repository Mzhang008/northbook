/**
 * Acceptance scenarios from the brief, exercised against the real data layer
 * (Dexie on fake-indexeddb) and the ledger the UI renders from.
 */
import { setDatabase, db } from '@/data/db';
import { ensureBaseData, saveClient, saveInvoice, savePayment, saveSubscription, saveGoal, addContribution, setInvoiceStatus, setRecurrence, updateProfile } from '@/data/repo';
import { setManualRate, invalidateRates } from '@/data/rates';
import { runRecurringJobs } from '@/data/jobs';
import { loadDataset } from '@/data/load';
import { exportBackup, restoreBackup, clearAllData, parseBackup } from '@/data/backup';
import { loadDemoData } from '@/data/seed';
import { buildLedger } from '@/domain/ledger';
import { deriveNotifications } from '@/domain/notifications';
import { addDaysISO } from '@/domain/dates';
import { toMinor } from '@/domain/money';

let n = 0;
beforeEach(async () => {
  setDatabase(`test-${++n}`);
  invalidateRates();
  await db.open();
  await ensureBaseData();
});

const TODAY = '2026-12-14';
const prefs = { overdueInvoices: true, renewals: true, trials: true, budgets: true, goals: true, renewalLeadDays: 7 };

async function ledger(today = TODAY, currency = 'USD') {
  return buildLedger(await loadDataset(), { displayCurrency: currency, today });
}

describe('Scenario 1: EUR client, discounted taxed invoice, partial payment at a different rate', () => {
  it('updates balance, dashboard, reports and FX gain', async () => {
    // 1 USD = 0.92 EUR on the invoice date, 0.90 EUR on the payment date
    await setManualRate('2026-11-02', 'EUR', 0.92);
    await setManualRate('2026-11-20', 'EUR', 0.9);
    const clientId = await saveClient(
      { name: 'Berlin GmbH', company: 'Berlin GmbH', email: 'ap@berlin.de', phone: '', country: 'DE', address: 'Berlin', currency: 'EUR', taxId: 'DE123', paymentTerms: { kind: 'net30', days: 30 }, defaultRate: 10000, tags: [], notes: '', isBusiness: true },
      [{ name: 'Anna', email: 'anna@berlin.de', phone: '', role: 'AP', isPrimary: true }],
    );
    const invoiceId = await saveInvoice(
      { number: 'INV-2026-0001', clientId, currency: 'EUR', issueDate: '2026-11-02', dueDate: '2026-12-02', status: 'sent', discount: { kind: 'percent', value: 10 }, taxMode: 'exclusive', notes: '', terms: '', reverseCharge: false },
      [{ description: 'Consulting', quantity: 20, unit: 'hours', rate: toMinor(100, 'EUR'), discount: null, taxRateIds: ['tax-vat-de'], expenseId: null }],
    );
    await savePayment({ invoiceId, date: '2026-11-20', amount: toMinor(1000, 'EUR'), method: 'bank_transfer', fees: 0, reference: '', notes: '' });

    const l = await ledger('2026-11-25');
    const v = l.invoiceById.get(invoiceId)!;
    expect(v.totals.subtotal).toBe(200000); // €2,000
    expect(v.totals.invoiceDiscount).toBe(20000); // −€200
    expect(v.totals.taxTotal).toBe(34200); // 19% of €1,800
    expect(v.totals.total).toBe(214200); // €2,142
    expect(v.status).toBe('partial');
    expect(v.balance).toBe(114200);
    expect(v.invoice.fxRate).toBeCloseTo(1 / 0.92, 8);

    const stats = l.clientStats(clientId)!;
    expect(stats.outstanding).toBe(114200);
    // USD at the invoice-date rate: €1,142 / 0.92
    expect(stats.outstandingD).toBe(Math.round((114200 / 0.92)));

    const range = { from: '2026-11-01', to: '2026-11-30' };
    expect(l.revenue(range)).toBe(Math.round(180000 / 0.92)); // net of tax, invoice-date rate
    expect(l.receivables(range)).toBe(stats.outstandingD);
    // €1,000 received at 1/0.90 instead of 1/0.92 → +$24.15
    const gain = Math.round(100000 / 0.9) - Math.round(100000 / 0.92);
    expect(v.fxGainD).toBe(gain);
    expect(l.fxGain(range)).toBe(gain);
    expect(l.netProfit(range)).toBe(l.revenue(range) + gain);
    expect(l.taxCollected(range)[0]).toMatchObject({ rate: 19, amount: Math.round(34200 / 0.92) });

    // Viewing in EUR shows the original amounts
    const le = await ledger('2026-11-25', 'EUR');
    expect(le.clientStats(clientId)!.outstandingD).toBe(114200);
  });
});

describe('Scenario 2: $49/month subscription renewal', () => {
  it('creates the expense once and counts toward monthly burn', async () => {
    const subId = await saveSubscription({ name: 'Design Tool', vendor: 'Design Co', cost: 4900, currency: 'USD', billingCycle: 'monthly', customIntervalMonths: 1, nextRenewal: TODAY, categoryId: 'cat-software', paymentMethod: 'card', trialEndDate: null, status: 'active', reviewForCancellation: false, notes: '', startedAt: TODAY });
    let l = await ledger();
    expect(l.monthlyBurn).toBe(4900);
    const r1 = await runRecurringJobs(TODAY);
    const r2 = await runRecurringJobs(TODAY);
    expect(r1.renewals).toBe(1);
    expect(r2.renewals).toBe(0);
    const expenses = await db.expenses.where('subscriptionId').equals(subId).toArray();
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ amount: 4900, date: TODAY, categoryId: 'cat-software' });
    expect((await db.subscriptions.get(subId))!.nextRenewal).toBe('2027-01-14');
    l = await ledger();
    expect(l.expenseTotal({ from: '2026-12-01', to: '2026-12-31' })).toBe(4900);
    // Next month's renewal happens once, even if the app was closed for 3 months.
    await runRecurringJobs('2027-03-20');
    expect(await db.expenses.where('subscriptionId').equals(subId).count()).toBe(4);
  });
});

describe('Scenario 3: invoice passes its due date', () => {
  it('shows as overdue, in aging and in notifications', async () => {
    const clientId = await saveClient({ name: 'Acme', company: 'Acme', email: '', phone: '', country: 'US', address: '', currency: 'USD', taxId: '', paymentTerms: { kind: 'net15', days: 15 }, defaultRate: 0, tags: [], notes: '', isBusiness: true }, []);
    const id = await saveInvoice({ number: 'INV-1', clientId, currency: 'USD', issueDate: '2026-11-01', dueDate: '2026-11-16', status: 'sent', discount: null, taxMode: 'exclusive', notes: '', terms: '', reverseCharge: false }, [{ description: 'Work', quantity: 1, unit: 'item', rate: 150000, discount: null, taxRateIds: [], expenseId: null }]);
    let l = await ledger('2026-11-16');
    expect(l.invoiceById.get(id)!.status).toBe('sent');
    expect(deriveNotifications(l, prefs).some((x) => x.key === `overdue:${id}`)).toBe(false);
    l = await ledger('2026-11-17');
    const v = l.invoiceById.get(id)!;
    expect(v.status).toBe('overdue');
    expect(v.daysOverdue).toBe(1);
    expect(l.aging('2026-11-17').d0_30.amount).toBe(150000);
    expect(l.overdueAmount()).toBe(150000);
    expect(deriveNotifications(l, prefs).find((x) => x.key === `overdue:${id}`)?.kind).toBe('overdue');
    l = await ledger('2027-01-20');
    expect(l.aging('2027-01-20').d61_90.amount).toBe(150000);
    // Paying it clears overdue status
    await savePayment({ invoiceId: id, date: '2027-01-20', amount: 150000, method: 'card', fees: 0, reference: '', notes: '' });
    l = await ledger('2027-01-20');
    expect(l.invoiceById.get(id)!.status).toBe('paid');
  });
});

describe('Scenario 4: $10,000 savings goal due end of next year', () => {
  it('computes progress, projection and required monthly amount', async () => {
    const id = await saveGoal({ name: 'Savings', type: 'savings', target: 1_000_000, currency: 'USD', startDate: TODAY, deadline: '2027-12-31', categoryId: null, tracking: 'manual', archived: false, notes: '' });
    let p = (await ledger()).goalProjection((await db.goals.get(id))!);
    expect(p.progress).toBe(0);
    expect(p.requiredMonthly).toBe(79679);
    expect(p.projectedDate).toBeNull();
    expect(p.status).toBe('on_track');
    await addContribution({ goalId: id, date: '2027-01-14', amount: 100_000, note: '' });
    await addContribution({ goalId: id, date: '2027-02-14', amount: 100_000, note: '' });
    const today = '2027-03-14'; // 90 days in, $2,000 saved
    p = (await ledger(today)).goalProjection((await db.goals.get(id))!);
    expect(p.progress).toBeCloseTo(0.2, 6);
    expect(p.daysElapsed).toBe(90);
    expect(p.projectedDate).toBe(addDaysISO(TODAY, 450)); // $22.22/day → 450 days
    expect(p.status).toBe('at_risk'); // 20% saved vs 23.6% expected (85%); projected 450 days > 382-day window
  });
});

describe('Scenario 5: JSON backup round-trip', () => {
  it('restores exactly the same state', async () => {
    await loadDemoData(TODAY);
    await runRecurringJobs(TODAY);
    const blob = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' });
    await db.attachments.add({ id: 'att1', name: 'receipt.png', type: 'image/png', size: 4, blob, createdAt: '2026-01-01T00:00:00.000Z' });
    const before = await exportBackup();
    const text = JSON.stringify(before);
    await clearAllData();
    expect(await db.invoices.count()).toBe(0);
    await restoreBackup(parseBackup(text));
    const after = await exportBackup();
    expect(after.tables).toEqual(before.tables);
    const l = await ledger();
    expect(l.invoices.length).toBe(before.tables.invoices.length);
  });
});

describe('Demo data', () => {
  it('seeds a realistic, consistent year', async () => {
    const s = await loadDemoData(TODAY);
    expect(s.clients).toBe(8);
    expect(s.expenses).toBeGreaterThan(150);
    expect(s.subscriptions).toBe(15);
    expect(s.goals).toBe(4);
    const r = await runRecurringJobs(TODAY);
    expect(r.invoices).toBe(0);
    const l = await ledger();
    const statuses = new Set(l.invoices.map((v) => v.status));
    for (const st of ['draft', 'sent', 'partial', 'paid', 'overdue', 'void']) expect(statuses).toContain(st);
    expect(new Set(l.data.clients.map((c) => c.currency))).toEqual(new Set(['USD', 'GBP', 'EUR', 'JPY', 'CAD', 'AUD']));
    expect(await runRecurringJobs(TODAY)).toEqual({ invoices: 0, expenses: 0, renewals: 0 });
  });

  it('recurring invoices create drafts without duplicates', async () => {
    const clientId = await saveClient({ name: 'R', company: '', email: '', phone: '', country: 'US', address: '', currency: 'USD', taxId: '', paymentTerms: { kind: 'net30', days: 30 }, defaultRate: 0, tags: [], notes: '', isBusiness: true }, []);
    await updateProfile({ nextInvoiceSequence: 1 });
    const id = await saveInvoice({ number: 'INV-2026-0001', clientId, currency: 'USD', issueDate: '2026-09-01', dueDate: '2026-10-01', status: 'sent', discount: null, taxMode: 'exclusive', notes: '', terms: '', reverseCharge: false }, [{ description: 'Retainer', quantity: 1, unit: 'month', rate: 500000, discount: null, taxRateIds: [], expenseId: null }]);
    await setRecurrence('invoice', id, '2026-09-01', 'monthly');
    await Promise.all([runRecurringJobs(TODAY), runRecurringJobs(TODAY)]);
    await runRecurringJobs(TODAY);
    const all = await db.invoices.orderBy('issueDate').toArray();
    expect(all.map((i) => i.issueDate)).toEqual(['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']);
    expect(all.slice(1).every((i) => i.status === 'draft')).toBe(true);
    expect(all.map((i) => i.number)).toEqual(['INV-2026-0001', 'INV-2026-0002', 'INV-2026-0003', 'INV-2026-0004']);
    await setInvoiceStatus(all[1].id, 'void');
    expect((await db.recurringRules.toArray())[0].nextRunDate).toBe('2027-01-01');
  });
});

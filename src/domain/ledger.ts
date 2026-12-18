/**
 * The ledger turns raw records into derived, display-currency views. It is the
 * single place where totals, balances, statuses, conversions, aging, P&L and
 * cash flow are computed — every screen and report reads from it.
 */
import { getRate, type RateIndex } from './fx';
import { computeInvoiceTotals, computeInvoiceStatus, daysOverdue, type InvoiceTotals } from './invoice';
import { convertMinor } from './money';
import { agingBucket, type AgingBucket } from './aging';
import { inRange, monthKey, type DateRange } from './dates';
import { monthlyEquivalent } from './recurrence';
import { projectGoal, type GoalProjection } from './goals';
import type {
  Budget,
  BusinessProfile,
  Category,
  Client,
  CurrencyCode,
  Expense,
  Goal,
  GoalContribution,
  ID,
  Invoice,
  InvoiceStatus,
  ISODate,
  LineItem,
  Minor,
  Payment,
  Subscription,
  TaxRate,
} from './types';

export interface Dataset {
  profile: BusinessProfile;
  clients: Client[];
  invoices: Invoice[];
  lineItems: LineItem[];
  payments: Payment[];
  expenses: Expense[];
  categories: Category[];
  budgets: Budget[];
  subscriptions: Subscription[];
  goals: Goal[];
  contributions: GoalContribution[];
  taxRates: TaxRate[];
  rateIndex: RateIndex;
}

export interface PaymentView {
  payment: Payment;
  invoiceId: ID;
  clientId: ID;
  /** Amount in display currency at the payment-date rate. */
  amount: Minor;
  fees: Minor;
  /** Realized FX gain (+) or loss (−) versus the invoice-date rate, display currency. */
  fxGain: Minor;
}

export interface InvoiceView {
  invoice: Invoice;
  client: Client | undefined;
  lines: LineItem[];
  totals: InvoiceTotals;
  paid: Minor; // invoice currency
  balance: Minor; // invoice currency
  status: InvoiceStatus;
  daysOverdue: number;
  payments: PaymentView[];
  lastPaymentDate: ISODate | null;
  /** Display-currency values at the invoice-date rate. */
  totalD: Minor;
  netD: Minor;
  taxD: Minor;
  balanceD: Minor;
  paidD: Minor;
  fxGainD: Minor;
}

export interface ExpenseView {
  expense: Expense;
  category: Category | undefined;
  amountD: Minor;
}

export interface ClientStats {
  client: Client;
  lifetimeRevenueD: Minor;
  outstandingD: Minor;
  outstanding: Minor; // client currency
  overdueD: Minor;
  invoiceCount: number;
  avgDaysToPay: number | null;
  lastInvoiceDate: ISODate | null;
}

export interface MonthRow {
  month: string;
  revenue: Minor;
  expenses: Minor;
  profit: Minor;
  inflow: Minor;
  outflow: Minor;
  net: Minor;
}

export const FEES_CATEGORY_ID = '__processor_fees';
export const OPEN_STATUSES: InvoiceStatus[] = ['sent', 'partial', 'overdue'];

export interface LedgerOptions {
  displayCurrency: CurrencyCode;
  today: ISODate;
}

export function buildLedger(data: Dataset, opts: LedgerOptions) {
  const { displayCurrency: cur, today } = opts;
  const { rateIndex } = data;
  const basis = data.profile.accountingBasis ?? 'accrual';

  /** Convert a historical amount, preferring the rate stored on the record when it targets the display currency. */
  const conv = (minor: Minor, from: CurrencyCode, date: ISODate, stored?: { rate: number; base: CurrencyCode }): Minor => {
    if (from === cur) return minor;
    if (stored && stored.base === cur) return convertMinor(minor, from, cur, stored.rate);
    const r = getRate(rateIndex, from, cur, date);
    if (r !== null) return convertMinor(minor, from, cur, r);
    if (stored) {
      const inBase = convertMinor(minor, from, stored.base, stored.rate);
      const r2 = getRate(rateIndex, stored.base, cur, date) ?? 1;
      return convertMinor(inBase, stored.base, cur, r2);
    }
    return minor;
  };
  /** Convert at today's rate (for forward-looking figures like subscription burn). */
  const convNow = (minor: Minor, from: CurrencyCode): Minor => conv(minor, from, today);

  const clientById = new Map(data.clients.map((c) => [c.id, c]));
  const categoryById = new Map(data.categories.map((c) => [c.id, c]));
  const linesByInvoice = new Map<ID, LineItem[]>();
  for (const l of data.lineItems) {
    const arr = linesByInvoice.get(l.invoiceId) ?? [];
    arr.push(l);
    linesByInvoice.set(l.invoiceId, arr);
  }
  const paymentsByInvoice = new Map<ID, Payment[]>();
  for (const p of data.payments) {
    const arr = paymentsByInvoice.get(p.invoiceId) ?? [];
    arr.push(p);
    paymentsByInvoice.set(p.invoiceId, arr);
  }

  const invoices: InvoiceView[] = data.invoices.map((invoice) => {
    const lines = (linesByInvoice.get(invoice.id) ?? []).sort((a, b) => a.position - b.position);
    const totals = computeInvoiceTotals(invoice, lines, data.taxRates);
    const pays = (paymentsByInvoice.get(invoice.id) ?? []).sort((a, b) => a.date.localeCompare(b.date));
    const paid = pays.reduce((s, p) => s + p.amount, 0);
    const balance = invoice.status === 'void' ? 0 : Math.max(0, totals.total - paid);
    const status = computeInvoiceStatus(invoice, totals.total, paid, today);
    const stored = { rate: invoice.fxRate, base: invoice.baseCurrency };
    const paymentViews: PaymentView[] = pays.map((p) => {
      const amount = conv(p.amount, invoice.currency, p.date, { rate: p.fxRate, base: p.baseCurrency });
      const atInvoiceRate = conv(p.amount, invoice.currency, invoice.issueDate, stored);
      return {
        payment: p,
        invoiceId: invoice.id,
        clientId: invoice.clientId,
        amount,
        fees: conv(p.fees, invoice.currency, p.date, { rate: p.fxRate, base: p.baseCurrency }),
        fxGain: amount - atInvoiceRate,
      };
    });
    return {
      invoice,
      client: clientById.get(invoice.clientId),
      lines,
      totals,
      paid,
      balance,
      status,
      daysOverdue: status === 'overdue' ? daysOverdue(invoice.dueDate, today) : 0,
      payments: paymentViews,
      lastPaymentDate: pays.length ? pays[pays.length - 1].date : null,
      totalD: conv(totals.total, invoice.currency, invoice.issueDate, stored),
      netD: conv(totals.netTotal, invoice.currency, invoice.issueDate, stored),
      taxD: conv(totals.taxTotal, invoice.currency, invoice.issueDate, stored),
      balanceD: conv(balance, invoice.currency, invoice.issueDate, stored),
      paidD: conv(paid, invoice.currency, invoice.issueDate, stored),
      fxGainD: paymentViews.reduce((s, p) => s + p.fxGain, 0),
    };
  });
  const invoiceById = new Map(invoices.map((v) => [v.invoice.id, v]));
  const payments: PaymentView[] = invoices.flatMap((v) => v.payments);

  const expenses: ExpenseView[] = data.expenses.map((e) => ({
    expense: e,
    category: categoryById.get(e.categoryId),
    amountD: conv(e.amount, e.currency, e.date, { rate: e.fxRate, base: e.baseCurrency }),
  }));

  const isRecognized = (v: InvoiceView) => v.status !== 'draft' && v.status !== 'void';

  // ── revenue & expense entries (date, amount, key) under the chosen accounting basis ──
  interface Entry {
    date: ISODate;
    amount: Minor;
    clientId?: ID;
    categoryId?: ID;
  }
  const revenueEntries: Entry[] = [];
  const fxEntries: Entry[] = [];
  for (const v of invoices) {
    if (!isRecognized(v)) continue;
    if (basis === 'accrual') {
      revenueEntries.push({ date: v.invoice.issueDate, amount: v.netD, clientId: v.invoice.clientId });
      for (const p of v.payments) fxEntries.push({ date: p.payment.date, amount: p.fxGain });
    } else if (v.totals.total > 0) {
      const netShare = v.totals.netTotal / v.totals.total;
      for (const p of v.payments) revenueEntries.push({ date: p.payment.date, amount: Math.round(p.amount * netShare), clientId: v.invoice.clientId });
    }
  }
  const expenseEntries: Entry[] = expenses.map((e) => ({ date: e.expense.date, amount: e.amountD, categoryId: e.expense.categoryId }));
  for (const p of payments) if (p.fees) expenseEntries.push({ date: p.payment.date, amount: p.fees, categoryId: FEES_CATEGORY_ID });

  const sumIn = (entries: Entry[], range: DateRange) => entries.reduce((s, e) => (inRange(e.date, range) ? s + e.amount : s), 0);

  const revenue = (range: DateRange) => sumIn(revenueEntries, range);
  const fxGain = (range: DateRange) => sumIn(fxEntries, range);
  const expenseTotal = (range: DateRange) => sumIn(expenseEntries, range);
  const netProfit = (range: DateRange) => revenue(range) + fxGain(range) - expenseTotal(range);
  const deductibleExpenses = (range: DateRange) =>
    expenses.reduce((s, e) => (e.expense.taxDeductible && inRange(e.expense.date, range) ? s + e.amountD : s), 0) +
    payments.reduce((s, p) => (inRange(p.payment.date, range) ? s + p.fees : s), 0);
  const taxReserve = (range: DateRange) => Math.max(0, Math.round((netProfit(range) * data.profile.incomeTaxReservePct) / 100));

  const invoicesIssuedIn = (range: DateRange) => invoices.filter((v) => inRange(v.invoice.issueDate, range));
  const openInvoices = (range?: DateRange) => invoices.filter((v) => OPEN_STATUSES.includes(v.status) && v.balance > 0 && (!range || inRange(v.invoice.issueDate, range)));
  const receivables = (range?: DateRange) => openInvoices(range).reduce((s, v) => s + v.balanceD, 0);
  const overdueAmount = (range?: DateRange) => openInvoices(range).filter((v) => v.status === 'overdue').reduce((s, v) => s + v.balanceD, 0);

  const cashIn = (range: DateRange) => payments.reduce((s, p) => (inRange(p.payment.date, range) ? s + p.amount - p.fees : s), 0);
  const cashOut = (range: DateRange) => expenses.reduce((s, e) => (inRange(e.expense.date, range) ? s + e.amountD : s), 0);

  const months = (keys: string[]): MonthRow[] =>
    keys.map((month) => {
      const range = { from: `${month}-01`, to: `${month}-31` };
      const rev = revenue(range) + fxGain(range);
      const exp = expenseTotal(range);
      const inflow = cashIn(range);
      const outflow = cashOut(range);
      return { month, revenue: rev, expenses: exp, profit: rev - exp, inflow, outflow, net: inflow - outflow };
    });

  const expensesByCategory = (range: DateRange) => {
    const m = new Map<ID, Minor>();
    for (const e of expenseEntries) if (inRange(e.date, range) && e.categoryId) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + e.amount);
    return [...m.entries()]
      .map(([id, amount]) => ({ id, name: id === FEES_CATEGORY_ID ? 'Payment processor fees' : (categoryById.get(id)?.name ?? 'Uncategorized'), color: id === FEES_CATEGORY_ID ? '#9aa3b5' : (categoryById.get(id)?.color ?? '#888'), amount }))
      .sort((a, b) => b.amount - a.amount);
  };

  const revenueByClient = (range: DateRange) => {
    const m = new Map<ID, Minor>();
    for (const e of revenueEntries) if (inRange(e.date, range) && e.clientId) m.set(e.clientId, (m.get(e.clientId) ?? 0) + e.amount);
    return [...m.entries()].map(([id, amount]) => ({ id, name: clientById.get(id)?.name ?? 'Deleted client', amount })).sort((a, b) => b.amount - a.amount);
  };

  const aging = (asOf: ISODate = today, range?: DateRange) => {
    const buckets: Record<AgingBucket, { amount: Minor; invoices: InvoiceView[] }> = {
      current: { amount: 0, invoices: [] },
      d0_30: { amount: 0, invoices: [] },
      d31_60: { amount: 0, invoices: [] },
      d61_90: { amount: 0, invoices: [] },
      d90_plus: { amount: 0, invoices: [] },
    };
    for (const v of openInvoices(range)) {
      const b = agingBucket(v.invoice.dueDate, asOf);
      buckets[b].amount += v.balanceD;
      buckets[b].invoices.push(v);
    }
    return buckets;
  };

  const taxCollected = (range: DateRange) => {
    const m = new Map<ID, { name: string; rate: number; base: Minor; amount: Minor }>();
    for (const v of invoicesIssuedIn(range)) {
      if (!isRecognized(v)) continue;
      const stored = { rate: v.invoice.fxRate, base: v.invoice.baseCurrency };
      for (const t of v.totals.taxes) {
        const cur0 = m.get(t.taxRateId) ?? { name: t.name, rate: t.rate, base: 0, amount: 0 };
        cur0.base += conv(t.base, v.invoice.currency, v.invoice.issueDate, stored);
        cur0.amount += conv(t.amount, v.invoice.currency, v.invoice.issueDate, stored);
        m.set(t.taxRateId, cur0);
      }
    }
    return [...m.entries()].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.rate - a.rate);
  };

  // ── subscriptions ──
  const subscriptionMonthly = (s: Subscription) => convNow(monthlyEquivalent(s.cost, s.billingCycle, s.customIntervalMonths), s.currency);
  const activeSubs = data.subscriptions.filter((s) => s.status === 'active' || s.status === 'trial');
  const monthlyBurn = activeSubs.reduce((sum, s) => sum + subscriptionMonthly(s), 0);

  // ── clients ──
  const clientStats = (clientId: ID): ClientStats | null => {
    const client = clientById.get(clientId);
    if (!client) return null;
    const list = invoices.filter((v) => v.invoice.clientId === clientId);
    const open = list.filter((v) => OPEN_STATUSES.includes(v.status));
    const paidList = list.filter((v) => v.status === 'paid' && v.lastPaymentDate);
    const avg = paidList.length
      ? paidList.reduce((s, v) => s + Math.max(0, (Date.parse(v.lastPaymentDate ?? '') - Date.parse(v.invoice.issueDate)) / 86400000), 0) / paidList.length
      : null;
    return {
      client,
      lifetimeRevenueD: revenueEntries.filter((e) => e.clientId === clientId).reduce((s, e) => s + e.amount, 0),
      outstandingD: open.reduce((s, v) => s + v.balanceD, 0),
      outstanding: open.filter((v) => v.invoice.currency === client.currency).reduce((s, v) => s + v.balance, 0),
      overdueD: open.filter((v) => v.status === 'overdue').reduce((s, v) => s + v.balanceD, 0),
      invoiceCount: list.length,
      avgDaysToPay: avg === null ? null : Math.round(avg),
      lastInvoiceDate: list.reduce<ISODate | null>((m, v) => (!m || v.invoice.issueDate > m ? v.invoice.issueDate : m), null),
    };
  };

  // ── goals ──
  const goalCurrent = (g: Goal): Minor => {
    const range = { from: g.startDate, to: g.deadline };
    const toGoal = (minorDisplay: Minor) => (g.currency === cur ? minorDisplay : convertMinor(minorDisplay, cur, g.currency, getRate(rateIndex, cur, g.currency, today) ?? 1));
    if (g.tracking === 'auto' && g.type === 'revenue') {
      // Revenue goals count money actually received (paid invoices), net of tax.
      let s = 0;
      for (const v of invoices) {
        if (!isRecognized(v) || v.totals.total <= 0) continue;
        const share = v.totals.netTotal / v.totals.total;
        for (const p of v.payments) if (inRange(p.payment.date, range)) s += Math.round(p.amount * share);
      }
      return toGoal(s);
    }
    if (g.tracking === 'auto' && g.type === 'spending_cap') {
      const s = expenses.reduce((sum, e) => (inRange(e.expense.date, range) && (!g.categoryId || e.expense.categoryId === g.categoryId) ? sum + e.amountD : sum), 0);
      return toGoal(s);
    }
    return data.contributions.filter((c) => c.goalId === g.id).reduce((s, c) => s + c.amount, 0);
  };
  const goalProjection = (g: Goal): GoalProjection => projectGoal(g, goalCurrent(g), today);

  // ── budgets (current month by default) ──
  const budgetStatus = (month: string = monthKey(today)) =>
    data.budgets.map((b) => {
      const range = { from: `${month}-01`, to: `${month}-31` };
      const spent = expenses.reduce((s, e) => (e.expense.categoryId === b.categoryId && inRange(e.expense.date, range) ? s + e.amountD : s), 0);
      const limit = conv(b.monthlyLimit, b.currency, today);
      return { budget: b, category: categoryById.get(b.categoryId), spent, limit, ratio: limit > 0 ? spent / limit : 0 };
    });

  return {
    currency: cur,
    today,
    basis,
    data,
    conv,
    convNow,
    invoices,
    invoiceById,
    payments,
    expenses,
    clientById,
    categoryById,
    revenue,
    fxGain,
    expenseTotal,
    netProfit,
    deductibleExpenses,
    taxReserve,
    invoicesIssuedIn,
    openInvoices,
    receivables,
    overdueAmount,
    cashIn,
    cashOut,
    months,
    expensesByCategory,
    revenueByClient,
    aging,
    taxCollected,
    subscriptionMonthly,
    monthlyBurn,
    clientStats,
    goalCurrent,
    goalProjection,
    budgetStatus,
  };
}

export type Ledger = ReturnType<typeof buildLedger>;

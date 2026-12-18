import { allocate, mulRound, percentOf, roundHalfAway } from './money';
import type { Discount, Invoice, InvoiceStatus, ISODate, LineItem, Minor, Payment, TaxRate, PaymentTerms } from './types';
import { addDaysISO, daysBetween } from './dates';

export interface LineTotals {
  id: string;
  gross: Minor;
  discount: Minor;
  net: Minor; // after line discount, before invoice discount
}

export interface TaxLine {
  taxRateId: string;
  name: string;
  rate: number;
  base: Minor;
  amount: Minor;
}

export interface InvoiceTotals {
  lines: LineTotals[];
  /** Sum of line nets (after line discounts). */
  subtotal: Minor;
  lineDiscountTotal: Minor;
  invoiceDiscount: Minor;
  /** Amount excluding tax after all discounts. */
  netTotal: Minor;
  taxes: TaxLine[];
  taxTotal: Minor;
  total: Minor;
}

export type LineInput = Pick<LineItem, 'id' | 'quantity' | 'rate' | 'discount' | 'taxRateIds'>;
export type InvoiceCalcInput = Pick<Invoice, 'discount' | 'taxMode'>;

export function discountAmount(base: Minor, discount: Discount | null): Minor {
  if (!discount || !Number.isFinite(discount.value) || discount.value <= 0) return 0;
  if (discount.kind === 'percent') return Math.min(base, percentOf(base, Math.min(discount.value, 100)));
  return Math.min(base, roundHalfAway(discount.value));
}

/**
 * Invoice totals. Line discounts apply first, then the invoice discount is
 * allocated across lines in proportion to their net amount so every tax rate
 * gets the correct taxable base. With `taxMode: 'inclusive'` the entered prices
 * already contain tax and the tax portion is backed out per line.
 */
export function computeInvoiceTotals(invoice: InvoiceCalcInput, items: LineInput[], taxRates: TaxRate[]): InvoiceTotals {
  const taxById = new Map(taxRates.map((t) => [t.id, t]));
  const lines: LineTotals[] = items.map((li) => {
    const gross = mulRound(li.rate, li.quantity);
    const discount = discountAmount(gross, li.discount);
    return { id: li.id, gross, discount, net: gross - discount };
  });
  const subtotal = lines.reduce((s, l) => s + l.net, 0);
  const lineDiscountTotal = lines.reduce((s, l) => s + l.discount, 0);
  const invoiceDiscount = discountAmount(subtotal, invoice.discount);
  const allocated = allocate(invoiceDiscount, lines.map((l) => Math.max(0, l.net)));
  const afterDiscount = lines.map((l, i) => l.net - allocated[i]);

  const taxMap = new Map<string, TaxLine>();
  const addTax = (rateId: string, base: Minor, amount: Minor) => {
    const t = taxById.get(rateId);
    if (!t) return;
    const cur = taxMap.get(rateId) ?? { taxRateId: rateId, name: t.name, rate: t.rate, base: 0, amount: 0 };
    cur.base += base;
    cur.amount += amount;
    taxMap.set(rateId, cur);
  };

  let netTotal = 0;
  items.forEach((li, i) => {
    const lineAmount = afterDiscount[i];
    const rates = li.taxRateIds.map((id) => taxById.get(id)).filter((t): t is TaxRate => !!t);
    if (invoice.taxMode === 'exclusive' || rates.length === 0) {
      netTotal += lineAmount;
      if (invoice.taxMode === 'exclusive') for (const t of rates) addTax(t.id, lineAmount, 0);
      return;
    }
    const totalPct = rates.reduce((s, t) => s + t.rate, 0);
    const net = roundHalfAway(lineAmount / (1 + totalPct / 100));
    const taxPortion = lineAmount - net;
    netTotal += net;
    const parts = allocate(taxPortion, rates.map((t) => t.rate));
    rates.forEach((t, k) => addTax(t.id, net, parts[k]));
  });

  if (invoice.taxMode === 'exclusive') {
    // Compute exclusive tax on the aggregated base per rate (one rounding per rate).
    for (const tl of taxMap.values()) tl.amount = percentOf(tl.base, tl.rate);
  }
  const taxes = [...taxMap.values()].sort((a, b) => b.rate - a.rate);
  const taxTotal = taxes.reduce((s, t) => s + t.amount, 0);
  const total = netTotal + taxTotal;
  return { lines, subtotal, lineDiscountTotal, invoiceDiscount, netTotal, taxes, taxTotal, total };
}

export function sumPayments(payments: Pick<Payment, 'amount'>[]): Minor {
  return payments.reduce((s, p) => s + p.amount, 0);
}

/** Display status derived from stored status, payments and the due date. */
export function computeInvoiceStatus(
  invoice: Pick<Invoice, 'status' | 'dueDate'>,
  total: Minor,
  paid: Minor,
  today: ISODate,
): InvoiceStatus {
  if (invoice.status === 'void') return 'void';
  if (invoice.status === 'draft') return 'draft';
  if (total > 0 ? paid >= total : paid > 0 || total === 0) return 'paid';
  if (invoice.dueDate < today) return 'overdue';
  if (paid > 0) return 'partial';
  return 'sent';
}

export function daysOverdue(dueDate: ISODate, today: ISODate): number {
  return Math.max(0, daysBetween(dueDate, today));
}

export function dueDateFromTerms(issueDate: ISODate, terms: PaymentTerms): ISODate {
  return addDaysISO(issueDate, Math.max(0, terms.days));
}

export function termsLabel(terms: PaymentTerms): string {
  if (terms.kind === 'custom') return terms.days === 0 ? 'Due on receipt' : `Net ${terms.days}`;
  return `Net ${terms.days}`;
}

export function termsFromKind(kind: PaymentTerms['kind'], customDays = 45): PaymentTerms {
  switch (kind) {
    case 'net7':
      return { kind, days: 7 };
    case 'net15':
      return { kind, days: 15 };
    case 'net30':
      return { kind, days: 30 };
    case 'custom':
      return { kind, days: customDays };
  }
}

/**
 * Render an invoice number from a format string. Tokens: {YYYY}, {YY}, {MM},
 * {SEQ} or {SEQ:n} (zero padded to n digits).
 * Example: `INV-{YYYY}-{SEQ:4}` → `INV-2026-0042`.
 */
export function formatInvoiceNumber(format: string, seq: number, date: ISODate): string {
  const [y, m] = date.split('-');
  return format
    .replace(/\{YYYY\}/g, y)
    .replace(/\{YY\}/g, y.slice(2))
    .replace(/\{MM\}/g, m)
    .replace(/\{SEQ(?::(\d+))?\}/g, (_, pad: string | undefined) => String(seq).padStart(pad ? Number(pad) : 1, '0'));
}

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  partial: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
  void: 'Void',
};

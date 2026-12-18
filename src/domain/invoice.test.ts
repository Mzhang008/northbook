import { computeInvoiceStatus, computeInvoiceTotals, dueDateFromTerms, formatInvoiceNumber } from './invoice';
import type { TaxRate } from './types';

const taxes: TaxRate[] = [
  { id: 'vat19', name: 'VAT', rate: 19, archived: false },
  { id: 'vat7', name: 'VAT reduced', rate: 7, archived: false },
];

describe('invoice totals', () => {
  it('applies line discounts, invoice discount and exclusive taxes', () => {
    const t = computeInvoiceTotals({ discount: { kind: 'percent', value: 10 }, taxMode: 'exclusive' }, [
      { id: 'a', quantity: 10, rate: 15000, discount: { kind: 'percent', value: 20 }, taxRateIds: ['vat19'] }, // 1500 − 300 = 1200
      { id: 'b', quantity: 1, rate: 80000, discount: null, taxRateIds: ['vat7'] }, // 800
    ], taxes);
    expect(t.subtotal).toBe(200000);
    expect(t.lineDiscountTotal).toBe(30000);
    expect(t.invoiceDiscount).toBe(20000);
    expect(t.netTotal).toBe(180000);
    // invoice discount allocated 60/40 → bases 1080 and 720
    expect(t.taxes.find((x) => x.taxRateId === 'vat19')).toMatchObject({ base: 108000, amount: 20520 });
    expect(t.taxes.find((x) => x.taxRateId === 'vat7')).toMatchObject({ base: 72000, amount: 5040 });
    expect(t.taxTotal).toBe(25560);
    expect(t.total).toBe(205560);
  });

  it('handles fixed discounts and multiple taxes on a line', () => {
    const t = computeInvoiceTotals({ discount: { kind: 'fixed', value: 5000 }, taxMode: 'exclusive' }, [
      { id: 'a', quantity: 2, rate: 50000, discount: { kind: 'fixed', value: 10000 }, taxRateIds: ['vat19', 'vat7'] },
    ], taxes);
    expect(t.netTotal).toBe(85000);
    expect(t.taxTotal).toBe(16150 + 5950);
    expect(t.total).toBe(107100);
  });

  it('backs tax out of tax-inclusive prices', () => {
    const t = computeInvoiceTotals({ discount: null, taxMode: 'inclusive' }, [{ id: 'a', quantity: 1, rate: 11900, discount: null, taxRateIds: ['vat19'] }], taxes);
    expect(t.total).toBe(11900);
    expect(t.netTotal).toBe(10000);
    expect(t.taxTotal).toBe(1900);
  });

  it('never discounts below zero', () => {
    const t = computeInvoiceTotals({ discount: { kind: 'fixed', value: 999999 }, taxMode: 'exclusive' }, [{ id: 'a', quantity: 1, rate: 1000, discount: { kind: 'percent', value: 150 }, taxRateIds: [] }], taxes);
    expect(t.total).toBe(0);
  });

  it('works with JPY (no minor units) and fractional quantities', () => {
    const t = computeInvoiceTotals({ discount: null, taxMode: 'exclusive' }, [{ id: 'a', quantity: 2.5, rate: 18500, discount: null, taxRateIds: [] }], taxes);
    expect(t.total).toBe(46250);
  });
});

describe('invoice status & numbering', () => {
  it('derives status from payments and due date', () => {
    const inv = { status: 'sent' as const, dueDate: '2026-03-01' };
    expect(computeInvoiceStatus(inv, 1000, 0, '2026-02-01')).toBe('sent');
    expect(computeInvoiceStatus(inv, 1000, 400, '2026-02-01')).toBe('partial');
    expect(computeInvoiceStatus(inv, 1000, 400, '2026-03-02')).toBe('overdue');
    expect(computeInvoiceStatus(inv, 1000, 1000, '2026-03-02')).toBe('paid');
    expect(computeInvoiceStatus({ ...inv, status: 'draft' }, 1000, 0, '2026-04-01')).toBe('draft');
    expect(computeInvoiceStatus({ ...inv, status: 'void' }, 1000, 0, '2026-04-01')).toBe('void');
    expect(computeInvoiceStatus(inv, 1000, 0, '2026-03-01')).toBe('sent'); // due today is not overdue
  });

  it('formats configurable numbers', () => {
    expect(formatInvoiceNumber('INV-{YYYY}-{SEQ:4}', 42, '2026-05-01')).toBe('INV-2026-0042');
    expect(formatInvoiceNumber('{YY}{MM}-{SEQ}', 7, '2026-05-01')).toBe('2605-7');
  });

  it('sets the due date from payment terms', () => {
    expect(dueDateFromTerms('2026-01-20', { kind: 'net15', days: 15 })).toBe('2026-02-04');
    expect(dueDateFromTerms('2026-12-20', { kind: 'net30', days: 30 })).toBe('2027-01-19');
  });
});

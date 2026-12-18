import type { BusinessProfile, Category, TaxRate } from '@/domain/types';
import { nowISO } from '@/lib/id';

export function defaultProfile(): BusinessProfile {
  const now = nowISO();
  return {
    id: 'profile',
    name: 'My Business',
    legalName: '',
    email: '',
    phone: '',
    website: '',
    address: '',
    country: 'US',
    taxId: '',
    logoDataUrl: null,
    paymentDetails: '',
    baseCurrency: 'USD',
    locale: 'en-US',
    fiscalYearStartMonth: 1,
    invoiceNumberFormat: 'INV-{YYYY}-{SEQ:4}',
    nextInvoiceSequence: 1,
    defaultPaymentTerms: { kind: 'net30', days: 30 },
    defaultInvoiceNotes: 'Thank you for your business.',
    defaultInvoiceTerms: 'Payment is due within the stated terms. Late payments may incur a fee of 1.5% per month.',
    reverseChargeNote: 'Reverse charge: VAT to be accounted for by the recipient under Article 196 of Council Directive 2006/112/EC.',
    incomeTaxReservePct: 25,
    accountingBasis: 'accrual',
    theme: 'dark',
    notificationPrefs: { overdueInvoices: true, renewals: true, trials: true, budgets: true, goals: true, renewalLeadDays: 7 },
    demoLoaded: false,
    createdAt: now,
    updatedAt: now,
  };
}

export const DEFAULT_CATEGORIES: Omit<Category, 'archived' | 'kind'>[] = [
  { id: 'cat-software', name: 'Software & SaaS', color: '#7c7cf5' },
  { id: 'cat-hardware', name: 'Hardware & equipment', color: '#2dc8b9' },
  { id: 'cat-office', name: 'Office & coworking', color: '#f59e50' },
  { id: 'cat-travel', name: 'Travel', color: '#ec6eaa' },
  { id: 'cat-meals', name: 'Meals & entertainment', color: '#a3c846' },
  { id: 'cat-marketing', name: 'Marketing & ads', color: '#60a5fa' },
  { id: 'cat-professional', name: 'Professional services', color: '#be8cf5' },
  { id: 'cat-education', name: 'Education & books', color: '#d2af64' },
  { id: 'cat-telecom', name: 'Phone & internet', color: '#4fb39a' },
  { id: 'cat-insurance', name: 'Insurance', color: '#e08a6b' },
  { id: 'cat-banking', name: 'Bank & payment fees', color: '#9aa3b5' },
  { id: 'cat-other', name: 'Other', color: '#8b8b96' },
];

export function defaultCategories(): Category[] {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c, kind: 'expense', archived: false }));
}

export function defaultTaxRates(): TaxRate[] {
  return [
    { id: 'tax-vat-de', name: 'VAT DE', rate: 19, archived: false },
    { id: 'tax-vat-uk', name: 'VAT UK', rate: 20, archived: false },
    { id: 'tax-gst-ca', name: 'GST', rate: 5, archived: false },
    { id: 'tax-gst-au', name: 'GST AU', rate: 10, archived: false },
    { id: 'tax-sales', name: 'Sales tax', rate: 8.25, archived: false },
  ];
}

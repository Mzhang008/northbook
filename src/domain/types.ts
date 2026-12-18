/**
 * Northbook data model. Monetary values are integers in the currency's minor unit
 * (cents for USD, yen for JPY). Dates are ISO `yyyy-MM-dd` strings, timestamps
 * are ISO date-time strings. Derived values (totals, balances, statuses, aging)
 * are never stored; see `domain/invoice.ts` and friends.
 */

export type ID = string;
export type ISODate = string; // yyyy-MM-dd
export type ISODateTime = string;
export type CurrencyCode = string; // ISO 4217
export type Minor = number; // integer amount in minor units

export interface Timestamps {
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type PaymentTermsKind = 'net7' | 'net15' | 'net30' | 'custom';
export interface PaymentTerms {
  kind: PaymentTermsKind;
  days: number;
}

export interface BusinessProfile extends Timestamps {
  id: 'profile';
  name: string;
  legalName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  country: string;
  taxId: string;
  logoDataUrl: string | null;
  paymentDetails: string;
  baseCurrency: CurrencyCode;
  locale: string;
  fiscalYearStartMonth: number; // 1-12
  invoiceNumberFormat: string; // e.g. INV-{YYYY}-{SEQ:4}
  nextInvoiceSequence: number;
  defaultPaymentTerms: PaymentTerms;
  defaultInvoiceNotes: string;
  defaultInvoiceTerms: string;
  reverseChargeNote: string;
  incomeTaxReservePct: number; // 0-100
  accountingBasis: 'accrual' | 'cash';
  theme: 'dark' | 'light' | 'system';
  notificationPrefs: NotificationPrefs;
  demoLoaded: boolean;
}

export interface NotificationPrefs {
  overdueInvoices: boolean;
  renewals: boolean;
  trials: boolean;
  budgets: boolean;
  goals: boolean;
  renewalLeadDays: number;
}

export interface Client extends Timestamps {
  id: ID;
  name: string;
  company: string;
  email: string;
  phone: string;
  country: string; // ISO 3166 alpha-2
  address: string;
  currency: CurrencyCode;
  taxId: string;
  paymentTerms: PaymentTerms;
  defaultRate: Minor;
  tags: string[];
  notes: string;
  isBusiness: boolean;
}

export interface Contact extends Timestamps {
  id: ID;
  clientId: ID;
  name: string;
  email: string;
  phone: string;
  role: string;
  isPrimary: boolean;
}

export type InvoiceStoredStatus = 'draft' | 'sent' | 'void';
export type InvoiceStatus = 'draft' | 'sent' | 'partial' | 'paid' | 'overdue' | 'void';
export type DiscountKind = 'percent' | 'fixed';
export interface Discount {
  kind: DiscountKind;
  value: number; // percent (0-100, may have decimals) or minor units
}

export interface Invoice extends Timestamps {
  id: ID;
  number: string;
  clientId: ID;
  currency: CurrencyCode;
  issueDate: ISODate;
  dueDate: ISODate;
  status: InvoiceStoredStatus;
  sentAt: ISODateTime | null;
  discount: Discount | null; // invoice-level discount applied after line discounts
  taxMode: 'exclusive' | 'inclusive';
  notes: string;
  terms: string;
  reverseCharge: boolean;
  /** Rate from invoice currency to `baseCurrency` on the issue date. */
  fxRate: number;
  baseCurrency: CurrencyCode;
  recurringRuleId: ID | null;
  /** Idempotency key for generated invoices (recurring). Unique. */
  sourceKey: string | null;
}

export interface LineItem {
  id: ID;
  invoiceId: ID;
  position: number;
  description: string;
  quantity: number;
  unit: string;
  rate: Minor;
  discount: Discount | null;
  taxRateIds: ID[];
  expenseId: ID | null; // billable expense pulled into the invoice
}

export type PaymentMethod = 'bank_transfer' | 'card' | 'paypal' | 'stripe' | 'cash' | 'check' | 'wise' | 'other';

export interface Payment extends Timestamps {
  id: ID;
  invoiceId: ID;
  date: ISODate;
  amount: Minor; // invoice currency
  method: PaymentMethod;
  fees: Minor; // invoice currency
  fxRate: number; // invoice currency -> base on payment date
  baseCurrency: CurrencyCode;
  reference: string;
  notes: string;
}

export interface Expense extends Timestamps {
  id: ID;
  date: ISODate;
  vendor: string;
  amount: Minor;
  currency: CurrencyCode;
  fxRate: number;
  baseCurrency: CurrencyCode;
  baseAmount: Minor;
  categoryId: ID;
  paymentMethod: PaymentMethod;
  taxDeductible: boolean;
  notes: string;
  attachmentId: ID | null;
  billable: boolean;
  billableClientId: ID | null;
  invoicedLineItemId: ID | null;
  recurringRuleId: ID | null;
  subscriptionId: ID | null;
  sourceKey: string | null;
}

export interface Category {
  id: ID;
  name: string;
  color: string; // css color
  kind: 'expense';
  archived: boolean;
}

export interface Budget extends Timestamps {
  id: ID;
  categoryId: ID;
  monthlyLimit: Minor; // base currency at time of save
  currency: CurrencyCode;
}

export type SubscriptionStatus = 'trial' | 'active' | 'paused' | 'cancelled';
export type BillingCycle = 'monthly' | 'annual' | 'custom';

export interface Subscription extends Timestamps {
  id: ID;
  name: string;
  vendor: string;
  cost: Minor;
  currency: CurrencyCode;
  billingCycle: BillingCycle;
  customIntervalMonths: number; // used when billingCycle === 'custom'
  nextRenewal: ISODate;
  categoryId: ID;
  paymentMethod: PaymentMethod;
  trialEndDate: ISODate | null;
  status: SubscriptionStatus;
  reviewForCancellation: boolean;
  notes: string;
  startedAt: ISODate;
}

export type GoalType = 'revenue' | 'savings' | 'tax_reserve' | 'debt_payoff' | 'spending_cap';

export interface Goal extends Timestamps {
  id: ID;
  name: string;
  type: GoalType;
  target: Minor;
  currency: CurrencyCode;
  startDate: ISODate;
  deadline: ISODate;
  /** For spending caps: optional category filter. */
  categoryId: ID | null;
  /** Revenue/spending goals can be computed from data; others use contributions. */
  tracking: 'auto' | 'manual';
  archived: boolean;
  notes: string;
}

export interface GoalContribution extends Timestamps {
  id: ID;
  goalId: ID;
  date: ISODate;
  amount: Minor; // goal currency, may be negative for withdrawals
  note: string;
}

export interface TaxRate {
  id: ID;
  name: string;
  rate: number; // percent, e.g. 20 or 7.5
  archived: boolean;
}

export type RateSource = 'seed' | 'api' | 'manual';
/** A rate snapshot: 1 USD = rates[code] units. Stored per day per source. */
export interface ExchangeRate {
  id: string; // `${date}:${source}`
  date: ISODate;
  source: RateSource;
  rates: Record<CurrencyCode, number>;
  fetchedAt: ISODateTime;
}

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export interface RecurringRule extends Timestamps {
  id: ID;
  kind: 'invoice' | 'expense';
  /** Invoice or expense used as the template for generated copies. */
  templateId: ID;
  frequency: Frequency;
  startDate: ISODate;
  nextRunDate: ISODate;
  endDate: ISODate | null;
  active: boolean;
  lastRunAt: ISODateTime | null;
}

export interface Attachment {
  id: ID;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  createdAt: ISODateTime;
}

export type EntityType = 'client' | 'invoice' | 'payment' | 'expense' | 'subscription' | 'goal' | 'budget' | 'settings' | 'system';
export interface ActivityLog {
  id: ID;
  at: ISODateTime;
  entityType: EntityType;
  entityId: ID | null;
  clientId: ID | null;
  action: string; // created, updated, deleted, sent, paid, ...
  message: string;
}

export interface NotificationState {
  key: string;
  readAt: ISODateTime | null;
  dismissedAt: ISODateTime | null;
}

export interface AppSetting {
  key: string;
  value: string;
}

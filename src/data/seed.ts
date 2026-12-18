import { db, ALL_TABLES } from './db';
import { defaultCategories, defaultProfile, defaultTaxRates } from './defaults';
import { invalidateRates } from './rates';
import { buildRateIndex, getRate, REFERENCE_USD_RATES } from '@/domain/fx';
import { addDaysISO, toISODate, parseISO } from '@/domain/dates';
import { addMonthsAnchored } from '@/domain/recurrence';
import { convertMinor, toMinor } from '@/domain/money';
import { formatInvoiceNumber, computeInvoiceTotals } from '@/domain/invoice';
import { newId, nowISO } from '@/lib/id';
import type {
  ActivityLog,
  Budget,
  Client,
  Contact,
  ExchangeRate,
  Expense,
  Goal,
  GoalContribution,
  Invoice,
  LineItem,
  Payment,
  PaymentMethod,
  RecurringRule,
  Subscription,
} from '@/domain/types';

/** Deterministic PRNG so demo data looks the same every time. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedRates(today: string, days = 420): ExchangeRate[] {
  const rows: ExchangeRate[] = [];
  const codes = Object.keys(REFERENCE_USD_RATES).filter((c) => c !== 'USD');
  const fetchedAt = nowISO();
  for (let i = days; i >= 0; i--) {
    const date = addDaysISO(today, -i);
    const dow = parseISO(date).getDay();
    if (dow === 0 || dow === 6) continue; // ECB publishes on business days
    const rates: Record<string, number> = { USD: 1 };
    codes.forEach((code, k) => {
      const t = days - i;
      const drift = 0.035 * Math.sin((2 * Math.PI * t) / (160 + k * 17) + k) + 0.012 * Math.sin((2 * Math.PI * t) / 23 + k * 2);
      rates[code] = Number((REFERENCE_USD_RATES[code] * (1 + drift)).toPrecision(6));
    });
    rows.push({ id: `${date}:seed`, date, source: 'seed', rates, fetchedAt });
  }
  return rows;
}

interface ClientSeed {
  name: string;
  company: string;
  country: string;
  currency: string;
  address: string;
  taxId: string;
  terms: number;
  rate: number; // major units per hour
  tags: string[];
  contact: [string, string, string];
  taxIds: string[];
  reverseCharge: boolean;
  monthlyHours: [number, number];
  every: number; // invoice every n months
  notes: string;
}

const CLIENTS: ClientSeed[] = [
  { name: 'Northwind Labs', company: 'Northwind Labs Inc.', country: 'US', currency: 'USD', address: '410 Townsend St, Suite 300\nSan Francisco, CA 94107\nUnited States', taxId: '84-2918374', terms: 30, rate: 165, tags: ['retainer', 'product'], contact: ['Maya Chen', 'maya@northwindlabs.com', 'Head of Product'], taxIds: [], reverseCharge: false, monthlyHours: [40, 40], every: 1, notes: 'Monthly product design retainer. Invoices go out on the 1st.' },
  { name: 'Brightline Media', company: 'Brightline Media LLC', country: 'US', currency: 'USD', address: '88 Wythe Ave\nBrooklyn, NY 11249\nUnited States', taxId: '47-1188203', terms: 15, rate: 140, tags: ['agency'], contact: ['Jordan Ellis', 'jordan@brightline.media', 'Creative Director'], taxIds: ['tax-sales'], reverseCharge: false, monthlyHours: [18, 36], every: 1, notes: 'Agency partner. Usually pays a few days late.' },
  { name: 'Hargreaves & Cole', company: 'Hargreaves & Cole Ltd', country: 'GB', currency: 'GBP', address: '21 Shoreditch High St\nLondon E1 6PJ\nUnited Kingdom', taxId: 'GB 284 1937 22', terms: 30, rate: 110, tags: ['fintech', 'enterprise'], contact: ['Oliver Hargreaves', 'oliver@hargreavescole.co.uk', 'Managing Partner'], taxIds: [], reverseCharge: true, monthlyHours: [20, 45], every: 2, notes: 'B2B client, reverse charge applies.' },
  { name: 'Kestrel Analytics', company: 'Kestrel Analytics GmbH', country: 'DE', currency: 'EUR', address: 'Torstraße 109\n10119 Berlin\nGermany', taxId: 'DE 312 847 559', terms: 30, rate: 125, tags: ['data', 'enterprise'], contact: ['Lena Vogel', 'lena.vogel@kestrel-analytics.de', 'VP Engineering'], taxIds: [], reverseCharge: true, monthlyHours: [25, 50], every: 1, notes: 'EU B2B, reverse charge. Purchase order number required on every invoice.' },
  { name: 'Fischer Bau', company: 'Fischer Bau AG', country: 'DE', currency: 'EUR', address: 'Leopoldstraße 28\n80802 München\nGermany', taxId: 'DE 129 384 771', terms: 15, rate: 120, tags: ['construction'], contact: ['Stefan Fischer', 's.fischer@fischerbau.de', 'COO'], taxIds: ['tax-vat-de'], reverseCharge: false, monthlyHours: [10, 30], every: 3, notes: 'Quarterly workshops.' },
  { name: 'Sakura Digital', company: 'Sakura Digital K.K.', country: 'JP', currency: 'JPY', address: '2-11-3 Jingumae, Shibuya-ku\nTokyo 150-0001\nJapan', taxId: 'T8010401123456', terms: 30, rate: 18500, tags: ['mobile', 'apac'], contact: ['Haruki Tanaka', 'h.tanaka@sakuradigital.jp', 'Product Lead'], taxIds: [], reverseCharge: false, monthlyHours: [20, 40], every: 2, notes: 'Pays by wire, bank fees deducted on receipt.' },
  { name: 'Maple & Pine Studio', company: 'Maple & Pine Studio Inc.', country: 'CA', currency: 'CAD', address: '1255 Rue Peel\nMontréal, QC H3B 2T9\nCanada', taxId: 'BN 74321 8899 RT0001', terms: 30, rate: 150, tags: ['studio'], contact: ['Chloé Tremblay', 'chloe@mapleandpine.ca', 'Founder'], taxIds: ['tax-gst-ca'], reverseCharge: false, monthlyHours: [12, 28], every: 1, notes: '' },
  { name: 'Coral Coast Ventures', company: 'Coral Coast Ventures Pty Ltd', country: 'AU', currency: 'AUD', address: 'Level 4, 60 Martin Pl\nSydney NSW 2000\nAustralia', taxId: 'ABN 51 824 753 556', terms: 7, rate: 175, tags: ['startup', 'apac'], contact: ['Liam Walsh', 'liam@coralcoast.vc', 'Partner'], taxIds: [], reverseCharge: false, monthlyHours: [8, 24], every: 2, notes: 'Short engagements. Net 7.' },
];

const DESCRIPTIONS = ['Product design', 'Design system work', 'UX research & testing', 'Frontend implementation', 'Discovery workshop', 'Prototype iteration', 'Design review & QA', 'Strategy consulting'];
const METHODS: PaymentMethod[] = ['bank_transfer', 'wise', 'stripe', 'paypal', 'bank_transfer'];

export interface SeedSummary {
  clients: number;
  invoices: number;
  expenses: number;
  subscriptions: number;
  goals: number;
}

/** Replace all data with a realistic year of activity ending `today`. */
export async function loadDemoData(today = toISODate(new Date())): Promise<SeedSummary> {
  const rnd = mulberry32(20261214);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const now = nowISO();
  const stamp = { createdAt: now, updatedAt: now };

  const rates = seedRates(today);
  const index = buildRateIndex(rates);
  const rate = (from: string, date: string) => getRate(index, from, 'USD', date) ?? 1;

  const profile = {
    ...defaultProfile(),
    name: 'Alex Rivera Design',
    legalName: 'Alex Rivera Design LLC',
    email: 'hello@alexrivera.design',
    phone: '+1 (512) 555-0147',
    website: 'alexrivera.design',
    address: '1100 Congress Ave, Suite 210\nAustin, TX 78701\nUnited States',
    country: 'US',
    taxId: 'EIN 88-1234567',
    paymentDetails: 'Bank: First Republic Bank · Routing 321081669 · Account 0042 8812 19\nSWIFT: FRBBUS6S · Wise and Stripe links on request',
    demoLoaded: true,
  };
  const categories = defaultCategories();
  const taxRates = defaultTaxRates();

  const clients: Client[] = [];
  const contacts: Contact[] = [];
  const invoices: Invoice[] = [];
  const lineItems: LineItem[] = [];
  const payments: Payment[] = [];
  const expenses: Expense[] = [];
  const activity: ActivityLog[] = [];
  const rules: RecurringRule[] = [];

  const startMonth = addMonthsAnchored(today.slice(0, 7) + '-01', -11, 1);
  let seq = 1;
  const fmt = profile.invoiceNumberFormat;

  CLIENTS.forEach((c, ci) => {
    const id = `client-${ci + 1}`;
    const createdAt = new Date(parseISO(startMonth).getTime() - 86400000 * (30 + ci * 3)).toISOString();
    clients.push({
      id,
      name: c.name,
      company: c.company,
      email: c.contact[1],
      phone: '',
      country: c.country,
      address: c.address,
      currency: c.currency,
      taxId: c.taxId,
      paymentTerms: { kind: c.terms === 7 ? 'net7' : c.terms === 15 ? 'net15' : c.terms === 30 ? 'net30' : 'custom', days: c.terms },
      defaultRate: toMinor(c.rate, c.currency),
      tags: c.tags,
      notes: c.notes,
      isBusiness: true,
      createdAt,
      updatedAt: createdAt,
    });
    contacts.push({ id: `contact-${ci + 1}`, clientId: id, name: c.contact[0], email: c.contact[1], phone: '', role: c.contact[2], isPrimary: true, createdAt, updatedAt: createdAt });
  });

  // Invoices: walk month by month so numbers increase with dates.
  const retainerRuleId = 'rule-northwind-retainer';
  for (let m = 0; m < 12; m++) {
    const monthStart = addMonthsAnchored(startMonth, m, 1);
    CLIENTS.forEach((c, ci) => {
      if ((m + ci) % c.every !== 0) return;
      const clientId = `client-${ci + 1}`;
      const isRetainer = ci === 0;
      const issueDate = isRetainer ? monthStart : addDaysISO(monthStart, Math.floor(between(2, 25)));
      if (issueDate > today) return;
      const id = newId();
      const hours = Math.round(between(c.monthlyHours[0], c.monthlyHours[1]));
      const rateMinor = toMinor(c.rate, c.currency);
      const lines: LineItem[] = [
        { id: newId(), invoiceId: id, position: 0, description: isRetainer ? 'Product design retainer' : pick(DESCRIPTIONS), quantity: hours, unit: 'hours', rate: rateMinor, discount: null, taxRateIds: c.taxIds, expenseId: null },
      ];
      if (rnd() < 0.45) {
        lines.push({ id: newId(), invoiceId: id, position: 1, description: pick(DESCRIPTIONS), quantity: Math.round(between(4, 12)), unit: 'hours', rate: rateMinor, discount: rnd() < 0.4 ? { kind: 'percent', value: 10 } : null, taxRateIds: c.taxIds, expenseId: null });
      }
      if (ci === 1 && rnd() < 0.5) {
        lines.push({ id: newId(), invoiceId: id, position: lines.length, description: 'Stock asset license', quantity: 1, unit: 'item', rate: toMinor(between(150, 400), 'USD'), discount: null, taxRateIds: ['tax-sales'], expenseId: null });
      }
      const terms = c.terms;
      const dueDate = addDaysISO(issueDate, terms);
      const ageDays = (parseISO(today).getTime() - parseISO(issueDate).getTime()) / 86400000;
      let status: Invoice['status'] = 'sent';
      // Mix of outcomes: current month drafts, recent unpaid, a few overdue, some partial, one void.
      let payPlan: 'full' | 'partial' | 'none' = 'full';
      if (ageDays < 8 && !isRetainer && rnd() < 0.5) {
        status = 'draft';
        payPlan = 'none';
      } else if (ageDays < terms + 3) payPlan = rnd() < 0.35 ? 'full' : 'none';
      else if (ageDays < 120 && (ci === 1 || ci === 5) && rnd() < 0.6) payPlan = rnd() < 0.5 ? 'partial' : 'none';
      else if (ci === 7 && m === 9) payPlan = 'none';
      const invoice: Invoice = {
        id,
        number: formatInvoiceNumber(fmt, seq++, issueDate),
        clientId,
        currency: c.currency,
        issueDate,
        dueDate,
        status,
        sentAt: status === 'sent' ? `${issueDate}T15:00:00.000Z` : null,
        discount: ci === 2 && m % 4 === 1 ? { kind: 'percent', value: 5 } : null,
        taxMode: 'exclusive',
        notes: isRetainer ? 'Retainer covers up to 40 hours of design work per month.' : profile.defaultInvoiceNotes,
        terms: profile.defaultInvoiceTerms,
        reverseCharge: c.reverseCharge,
        fxRate: rate(c.currency, issueDate),
        baseCurrency: 'USD',
        recurringRuleId: isRetainer ? retainerRuleId : null,
        sourceKey: isRetainer && m > 0 ? `rule:${retainerRuleId}:${issueDate}` : null,
        createdAt: `${issueDate}T14:00:00.000Z`,
        updatedAt: `${issueDate}T14:00:00.000Z`,
      };
      if (ci === 6 && m === 4) invoice.status = 'void';
      invoices.push(invoice);
      lineItems.push(...lines);
      const totals = computeInvoiceTotals(invoice, lines, taxRates);
      activity.push({ id: newId(), at: invoice.createdAt, entityType: 'invoice', entityId: id, clientId, action: 'created', message: `Created invoice ${invoice.number} for ${c.name}` });
      if (invoice.status === 'void' || invoice.status === 'draft') return;
      const lateness = ci === 1 ? between(3, 20) : ci === 5 ? between(5, 25) : between(-10, 6);
      const payDate = addDaysISO(dueDate, Math.round(lateness));
      if (payPlan === 'none' || payDate > today) return;
      const fees = c.currency === 'JPY' ? toMinor(2500, 'JPY') : Math.round(totals.total * 0.004);
      if (payPlan === 'partial') {
        const part = Math.round(totals.total * 0.5);
        payments.push({ id: newId(), invoiceId: id, date: payDate, amount: part, method: 'bank_transfer', fees, fxRate: rate(c.currency, payDate), baseCurrency: 'USD', reference: 'Partial', notes: 'First instalment', ...stamp });
      } else {
        payments.push({ id: newId(), invoiceId: id, date: payDate, amount: totals.total, method: pick(METHODS), fees, fxRate: rate(c.currency, payDate), baseCurrency: 'USD', reference: '', notes: '', ...stamp });
      }
      activity.push({ id: newId(), at: `${payDate}T16:30:00.000Z`, entityType: 'payment', entityId: id, clientId, action: 'created', message: `Payment received on ${invoice.number}` });
    });
  }

  // Make sure one open invoice that is not yet due has a partial payment.
  const notDue = invoices.filter((i) => i.status === 'sent' && i.dueDate >= today && i.currency !== 'JPY' && !payments.some((p) => p.invoiceId === i.id));
  const partialTarget = notDue[0];
  if (partialTarget) {
    const lines = lineItems.filter((l) => l.invoiceId === partialTarget.id);
    const total = computeInvoiceTotals(partialTarget, lines, taxRates).total;
    const date = addDaysISO(partialTarget.issueDate, 3) > today ? today : addDaysISO(partialTarget.issueDate, 3);
    payments.push({ id: newId(), invoiceId: partialTarget.id, date, amount: Math.round(total * 0.4), method: 'wise', fees: 0, fxRate: rate(partialTarget.currency, date), baseCurrency: 'USD', reference: 'Deposit', notes: '40% deposit', ...stamp });
  }

  // Retainer recurrence rule (template = first retainer invoice).
  const firstRetainer = invoices.find((i) => i.recurringRuleId === retainerRuleId);
  if (firstRetainer) {
    const lastRetainer = [...invoices].reverse().find((i) => i.recurringRuleId === retainerRuleId) ?? firstRetainer;
    firstRetainer.sourceKey = `rule:${retainerRuleId}:${firstRetainer.issueDate}`;
    rules.push({ id: retainerRuleId, kind: 'invoice', templateId: firstRetainer.id, frequency: 'monthly', startDate: firstRetainer.issueDate, nextRunDate: addMonthsAnchored(lastRetainer.issueDate, 1, 1), endDate: null, active: true, lastRunAt: now, ...stamp });
  }

  // Expenses
  const addExpense = (date: string, vendor: string, major: number, currency: string, categoryId: string, extra: Partial<Expense> = {}) => {
    if (date > today) return;
    const amount = toMinor(major, currency);
    const fx = rate(currency, date);
    expenses.push({
      id: newId(),
      date,
      vendor,
      amount,
      currency,
      fxRate: fx,
      baseCurrency: 'USD',
      baseAmount: convertMinor(amount, currency, 'USD', fx),
      categoryId,
      paymentMethod: 'card',
      taxDeductible: true,
      notes: '',
      attachmentId: null,
      billable: false,
      billableClientId: null,
      invoicedLineItemId: null,
      recurringRuleId: null,
      subscriptionId: null,
      sourceKey: null,
      createdAt: `${date}T12:00:00.000Z`,
      updatedAt: `${date}T12:00:00.000Z`,
      ...extra,
    });
  };

  const coworkRuleId = 'rule-cowork';
  for (let m = 0; m < 12; m++) {
    const ms = addMonthsAnchored(startMonth, m, 1);
    if (ms > today) break;
    addExpense(ms, 'Capital Factory Coworking', 450, 'USD', 'cat-office', { paymentMethod: 'bank_transfer', recurringRuleId: coworkRuleId, sourceKey: `rule:${coworkRuleId}:${ms}`, notes: 'Dedicated desk' });
    const d = (n: number) => addDaysISO(ms, n);
    addExpense(d(4), 'Verizon Business', between(85, 95), 'USD', 'cat-telecom');
    addExpense(d(6), 'Google Fiber', 70, 'USD', 'cat-telecom', { paymentMethod: 'bank_transfer' });
    addExpense(d(9), 'Hiscox', 62.5, 'USD', 'cat-insurance', { notes: 'Professional liability insurance' });
    addExpense(d(2), 'Blue Cross Blue Shield', 640, 'USD', 'cat-insurance', { paymentMethod: 'bank_transfer', taxDeductible: true, notes: 'Self-employed health insurance' });
    addExpense(d(24), 'Priya Nair', between(2400, 4800), 'USD', 'cat-professional', { paymentMethod: 'wise', notes: 'Subcontracted frontend development' });
    if (m % 2 === 1) addExpense(d(18), 'Tomasz Kowalski', between(900, 1800), 'EUR', 'cat-professional', { paymentMethod: 'wise', notes: 'Illustration and motion design' });
    for (let k = 0; k < 4; k++) addExpense(d(Math.floor(between(1, 27))), pick(['Torchy’s Tacos', 'Odd Duck', 'Uchi', 'Jo’s Coffee', 'Franklin Barbecue', 'Epoch Coffee']), between(14, 95), 'USD', 'cat-meals', { taxDeductible: rnd() < 0.7, notes: k === 0 ? 'Client lunch' : '' });
    if (rnd() < 0.7) addExpense(d(Math.floor(between(1, 27))), pick(['Amazon', 'B&H Photo', 'Best Buy']), between(25, 220), 'USD', 'cat-hardware');
    if (m % 3 === 1) addExpense(d(12), 'LinkedIn Ads', between(180, 420), 'USD', 'cat-marketing');
    if (m % 2 === 0) addExpense(d(15), pick(['O’Reilly', 'Udemy', 'Smashing Magazine', 'Interaction Design Foundation']), between(19, 180), 'USD', 'cat-education');
    if (m % 3 === 2) addExpense(d(20), 'Bench Accounting', 249, 'USD', 'cat-professional', { paymentMethod: 'card', notes: 'Quarterly bookkeeping' });
    addExpense(d(Math.floor(between(1, 27))), 'Wise', between(6, 18), 'USD', 'cat-banking', { taxDeductible: true, notes: 'Conversion fees' });
  }
  // Trips with foreign-currency expenses
  const trips: [number, string, string, string][] = [
    [2, 'Berlin', 'EUR', 'Kestrel Analytics'],
    [5, 'London', 'GBP', 'Hargreaves & Cole'],
    [8, 'Tokyo', 'JPY', 'Sakura Digital'],
    [10, 'Montréal', 'CAD', 'Maple & Pine Studio'],
  ];
  for (const [m, city, cur, client] of trips) {
    const s = addDaysISO(addMonthsAnchored(startMonth, m, 1), 10);
    if (s > today) continue;
    const scale = cur === 'JPY' ? 150 : 1;
    const billableClientId = `client-${CLIENTS.findIndex((c) => c.name === client) + 1}`;
    addExpense(addDaysISO(s, -14), cur === 'JPY' ? 'ANA' : cur === 'GBP' ? 'British Airways' : cur === 'CAD' ? 'Air Canada' : 'Lufthansa', between(650, 1400), 'USD', 'cat-travel', { notes: `Flight to ${city}`, billable: true, billableClientId, invoicedLineItemId: m < 8 ? 'invoiced' : null });
    addExpense(s, `Hotel ${city}`, between(140, 220) * 3 * scale, cur, 'cat-travel', { notes: `3 nights, ${client} on-site`, billable: m >= 8, billableClientId: m >= 8 ? billableClientId : null });
    addExpense(addDaysISO(s, 1), `${city} transit`, between(20, 60) * scale, cur, 'cat-travel');
    addExpense(addDaysISO(s, 2), `Dinner in ${city}`, between(60, 140) * scale, cur, 'cat-meals', { notes: `Team dinner with ${client}` });
  }
  rules.push({ id: coworkRuleId, kind: 'expense', templateId: expenses.find((e) => e.recurringRuleId === coworkRuleId)?.id ?? '', frequency: 'monthly', startDate: startMonth, nextRunDate: addMonthsAnchored(startMonth, 12, 1), endDate: null, active: true, lastRunAt: now, ...stamp });
  // The seeded "invoiced" marker is not a real line item id; clear it but keep the expense non-billable.
  for (const e of expenses) if (e.invoicedLineItemId === 'invoiced') Object.assign(e, { invoicedLineItemId: null, billable: false, billableClientId: null });

  // Subscriptions + their past renewals as expenses.
  const subs: [string, string, number, string, Subscription['billingCycle'], string, Subscription['status'], number, boolean][] = [
    ['Figma Professional', 'Figma', 15, 'USD', 'monthly', 'cat-software', 'active', 3, false],
    ['Adobe Creative Cloud', 'Adobe', 59.99, 'USD', 'monthly', 'cat-software', 'active', 11, true],
    ['Google Workspace', 'Google', 14, 'USD', 'monthly', 'cat-software', 'active', 1, false],
    ['Notion Plus', 'Notion', 120, 'USD', 'annual', 'cat-software', 'active', 21, false],
    ['GitHub Team', 'GitHub', 4, 'USD', 'monthly', 'cat-software', 'active', 7, false],
    ['1Password Teams', '1Password', 19.95, 'USD', 'monthly', 'cat-software', 'active', 14, false],
    ['Slack Pro', 'Slack', 8.75, 'USD', 'monthly', 'cat-software', 'paused', 18, false],
    ['Zoom Pro', 'Zoom', 149.9, 'USD', 'annual', 'cat-software', 'active', 26, true],
    ['Dropbox Plus', 'Dropbox', 11.99, 'USD', 'monthly', 'cat-software', 'cancelled', 9, false],
    ['Vercel Pro', 'Vercel', 20, 'USD', 'monthly', 'cat-software', 'active', 5, false],
    ['Linear Standard', 'Linear', 10, 'USD', 'monthly', 'cat-software', 'trial', 19, false],
    ['Miro Starter', 'Miro', 8, 'EUR', 'monthly', 'cat-software', 'active', 23, true],
    ['Xero Grow', 'Xero', 42, 'USD', 'monthly', 'cat-professional', 'active', 2, false],
    ['Webflow CMS', 'Webflow', 276, 'USD', 'annual', 'cat-marketing', 'active', 28, false],
    ['Readwise', 'Readwise', 7.99, 'GBP', 'monthly', 'cat-education', 'active', 16, false],
  ];
  const subscriptions: Subscription[] = subs.map(([name, vendor, cost, currency, cycle, categoryId, status, day, review], i) => {
    const id = `sub-${i + 1}`;
    const months = cycle === 'annual' ? 12 : 1;
    const anchorDay = day;
    // Past renewals: from a start ~1-2 years ago through today.
    let start = addMonthsAnchored(`${startMonth.slice(0, 8)}01`, months === 12 ? -6 - i : 0, anchorDay);
    if (status === 'trial') start = addDaysISO(today, -9);
    let next = start;
    const stopAt = status === 'cancelled' ? addMonthsAnchored(today, -3, anchorDay) : status === 'paused' ? addMonthsAnchored(today, -1, anchorDay) : today;
    if (status !== 'trial') {
      while (next <= stopAt) {
        if (next >= startMonth) {
          addExpense(next, vendor, cost, currency, categoryId, { subscriptionId: id, sourceKey: `sub:${id}:${next}`, notes: `${name} renewal` });
        }
        next = addMonthsAnchored(next, months, anchorDay);
      }
    } else next = addDaysISO(today, 5);
    if (status === 'paused' || status === 'cancelled') next = addMonthsAnchored(today, 1, anchorDay);
    return {
      id,
      name,
      vendor,
      cost: toMinor(cost, currency),
      currency,
      billingCycle: cycle,
      customIntervalMonths: 1,
      nextRenewal: next,
      categoryId,
      paymentMethod: 'card',
      trialEndDate: status === 'trial' ? addDaysISO(today, 5) : null,
      status,
      reviewForCancellation: review,
      notes: review ? 'Usage dropped. Consider downgrading.' : '',
      startedAt: start,
      ...stamp,
    };
  });

  const budgets: Budget[] = [
    ['cat-software', 380],
    ['cat-meals', 260],
    ['cat-travel', 900],
    ['cat-hardware', 200],
    ['cat-marketing', 300],
    ['cat-office', 500],
  ].map(([categoryId, limit]) => ({ id: newId(), categoryId: String(categoryId), monthlyLimit: toMinor(Number(limit), 'USD'), currency: 'USD', ...stamp }));

  const year = today.slice(0, 4);
  const goals: Goal[] = [
    { id: 'goal-revenue', name: `${year} revenue target`, type: 'revenue', target: toMinor(300000, 'USD'), currency: 'USD', startDate: `${year}-01-01`, deadline: `${year}-12-31`, categoryId: null, tracking: 'auto', archived: false, notes: 'Paid invoices received this calendar year.', ...stamp },
    { id: 'goal-emergency', name: 'Emergency fund (6 months)', type: 'savings', target: toMinor(30000, 'USD'), currency: 'USD', startDate: addMonthsAnchored(today, -10, 1), deadline: addMonthsAnchored(today, 8, 28), categoryId: null, tracking: 'manual', archived: false, notes: 'High-yield savings account.', ...stamp },
    { id: 'goal-loan', name: 'Pay off equipment loan', type: 'debt_payoff', target: toMinor(8400, 'USD'), currency: 'USD', startDate: addMonthsAnchored(today, -11, 1), deadline: addMonthsAnchored(today, 1, 28), categoryId: null, tracking: 'manual', archived: false, notes: 'MacBook Pro and studio display financing.', ...stamp },
    { id: 'goal-travel-cap', name: 'Keep travel under $6k', type: 'spending_cap', target: toMinor(6000, 'USD'), currency: 'USD', startDate: `${year}-01-01`, deadline: `${year}-12-31`, categoryId: 'cat-travel', tracking: 'auto', archived: false, notes: '', ...stamp },
  ];
  const contributions: GoalContribution[] = [];
  for (let m = 0; m < 10; m++) {
    const d = addMonthsAnchored(today, -10 + m, 5);
    if (d > today) break;
    contributions.push({ id: newId(), goalId: 'goal-emergency', date: d, amount: toMinor(m === 6 ? 3000 : 1500, 'USD'), note: m === 6 ? 'Bonus from Northwind project' : 'Monthly transfer', ...stamp });
  }
  for (let m = 0; m < 11; m++) {
    const d = addMonthsAnchored(today, -11 + m, 10);
    if (d > today) break;
    contributions.push({ id: newId(), goalId: 'goal-loan', date: d, amount: toMinor(700, 'USD'), note: 'Loan payment', ...stamp });
  }

  activity.push(...expenses.slice(-6).map((e) => ({ id: newId(), at: e.createdAt, entityType: 'expense' as const, entityId: e.id, clientId: null, action: 'created', message: `Added expense ${e.vendor}` })));

  await db.transaction('rw', ALL_TABLES.map((n) => db.table(n)), async () => {
    for (const n of ALL_TABLES) await db.table(n).clear();
    await db.profile.put({ ...profile, nextInvoiceSequence: seq });
    await db.categories.bulkPut(categories);
    await db.taxRates.bulkPut(taxRates);
    await db.exchangeRates.bulkPut(rates);
    await db.clients.bulkAdd(clients);
    await db.contacts.bulkAdd(contacts);
    await db.invoices.bulkAdd(invoices);
    await db.lineItems.bulkAdd(lineItems);
    await db.payments.bulkAdd(payments);
    await db.expenses.bulkAdd(expenses);
    await db.subscriptions.bulkAdd(subscriptions);
    await db.budgets.bulkAdd(budgets);
    await db.goals.bulkAdd(goals);
    await db.goalContributions.bulkAdd(contributions);
    await db.recurringRules.bulkAdd(rules);
    await db.activity.bulkAdd(activity);
  });
  invalidateRates();
  return { clients: clients.length, invoices: invoices.length, expenses: expenses.length, subscriptions: subscriptions.length, goals: goals.length };
}

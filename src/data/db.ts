import Dexie, { type EntityTable } from 'dexie';
import type {
  ActivityLog,
  AppSetting,
  Attachment,
  Budget,
  BusinessProfile,
  Category,
  Client,
  Contact,
  ExchangeRate,
  Expense,
  Goal,
  GoalContribution,
  Invoice,
  LineItem,
  NotificationState,
  Payment,
  RecurringRule,
  Subscription,
  TaxRate,
} from '@/domain/types';

export class NorthbookDB extends Dexie {
  profile!: EntityTable<BusinessProfile, 'id'>;
  clients!: EntityTable<Client, 'id'>;
  contacts!: EntityTable<Contact, 'id'>;
  invoices!: EntityTable<Invoice, 'id'>;
  lineItems!: EntityTable<LineItem, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  subscriptions!: EntityTable<Subscription, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  goalContributions!: EntityTable<GoalContribution, 'id'>;
  taxRates!: EntityTable<TaxRate, 'id'>;
  exchangeRates!: EntityTable<ExchangeRate, 'id'>;
  recurringRules!: EntityTable<RecurringRule, 'id'>;
  attachments!: EntityTable<Attachment, 'id'>;
  activity!: EntityTable<ActivityLog, 'id'>;
  notificationState!: EntityTable<NotificationState, 'key'>;
  settings!: EntityTable<AppSetting, 'key'>;

  constructor(name = 'northbook') {
    super(name);
    this.version(1).stores({
      profile: 'id',
      clients: 'id, name, country, currency, *tags',
      contacts: 'id, clientId',
      invoices: 'id, &number, clientId, issueDate, dueDate, status, recurringRuleId, &sourceKey',
      lineItems: 'id, invoiceId, expenseId',
      payments: 'id, invoiceId, date',
      expenses: 'id, date, categoryId, vendor, billableClientId, subscriptionId, recurringRuleId, &sourceKey',
      categories: 'id, name',
      budgets: 'id, &categoryId',
      subscriptions: 'id, nextRenewal, status',
      goals: 'id, type, deadline',
      goalContributions: 'id, goalId, date',
      taxRates: 'id',
      exchangeRates: 'id, date, source',
      recurringRules: 'id, kind, templateId, nextRunDate',
      attachments: 'id',
      activity: 'id, at, entityType, entityId, clientId',
      notificationState: 'key',
      settings: 'key',
    });
  }
}

export let db = new NorthbookDB();

/** Swap the database instance (each test gets an isolated DB). */
export function setDatabase(name: string): NorthbookDB {
  db = new NorthbookDB(name);
  return db;
}

export const ALL_TABLES = [
  'profile',
  'clients',
  'contacts',
  'invoices',
  'lineItems',
  'payments',
  'expenses',
  'categories',
  'budgets',
  'subscriptions',
  'goals',
  'goalContributions',
  'taxRates',
  'exchangeRates',
  'recurringRules',
  'attachments',
  'activity',
  'notificationState',
  'settings',
] as const;
export type TableName = (typeof ALL_TABLES)[number];

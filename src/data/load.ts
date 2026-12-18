import { db } from './db';
import { loadRateIndex } from './rates';
import { getProfile } from './repo';
import type { Dataset } from '@/domain/ledger';

/** Read everything the ledger needs in one consistent read transaction. */
export async function loadDataset(): Promise<Dataset> {
  return db.transaction(
    'r',
    [db.profile, db.clients, db.invoices, db.lineItems, db.payments, db.expenses, db.categories, db.budgets, db.subscriptions, db.goals, db.goalContributions, db.taxRates, db.exchangeRates],
    async () => {
      const [profile, clients, invoices, lineItems, payments, expenses, categories, budgets, subscriptions, goals, contributions, taxRates] = await Promise.all([
        getProfile(),
        db.clients.toArray(),
        db.invoices.toArray(),
        db.lineItems.toArray(),
        db.payments.toArray(),
        db.expenses.toArray(),
        db.categories.toArray(),
        db.budgets.toArray(),
        db.subscriptions.toArray(),
        db.goals.toArray(),
        db.goalContributions.toArray(),
        db.taxRates.toArray(),
      ]);
      // Touch exchangeRates inside the transaction so live queries re-run when rates change.
      await db.exchangeRates.count();
      const rateIndex = await loadRateIndex();
      return { profile, clients, invoices, lineItems, payments, expenses, categories, budgets, subscriptions, goals, contributions, taxRates, rateIndex };
    },
  );
}

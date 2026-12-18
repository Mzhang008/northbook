# Northbook

Northbook is a finance workspace for freelancers and small studios that bill international clients. It covers clients, invoices and payments, expenses and budgets, subscriptions, goals, reports and multi‑currency accounting. Everything runs in the browser: data lives in IndexedDB, there are no accounts and no server.

## Setup

Requirements: Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-checks (tsc -b) then builds to dist/
npm run preview    # serves dist/ on http://localhost:4173
```

On first launch Northbook loads demo data (8 clients across US/UK/DE/JP/CA/AU, 12 months of invoices in every status, 150+ expenses, 15 subscriptions, 4 goals). Clear it under **Settings → Data → Clear all data**, or reload it with **Load demo data**.

### Tests

```bash
npm test           # Vitest: money, FX, invoice totals, recurrence, aging, goals, and the 5 acceptance scenarios against the data layer
npm run typecheck
```

Browser checks use `playwright-core` with a local Chrome. Start `npm run preview` first, then:

```bash
npm run e2e:smoke  # visits every route at desktop and mobile widths; fails on any console error, warning or page error
npm run e2e        # drives the 5 acceptance scenarios through the UI
```

Set `CHROME_PATH` (default `/usr/bin/google-chrome`) and `BASE_URL` (default `http://localhost:4173`) if needed. `SHOTS_DIR=/tmp/shots` makes the smoke run save screenshots. The e2e scripts change data in the browser profile they launch, not your own.

## Keyboard

`⌘K`/`Ctrl K` command palette · `/` search · `?` shortcut sheet · `[` collapse sidebar · `t` toggle theme · `g` then `d c i e s o r ,` to go to Dashboard, Clients, Invoices, Expenses, Subscriptions, Goals, Reports, Settings · `n` then `i c e s g` to create an invoice, client, expense, subscription or goal.

## Architecture

```
src/
  domain/      Pure, framework-free logic. No I/O. Fully unit-tested.
    money.ts       integer minor units, Intl formatting, allocation, rounding
    fx.ts          rate index, historical lookup (manual > api > seed)
    invoice.ts     totals (line/whole discounts, inclusive/exclusive taxes), status, numbering, due dates
    recurrence.ts  anchored month math, occurrences, renewals
    aging.ts       0–30 / 31–60 / 61–90 / 90+ buckets
    goals.ts       projection, status, monthly amount needed
    ledger.ts      buildLedger(): the single place every derived number comes from
    notifications.ts
  data/        Persistence. Dexie (IndexedDB) behind a typed repository.
    db.ts          schema
    repo.ts        all writes (CRUD, activity log, undo snapshots)
    rates.ts       Frankfurter sync, cache, manual overrides
    jobs.ts        recurring invoices, recurring expenses, subscription renewals
    backup.ts      JSON export / validate (zod) / restore, clear all
    seed.ts        deterministic demo data
    load.ts        reads the whole dataset in one transaction
  app/         Providers (dataset + ledger, date range, display currency, theme), router, boot
  components/  UI primitives (Radix-based), DataTable (TanStack), charts (Recharts), layout shell
  features/    clients, invoices, expenses, subscriptions, goals, dashboard, reports, settings
  lib/         csv, pdf (jsPDF, lazy-loaded), hotkeys, toasts, countries
```

**Data flow.** Components write only through `data/repo.ts`. The app subscribes to the database with `useLiveQuery`, loads the dataset, and builds one memoised `Ledger` for the selected date range and display currency. Dashboard, lists, detail pages and reports all read from that ledger, so a payment recorded anywhere updates every view at once and no total is computed in two places.

**Money.** Amounts are stored as integers in the currency's minor unit (JPY has none, USD has cents). Conversions round half away from zero; splits use largest‑remainder allocation so parts always sum to the whole.

**Currencies.** Every invoice, payment, expense and subscription keeps its original currency and amount plus the rate and base currency used when it was recorded. Rates come from the free Frankfurter API (ECB data), synced once a day when online, cached in IndexedDB, and looked up by the record's date (falling back to the nearest earlier business day). Manual overrides in **Settings → Currency** take priority. Offline, the app uses cached rates and then built-in reference rates. Realised FX gain or loss is the difference between a payment converted at its own rate and at the invoice's rate. The top bar can switch the display currency without changing the stored base.

**Recurring work.** On every app load `runRecurringJobs()` creates due invoice drafts, recurring expenses and subscription renewal expenses up to today. Each generated row has a unique `sourceKey` (for example `sub:<id>:2026-12-01`) enforced by a unique index, so running it twice, or in two tabs, never creates duplicates.

**Accounting.** Accrual basis by default (revenue on issue date), switchable to cash basis in Settings. Overdue is derived (open balance past the due date), never stored. Processor fees on payments are reported as an expense line.

## Data model

Stored in IndexedDB tables of the same names. All amounts are integer minor units.

| Entity | Key fields |
|---|---|
| BusinessProfile | name, legal name, contact details, address, tax ID, logo, payment details, base currency, fiscal year start month, invoice number format (`INV-{YYYY}-{SEQ:4}`), next sequence, default terms/notes, reverse‑charge note, income‑tax reserve %, accounting basis, theme, notification prefs |
| Client | name, company, email, phone, country, address, currency, tax/VAT ID, payment terms (Net 7/15/30/custom days), default rate, tags, notes |
| Contact | clientId, name, email, phone, role, isPrimary |
| Invoice | number, clientId, currency, issue/due dates, stored status (draft/sent/partial/paid/void; overdue is derived), invoice discount (percent or amount), tax mode (exclusive/inclusive), notes, terms, reverse charge, fxRate + baseCurrency, recurringRuleId, sourceKey |
| LineItem | invoiceId, position, description, quantity, unit, rate, line discount, taxRateIds, expenseId (billed expense) |
| Payment | invoiceId, date, amount and fees (invoice currency), method, fxRate on payment date, reference, notes |
| Expense | date, vendor, amount, currency, fxRate, baseAmount, categoryId, payment method, deductible, notes, attachmentId, billable + clientId, invoicedLineItemId, recurringRuleId, subscriptionId, sourceKey |
| Category | name, color, archived |
| Budget | categoryId, monthly limit, currency |
| Subscription | name, vendor, cost, currency, billing cycle (monthly/annual/custom months), next renewal, trial end, status (trial/active/paused/cancelled), category, method, review‑for‑cancellation flag, start date, notes |
| Goal | name, type (revenue/savings/tax reserve/debt payoff/spending cap), target, currency, start, deadline, category, tracking (auto/manual), notes |
| GoalContribution | goalId, date, amount (negative for withdrawals), note |
| TaxRate | name, rate %, archived |
| ExchangeRate | date, source (seed/api/manual), rates per 1 USD, fetchedAt |
| RecurringRule | kind (invoice/expense), templateId, frequency, start, next run, end, active, last run |
| Attachment | name, type, size, Blob |
| ActivityLog | timestamp, entity type and id, clientId, action, message |
| NotificationState | notification key, read and dismissed times |

Derived, never stored: invoice totals and balance due, overdue status, aging bucket, FX gain/loss, client lifetime stats, goal progress and projection, budget usage, monthly burn, notifications.

**Renamed from Finora.** On first launch Northbook moves any data left by the earlier Finora build (IndexedDB database `finora`, `finora.*` preferences) into its own storage, and backups made under the old name still restore. See `src/data/legacy.ts`.

## Known limitations

- **Single device.** Data lives in this browser's IndexedDB. Clearing site data deletes it; use **Settings → Data → Download backup** regularly. There is no sync between devices or browsers.
- **No accounts or sharing.** By design for this version. To add accounts and cloud sync, replace the Dexie implementation in `src/data/` (repo, load, jobs, rates, backup) with Supabase/Postgres plus authentication. The UI and `domain/` code only depend on the repository functions and the `Dataset` shape, so they do not need to change. The recurring job would then move to a scheduled server function.
- **Recurring items run when the app opens.** If Northbook is not opened for a while, missed occurrences are created together on the next launch.
- **Exchange rates** are ECB reference rates (about 30 currencies, business days only), not the rate your bank actually applied. Enter the real rate on a payment or as a manual override when it matters.
- **Taxes are simple.** Percentage rates, inclusive or exclusive, plus an income‑tax reserve percentage. This is not tax advice and does not file returns or handle tax brackets.
- **Invoices are not emailed.** Download the PDF and send it yourself; marking as Sent is manual.
- **CSV import** handles expenses only. Receipts are stored in the browser and count towards its storage quota.
- **Bundle size.** The main chunk is about 250 KB gzipped; PDF generation is lazy-loaded.

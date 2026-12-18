import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import { Receipt, Plus, Upload, Trash2, MoreHorizontal, Pencil, Tag, Repeat, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { DataTable, selectColumn } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Money, useFormat } from '@/components/ui/money';
import { EmptyState, PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Card, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { bulkUpdateExpenses, deleteExpenses } from '@/data/repo';
import { formatDate, inRange, RANGE_PRESET_LABELS } from '@/domain/dates';
import { toMajor } from '@/domain/money';
import { PAYMENT_METHODS } from '@/lib/labels';
import { toastError, toastUndo } from '@/lib/toast';
import { AttachmentLink } from './attachment-link';
import { CsvImportDialog } from './csv-import-dialog';
import { BudgetsPanel } from './budgets-panel';
import type { ExpenseView } from '@/domain/ledger';

export function ExpensesPage() {
  const { ledger, range, preset } = useApp();
  const { openQuick } = useUI();
  const f = useFormat();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'budgets' ? 'budgets' : 'list';
  const [allDates, setAllDates] = useState(false);
  const [toDelete, setToDelete] = useState<string[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const category = params.get('category');
  const from = params.get('from') ?? range.from;
  const to = params.get('to') ?? range.to;

  const data = useMemo(() => (ledger ? ledger.expenses.filter((e) => allDates || inRange(e.expense.date, { from, to })) : []), [ledger, allDates, from, to]);
  const initialFilters = useMemo<ColumnFiltersState>(() => (category ? [{ id: 'category', value: category }] : []), [category]);
  const categories = ledger?.data.categories ?? [];

  const columns = useMemo<ColumnDef<ExpenseView, unknown>[]>(
    () => [
      selectColumn<ExpenseView>(),
      { id: 'date', accessorFn: (e) => e.expense.date, header: 'Date', meta: { label: 'Date', csv: (e) => e.expense.date }, cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue() as string, f.locale)}</span> },
      {
        id: 'vendor',
        accessorFn: (e) => e.expense.vendor,
        header: 'Vendor',
        meta: { label: 'Vendor', csv: (e) => e.expense.vendor },
        cell: ({ row }) => {
          const e = row.original.expense;
          return (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 truncate font-medium text-fg">
                {e.vendor}
                {(e.subscriptionId || e.recurringRuleId) && <Repeat className="size-3 shrink-0 text-subtle" aria-label="Recurring" />}
              </div>
              {e.notes && <div className="max-w-[260px] truncate text-xs text-subtle">{e.notes}</div>}
            </div>
          );
        },
      },
      {
        id: 'category',
        accessorFn: (e) => e.expense.categoryId,
        header: 'Category',
        sortingFn: (a, b) => (a.original.category?.name ?? '').localeCompare(b.original.category?.name ?? ''),
        meta: { label: 'Category', csv: (e) => e.category?.name ?? '' },
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2 rounded-full" style={{ background: row.original.category?.color ?? '#888' }} aria-hidden />
            {row.original.category?.name ?? 'Uncategorized'}
          </span>
        ),
      },
      { id: 'method', accessorFn: (e) => e.expense.paymentMethod, header: 'Method', meta: { label: 'Payment method', csv: (e) => PAYMENT_METHODS[e.expense.paymentMethod] }, cell: ({ row }) => PAYMENT_METHODS[row.original.expense.paymentMethod] },
      {
        id: 'flags',
        accessorFn: (e) => (e.expense.taxDeductible ? 'deductible' : 'non-deductible'),
        header: 'Tax',
        meta: { label: 'Deductible', csv: (e) => (e.expense.taxDeductible ? 'yes' : 'no') },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.expense.taxDeductible ? <Badge tone="positive">Deductible</Badge> : <Badge>Personal</Badge>}
            {row.original.expense.billable && <Badge tone={row.original.expense.invoicedLineItemId ? 'neutral' : 'accent'}>{row.original.expense.invoicedLineItemId ? 'Invoiced' : 'Billable'}</Badge>}
          </div>
        ),
      },
      {
        id: 'receipt',
        accessorFn: (e) => (e.expense.attachmentId ? 1 : 0),
        header: 'Receipt',
        meta: { label: 'Receipt', csv: (e) => (e.expense.attachmentId ? 'yes' : '') },
        cell: ({ row }) => (row.original.expense.attachmentId ? <AttachmentLink id={row.original.expense.attachmentId} compact /> : <span className="text-subtle">—</span>),
      },
      {
        id: 'amount',
        accessorFn: (e) => e.amountD,
        header: 'Amount',
        meta: { label: 'Amount (original)', align: 'right', csv: (e) => toMajor(e.expense.amount, e.expense.currency) },
        cell: ({ row }) => (
          <div>
            <Money value={row.original.expense.amount} currency={row.original.expense.currency} />
            {row.original.expense.currency !== f.currency && (
              <div className="text-2xs text-subtle">
                ≈ <Money value={row.original.amountD} tone="none" />
              </div>
            )}
          </div>
        ),
      },
      { id: 'currency', accessorFn: (e) => e.expense.currency, header: 'Cur.', meta: { label: 'Currency', csv: (e) => e.expense.currency } },
      { id: 'amountD', accessorFn: (e) => e.amountD, header: `In ${f.currency}`, meta: { label: `Amount (${f.currency})`, align: 'right', csv: (e) => toMajor(e.amountD, f.currency) }, cell: ({ getValue }) => <Money value={getValue() as number} /> },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { hideOnCard: true, className: 'w-10' },
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${row.original.expense.vendor}`} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={() => openQuick('expense', { id: row.original.expense.id })}>
                <Pencil /> Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setToDelete([row.original.expense.id])}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [f, openQuick],
  );

  if (!ledger) return <PageSkeleton />;
  const total = data.reduce((s, e) => s + e.amountD, 0);
  const deductible = data.filter((e) => e.expense.taxDeductible).reduce((s, e) => s + e.amountD, 0);
  const unbilled = ledger.expenses.filter((e) => e.expense.billable && !e.expense.invoicedLineItemId);
  const overBudget = ledger.budgetStatus().filter((b) => b.ratio > 1).length;

  return (
    <>
      <PageHeader
        title="Expenses"
        description={allDates ? 'All dates' : params.get('from') ? `${formatDate(from, f.locale)} – ${formatDate(to, f.locale)}` : RANGE_PRESET_LABELS[preset]}
        actions={
          <>
            <Button onClick={() => setImportOpen(true)}>
              <Upload /> Import CSV
            </Button>
            <Button variant="primary" onClick={() => openQuick('expense')}>
              <Plus /> New expense
            </Button>
          </>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'budgets' ? { tab: 'budgets' } : {})}>
        <TabsList>
          <TabsTrigger value="list">All expenses</TabsTrigger>
          <TabsTrigger value="budgets">
            Budgets
            {overBudget > 0 && (
              <Badge tone="negative" className="ml-1.5">
                {overBudget} over
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="list">
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MiniStat label="Total spent" value={<Money value={total} />} />
            <MiniStat label="Tax deductible" value={<Money value={deductible} />} />
            <MiniStat label="Unbilled billable" value={<Money value={unbilled.reduce((s, e) => s + e.amountD, 0)} />} sub={`${unbilled.length} expense${unbilled.length === 1 ? '' : 's'}`} />
            <MiniStat label="Count" value={data.length} sub={params.get('from') || category ? 'Filtered from dashboard' : undefined} />
          </div>
          {(params.get('from') || category) && (
            <Card className="mb-3 flex items-center gap-2 px-3 py-2 text-xs text-muted">
              Showing {category ? <span className="font-medium text-fg">{ledger.categoryById.get(category)?.name ?? 'category'}</span> : 'expenses'} for the selected period
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setParams({})}>
                <X /> Clear
              </Button>
            </Card>
          )}
          <DataTable
            data={data}
            columns={columns}
            getRowId={(e) => e.expense.id}
            searchText={(e) => `${e.expense.vendor} ${e.expense.notes} ${e.category?.name ?? ''} ${e.expense.currency}`}
            searchPlaceholder="Search vendor, notes, category…"
            filters={[
              { columnId: 'category', label: 'Categories', options: categories.map((c) => ({ value: c.id, label: c.name })) },
              { columnId: 'method', label: 'Methods', options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })) },
              { columnId: 'flags', label: 'Tax status', options: [{ value: 'deductible', label: 'Deductible' }, { value: 'non-deductible', label: 'Not deductible' }] },
            ]}
            initialFilters={initialFilters}
            initialSorting={[{ id: 'date', desc: true }]}
            initialHidden={{ currency: false, amountD: false, method: false }}
            storageKey="expenses"
            onRowClick={(e) => openQuick('expense', { id: e.expense.id })}
            exportName="expenses"
            cardTitle="vendor"
            toolbar={
              <Button size="sm" variant="ghost" onClick={() => setAllDates((v) => !v)} aria-pressed={allDates}>
                {allDates ? 'Use date range' : 'All dates'}
              </Button>
            }
            bulkActions={(sel, clear) => (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm">
                      <Tag /> Categorize
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="max-h-72 overflow-y-auto">
                    <DropdownMenuLabel>Move {sel.length} to</DropdownMenuLabel>
                    {categories.map((c) => (
                      <DropdownMenuItem
                        key={c.id}
                        onSelect={() =>
                          void bulkUpdateExpenses(
                            sel.map((s) => s.expense.id),
                            { categoryId: c.id },
                          ).then(() => {
                            toast.success(`${sel.length} expense${sel.length === 1 ? '' : 's'} moved to ${c.name}`);
                            clear();
                          })
                        }
                      >
                        <span className="size-2 rounded-full" style={{ background: c.color }} /> {c.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm">Tax status</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => void bulkUpdateExpenses(sel.map((s) => s.expense.id), { taxDeductible: true }).then(clear)}>Mark deductible</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void bulkUpdateExpenses(sel.map((s) => s.expense.id), { taxDeductible: false }).then(clear)}>Mark not deductible</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button size="sm" variant="danger" onClick={() => setToDelete(sel.map((s) => s.expense.id))}>
                  <Trash2 /> Delete
                </Button>
              </>
            )}
            empty={
              <EmptyState
                icon={Receipt}
                title={ledger.expenses.length ? 'No expenses in this period' : 'No expenses yet'}
                description={ledger.expenses.length ? 'Try a wider date range or show all dates.' : 'Log an expense, attach the receipt, or import a CSV export from your bank.'}
                action={
                  ledger.expenses.length ? (
                    <Button onClick={() => setAllDates(true)}>Show all dates</Button>
                  ) : (
                    <>
                      <Button variant="primary" onClick={() => openQuick('expense')}>
                        <Plus /> New expense
                      </Button>
                      <Button onClick={() => setImportOpen(true)}>
                        <Upload /> Import CSV
                      </Button>
                    </>
                  )
                }
              />
            }
          />
        </TabsContent>
        <TabsContent value="budgets">
          <BudgetsPanel />
        </TabsContent>
      </Tabs>
      <CsvImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={toDelete?.length === 1 ? 'Delete this expense?' : `Delete ${toDelete?.length ?? 0} expenses?`}
        description="Attached receipts are deleted too. You can undo right after."
        onConfirm={async () => {
          const ids = toDelete ?? [];
          setToDelete(null);
          try {
            toastUndo(ids.length === 1 ? 'Expense deleted' : `${ids.length} expenses deleted`, await deleteExpenses(ids));
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <Card className="px-3.5 py-3">
      <div className="text-xs text-subtle">{label}</div>
      <div className="mt-0.5 text-base font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-2xs text-subtle">{sub}</div>}
    </Card>
  );
}

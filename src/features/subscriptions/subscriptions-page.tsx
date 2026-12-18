import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { Repeat, Plus, MoreHorizontal, Pencil, Trash2, Pause, Play, XCircle, Flag, AlertTriangle, Hourglass } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { DataTable, selectColumn } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Money, useFormat } from '@/components/ui/money';
import { EmptyState, PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { Badge, SubscriptionStatusBadge, SUB_STATUS_LABEL } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Card, CardHeader, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/primitives';
import { deleteSubscriptions, saveSubscription } from '@/data/repo';
import { addDaysISO, daysBetween, formatDate } from '@/domain/dates';
import { renewalsDue } from '@/domain/recurrence';
import { toMajor } from '@/domain/money';
import { toastError, toastUndo } from '@/lib/toast';
import { cn } from '@/lib/cn';
import type { Subscription, SubscriptionStatus } from '@/domain/types';

interface Row {
  sub: Subscription;
  monthly: number;
  annual: number;
  daysToRenewal: number;
  category: string;
}

const CYCLE_LABEL = (s: Subscription) => (s.billingCycle === 'monthly' ? 'Monthly' : s.billingCycle === 'annual' ? 'Annual' : `Every ${s.customIntervalMonths} mo`);

export function SubscriptionsPage() {
  const { ledger, today } = useApp();
  const { openQuick } = useUI();
  const f = useFormat();
  const [params, setParams] = useSearchParams();
  const [toDelete, setToDelete] = useState<string[] | null>(null);

  const focus = params.get('focus');
  useEffect(() => {
    if (focus && ledger?.data.subscriptions.some((s) => s.id === focus)) {
      openQuick('subscription', { id: focus });
      setParams({}, { replace: true });
    }
  }, [focus, ledger, openQuick, setParams]);

  const rows = useMemo<Row[]>(
    () =>
      ledger
        ? ledger.data.subscriptions.map((s) => {
            const monthly = ledger.subscriptionMonthly(s);
            return { sub: s, monthly, annual: monthly * 12, daysToRenewal: daysBetween(today, s.nextRenewal), category: ledger.categoryById.get(s.categoryId)?.name ?? 'Uncategorized' };
          })
        : [],
    [ledger, today],
  );

  const update = (s: Subscription, patch: Partial<Subscription>, msg: string) =>
    void saveSubscription({ ...s, ...patch })
      .then(() => toast.success(msg))
      .catch((e: unknown) => toastError('Could not update', e));

  const resume = (s: Subscription) => {
    const next = s.nextRenewal < today ? renewalsDue(s.nextRenewal, s.billingCycle, s.customIntervalMonths, addDaysISO(today, -1)).next : s.nextRenewal;
    update(s, { status: 'active', nextRenewal: next }, `${s.name} resumed`);
  };

  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      selectColumn<Row>(),
      {
        id: 'name',
        accessorFn: (r) => r.sub.name,
        header: 'Subscription',
        meta: { label: 'Name', csv: (r) => r.sub.name },
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-medium text-fg">
              {row.original.sub.name}
              {row.original.sub.reviewForCancellation && <Flag className="size-3 shrink-0 text-warning" aria-label="Flagged for cancellation review" />}
            </div>
            <div className="text-xs text-subtle">{row.original.sub.vendor}</div>
          </div>
        ),
      },
      { id: 'status', accessorFn: (r) => r.sub.status, header: 'Status', meta: { label: 'Status', csv: (r) => SUB_STATUS_LABEL[r.sub.status] }, cell: ({ row }) => <SubscriptionStatusBadge status={row.original.sub.status} /> },
      { id: 'cycle', accessorFn: (r) => r.sub.billingCycle, header: 'Cycle', meta: { label: 'Billing cycle', csv: (r) => CYCLE_LABEL(r.sub) }, cell: ({ row }) => CYCLE_LABEL(row.original.sub) },
      { id: 'category', accessorFn: (r) => r.sub.categoryId, header: 'Category', meta: { label: 'Category', csv: (r) => r.category }, cell: ({ row }) => row.original.category },
      { id: 'cost', accessorFn: (r) => r.monthly, header: 'Cost', meta: { label: 'Cost (original)', align: 'right', csv: (r) => toMajor(r.sub.cost, r.sub.currency) }, cell: ({ row }) => <Money value={row.original.sub.cost} currency={row.original.sub.currency} /> },
      { id: 'monthly', accessorFn: (r) => r.monthly, header: `Monthly (${f.currency})`, meta: { label: `Monthly (${f.currency})`, align: 'right', csv: (r) => toMajor(r.monthly, f.currency) }, cell: ({ row }) => <Money value={row.original.monthly} tone={row.original.sub.status === 'active' || row.original.sub.status === 'trial' ? 'none' : 'muted'} /> },
      { id: 'annual', accessorFn: (r) => r.annual, header: `Annual (${f.currency})`, meta: { label: `Annual (${f.currency})`, align: 'right', csv: (r) => toMajor(r.annual, f.currency) }, cell: ({ row }) => <Money value={row.original.annual} tone={row.original.sub.status === 'active' || row.original.sub.status === 'trial' ? 'none' : 'muted'} /> },
      {
        id: 'next',
        accessorFn: (r) => r.sub.nextRenewal,
        header: 'Next renewal',
        meta: { label: 'Next renewal', csv: (r) => r.sub.nextRenewal },
        cell: ({ row }) => {
          const s = row.original.sub;
          if (s.status === 'cancelled' || s.status === 'paused') return <span className="text-subtle">—</span>;
          const d = row.original.daysToRenewal;
          return (
            <span className={cn('whitespace-nowrap', d <= 7 && 'text-warning')}>
              {formatDate(s.nextRenewal, f.locale)} <span className="text-xs text-subtle">({d === 0 ? 'today' : `${d}d`})</span>
              {s.status === 'trial' && s.trialEndDate && <div className="text-2xs text-info">Trial ends {formatDate(s.trialEndDate, f.locale)}</div>}
            </span>
          );
        },
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { hideOnCard: true, className: 'w-10' },
        cell: ({ row }) => {
          const s = row.original.sub;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${s.name}`} onClick={(e) => e.stopPropagation()}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => openQuick('subscription', { id: s.id })}>
                  <Pencil /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => update(s, { reviewForCancellation: !s.reviewForCancellation }, s.reviewForCancellation ? 'Review flag removed' : 'Flagged for cancellation review')}>
                  <Flag /> {s.reviewForCancellation ? 'Remove review flag' : 'Review for cancellation'}
                </DropdownMenuItem>
                {s.status === 'active' && (
                  <DropdownMenuItem onSelect={() => update(s, { status: 'paused' }, `${s.name} paused`)}>
                    <Pause /> Pause
                  </DropdownMenuItem>
                )}
                {(s.status === 'paused' || s.status === 'cancelled') && (
                  <DropdownMenuItem onSelect={() => resume(s)}>
                    <Play /> Reactivate
                  </DropdownMenuItem>
                )}
                {s.status !== 'cancelled' && (
                  <DropdownMenuItem onSelect={() => update(s, { status: 'cancelled', reviewForCancellation: false }, `${s.name} cancelled`)}>
                    <XCircle /> Mark cancelled
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => setToDelete([s.id])}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [f, openQuick, today],
  );

  if (!ledger) return <PageSkeleton />;
  const active = rows.filter((r) => r.sub.status === 'active' || r.sub.status === 'trial');
  const flagged = active.filter((r) => r.sub.reviewForCancellation);
  const horizon = addDaysISO(today, 30);
  const upcoming = active.filter((r) => r.sub.nextRenewal >= today && r.sub.nextRenewal <= horizon).sort((a, b) => a.sub.nextRenewal.localeCompare(b.sub.nextRenewal));
  const trials = active.filter((r) => r.sub.status === 'trial' && r.sub.trialEndDate && r.sub.trialEndDate <= horizon);
  const upcomingTotal = upcoming.reduce((s, r) => s + ledger.convNow(r.sub.cost, r.sub.currency), 0);

  return (
    <>
      <PageHeader
        title="Subscriptions"
        description={`${active.length} active · converted to ${f.currency} at today’s rate`}
        actions={
          <Button variant="primary" onClick={() => openQuick('subscription')}>
            <Plus /> New subscription
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Monthly burn" value={<Money value={ledger.monthlyBurn} />} sub="Active and trial plans" />
        <Stat label="Annual cost" value={<Money value={ledger.monthlyBurn * 12} />} sub={`${active.length} subscriptions`} />
        <Stat label="Renewing in 30 days" value={<Money value={upcomingTotal} />} sub={`${upcoming.length} renewal${upcoming.length === 1 ? '' : 's'}`} />
        <Stat label="Flagged for review" value={<Money value={flagged.reduce((s, r) => s + r.annual, 0)} />} sub={flagged.length ? `${flagged.length} tools · potential yearly savings` : 'Nothing flagged'} />
      </div>

      {(upcoming.length > 0 || trials.length > 0) && (
        <Card className="mb-4">
          <CardHeader title="Renewal timeline" description="Next 30 days" />
          {trials.length > 0 && (
            <div className="mx-4 mt-3 flex flex-wrap gap-2">
              {trials.map((t) => (
                <button key={t.sub.id} onClick={() => openQuick('subscription', { id: t.sub.id })} className="inline-flex items-center gap-1.5 rounded-md border border-info/30 bg-info/10 px-2 py-1 text-xs text-info hover:bg-info/20">
                  <Hourglass className="size-3.5" /> {t.sub.name} trial ends {formatDate(t.sub.trialEndDate, f.locale, 'short')}
                </button>
              ))}
            </div>
          )}
          <ol className="scrollbar-thin flex gap-2 overflow-x-auto px-4 pb-4 pt-3" aria-label="Upcoming renewals">
            {upcoming.map((r) => (
              <li key={r.sub.id} className="min-w-[150px]">
                <button
                  onClick={() => openQuick('subscription', { id: r.sub.id })}
                  className={cn('w-full rounded-md border p-2.5 text-left transition-colors duration-150 hover:bg-surface-2', r.sub.reviewForCancellation ? 'border-warning/40' : 'border-border')}
                >
                  <div className="text-2xs font-medium uppercase tracking-wide text-subtle">
                    {formatDate(r.sub.nextRenewal, f.locale, 'short')} · {r.daysToRenewal === 0 ? 'today' : `in ${r.daysToRenewal}d`}
                  </div>
                  <div className="mt-1 truncate text-[13px] font-medium">{r.sub.name}</div>
                  <div className="text-xs tabular-nums text-muted">
                    <Money value={r.sub.cost} currency={r.sub.currency} />
                  </div>
                  {r.sub.reviewForCancellation && (
                    <div className="mt-1 inline-flex items-center gap-1 text-2xs text-warning">
                      <AlertTriangle className="size-3" /> Review before renewal
                    </div>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.sub.id}
        searchText={(r) => `${r.sub.name} ${r.sub.vendor} ${r.category} ${r.sub.notes}`}
        searchPlaceholder="Search subscriptions…"
        filters={[
          { columnId: 'status', label: 'Statuses', options: (Object.keys(SUB_STATUS_LABEL) as SubscriptionStatus[]).map((s) => ({ value: s, label: SUB_STATUS_LABEL[s] })) },
          { columnId: 'cycle', label: 'Cycles', options: [{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Annual' }, { value: 'custom', label: 'Custom' }] },
        ]}
        initialSorting={[{ id: 'monthly', desc: true }]}
        initialHidden={{ category: false }}
        storageKey="subscriptions"
        onRowClick={(r) => openQuick('subscription', { id: r.sub.id })}
        exportName="subscriptions"
        cardTitle="name"
        bulkActions={(sel, clear) => (
          <>
            <Button
              size="sm"
              onClick={() =>
                void Promise.all(sel.map((r) => saveSubscription({ ...r.sub, reviewForCancellation: true }))).then(() => {
                  toast.success(`${sel.length} flagged for review`);
                  clear();
                })
              }
            >
              <Flag /> Flag for review
            </Button>
            <Button size="sm" variant="danger" onClick={() => setToDelete(sel.map((r) => r.sub.id))}>
              <Trash2 /> Delete
            </Button>
          </>
        )}
        empty={
          <EmptyState
            icon={Repeat}
            title="No subscriptions yet"
            description="Track SaaS tools and memberships. Each renewal records the expense and counts toward your monthly burn."
            action={
              <Button variant="primary" onClick={() => openQuick('subscription')}>
                <Plus /> Add a subscription
              </Button>
            }
          />
        }
      />
      {flagged.length > 0 && (
        <p className="mt-3 text-xs text-subtle">
          <Badge tone="warning">Tip</Badge> Cancelling the {flagged.length} flagged tool{flagged.length === 1 ? '' : 's'} would save {f.money(flagged.reduce((s, r) => s + r.annual, 0))} a year.
        </p>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={toDelete?.length === 1 ? 'Delete this subscription?' : `Delete ${toDelete?.length ?? 0} subscriptions?`}
        description="Past renewal expenses are kept. Future renewals stop. You can undo right after."
        onConfirm={async () => {
          const ids = toDelete ?? [];
          setToDelete(null);
          try {
            toastUndo(ids.length === 1 ? 'Subscription deleted' : `${ids.length} subscriptions deleted`, await deleteSubscriptions(ids));
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <Card className="px-3.5 py-3">
      <div className="text-xs text-subtle">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight">{value}</div>
      {sub && <div className="truncate text-2xs text-subtle">{sub}</div>}
    </Card>
  );
}

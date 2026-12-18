import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Target, Plus, MoreHorizontal, Pencil, Trash2, Archive, ArchiveRestore, PlusCircle, ChevronDown, CalendarClock, TrendingUp, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { Button } from '@/components/ui/button';
import { Card, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Progress } from '@/components/ui/primitives';
import { EmptyState, PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { GoalStatusBadge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Money, useFormat } from '@/components/ui/money';
import { deleteContribution, deleteGoals, saveGoal } from '@/data/repo';
import { GOAL_TYPE_LABEL, type GoalProjection } from '@/domain/goals';
import { daysBetween, formatDate } from '@/domain/dates';
import { formatNumber } from '@/domain/money';
import { toastError, toastUndo } from '@/lib/toast';
import { cn } from '@/lib/cn';
import type { Goal } from '@/domain/types';

export function GoalsPage() {
  const { ledger } = useApp();
  const { openQuick } = useUI();
  const [params, setParams] = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);
  const [toDelete, setToDelete] = useState<Goal | null>(null);
  const focus = params.get('focus');

  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(`goal-${focus}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }, [focus, ledger]);

  if (!ledger) return <PageSkeleton />;
  const goals = ledger.data.goals.filter((g) => showArchived || !g.archived).sort((a, b) => Number(a.archived) - Number(b.archived) || a.deadline.localeCompare(b.deadline));
  const archivedCount = ledger.data.goals.filter((g) => g.archived).length;

  return (
    <>
      <PageHeader
        title="Goals"
        description="Targets with deadlines, projected from your actual pace."
        actions={
          <>
            {archivedCount > 0 && (
              <Button variant="ghost" onClick={() => setShowArchived((v) => !v)} aria-pressed={showArchived}>
                {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
              </Button>
            )}
            <Button variant="primary" onClick={() => openQuick('goal')}>
              <Plus /> New goal
            </Button>
          </>
        }
      />
      {focus && (
        <div className="mb-3 flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => setParams({})}>
            <X /> Clear highlight
          </Button>
        </div>
      )}
      {goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={Target}
            title="No goals yet"
            description="Set a revenue target, build an emergency fund, set aside tax, pay down debt or cap spending. Northbook tracks the pace for you."
            action={
              <Button variant="primary" onClick={() => openQuick('goal')}>
                <Plus /> Create a goal
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {goals.map((g) => (
            <GoalCard key={g.id} goal={g} projection={ledger.goalProjection(g)} highlighted={focus === g.id} onDelete={() => setToDelete(g)} />
          ))}
        </div>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name ?? 'goal'}?`}
        description="Its contribution history is deleted too. You can undo right after."
        onConfirm={async () => {
          const g = toDelete;
          setToDelete(null);
          if (!g) return;
          try {
            toastUndo('Goal deleted', await deleteGoals([g.id]));
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </>
  );
}

function GoalCard({ goal: g, projection: p, highlighted, onDelete }: { goal: Goal; projection: GoalProjection; highlighted: boolean; onDelete: () => void }) {
  const { ledger, today } = useApp();
  const { openQuick } = useUI();
  const f = useFormat();
  const [open, setOpen] = useState(false);
  const cap = g.type === 'spending_cap';
  const contributions = (ledger?.data.contributions ?? []).filter((c) => c.goalId === g.id).sort((a, b) => b.date.localeCompare(a.date));
  const daysLeft = daysBetween(today, g.deadline);
  const tone = p.status === 'completed' || p.status === 'on_track' ? 'positive' : p.status === 'at_risk' ? 'warning' : 'negative';
  const m = (v: number) => <Money value={v} currency={g.currency} />;
  const expectedPct = p.target ? p.expectedByNow / p.target : 0;

  return (
    <Card id={`goal-${g.id}`} tabIndex={-1} className={cn('p-4 transition-shadow duration-200 focus:outline-none', highlighted && 'ring-2 ring-accent', g.archived && 'opacity-70')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[14px] font-semibold">{g.name}</h2>
            <GoalStatusBadge status={p.status} />
          </div>
          <p className="mt-0.5 text-xs text-subtle">
            {GOAL_TYPE_LABEL[g.type]}
            {g.categoryId && ` · ${ledger?.categoryById.get(g.categoryId)?.name ?? ''}`} · {g.tracking === 'auto' ? (g.type === 'revenue' ? 'tracked from paid invoices' : 'tracked from expenses') : 'tracked from contributions'}
          </p>
        </div>
        <div className="flex gap-1">
          {g.tracking === 'manual' && !g.archived && (
            <Button size="sm" onClick={() => openQuick('contribution', { parentId: g.id })}>
              <PlusCircle /> {g.type === 'debt_payoff' ? 'Repayment' : 'Contribute'}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${g.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => openQuick('goal', { id: g.id })}>
                <Pencil /> Edit
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void saveGoal({ ...g, archived: !g.archived }).then(() => toast.success(g.archived ? 'Goal restored' : 'Goal archived'))}>
                {g.archived ? <ArchiveRestore /> : <Archive />} {g.archived ? 'Unarchive' : 'Archive'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={onDelete}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-xl font-semibold tabular-nums tracking-tight">{m(p.current)}</div>
          <div className="text-xs text-subtle">
            {cap ? 'spent of' : 'of'} {f.money(p.target, g.currency)} {cap ? 'cap' : 'target'}
          </div>
        </div>
        <div className="text-right text-lg font-semibold tabular-nums">{f.pct(p.progress, { digits: 0 })}</div>
      </div>
      <div className="relative mt-2">
        <Progress value={p.progress} tone={tone} label={`${g.name} progress`} />
        {!cap && p.status !== 'completed' && expectedPct > 0 && expectedPct < 1 && <span className="absolute -top-0.5 h-2.5 w-px bg-fg/60" style={{ left: `${expectedPct * 100}%` }} title="Where you’d be on a straight-line pace" aria-hidden />}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="flex items-center gap-1 text-xs text-subtle">
            <CalendarClock className="size-3" /> Deadline
          </dt>
          <dd className="mt-0.5">
            {formatDate(g.deadline, f.locale)}
            <div className="text-xs text-subtle">{daysLeft >= 0 ? `${formatNumber(daysLeft)} days left` : `${-daysLeft} days ago`}</div>
          </dd>
        </div>
        {cap ? (
          <>
            <div>
              <dt className="text-xs text-subtle">Projected total</dt>
              <dd className={cn('mt-0.5 tabular-nums', (p.projectedTotal ?? 0) > p.target && 'text-negative')}>{m(p.projectedTotal ?? p.current)}</dd>
            </div>
            <div>
              <dt className="text-xs text-subtle">Allowance per month</dt>
              <dd className="mt-0.5 tabular-nums">{m(p.requiredMonthly)}</dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt className="flex items-center gap-1 text-xs text-subtle">
                <TrendingUp className="size-3" /> Projected completion
              </dt>
              <dd className={cn('mt-0.5', p.projectedDate && p.projectedDate > g.deadline && 'text-negative')}>
                {p.status === 'completed' ? 'Reached' : p.projectedDate ? formatDate(p.projectedDate, f.locale) : <span className="text-subtle">Needs progress first</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-subtle">Needed per month</dt>
              <dd className="mt-0.5 tabular-nums">{p.status === 'completed' ? '—' : m(p.requiredMonthly)}</dd>
            </div>
          </>
        )}
      </dl>

      {g.tracking === 'manual' && (
        <div className="mt-3 border-t border-border pt-2">
          <button className="flex w-full items-center justify-between py-1 text-xs text-muted hover:text-fg" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {contributions.length} contribution{contributions.length === 1 ? '' : 's'}
            <ChevronDown className={cn('size-3.5 transition-transform duration-150', open && 'rotate-180')} />
          </button>
          {open && (
            <ul className="mt-1 max-h-52 divide-y divide-border overflow-y-auto animate-fade-in">
              {contributions.length === 0 && <li className="py-2 text-xs text-subtle">No contributions yet.</li>}
              {contributions.map((c) => (
                <li key={c.id} className="group flex items-center gap-2 py-1.5 text-xs">
                  <span className="w-24 text-subtle">{formatDate(c.date, f.locale)}</span>
                  <span className="flex-1 truncate text-muted">{c.note}</span>
                  <Money value={c.amount} currency={g.currency} signed />
                  <Button size="icon-sm" variant="ghost" aria-label="Delete contribution" className="opacity-60 group-hover:opacity-100" onClick={() => void deleteContribution(c.id).then((s) => toastUndo('Contribution removed', s))}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

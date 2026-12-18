import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PiggyBank, Plus, Trash2, AlertTriangle, Pencil, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Input, Select, Label } from '@/components/ui/input';
import { Card, Progress } from '@/components/ui/primitives';
import { EmptyState } from '@/components/ui/feedback';
import { Money, useFormat } from '@/components/ui/money';
import { deleteBudget, saveBudget } from '@/data/repo';
import { monthKey, formatMonth } from '@/domain/dates';
import { parseMoney } from '@/domain/money';
import { minorToInput } from '@/lib/form';
import { toastUndo } from '@/lib/toast';

export function BudgetsPanel() {
  const { ledger, today } = useApp();
  const f = useFormat();
  const navigate = useNavigate();
  const [month, setMonth] = useState(monthKey(today));
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [newLimit, setNewLimit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  if (!ledger) return null;
  const rows = ledger.budgetStatus(month).sort((a, b) => b.ratio - a.ratio);
  const unbudgeted = ledger.data.categories.filter((c) => !c.archived && !ledger.data.budgets.some((b) => b.categoryId === c.id));
  const totalLimit = rows.reduce((s, r) => s + r.limit, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const cur = f.currency;

  const add = async () => {
    const v = parseMoney(newLimit, cur);
    if (!newCat) return setError('Choose a category');
    if (!v || v <= 0) return setError('Enter a monthly limit greater than zero');
    await saveBudget(newCat, v, cur);
    toast.success('Budget added');
    setAdding(false);
    setNewCat('');
    setNewLimit('');
    setError(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="budget-month">Month</Label>
            <Input id="budget-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" />
          </div>
          {rows.length > 0 && (
            <p className="pb-1.5 text-[13px] text-muted">
              <Money value={totalSpent} /> of <Money value={totalLimit} /> budgeted in {formatMonth(month, f.locale)}
            </p>
          )}
        </div>
        {unbudgeted.length > 0 && (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus /> Add budget
          </Button>
        )}
      </div>

      {adding && (
        <Card className="flex flex-wrap items-end gap-2 p-3 animate-fade-in">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nb-cat">Category</Label>
            <Select id="nb-cat" value={newCat} onChange={(e) => setNewCat(e.target.value)} className="w-56">
              <option value="">Choose…</option>
              {unbudgeted.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nb-limit">Monthly limit ({cur})</Label>
            <Input id="nb-limit" inputMode="decimal" value={newLimit} onChange={(e) => setNewLimit(e.target.value)} className="w-36 text-right" onKeyDown={(e) => e.key === 'Enter' && void add()} />
          </div>
          <Button variant="primary" onClick={() => void add()}>
            Save
          </Button>
          <Button variant="ghost" onClick={() => (setAdding(false), setError(null))}>
            Cancel
          </Button>
          {error && (
            <p role="alert" className="w-full text-xs text-negative">
              {error}
            </p>
          )}
        </Card>
      )}

      {rows.length === 0 && !adding ? (
        <Card>
          <EmptyState
            icon={PiggyBank}
            title="No budgets yet"
            description="Set a monthly limit per category. You’ll get an alert when spending goes over."
            action={
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus /> Add a budget
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => {
            const over = r.ratio > 1;
            const near = r.ratio >= 0.85 && !over;
            return (
              <Card key={r.budget.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <button className="flex items-center gap-2 text-left text-[13px] font-medium hover:underline" onClick={() => navigate(`/expenses?category=${r.budget.categoryId}&from=${month}-01&to=${month}-31`)}>
                    <span className="size-2.5 rounded-full" style={{ background: r.category?.color ?? '#888' }} aria-hidden />
                    {r.category?.name ?? 'Deleted category'}
                  </button>
                  <div className="flex gap-0.5">
                    <Button size="icon-sm" variant="ghost" aria-label="Edit limit" onClick={() => (setEditing(r.budget.id), setEditValue(minorToInput(r.budget.monthlyLimit, r.budget.currency)))}>
                      <Pencil />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Delete budget" onClick={() => void deleteBudget(r.budget.id).then((s) => toastUndo('Budget removed', s))}>
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-semibold tabular-nums">
                    <Money value={r.spent} />
                  </span>
                  {editing === r.budget.id ? (
                    <span className="flex items-center gap-1">
                      <Input aria-label="Monthly limit" autoFocus value={editValue} onChange={(e) => setEditValue(e.target.value)} className="h-7 w-28 text-right" />
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Save limit"
                        onClick={() => {
                          const v = parseMoney(editValue, r.budget.currency);
                          if (v && v > 0) void saveBudget(r.budget.categoryId, v, r.budget.currency).then(() => setEditing(null));
                        }}
                      >
                        <Check />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label="Cancel" onClick={() => setEditing(null)}>
                        <X />
                      </Button>
                    </span>
                  ) : (
                    <span className="text-subtle tabular-nums">
                      of <Money value={r.limit} tone="none" />
                    </span>
                  )}
                </div>
                <Progress className="mt-2" value={r.ratio} tone={over ? 'negative' : near ? 'warning' : 'accent'} label={`${r.category?.name} budget used`} />
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  {over ? (
                    <span className="inline-flex items-center gap-1 font-medium text-negative">
                      <AlertTriangle className="size-3.5" /> Over by {f.money(r.spent - r.limit)}
                    </span>
                  ) : (
                    <span className="text-subtle">{f.money(r.limit - r.spent)} left</span>
                  )}
                  <span className="tabular-nums text-subtle">{f.pct(r.ratio, { digits: 0 })}</span>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

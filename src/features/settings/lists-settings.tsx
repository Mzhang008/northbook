import { useState } from 'react';
import { Plus, Trash2, Archive, ArchiveRestore, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/primitives';
import { Input, Select, Label } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { deleteCategory, saveCategory, saveTaxRate } from '@/data/repo';

export function TaxRatesSettings() {
  const { ledger } = useApp();
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!ledger) return null;
  const used = new Set(ledger.data.lineItems.flatMap((l) => l.taxRateIds));
  const add = async () => {
    const r = Number(rate.replace(',', '.'));
    if (!name.trim()) return setError('Give the rate a name, like “VAT” or “GST”.');
    if (!Number.isFinite(r) || r <= 0 || r > 100) return setError('Enter a rate between 0 and 100.');
    await saveTaxRate({ name: name.trim(), rate: r, archived: false });
    setName('');
    setRate('');
    setError(null);
    toast.success('Tax rate added');
  };
  return (
    <Card>
      <CardHeader title="Tax rates" description="Apply one or more rates per invoice line. Rates in use can be archived but not changed, so past invoices stay correct." />
      <ul className="mt-2 divide-y divide-border">
        {ledger.data.taxRates.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
            <span className="flex-1 font-medium">{t.name}</span>
            <span className="tabular-nums">{t.rate}%</span>
            {t.archived && <Badge>Archived</Badge>}
            {used.has(t.id) && <span className="text-xs text-subtle">In use</span>}
            <Button size="sm" variant="ghost" onClick={() => void saveTaxRate({ ...t, archived: !t.archived })}>
              {t.archived ? <ArchiveRestore /> : <Archive />} {t.archived ? 'Restore' : 'Archive'}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2 border-t border-border p-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tr-name">Name</Label>
          <Input id="tr-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="VAT FR" className="w-40" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tr-rate">Rate (%)</Label>
          <Input id="tr-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="20" className="w-24 text-right" onKeyDown={(e) => e.key === 'Enter' && void add()} />
        </div>
        <Button onClick={() => void add()}>
          <Plus /> Add rate
        </Button>
        {error && (
          <p role="alert" className="w-full text-xs text-negative">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

const SWATCHES = ['#7c7cf5', '#2dc8b9', '#f59e50', '#ec6eaa', '#a3c846', '#60a5fa', '#be8cf5', '#d2af64', '#4fb39a', '#e08a6b', '#9aa3b5', '#8b8b96'];

export function CategoriesSettings() {
  const { ledger } = useApp();
  const [name, setName] = useState('');
  const [color, setColor] = useState(SWATCHES[0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [reassign, setReassign] = useState('');
  if (!ledger) return null;
  const counts = new Map<string, number>();
  for (const e of ledger.data.expenses) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
  const cats = ledger.data.categories;
  const delCat = cats.find((c) => c.id === deleting);
  const add = async () => {
    if (!name.trim()) return;
    if (cats.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) return toast.error('A category with that name exists');
    await saveCategory({ name: name.trim(), color, archived: false });
    setName('');
    toast.success('Category added');
  };
  return (
    <Card>
      <CardHeader title="Expense categories" description="Used for expenses, subscriptions, budgets and reports." />
      <ul className="mt-2 divide-y divide-border">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
            <span className="size-3 rounded-full" style={{ background: c.color }} aria-hidden />
            {editing === c.id ? (
              <form
                className="flex flex-1 gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editName.trim()) void saveCategory({ ...c, name: editName.trim() }).then(() => setEditing(null));
                }}
              >
                <Input aria-label="Category name" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} className="h-7" />
                <Button size="icon-sm" type="submit" aria-label="Save">
                  <Check />
                </Button>
              </form>
            ) : (
              <button className="flex-1 text-left font-medium hover:underline" onClick={() => (setEditing(c.id), setEditName(c.name))}>
                {c.name}
              </button>
            )}
            <span className="text-xs tabular-nums text-subtle">{counts.get(c.id) ?? 0} expenses</span>
            {c.archived && <Badge>Archived</Badge>}
            <Button size="icon-sm" variant="ghost" aria-label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`} onClick={() => void saveCategory({ ...c, archived: !c.archived })}>
              {c.archived ? <ArchiveRestore /> : <Archive />}
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={`Delete ${c.name}`} disabled={cats.length <= 1} onClick={() => (setDeleting(c.id), setReassign(cats.find((x) => x.id !== c.id)?.id ?? ''))}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2 border-t border-border p-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="cat-name">New category</Label>
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} className="w-56" onKeyDown={(e) => e.key === 'Enter' && void add()} />
        </div>
        <div className="flex gap-1" role="radiogroup" aria-label="Color">
          {SWATCHES.map((s) => (
            <button key={s} role="radio" aria-checked={color === s} aria-label={`Color ${s}`} className="grid size-6 place-items-center rounded-full border border-border" style={{ background: s }} onClick={() => setColor(s)}>
              {color === s && <Check className="size-3 text-white" />}
            </button>
          ))}
        </div>
        <Button onClick={() => void add()} disabled={!name.trim()}>
          <Plus /> Add
        </Button>
      </div>
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${delCat?.name ?? 'category'}?`}
        description="Expenses, subscriptions and goals in this category move to the one you choose. Its budget is removed."
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!deleting || !reassign) return;
                void deleteCategory(deleting, reassign).then(() => {
                  toast.success('Category deleted');
                  setDeleting(null);
                });
              }}
            >
              Delete and move
            </Button>
          </>
        }
      >
        <Label htmlFor="cat-reassign">Move {counts.get(deleting ?? '') ?? 0} expenses to</Label>
        <Select id="cat-reassign" className="mt-1.5" value={reassign} onChange={(e) => setReassign(e.target.value)}>
          {cats
            .filter((c) => c.id !== deleting)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
      </Dialog>
    </Card>
  );
}

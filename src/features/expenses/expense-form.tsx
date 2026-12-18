import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { Paperclip, X, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { Switch } from '@/components/ui/primitives';
import { Money } from '@/components/ui/money';
import { useApp } from '@/app/context';
import { db } from '@/data/db';
import { addAttachment, getRuleForTemplate, removeAttachment, saveExpense, setRecurrence } from '@/data/repo';
import { getRate } from '@/domain/fx';
import { convertMinor, parseMoney, SUPPORTED_CURRENCIES } from '@/domain/money';
import { todayISO } from '@/domain/dates';
import { FREQUENCY_LABEL } from '@/domain/recurrence';
import { dateString, minorToInput, moneyString } from '@/lib/form';
import { PAYMENT_METHODS } from '@/lib/labels';
import { toastError } from '@/lib/toast';
import { AttachmentLink } from './attachment-link';
import type { Frequency, PaymentMethod } from '@/domain/types';

const MAX_FILE = 10 * 1024 * 1024;

const schema = z
  .object({
    date: dateString(),
    vendor: z.string().trim().min(1, 'Vendor is required').max(120),
    amount: moneyString({ required: true, positive: true }),
    currency: z.string().length(3),
    fxRate: z.string().trim(),
    categoryId: z.string().min(1, 'Choose a category'),
    paymentMethod: z.string(),
    taxDeductible: z.boolean(),
    billable: z.boolean(),
    billableClientId: z.string(),
    notes: z.string().max(2000),
    recurrence: z.enum(['none', 'weekly', 'monthly', 'quarterly', 'yearly']),
  })
  .superRefine((v, ctx) => {
    if (v.billable && !v.billableClientId) ctx.addIssue({ code: 'custom', path: ['billableClientId'], message: 'Choose the client to bill' });
    if (v.fxRate && !(Number(v.fxRate) > 0)) ctx.addIssue({ code: 'custom', path: ['fxRate'], message: 'Enter a positive rate' });
  });
type FormValues = z.infer<typeof schema>;

export function ExpenseForm({ open, onOpenChange, expenseId }: { open: boolean; onOpenChange: (o: boolean) => void; expenseId?: string }) {
  const { ledger, profile } = useApp();
  const existing = useLiveQuery(async () => (expenseId ? { e: await db.expenses.get(expenseId), rule: await getRuleForTemplate(expenseId) } : null), [expenseId]);
  const base = existing?.e?.baseCurrency ?? profile?.baseCurrency ?? 'USD';
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [removeExisting, setRemoveExisting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const categories = (ledger?.data.categories ?? []).filter((c) => !c.archived || c.id === existing?.e?.categoryId);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: blank(base, categories[0]?.id ?? '') });
  const { register, handleSubmit, formState, reset, setValue, control } = form;
  const errors = formState.errors;
  const [currency, date, amount, fxRate, billable] = useWatch({ control, name: ['currency', 'date', 'amount', 'fxRate', 'billable'] });

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setFileError(null);
    setRemoveExisting(false);
    const e = existing?.e;
    if (expenseId && e) {
      reset({
        date: e.date,
        vendor: e.vendor,
        amount: minorToInput(e.amount, e.currency),
        currency: e.currency,
        fxRate: e.currency === e.baseCurrency ? '' : String(e.fxRate),
        categoryId: e.categoryId,
        paymentMethod: e.paymentMethod,
        taxDeductible: e.taxDeductible,
        billable: e.billable,
        billableClientId: e.billableClientId ?? '',
        notes: e.notes,
        recurrence: existing?.rule?.frequency ?? 'none',
      });
    } else if (!expenseId) reset(blank(profile?.baseCurrency ?? 'USD', categories[0]?.id ?? ''));
  }, [open, expenseId, existing]);

  // Fill the historical rate for the expense date unless overridden.
  useEffect(() => {
    if (!open || !ledger || formState.dirtyFields.fxRate) return;
    if (currency === base) setValue('fxRate', '');
    else setValue('fxRate', String(getRate(ledger.data.rateIndex, currency, base, date || todayISO()) ?? ''));
  }, [currency, date, open, ledger, base]);

  const amtMinor = parseMoney(amount ?? '', currency ?? base) ?? 0;
  const converted = currency !== base && Number(fxRate) > 0 ? convertMinor(amtMinor, currency, base, Number(fxRate)) : null;

  const onSubmit = handleSubmit(async (v) => {
    try {
      let attachmentId = existing?.e?.attachmentId ?? null;
      if ((removeExisting || file) && attachmentId) {
        await removeAttachment(attachmentId);
        attachmentId = null;
      }
      if (file) attachmentId = await addAttachment(file, file.name);
      const id = await saveExpense({
        id: expenseId,
        date: v.date,
        vendor: v.vendor,
        amount: parseMoney(v.amount, v.currency) ?? 0,
        currency: v.currency,
        fxRate: v.currency === base ? 1 : Number(v.fxRate) || undefined,
        categoryId: v.categoryId,
        paymentMethod: v.paymentMethod as PaymentMethod,
        taxDeductible: v.taxDeductible,
        notes: v.notes,
        attachmentId,
        billable: v.billable,
        billableClientId: v.billable ? v.billableClientId : null,
      });
      await setRecurrence('expense', id, v.date, v.recurrence === 'none' ? null : (v.recurrence as Frequency));
      toast.success(expenseId ? 'Expense updated' : 'Expense added');
      onOpenChange(false);
    } catch (e) {
      toastError('Could not save expense', e);
    }
  });

  const pickFile = (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    if (!/^image\/|^application\/pdf$/.test(f.type)) return setFileError('Attach an image or a PDF.');
    if (f.size > MAX_FILE) return setFileError('Files must be 10 MB or smaller.');
    setFile(f);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={expenseId ? 'Edit expense' : 'New expense'}
      description={existing?.e?.subscriptionId ? 'Created automatically by a subscription renewal.' : 'Amounts keep their original currency; reports convert at the rate for this date.'}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            {expenseId ? 'Save changes' : 'Add expense'}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Field label="Vendor" htmlFor="e-vendor" error={errors.vendor?.message} className="sm:col-span-2">
          <Input autoFocus {...register('vendor')} {...errorProps('e-vendor', errors.vendor?.message)} placeholder="e.g. Adobe, Delta, WeWork" list="vendor-list" />
          <datalist id="vendor-list">
            {[...new Set((ledger?.data.expenses ?? []).map((x) => x.vendor))].slice(0, 200).map((vnd) => (
              <option key={vnd} value={vnd} />
            ))}
          </datalist>
        </Field>
        <Field label="Amount" htmlFor="e-amount" error={errors.amount?.message}>
          <div className="flex gap-1.5">
            <Input inputMode="decimal" {...register('amount')} {...errorProps('e-amount', errors.amount?.message)} className="text-right" placeholder="0.00" />
            <Select aria-label="Currency" {...register('currency')} className="w-[84px] shrink-0">
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="Date" htmlFor="e-date" error={errors.date?.message}>
          <Input type="date" {...register('date')} {...errorProps('e-date', errors.date?.message)} />
        </Field>
        {currency !== base && (
          <Field
            label={`Exchange rate (1 ${currency} = ? ${base})`}
            htmlFor="e-rate"
            error={errors.fxRate?.message}
            className="sm:col-span-2"
            hint={converted !== null ? <>Recorded as <Money value={converted} currency={base} /> using the rate for this date. Edit to override.</> : 'Rate for this date.'}
          >
            <Input inputMode="decimal" {...register('fxRate')} {...errorProps('e-rate', errors.fxRate?.message)} className="text-right" />
          </Field>
        )}
        <Field label="Category" htmlFor="e-cat" error={errors.categoryId?.message}>
          <Select {...register('categoryId')} {...errorProps('e-cat', errors.categoryId?.message)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Payment method" htmlFor="e-method">
          <Select {...register('paymentMethod')} id="e-method">
            {Object.entries(PAYMENT_METHODS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <ToggleRow id="e-ded" label="Tax deductible" hint="Included in the deductible expenses on the tax summary." checked={useWatch({ control, name: 'taxDeductible' })} onChange={(v) => setValue('taxDeductible', v, { shouldDirty: true })} />
        <ToggleRow id="e-bill" label="Billable to a client" hint="Add it to the client’s next invoice." checked={!!billable} onChange={(v) => setValue('billable', v, { shouldDirty: true })} />
        {billable && (
          <Field label="Bill to" htmlFor="e-client" error={errors.billableClientId?.message} className="sm:col-span-2">
            <Select {...register('billableClientId')} {...errorProps('e-client', errors.billableClientId?.message)}>
              <option value="">Choose a client…</option>
              {(ledger?.data.clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Repeat" htmlFor="e-recur" hint="Recurring expenses are created automatically when due.">
          <Select {...register('recurrence')} id="e-recur" disabled={!!existing?.e?.subscriptionId}>
            <option value="none">Does not repeat</option>
            {(['weekly', 'monthly', 'quarterly', 'yearly'] as Frequency[]).map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABEL[f]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Receipt</span>
          {file ? (
            <div className="flex h-8 items-center gap-2 rounded-md border border-border px-2 text-[13px]">
              <FileText className="size-4 text-subtle" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <Button size="icon-sm" variant="ghost" aria-label="Remove file" onClick={() => setFile(null)}>
                <X />
              </Button>
            </div>
          ) : existing?.e?.attachmentId && !removeExisting ? (
            <div className="flex h-8 items-center gap-2 rounded-md border border-border px-2 text-[13px]">
              <AttachmentLink id={existing.e.attachmentId} />
              <Button size="icon-sm" variant="ghost" aria-label="Remove receipt" className="ml-auto" onClick={() => setRemoveExisting(true)}>
                <X />
              </Button>
            </div>
          ) : (
            <Button onClick={() => fileRef.current?.click()} className="justify-start">
              <Paperclip /> Attach image or PDF
            </Button>
          )}
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-label="Receipt file" onChange={(e) => pickFile(e.target.files?.[0])} />
          {fileError && (
            <p role="alert" className="text-xs text-negative">
              {fileError}
            </p>
          )}
        </div>
        <Field label="Notes" htmlFor="e-notes" optional className="sm:col-span-2">
          <Textarea {...register('notes')} id="e-notes" rows={2} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

function ToggleRow({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <label htmlFor={id} className="text-[13px]">
        {label}
        <span className="block text-xs text-subtle">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function blank(currency: string, categoryId: string): FormValues {
  return { date: todayISO(), vendor: '', amount: '', currency, fxRate: '', categoryId, paymentMethod: 'card', taxDeductible: true, billable: false, billableClientId: '', notes: '', recurrence: 'none' };
}

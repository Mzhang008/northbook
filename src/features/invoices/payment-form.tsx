import { useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Sheet } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { Money } from '@/components/ui/money';
import { useApp } from '@/app/context';
import { savePayment } from '@/data/repo';
import { getRate } from '@/domain/fx';
import { convertMinor, parseMoney } from '@/domain/money';
import { todayISO } from '@/domain/dates';
import { dateString, minorToInput, moneyString } from '@/lib/form';
import { toastError } from '@/lib/toast';
import { PAYMENT_METHODS } from '@/lib/labels';
import type { PaymentMethod } from '@/domain/types';

const schema = z.object({
  amount: moneyString({ required: true, positive: true }),
  date: dateString(),
  method: z.string(),
  fees: moneyString({ positive: true, allowZero: true }),
  fxRate: z
    .string()
    .trim()
    .refine((s) => Number(s) > 0, { message: 'Enter a positive exchange rate' }),
  reference: z.string().max(120),
  notes: z.string().max(1000),
});
type FormValues = z.infer<typeof schema>;

export function PaymentForm({ open, onOpenChange, invoiceId, paymentId }: { open: boolean; onOpenChange: (o: boolean) => void; invoiceId: string; paymentId?: string }) {
  const { ledger } = useApp();
  const view = ledger?.invoiceById.get(invoiceId);
  const existing = view?.payments.find((p) => p.payment.id === paymentId)?.payment;
  const base = view?.invoice.baseCurrency ?? 'USD';
  const cur = view?.invoice.currency ?? 'USD';
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { amount: '', date: todayISO(), method: 'bank_transfer', fees: '', fxRate: '1', reference: '', notes: '' } });
  const { register, handleSubmit, formState, reset, setValue, setError, control } = form;
  const errors = formState.errors;
  const date = useWatch({ control, name: 'date' });
  const amountStr = useWatch({ control, name: 'amount' });
  const rateStr = useWatch({ control, name: 'fxRate' });

  const rateFor = (d: string) => (ledger ? (getRate(ledger.data.rateIndex, cur, base, d) ?? 1) : 1);

  useEffect(() => {
    if (!open || !view) return;
    if (existing) {
      reset({ amount: minorToInput(existing.amount, cur), date: existing.date, method: existing.method, fees: existing.fees ? minorToInput(existing.fees, cur) : '', fxRate: String(existing.fxRate), reference: existing.reference, notes: existing.notes });
    } else {
      const d = todayISO();
      reset({ amount: minorToInput(view.balance, cur), date: d, method: 'bank_transfer', fees: '', fxRate: String(rateFor(d)), reference: '', notes: '' });
    }
  }, [open, paymentId, invoiceId]);

  // Historical rate for the payment date unless the user overrides it.
  useEffect(() => {
    if (!open || !date || formState.dirtyFields.fxRate || cur === base) return;
    setValue('fxRate', String(rateFor(date)));
  }, [date]);

  const preview = useMemo(() => {
    const amt = parseMoney(amountStr ?? '', cur) ?? 0;
    const r = Number(rateStr) || 0;
    const atPay = convertMinor(amt, cur, base, r);
    const atInv = view ? convertMinor(amt, cur, base, view.invoice.fxRate) : atPay;
    return { atPay, gain: atPay - atInv };
  }, [amountStr, rateStr, cur, base, view]);

  if (!view) return null;
  const maxAllowed = view.balance + (existing?.amount ?? 0);

  const onSubmit = handleSubmit(async (v) => {
    const amount = parseMoney(v.amount, cur) ?? 0;
    if (amount > maxAllowed) {
      setError('amount', { message: `This is more than the balance due (${minorToInput(maxAllowed, cur)} ${cur})` });
      return;
    }
    if (v.date < view.invoice.issueDate) {
      setError('date', { message: 'Payment date is before the invoice date' });
      return;
    }
    try {
      await savePayment({ id: paymentId, invoiceId, amount, date: v.date, method: v.method as PaymentMethod, fees: parseMoney(v.fees, cur) ?? 0, fxRate: Number(v.fxRate), reference: v.reference, notes: v.notes });
      toast.success(amount >= maxAllowed ? `${view.invoice.number} is paid in full` : 'Payment recorded');
      onOpenChange(false);
    } catch (e) {
      toastError('Could not save payment', e);
    }
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={existing ? 'Edit payment' : `Record payment · ${view.invoice.number}`}
      description={`${view.client?.name ?? ''} · balance due ${minorToInput(view.balance, cur)} ${cur}`}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            {existing ? 'Save payment' : 'Record payment'}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Field label={`Amount received (${cur})`} htmlFor="p-amount" error={errors.amount?.message}>
          <Input inputMode="decimal" autoFocus {...register('amount')} {...errorProps('p-amount', errors.amount?.message)} className="text-right" />
        </Field>
        <Field label="Payment date" htmlFor="p-date" error={errors.date?.message}>
          <Input type="date" {...register('date')} {...errorProps('p-date', errors.date?.message)} />
        </Field>
        <Field label="Method" htmlFor="p-method">
          <Select {...register('method')} id="p-method">
            {Object.entries(PAYMENT_METHODS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Processor fees (${cur})`} htmlFor="p-fees" error={errors.fees?.message} hint="Counted as an expense on the payment date." optional>
          <Input inputMode="decimal" {...register('fees')} {...errorProps('p-fees', errors.fees?.message)} placeholder="0.00" className="text-right" />
        </Field>
        {cur !== base && (
          <div className="rounded-md border border-border bg-surface-2/50 p-3 sm:col-span-2">
            <Field label={`Exchange rate on payment date (1 ${cur} = ? ${base})`} htmlFor="p-rate" error={errors.fxRate?.message} hint={`Invoice was issued at ${view.invoice.fxRate.toPrecision(6)}. The rate for the payment date is filled in; edit it to match your bank.`}>
              <Input inputMode="decimal" {...register('fxRate')} {...errorProps('p-rate', errors.fxRate?.message)} className="text-right" />
            </Field>
            <dl className="mt-3 grid grid-cols-2 gap-1 text-[13px]">
              <dt className="text-subtle">Received in {base}</dt>
              <dd className="num">
                <Money value={preview.atPay} currency={base} />
              </dd>
              <dt className="text-subtle">Exchange-rate gain/loss</dt>
              <dd className="num">
                <Money value={preview.gain} currency={base} signed />
              </dd>
            </dl>
          </div>
        )}
        <Field label="Reference" htmlFor="p-ref" optional>
          <Input {...register('reference')} id="p-ref" placeholder="Bank reference" />
        </Field>
        <Field label="Notes" htmlFor="p-notes" optional className="sm:col-span-2">
          <Textarea {...register('notes')} id="p-notes" rows={2} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

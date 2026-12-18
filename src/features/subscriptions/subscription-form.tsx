import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Sheet } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { Switch } from '@/components/ui/primitives';
import { useApp } from '@/app/context';
import { saveSubscription } from '@/data/repo';
import { parseMoney, SUPPORTED_CURRENCIES } from '@/domain/money';
import { addDaysISO, todayISO } from '@/domain/dates';
import { renewalsDue } from '@/domain/recurrence';
import { dateString, minorToInput, moneyString } from '@/lib/form';
import { PAYMENT_METHODS } from '@/lib/labels';
import { toastError } from '@/lib/toast';
import { SUB_STATUS_LABEL } from '@/components/ui/badge';
import type { BillingCycle, PaymentMethod, SubscriptionStatus } from '@/domain/types';

const schema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    vendor: z.string().trim().max(120),
    cost: moneyString({ required: true, positive: true }),
    currency: z.string().length(3),
    billingCycle: z.enum(['monthly', 'annual', 'custom']),
    customIntervalMonths: z.coerce.number().int('Whole months only').min(1, 'At least 1 month').max(60, 'At most 60 months'),
    nextRenewal: dateString(),
    categoryId: z.string().min(1, 'Choose a category'),
    paymentMethod: z.string(),
    status: z.enum(['trial', 'active', 'paused', 'cancelled']),
    trialEndDate: z.string(),
    reviewForCancellation: z.boolean(),
    notes: z.string().max(2000),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'trial' && !v.trialEndDate) ctx.addIssue({ code: 'custom', path: ['trialEndDate'], message: 'When does the trial end?' });
  });
type FormValues = z.infer<typeof schema>;

export function SubscriptionForm({ open, onOpenChange, subscriptionId }: { open: boolean; onOpenChange: (o: boolean) => void; subscriptionId?: string }) {
  const { ledger, profile } = useApp();
  const existing = subscriptionId ? ledger?.data.subscriptions.find((s) => s.id === subscriptionId) : undefined;
  const categories = (ledger?.data.categories ?? []).filter((c) => !c.archived || c.id === existing?.categoryId);
  const defaultCat = categories.find((c) => c.id === 'cat-software')?.id ?? categories[0]?.id ?? '';
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: blank(profile?.baseCurrency ?? 'USD', defaultCat) });
  const { register, handleSubmit, reset, formState, setValue, control } = form;
  const errors = formState.errors;
  const status = useWatch({ control, name: 'status' });
  const cycle = useWatch({ control, name: 'billingCycle' });

  useEffect(() => {
    if (!open) return;
    if (existing)
      reset({
        name: existing.name,
        vendor: existing.vendor,
        cost: minorToInput(existing.cost, existing.currency),
        currency: existing.currency,
        billingCycle: existing.billingCycle,
        customIntervalMonths: existing.customIntervalMonths,
        nextRenewal: existing.nextRenewal,
        categoryId: existing.categoryId,
        paymentMethod: existing.paymentMethod,
        status: existing.status,
        trialEndDate: existing.trialEndDate ?? '',
        reviewForCancellation: existing.reviewForCancellation,
        notes: existing.notes,
      });
    else reset(blank(profile?.baseCurrency ?? 'USD', defaultCat));
  }, [open, subscriptionId]);

  const onSubmit = handleSubmit(async (v) => {
    try {
      let nextRenewal = v.nextRenewal;
      // Resuming a paused subscription rolls a past renewal date forward instead of back-billing.
      if (existing && existing.status !== 'active' && v.status === 'active' && nextRenewal < todayISO()) {
        nextRenewal = renewalsDue(nextRenewal, v.billingCycle as BillingCycle, v.customIntervalMonths, addDaysISO(todayISO(), -1)).next;
      }
      await saveSubscription({
        id: subscriptionId,
        name: v.name,
        vendor: v.vendor || v.name,
        cost: parseMoney(v.cost, v.currency) ?? 0,
        currency: v.currency,
        billingCycle: v.billingCycle as BillingCycle,
        customIntervalMonths: v.customIntervalMonths,
        nextRenewal,
        categoryId: v.categoryId,
        paymentMethod: v.paymentMethod as PaymentMethod,
        trialEndDate: v.status === 'trial' ? v.trialEndDate || null : (existing?.trialEndDate ?? null),
        status: v.status as SubscriptionStatus,
        reviewForCancellation: v.reviewForCancellation,
        notes: v.notes,
        startedAt: existing?.startedAt ?? (v.status === 'trial' ? todayISO() : nextRenewal),
      });
      toast.success(subscriptionId ? 'Subscription updated' : 'Subscription added');
      onOpenChange(false);
    } catch (e) {
      toastError('Could not save subscription', e);
    }
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={subscriptionId ? 'Edit subscription' : 'New subscription'}
      description="Each renewal creates the matching expense automatically."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            {subscriptionId ? 'Save changes' : 'Add subscription'}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Field label="Name" htmlFor="s-name" error={errors.name?.message}>
          <Input autoFocus {...register('name')} {...errorProps('s-name', errors.name?.message)} placeholder="Figma Professional" />
        </Field>
        <Field label="Vendor" htmlFor="s-vendor" optional>
          <Input {...register('vendor')} id="s-vendor" placeholder="Figma" />
        </Field>
        <Field label="Cost per cycle" htmlFor="s-cost" error={errors.cost?.message}>
          <div className="flex gap-1.5">
            <Input inputMode="decimal" {...register('cost')} {...errorProps('s-cost', errors.cost?.message)} className="text-right" placeholder="49.00" />
            <Select aria-label="Currency" {...register('currency')} className="w-[84px] shrink-0">
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="Billing cycle" htmlFor="s-cycle">
          <div className="flex gap-1.5">
            <Select {...register('billingCycle')} id="s-cycle">
              <option value="monthly">Monthly</option>
              <option value="annual">Annual</option>
              <option value="custom">Every N months</option>
            </Select>
            {cycle === 'custom' && <Input aria-label="Months between renewals" type="number" min={1} max={60} {...register('customIntervalMonths')} aria-invalid={errors.customIntervalMonths ? true : undefined} className="w-20 text-right" />}
          </div>
          {errors.customIntervalMonths && <p className="text-xs text-negative">{errors.customIntervalMonths.message}</p>}
        </Field>
        <Field label="Next renewal" htmlFor="s-next" error={errors.nextRenewal?.message}>
          <Input type="date" {...register('nextRenewal')} {...errorProps('s-next', errors.nextRenewal?.message)} />
        </Field>
        <Field label="Status" htmlFor="s-status">
          <Select {...register('status')} id="s-status">
            {(Object.keys(SUB_STATUS_LABEL) as SubscriptionStatus[]).map((s) => (
              <option key={s} value={s}>
                {SUB_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        {status === 'trial' && (
          <Field label="Trial ends" htmlFor="s-trial" error={errors.trialEndDate?.message}>
            <Input type="date" {...register('trialEndDate')} {...errorProps('s-trial', errors.trialEndDate?.message)} />
          </Field>
        )}
        <Field label="Category" htmlFor="s-cat" error={errors.categoryId?.message}>
          <Select {...register('categoryId')} {...errorProps('s-cat', errors.categoryId?.message)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Payment method" htmlFor="s-method">
          <Select {...register('paymentMethod')} id="s-method">
            {Object.entries(PAYMENT_METHODS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 sm:col-span-2">
          <label htmlFor="s-review" className="text-[13px]">
            Review for cancellation
            <span className="block text-xs text-subtle">Flag tools you’re not sure you still need. Renewal alerts call it out.</span>
          </label>
          <Switch id="s-review" checked={useWatch({ control, name: 'reviewForCancellation' })} onCheckedChange={(v) => setValue('reviewForCancellation', v, { shouldDirty: true })} />
        </div>
        <Field label="Notes" htmlFor="s-notes" optional className="sm:col-span-2">
          <Textarea {...register('notes')} id="s-notes" rows={2} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

function blank(currency: string, categoryId: string): FormValues {
  return { name: '', vendor: '', cost: '', currency, billingCycle: 'monthly', customIntervalMonths: 1, nextRenewal: todayISO(), categoryId, paymentMethod: 'card', status: 'active', trialEndDate: '', reviewForCancellation: false, notes: '' };
}

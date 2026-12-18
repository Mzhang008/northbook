import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Sheet, Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { useApp } from '@/app/context';
import { addContribution, saveGoal } from '@/data/repo';
import { parseMoney, SUPPORTED_CURRENCIES } from '@/domain/money';
import { todayISO } from '@/domain/dates';
import { GOAL_TYPE_LABEL, goalUsesAutoTracking } from '@/domain/goals';
import { dateString, minorToInput, moneyString } from '@/lib/form';
import { toastError } from '@/lib/toast';
import type { GoalType } from '@/domain/types';

const goalSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    type: z.enum(['revenue', 'savings', 'tax_reserve', 'debt_payoff', 'spending_cap']),
    target: moneyString({ required: true, positive: true }),
    currency: z.string().length(3),
    startDate: dateString(),
    deadline: dateString(),
    categoryId: z.string(),
    tracking: z.enum(['auto', 'manual']),
    notes: z.string().max(2000),
  })
  .superRefine((v, ctx) => {
    if (v.deadline <= v.startDate) ctx.addIssue({ code: 'custom', path: ['deadline'], message: 'Deadline must be after the start date' });
  });
type GoalValues = z.infer<typeof goalSchema>;

const TYPE_HINT: Record<GoalType, string> = {
  revenue: 'Progress comes from payments received on invoices (net of tax) between the start date and deadline.',
  savings: 'Log transfers into your savings or emergency fund as contributions.',
  tax_reserve: 'Log money set aside for taxes. The dashboard shows the estimated reserve you need.',
  debt_payoff: 'Set the debt balance as the target and log each repayment.',
  spending_cap: 'Progress is your spending in the period. Stay under the cap to stay on track.',
};

export function GoalForm({ open, onOpenChange, goalId }: { open: boolean; onOpenChange: (o: boolean) => void; goalId?: string }) {
  const { ledger, profile } = useApp();
  const existing = goalId ? ledger?.data.goals.find((g) => g.id === goalId) : undefined;
  const form = useForm<GoalValues>({ resolver: zodResolver(goalSchema), defaultValues: blank(profile?.baseCurrency ?? 'USD') });
  const { register, handleSubmit, reset, formState, control, setValue } = form;
  const errors = formState.errors;
  const type = useWatch({ control, name: 'type' }) as GoalType;
  const tracking = useWatch({ control, name: 'tracking' });

  useEffect(() => {
    if (!open) return;
    if (existing)
      reset({
        name: existing.name,
        type: existing.type,
        target: minorToInput(existing.target, existing.currency),
        currency: existing.currency,
        startDate: existing.startDate,
        deadline: existing.deadline,
        categoryId: existing.categoryId ?? '',
        tracking: existing.tracking,
        notes: existing.notes,
      });
    else reset(blank(profile?.baseCurrency ?? 'USD'));
  }, [open, goalId]);

  useEffect(() => {
    if (!existing) setValue('tracking', goalUsesAutoTracking(type) ? 'auto' : 'manual');
  }, [type, existing, setValue]);

  const onSubmit = handleSubmit(async (v) => {
    try {
      await saveGoal({
        id: goalId,
        name: v.name,
        type: v.type,
        target: parseMoney(v.target, v.currency) ?? 0,
        currency: v.currency,
        startDate: v.startDate,
        deadline: v.deadline,
        categoryId: v.type === 'spending_cap' && v.categoryId ? v.categoryId : null,
        tracking: goalUsesAutoTracking(v.type) ? v.tracking : 'manual',
        archived: existing?.archived ?? false,
        notes: v.notes,
      });
      toast.success(goalId ? 'Goal updated' : 'Goal created');
      onOpenChange(false);
    } catch (e) {
      toastError('Could not save goal', e);
    }
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={goalId ? 'Edit goal' : 'New goal'}
      description={TYPE_HINT[type]}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            {goalId ? 'Save changes' : 'Create goal'}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Field label="Goal name" htmlFor="g-name" error={errors.name?.message} className="sm:col-span-2">
          <Input autoFocus {...register('name')} {...errorProps('g-name', errors.name?.message)} placeholder="Emergency fund" />
        </Field>
        <Field label="Type" htmlFor="g-type">
          <Select {...register('type')} id="g-type">
            {(Object.keys(GOAL_TYPE_LABEL) as GoalType[]).map((t) => (
              <option key={t} value={t}>
                {GOAL_TYPE_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={type === 'spending_cap' ? 'Spending cap' : type === 'debt_payoff' ? 'Debt balance' : 'Target'} htmlFor="g-target" error={errors.target?.message}>
          <div className="flex gap-1.5">
            <Input inputMode="decimal" {...register('target')} {...errorProps('g-target', errors.target?.message)} className="text-right" placeholder="10,000" />
            <Select aria-label="Currency" {...register('currency')} className="w-[84px] shrink-0">
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="Start date" htmlFor="g-start" error={errors.startDate?.message}>
          <Input type="date" {...register('startDate')} {...errorProps('g-start', errors.startDate?.message)} />
        </Field>
        <Field label="Deadline" htmlFor="g-deadline" error={errors.deadline?.message}>
          <Input type="date" {...register('deadline')} {...errorProps('g-deadline', errors.deadline?.message)} />
        </Field>
        {goalUsesAutoTracking(type) && (
          <Field label="Track progress" htmlFor="g-tracking">
            <Select {...register('tracking')} id="g-tracking">
              <option value="auto">{type === 'revenue' ? 'From paid invoices' : 'From expenses'}</option>
              <option value="manual">From contributions I enter</option>
            </Select>
          </Field>
        )}
        {type === 'spending_cap' && tracking === 'auto' && (
          <Field label="Category" htmlFor="g-cat" hint="Leave as all to cap total spending.">
            <Select {...register('categoryId')} id="g-cat">
              <option value="">All categories</option>
              {(ledger?.data.categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Notes" htmlFor="g-notes" optional className="sm:col-span-2">
          <Textarea {...register('notes')} id="g-notes" rows={2} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

function blank(currency: string): GoalValues {
  const y = Number(todayISO().slice(0, 4));
  return { name: '', type: 'savings', target: '', currency, startDate: todayISO(), deadline: `${y + 1}-12-31`, categoryId: '', tracking: 'manual', notes: '' };
}

const contribSchema = z.object({
  amount: moneyString({ required: true }),
  direction: z.enum(['in', 'out']),
  date: dateString(),
  note: z.string().max(200),
});
type ContribValues = z.infer<typeof contribSchema>;

export function ContributionForm({ open, onOpenChange, goalId }: { open: boolean; onOpenChange: (o: boolean) => void; goalId: string }) {
  const { ledger } = useApp();
  const goal = ledger?.data.goals.find((g) => g.id === goalId);
  const form = useForm<ContribValues>({ resolver: zodResolver(contribSchema), defaultValues: { amount: '', direction: 'in', date: todayISO(), note: '' } });
  const { register, handleSubmit, reset, formState } = form;
  const errors = formState.errors;
  useEffect(() => {
    if (open) reset({ amount: '', direction: 'in', date: todayISO(), note: '' });
  }, [open, reset]);
  if (!goal) return null;
  const onSubmit = handleSubmit(async (v) => {
    const amt = Math.abs(parseMoney(v.amount, goal.currency) ?? 0);
    if (!amt) return;
    try {
      await addContribution({ goalId, date: v.date, amount: v.direction === 'out' ? -amt : amt, note: v.note });
      toast.success('Contribution added');
      onOpenChange(false);
    } catch (e) {
      toastError('Could not add contribution', e);
    }
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Add to ${goal.name}`}
      description={goal.type === 'debt_payoff' ? 'Log a repayment toward this debt.' : 'Log money moved toward this goal.'}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            Save
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void onSubmit(e)} noValidate>
        <Field label={`Amount (${goal.currency})`} htmlFor="gc-amount" error={errors.amount?.message}>
          <Input autoFocus inputMode="decimal" {...register('amount')} {...errorProps('gc-amount', errors.amount?.message)} className="text-right" />
        </Field>
        <Field label="Type" htmlFor="gc-dir">
          <Select {...register('direction')} id="gc-dir">
            <option value="in">{goal.type === 'debt_payoff' ? 'Repayment' : 'Contribution'}</option>
            <option value="out">Withdrawal</option>
          </Select>
        </Field>
        <Field label="Date" htmlFor="gc-date" error={errors.date?.message}>
          <Input type="date" {...register('date')} {...errorProps('gc-date', errors.date?.message)} />
        </Field>
        <Field label="Note" htmlFor="gc-note" optional>
          <Input {...register('note')} id="gc-note" />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}

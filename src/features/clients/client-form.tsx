import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { Switch } from '@/components/ui/primitives';
import { db } from '@/data/db';
import { saveClient } from '@/data/repo';
import { SUPPORTED_CURRENCIES } from '@/domain/money';
import { COUNTRY_CODES, CURRENCY_FOR_COUNTRY, countryName } from '@/lib/countries';
import { moneyString, minorToInput, parseOrZero } from '@/lib/form';
import { termsFromKind } from '@/domain/invoice';
import { useApp } from '@/app/context';
import { toastError } from '@/lib/toast';
import type { PaymentTermsKind } from '@/domain/types';

const schema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    company: z.string().trim().max(160),
    email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
    phone: z.string().trim().max(40),
    country: z.string().min(2, 'Choose a country'),
    address: z.string().max(500),
    currency: z.string().length(3),
    taxId: z.string().trim().max(60),
    termsKind: z.enum(['net7', 'net15', 'net30', 'custom']),
    customDays: z.coerce.number().int('Whole days only').min(0, 'Can’t be negative').max(365, 'Max 365 days'),
    defaultRate: moneyString({ positive: true, allowZero: true }),
    tags: z.string(),
    notes: z.string().max(2000),
    isBusiness: z.boolean(),
    contacts: z.array(
      z.object({
        id: z.string().optional(),
        name: z.string().trim().min(1, 'Name is required'),
        email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
        phone: z.string().trim(),
        role: z.string().trim(),
        isPrimary: z.boolean(),
      }),
    ),
  });
type FormValues = z.infer<typeof schema>;

export function ClientForm({ open, onOpenChange, clientId, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; clientId?: string; onSaved?: (id: string) => void }) {
  const { profile } = useApp();
  const existing = useLiveQuery(async () => (clientId ? { client: await db.clients.get(clientId), contacts: await db.contacts.where('clientId').equals(clientId).toArray() } : null), [clientId]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: blank(profile?.baseCurrency ?? 'USD', profile?.defaultPaymentTerms.kind ?? 'net30', profile?.defaultPaymentTerms.days ?? 30),
  });
  const { register, handleSubmit, formState, reset, watch, setValue, control } = form;
  const contacts = useFieldArray({ control, name: 'contacts' });
  const errors = formState.errors;

  useEffect(() => {
    if (!open) return;
    if (clientId && existing?.client) {
      const c = existing.client;
      reset({
        name: c.name,
        company: c.company,
        email: c.email,
        phone: c.phone,
        country: c.country,
        address: c.address,
        currency: c.currency,
        taxId: c.taxId,
        termsKind: c.paymentTerms.kind,
        customDays: c.paymentTerms.days,
        defaultRate: c.defaultRate ? minorToInput(c.defaultRate, c.currency) : '',
        tags: c.tags.join(', '),
        notes: c.notes,
        isBusiness: c.isBusiness,
        contacts: existing.contacts.map((x) => ({ id: x.id, name: x.name, email: x.email, phone: x.phone, role: x.role, isPrimary: x.isPrimary })),
      });
    } else if (!clientId) {
      reset(blank(profile?.baseCurrency ?? 'USD', profile?.defaultPaymentTerms.kind ?? 'net30', profile?.defaultPaymentTerms.days ?? 30));
    }
  }, [open, clientId, existing, reset, profile]);

  const termsKind = watch('termsKind');
  const currency = watch('currency');

  const onSubmit = handleSubmit(async (v) => {
    try {
      const id = await saveClient(
        {
          id: clientId,
          name: v.name,
          company: v.company,
          email: v.email,
          phone: v.phone,
          country: v.country,
          address: v.address,
          currency: v.currency,
          taxId: v.taxId,
          paymentTerms: termsFromKind(v.termsKind as PaymentTermsKind, v.customDays),
          defaultRate: parseOrZero(v.defaultRate, v.currency),
          tags: v.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          notes: v.notes,
          isBusiness: v.isBusiness,
        },
        v.contacts.map((c, i) => ({ ...c, isPrimary: v.contacts.some((x) => x.isPrimary) ? c.isPrimary : i === 0 })),
      );
      toast.success(clientId ? 'Client updated' : 'Client added');
      onOpenChange(false);
      onSaved?.(id);
    } catch (e) {
      toastError('Could not save client', e);
    }
  });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={clientId ? 'Edit client' : 'New client'}
      description="Billing details are used on invoices and for currency conversion."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => void onSubmit()} loading={formState.isSubmitting}>
            {clientId ? 'Save changes' : 'Add client'}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
        <Field label="Client name" htmlFor="c-name" error={errors.name?.message}>
          <Input {...register('name')} {...errorProps('c-name', errors.name?.message)} autoFocus placeholder="Northwind Labs" />
        </Field>
        <Field label="Company (legal name)" htmlFor="c-company" optional>
          <Input {...register('company')} id="c-company" placeholder="Northwind Labs Inc." />
        </Field>
        <Field label="Billing email" htmlFor="c-email" error={errors.email?.message} optional>
          <Input type="email" {...register('email')} {...errorProps('c-email', errors.email?.message)} placeholder="ap@company.com" />
        </Field>
        <Field label="Phone" htmlFor="c-phone" optional>
          <Input {...register('phone')} id="c-phone" />
        </Field>
        <Field label="Country" htmlFor="c-country" error={errors.country?.message}>
          <Select
            {...register('country', {
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                const cur = CURRENCY_FOR_COUNTRY[e.target.value];
                if (cur && !formState.dirtyFields.currency) setValue('currency', cur);
              },
            })}
            id="c-country"
          >
            {COUNTRY_CODES.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Billing currency" htmlFor="c-currency" hint="Invoices for this client are issued in this currency.">
          <Select {...register('currency')} id="c-currency">
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Address" htmlFor="c-address" className="sm:col-span-2" optional>
          <Textarea {...register('address')} id="c-address" rows={3} />
        </Field>
        <Field label="Tax / VAT ID" htmlFor="c-tax" optional>
          <Input {...register('taxId')} id="c-tax" placeholder="DE 123 456 789" />
        </Field>
        <Field label={`Default rate (${currency})`} htmlFor="c-rate" error={errors.defaultRate?.message} optional>
          <Input inputMode="decimal" {...register('defaultRate')} {...errorProps('c-rate', errors.defaultRate?.message)} placeholder="150.00" className="text-right" />
        </Field>
        <Field label="Payment terms" htmlFor="c-terms">
          <Select {...register('termsKind')} id="c-terms">
            <option value="net7">Net 7</option>
            <option value="net15">Net 15</option>
            <option value="net30">Net 30</option>
            <option value="custom">Custom</option>
          </Select>
        </Field>
        {termsKind === 'custom' ? (
          <Field label="Days until due" htmlFor="c-days" error={errors.customDays?.message}>
            <Input type="number" min={0} max={365} {...register('customDays')} {...errorProps('c-days', errors.customDays?.message)} className="text-right" />
          </Field>
        ) : (
          <div className="hidden sm:block" />
        )}
        <Field label="Tags" htmlFor="c-tags" hint="Comma separated, e.g. retainer, enterprise" optional>
          <Input {...register('tags')} id="c-tags" />
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 sm:self-end">
          <label htmlFor="c-business" className="text-[13px]">
            Business client
            <span className="block text-xs text-subtle">Enables reverse-charge notes for cross-border invoices.</span>
          </label>
          <Switch id="c-business" checked={watch('isBusiness')} onCheckedChange={(v) => setValue('isBusiness', v, { shouldDirty: true })} />
        </div>
        <Field label="Notes" htmlFor="c-notes" className="sm:col-span-2" optional>
          <Textarea {...register('notes')} id="c-notes" rows={2} />
        </Field>

        <fieldset className="sm:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <legend className="text-xs font-medium text-muted">Contacts</legend>
            <Button size="sm" variant="ghost" onClick={() => contacts.append({ name: '', email: '', phone: '', role: '', isPrimary: contacts.fields.length === 0 })}>
              <Plus /> Add contact
            </Button>
          </div>
          {contacts.fields.length === 0 && <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-subtle">No contacts yet. Add the people you work with at this client.</p>}
          <div className="space-y-2">
            {contacts.fields.map((f, i) => {
              const err = errors.contacts?.[i];
              return (
                <div key={f.id} className="grid grid-cols-2 gap-2 rounded-md border border-border p-2.5 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <Input aria-label="Contact name" placeholder="Name" {...register(`contacts.${i}.name`)} aria-invalid={err?.name ? true : undefined} />
                  <Input aria-label="Contact email" placeholder="Email" {...register(`contacts.${i}.email`)} aria-invalid={err?.email ? true : undefined} />
                  <Input aria-label="Contact role" placeholder="Role" {...register(`contacts.${i}.role`)} />
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      <input type="radio" name="primary-contact" checked={watch(`contacts.${i}.isPrimary`)} onChange={() => contacts.fields.forEach((_, k) => setValue(`contacts.${k}.isPrimary`, k === i, { shouldDirty: true }))} className="accent-[rgb(var(--accent))]" />
                      Primary
                    </label>
                    <Button size="icon-sm" variant="ghost" aria-label="Remove contact" onClick={() => contacts.remove(i)}>
                      <Trash2 />
                    </Button>
                  </div>
                  {(err?.name || err?.email) && <p className="col-span-full text-xs text-negative">{err.name?.message ?? err.email?.message}</p>}
                </div>
              );
            })}
          </div>
        </fieldset>
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

function blank(currency: string, kind: PaymentTermsKind, days: number): FormValues {
  return { name: '', company: '', email: '', phone: '', country: 'US', address: '', currency, taxId: '', termsKind: kind, customDays: days, defaultRate: '', tags: '', notes: '', isBusiness: true, contacts: [] };
}

import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/primitives';
import { Field, Input, Select, Textarea, errorProps } from '@/components/ui/input';
import { updateProfile } from '@/data/repo';
import { COUNTRY_CODES, countryName } from '@/lib/countries';
import { formatInvoiceNumber, termsFromKind } from '@/domain/invoice';
import { todayISO } from '@/domain/dates';
import type { PaymentTermsKind } from '@/domain/types';

const schema = z.object({
  name: z.string().trim().min(1, 'Business name is required').max(120),
  legalName: z.string().trim().max(160),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
  phone: z.string().max(40),
  website: z.string().max(120),
  address: z.string().max(500),
  country: z.string(),
  taxId: z.string().max(60),
  paymentDetails: z.string().max(1000),
  invoiceNumberFormat: z
    .string()
    .trim()
    .min(1, 'Required')
    .refine((s) => /\{SEQ(:\d+)?\}/.test(s), { message: 'Include {SEQ} or {SEQ:4} so numbers are unique' }),
  nextInvoiceSequence: z.coerce.number().int().min(1, 'Must be 1 or more'),
  termsKind: z.enum(['net7', 'net15', 'net30', 'custom']),
  customDays: z.coerce.number().int().min(0).max(365),
  defaultInvoiceNotes: z.string().max(2000),
  defaultInvoiceTerms: z.string().max(2000),
  reverseChargeNote: z.string().max(1000),
  incomeTaxReservePct: z.coerce.number().min(0, '0–100').max(100, '0–100'),
  accountingBasis: z.enum(['accrual', 'cash']),
});
type Values = z.infer<typeof schema>;

export function BusinessSettings({ section }: { section: 'business' | 'invoicing' }) {
  const { profile } = useApp();
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const { register, handleSubmit, reset, formState, watch } = form;
  const errors = formState.errors;
  const fileRef = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    reset({
      name: profile.name,
      legalName: profile.legalName,
      email: profile.email,
      phone: profile.phone,
      website: profile.website,
      address: profile.address,
      country: profile.country,
      taxId: profile.taxId,
      paymentDetails: profile.paymentDetails,
      invoiceNumberFormat: profile.invoiceNumberFormat,
      nextInvoiceSequence: profile.nextInvoiceSequence,
      termsKind: profile.defaultPaymentTerms.kind,
      customDays: profile.defaultPaymentTerms.days,
      defaultInvoiceNotes: profile.defaultInvoiceNotes,
      defaultInvoiceTerms: profile.defaultInvoiceTerms,
      reverseChargeNote: profile.reverseChargeNote,
      incomeTaxReservePct: profile.incomeTaxReservePct,
      accountingBasis: profile.accountingBasis,
    });
  }, [profile, reset]);

  if (!profile) return null;
  const fmt = watch('invoiceNumberFormat') ?? profile.invoiceNumberFormat;
  const seq = Number(watch('nextInvoiceSequence')) || 1;
  const termsKind = watch('termsKind');

  const onSubmit = handleSubmit(async (v) => {
    const { termsKind: tk, customDays, ...rest } = v;
    await updateProfile({ ...rest, defaultPaymentTerms: termsFromKind(tk as PaymentTermsKind, customDays) });
    toast.success('Settings saved');
    reset(v);
  });

  const onLogo = (file: File | undefined) => {
    setLogoError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setLogoError('Use a PNG or JPEG image.');
    if (file.size > 600 * 1024) return setLogoError('Logo must be under 600 KB.');
    const reader = new FileReader();
    reader.onload = () => void updateProfile({ logoDataUrl: String(reader.result) }).then(() => toast.success('Logo updated'));
    reader.readAsDataURL(file);
  };

  const saveBar = (
    <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
      {formState.isDirty && <span className="mr-auto text-xs text-subtle">Unsaved changes</span>}
      <Button disabled={!formState.isDirty} onClick={() => reset()}>
        Discard
      </Button>
      <Button variant="primary" disabled={!formState.isDirty} loading={formState.isSubmitting} onClick={() => void onSubmit()}>
        Save changes
      </Button>
    </div>
  );

  if (section === 'business')
    return (
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        <Card>
          <CardHeader title="Branding" description="Shown on invoices and PDF exports." />
          <div className="flex flex-wrap items-center gap-4 p-4">
            <div className="grid h-16 w-40 place-items-center overflow-hidden rounded-md border border-dashed border-border-strong bg-white">
              {profile.logoDataUrl ? <img src={profile.logoDataUrl} alt="Business logo" className="max-h-14 max-w-36 object-contain" /> : <span className="text-xs text-zinc-500">No logo</span>}
            </div>
            <div className="flex gap-2">
              <Button onClick={() => fileRef.current?.click()}>
                <ImagePlus /> {profile.logoDataUrl ? 'Replace logo' : 'Upload logo'}
              </Button>
              {profile.logoDataUrl && (
                <Button variant="ghost" onClick={() => void updateProfile({ logoDataUrl: null })}>
                  <Trash2 /> Remove
                </Button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label="Logo file" onChange={(e) => onLogo(e.target.files?.[0])} />
            {logoError && <p className="w-full text-xs text-negative">{logoError}</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Business profile" />
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            <Field label="Business name" htmlFor="b-name" error={errors.name?.message}>
              <Input {...register('name')} {...errorProps('b-name', errors.name?.message)} />
            </Field>
            <Field label="Legal name" htmlFor="b-legal" optional>
              <Input {...register('legalName')} id="b-legal" />
            </Field>
            <Field label="Email" htmlFor="b-email" error={errors.email?.message} optional>
              <Input type="email" {...register('email')} {...errorProps('b-email', errors.email?.message)} />
            </Field>
            <Field label="Phone" htmlFor="b-phone" optional>
              <Input {...register('phone')} id="b-phone" />
            </Field>
            <Field label="Website" htmlFor="b-web" optional>
              <Input {...register('website')} id="b-web" />
            </Field>
            <Field label="Country" htmlFor="b-country">
              <Select {...register('country')} id="b-country">
                {COUNTRY_CODES.map((c) => (
                  <option key={c} value={c}>
                    {countryName(c)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Address" htmlFor="b-address" optional>
              <Textarea {...register('address')} id="b-address" rows={3} />
            </Field>
            <Field label="Tax ID" htmlFor="b-taxid" optional hint="EIN, VAT or ABN shown on invoices">
              <Input {...register('taxId')} id="b-taxid" />
            </Field>
            <Field label="Payment details" htmlFor="b-pay" optional className="sm:col-span-2" hint="Bank account, IBAN/SWIFT or payment links printed on every invoice.">
              <Textarea {...register('paymentDetails')} id="b-pay" rows={3} />
            </Field>
          </div>
          {saveBar}
        </Card>
      </form>
    );

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate>
      <Card>
        <CardHeader title="Invoicing" />
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="Invoice number format" htmlFor="i-fmt" error={errors.invoiceNumberFormat?.message} hint={<>Tokens: {'{YYYY} {YY} {MM} {SEQ:4}'}. Next: <span className="font-medium text-fg">{formatInvoiceNumber(fmt, seq, todayISO())}</span></>}>
            <Input {...register('invoiceNumberFormat')} {...errorProps('i-fmt', errors.invoiceNumberFormat?.message)} />
          </Field>
          <Field label="Next sequence number" htmlFor="i-seq" error={errors.nextInvoiceSequence?.message}>
            <Input type="number" min={1} {...register('nextInvoiceSequence')} {...errorProps('i-seq', errors.nextInvoiceSequence?.message)} className="text-right" />
          </Field>
          <Field label="Default payment terms" htmlFor="i-terms" hint="For new clients. Each client can override.">
            <div className="flex gap-1.5">
              <Select {...register('termsKind')} id="i-terms">
                <option value="net7">Net 7</option>
                <option value="net15">Net 15</option>
                <option value="net30">Net 30</option>
                <option value="custom">Custom</option>
              </Select>
              {termsKind === 'custom' && <Input aria-label="Days" type="number" min={0} max={365} {...register('customDays')} className="w-20 text-right" />}
            </div>
          </Field>
          <div />
          <Field label="Default notes" htmlFor="i-notes" optional>
            <Textarea {...register('defaultInvoiceNotes')} id="i-notes" rows={3} />
          </Field>
          <Field label="Default terms" htmlFor="i-tterms" optional>
            <Textarea {...register('defaultInvoiceTerms')} id="i-tterms" rows={3} />
          </Field>
          <Field label="Reverse-charge note" htmlFor="i-rc" className="sm:col-span-2" hint="Printed on invoices where the reverse-charge option is on.">
            <Textarea {...register('reverseChargeNote')} id="i-rc" rows={2} />
          </Field>
        </div>
        <CardHeader title="Tax & accounting" className="border-t border-border pb-1 pt-4" />
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="Income-tax reserve (%)" htmlFor="i-reserve" error={errors.incomeTaxReservePct?.message} hint="Share of net profit to set aside. Used on the dashboard and tax summary.">
            <Input type="number" step="0.5" min={0} max={100} {...register('incomeTaxReservePct')} {...errorProps('i-reserve', errors.incomeTaxReservePct?.message)} className="text-right" />
          </Field>
          <Field label="Accounting basis" htmlFor="i-basis" hint="Accrual counts revenue when invoiced; cash counts it when paid.">
            <Select {...register('accountingBasis')} id="i-basis">
              <option value="accrual">Accrual</option>
              <option value="cash">Cash</option>
            </Select>
          </Field>
        </div>
        {saveBar}
      </Card>
    </form>
  );
}

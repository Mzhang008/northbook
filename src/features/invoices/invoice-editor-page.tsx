import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, GripVertical, Plus, Receipt, Trash2, Eye, Pencil, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { db } from '@/data/db';
import { getRuleForTemplate, isInvoiceNumberTaken, nextInvoiceNumber, saveInvoice, setRecurrence } from '@/data/repo';
import { computeInvoiceTotals, dueDateFromTerms } from '@/domain/invoice';
import { convertMinor, parseMoney, SUPPORTED_CURRENCIES } from '@/domain/money';
import { getRate } from '@/domain/fx';
import { FREQUENCY_LABEL } from '@/domain/recurrence';
import { todayISO, formatDate } from '@/domain/dates';
import { Button } from '@/components/ui/button';
import { Field, Input, Label, Select, Textarea, errorProps } from '@/components/ui/input';
import { Card, Checkbox, Popover, PopoverContent, PopoverTrigger, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { EmptyState, PageSkeleton } from '@/components/ui/feedback';
import { Money } from '@/components/ui/money';
import { InvoicePreview } from './invoice-preview';
import { dateString, minorToInput, moneyString } from '@/lib/form';
import { suggestsReverseCharge } from '@/lib/countries';
import { toastError } from '@/lib/toast';
import type { Discount, Expense, Frequency, LineItem } from '@/domain/types';

const numStr = (msg: string) =>
  z
    .string()
    .trim()
    .refine((s) => s !== '' && Number.isFinite(Number(s.replace(',', '.'))), { message: msg });

const lineSchema = z.object({
  id: z.string().optional(),
  description: z.string().trim().min(1, 'Describe the item'),
  quantity: numStr('Enter a quantity').refine((s) => Number(s.replace(',', '.')) > 0, { message: 'Must be more than 0' }),
  unit: z.string().trim().max(20),
  rate: moneyString({ required: true }),
  discountKind: z.enum(['none', 'percent', 'fixed']),
  discountValue: z.string().trim(),
  taxRateIds: z.array(z.string()),
  expenseId: z.string().nullable(),
});

const schema = z
  .object({
    clientId: z.string().min(1, 'Choose a client'),
    number: z.string().trim().min(1, 'Invoice number is required').max(40),
    currency: z.string().length(3),
    issueDate: dateString(),
    dueDate: dateString(),
    taxMode: z.enum(['exclusive', 'inclusive']),
    discountKind: z.enum(['none', 'percent', 'fixed']),
    discountValue: z.string().trim(),
    notes: z.string().max(4000),
    terms: z.string().max(4000),
    reverseCharge: z.boolean(),
    recurrence: z.enum(['none', 'weekly', 'monthly', 'quarterly', 'yearly']),
    lines: z.array(lineSchema).min(1, 'Add at least one line item'),
  })
  .superRefine((v, ctx) => {
    if (v.dueDate && v.issueDate && v.dueDate < v.issueDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Due date can’t be before the issue date' });
    if (v.discountKind === 'percent' && !(Number(v.discountValue) > 0 && Number(v.discountValue) <= 100)) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Enter a percentage between 0 and 100' });
    if (v.discountKind === 'fixed' && !((parseMoney(v.discountValue, v.currency) ?? 0) > 0)) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Enter an amount' });
    v.lines.forEach((l, i) => {
      if (l.discountKind === 'percent' && !(Number(l.discountValue) > 0 && Number(l.discountValue) <= 100)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'discountValue'], message: '0–100%' });
      if (l.discountKind === 'fixed' && !((parseMoney(l.discountValue, v.currency) ?? 0) > 0)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'discountValue'], message: 'Enter an amount' });
    });
  });
type FormValues = z.infer<typeof schema>;
type LineValues = FormValues['lines'][number];

function toDiscount(kind: 'none' | 'percent' | 'fixed', value: string, currency: string): Discount | null {
  if (kind === 'none') return null;
  if (kind === 'percent') {
    const n = Number(value.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? { kind, value: Math.min(100, n) } : null;
  }
  const m = parseMoney(value, currency);
  return m && m > 0 ? { kind, value: m } : null;
}

function toLine(l: LineValues, currency: string) {
  return {
    description: l.description,
    quantity: Number(String(l.quantity).replace(',', '.')) || 0,
    unit: l.unit,
    rate: parseMoney(l.rate, currency) ?? 0,
    discount: toDiscount(l.discountKind, l.discountValue, currency),
    taxRateIds: l.taxRateIds,
    expenseId: l.expenseId,
  };
}

const emptyLine = (rate = ''): LineValues => ({ description: '', quantity: '1', unit: 'hours', rate, discountKind: 'none', discountValue: '', taxRateIds: [], expenseId: null });

export function InvoiceEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { ledger, profile } = useApp();
  const { openQuick } = useUI();
  const isNew = !id;
  const loaded = useLiveQuery(async () => {
    if (!id) return { invoice: null, lines: [] as LineItem[], rule: undefined };
    const invoice = (await db.invoices.get(id)) ?? null;
    const lines = await db.lineItems.where('invoiceId').equals(id).sortBy('position');
    const rule = await getRuleForTemplate(id);
    return { invoice, lines, rule };
  }, [id]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      clientId: params.get('client') ?? '',
      number: '',
      currency: profile?.baseCurrency ?? 'USD',
      issueDate: todayISO(),
      dueDate: todayISO(),
      taxMode: 'exclusive',
      discountKind: 'none',
      discountValue: '',
      notes: profile?.defaultInvoiceNotes ?? '',
      terms: profile?.defaultInvoiceTerms ?? '',
      reverseCharge: false,
      recurrence: 'none',
      lines: [emptyLine()],
    },
  });
  const { register, control, handleSubmit, setValue, reset, formState, setError, getValues } = form;
  const errors = formState.errors;
  const lines = useFieldArray({ control, name: 'lines' });
  const values = useWatch({ control }) as FormValues;
  const dueTouched = useRef(false);
  const numberTouched = useRef(false);
  const initialized = useRef(false);
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');

  // Load existing invoice (or defaults for a new one) once.
  useEffect(() => {
    if (initialized.current || !loaded || !profile) return;
    if (id && loaded.invoice) {
      const inv = loaded.invoice;
      reset({
        clientId: inv.clientId,
        number: inv.number,
        currency: inv.currency,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        taxMode: inv.taxMode,
        discountKind: inv.discount?.kind ?? 'none',
        discountValue: inv.discount ? (inv.discount.kind === 'percent' ? String(inv.discount.value) : minorToInput(inv.discount.value, inv.currency)) : '',
        notes: inv.notes,
        terms: inv.terms,
        reverseCharge: inv.reverseCharge,
        recurrence: loaded.rule?.frequency ?? 'none',
        lines: loaded.lines.map((l) => ({
          id: l.id,
          description: l.description,
          quantity: String(l.quantity),
          unit: l.unit,
          rate: minorToInput(l.rate, inv.currency),
          discountKind: l.discount?.kind ?? 'none',
          discountValue: l.discount ? (l.discount.kind === 'percent' ? String(l.discount.value) : minorToInput(l.discount.value, inv.currency)) : '',
          taxRateIds: l.taxRateIds,
          expenseId: l.expenseId,
        })),
      });
      dueTouched.current = true;
      numberTouched.current = true;
      initialized.current = true;
    } else if (!id) {
      setValue('notes', profile.defaultInvoiceNotes);
      setValue('terms', profile.defaultInvoiceTerms);
      initialized.current = true;
    }
  }, [loaded, id, reset, profile, setValue]);

  const client = ledger?.clientById.get(values.clientId ?? '');

  // Picking a client sets currency, due date, default rate and reverse-charge suggestion.
  const prevClient = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!client || !profile || prevClient.current === client.id) return;
    const first = prevClient.current === undefined && !isNew;
    prevClient.current = client.id;
    if (first) return;
    setValue('currency', client.currency);
    setValue('reverseCharge', suggestsReverseCharge(profile.country, client.country, client.isBusiness));
    const ls = getValues('lines');
    if (ls.length === 1 && !ls[0].rate && client.defaultRate) setValue('lines.0.rate', minorToInput(client.defaultRate, client.currency));
  }, [client, profile, setValue, getValues, isNew]);

  useEffect(() => {
    if (dueTouched.current || !values.issueDate) return;
    const terms = client?.paymentTerms ?? profile?.defaultPaymentTerms;
    if (terms) setValue('dueDate', dueDateFromTerms(values.issueDate, terms));
  }, [values.issueDate, client, profile, setValue]);

  useEffect(() => {
    if (!isNew || numberTouched.current || !values.issueDate) return;
    let alive = true;
    void nextInvoiceNumber(values.issueDate).then((n) => alive && !numberTouched.current && setValue('number', n));
    return () => {
      alive = false;
    };
  }, [isNew, values.issueDate, setValue]);

  const billable = useLiveQuery(
    async (): Promise<Expense[]> => (values.clientId ? db.expenses.where('billableClientId').equals(values.clientId).filter((e) => e.billable && !e.invoicedLineItemId).toArray() : []),
    [values.clientId],
  );
  const usedExpenseIds = new Set((values.lines ?? []).map((l) => l.expenseId).filter(Boolean));
  const availableBillable = (billable ?? []).filter((e) => !usedExpenseIds.has(e.id));

  const currency = values.currency ?? 'USD';
  const previewLines = useMemo(() => (values.lines ?? []).map((l) => toLine({ ...emptyLine(), ...l } as LineValues, currency)), [values.lines, currency]);
  const totals = useMemo(
    () =>
      computeInvoiceTotals(
        { discount: toDiscount(values.discountKind ?? 'none', values.discountValue ?? '', currency), taxMode: values.taxMode ?? 'exclusive' },
        previewLines.map((l, i) => ({ ...l, id: String(i) })),
        ledger?.data.taxRates ?? [],
      ),
    [previewLines, values.discountKind, values.discountValue, values.taxMode, currency, ledger],
  );

  if (!ledger || !profile || !loaded) return <PageSkeleton />;
  if (id && !loaded.invoice)
    return (
      <EmptyState
        icon={Receipt}
        title="Invoice not found"
        description="It may have been deleted."
        action={
          <Button onClick={() => navigate('/invoices')}>
            <ArrowLeft /> Back to invoices
          </Button>
        }
      />
    );
  if (ledger.data.clients.length === 0)
    return (
      <EmptyState
        icon={Receipt}
        title="Add a client first"
        description="Invoices are billed to a client in their currency, with due dates from their payment terms."
        action={
          <Button variant="primary" onClick={() => openQuick('client')}>
            <Plus /> New client
          </Button>
        }
      />
    );

  const taxRates = ledger.data.taxRates.filter((t) => !t.archived || (values.lines ?? []).some((l) => l.taxRateIds?.includes(t.id)));

  const submit = (markSent: boolean) =>
    handleSubmit(async (v) => {
      try {
        if (await isInvoiceNumberTaken(v.number, id)) {
          setError('number', { message: 'This number is already used by another invoice' });
          return;
        }
        const existingStatus = loaded.invoice?.status ?? 'draft';
        const newId = await saveInvoice(
          {
            id,
            number: v.number,
            clientId: v.clientId,
            currency: v.currency,
            issueDate: v.issueDate,
            dueDate: v.dueDate,
            status: markSent ? 'sent' : existingStatus,
            discount: toDiscount(v.discountKind, v.discountValue, v.currency),
            taxMode: v.taxMode,
            notes: v.notes,
            terms: v.terms,
            reverseCharge: v.reverseCharge,
          },
          v.lines.map((l) => ({ ...toLine(l, v.currency), id: l.id })),
        );
        await setRecurrence('invoice', newId, v.issueDate, v.recurrence === 'none' ? null : (v.recurrence as Frequency));
        toast.success(isNew ? `Invoice ${v.number} created` : `Invoice ${v.number} saved`);
        navigate(`/invoices/${newId}`);
      } catch (e) {
        toastError('Could not save invoice', e);
      }
    })();

  const addBillable = (ids: string[]) => {
    for (const eid of ids) {
      const e = availableBillable.find((x) => x.id === eid);
      if (!e) continue;
      const r = getRate(ledger.data.rateIndex, e.currency, currency, e.date) ?? 1;
      const amt = convertMinor(e.amount, e.currency, currency, r);
      lines.append({ ...emptyLine(minorToInput(amt, currency)), description: `${e.vendor}${e.notes ? ` · ${e.notes}` : ''} (${formatDate(e.date)})`, unit: 'expense', expenseId: e.id });
    }
  };

  const preview = (
    <InvoicePreview
      profile={profile}
      client={client}
      number={values.number ?? ''}
      issueDate={values.issueDate ?? ''}
      dueDate={values.dueDate ?? ''}
      currency={currency}
      lines={previewLines}
      totals={totals}
      taxRates={ledger.data.taxRates}
      invoiceDiscount={toDiscount(values.discountKind ?? 'none', values.discountValue ?? '', currency)}
      taxMode={values.taxMode ?? 'exclusive'}
      notes={values.notes ?? ''}
      terms={values.terms ?? ''}
      reverseCharge={!!values.reverseCharge}
    />
  );

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => navigate(-1)}>
            <ArrowLeft />
          </Button>
          <h1 className="text-lg font-semibold tracking-tight">{isNew ? 'New invoice' : `Edit ${loaded.invoice?.number ?? ''}`}</h1>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => navigate(-1)}>Cancel</Button>
          <Button onClick={() => void submit(false)} loading={formState.isSubmitting}>
            {isNew ? 'Save draft' : 'Save'}
          </Button>
          {(isNew || loaded.invoice?.status === 'draft') && (
            <Button variant="primary" onClick={() => void submit(true)} loading={formState.isSubmitting}>
              Save & mark sent
            </Button>
          )}
        </div>
      </div>

      <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as 'edit' | 'preview')} className="mb-4 xl:hidden">
        <TabsList>
          <TabsTrigger value="edit">
            <Pencil className="mr-1 inline size-3.5" /> Edit
          </TabsTrigger>
          <TabsTrigger value="preview">
            <Eye className="mr-1 inline size-3.5" /> Preview
          </TabsTrigger>
        </TabsList>
        <TabsContent value="preview">{preview}</TabsContent>
      </Tabs>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        <form className={mobileTab === 'preview' ? 'hidden xl:block' : ''} onSubmit={(e) => e.preventDefault()} noValidate>
          <Card className="p-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Client" htmlFor="inv-client" error={errors.clientId?.message} className="sm:col-span-2 lg:col-span-1">
                <div className="flex gap-1.5">
                  <Select {...register('clientId')} {...errorProps('inv-client', errors.clientId?.message)}>
                    <option value="">Choose a client…</option>
                    {[...ledger.data.clients]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.currency})
                        </option>
                      ))}
                  </Select>
                  <Button size="icon" aria-label="New client" onClick={() => openQuick('client')}>
                    <Plus />
                  </Button>
                </div>
              </Field>
              <Field label="Invoice number" htmlFor="inv-number" error={errors.number?.message} hint={isNew ? `Format ${profile.invoiceNumberFormat}` : undefined}>
                <Input {...register('number', { onChange: () => (numberTouched.current = true) })} {...errorProps('inv-number', errors.number?.message)} />
              </Field>
              <Field label="Currency" htmlFor="inv-currency" hint={client && client.currency !== currency ? `Client is billed in ${client.currency}` : undefined}>
                <Select {...register('currency')} id="inv-currency">
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Issue date" htmlFor="inv-issue" error={errors.issueDate?.message}>
                <Input type="date" {...register('issueDate')} {...errorProps('inv-issue', errors.issueDate?.message)} />
              </Field>
              <Field label="Due date" htmlFor="inv-due" error={errors.dueDate?.message} hint={client ? `From ${client.name}’s terms (${client.paymentTerms.days} days)` : undefined}>
                <Input type="date" {...register('dueDate', { onChange: () => (dueTouched.current = true) })} {...errorProps('inv-due', errors.dueDate?.message)} />
              </Field>
              <Field label="Prices" htmlFor="inv-taxmode">
                <Select {...register('taxMode')} id="inv-taxmode">
                  <option value="exclusive">Tax added to prices</option>
                  <option value="inclusive">Tax included in prices</option>
                </Select>
              </Field>
            </div>
          </Card>

          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <h2 className="text-[13px] font-semibold">Line items</h2>
              <div className="flex gap-1.5">
                {availableBillable.length > 0 && <BillablePicker expenses={availableBillable} onAdd={addBillable} />}
                <Button size="sm" onClick={() => lines.append(emptyLine(client?.defaultRate ? minorToInput(client.defaultRate, currency) : ''))}>
                  <Plus /> Add line
                </Button>
              </div>
            </div>
            {errors.lines?.root?.message && <p className="px-4 pt-2 text-xs text-negative">{errors.lines.root.message}</p>}
            <div className="hidden grid-cols-12 gap-2 border-b border-border px-4 py-1.5 text-2xs font-medium uppercase tracking-wide text-subtle md:grid" aria-hidden>
              <span className="col-span-4 pl-6">Description</span>
              <span className="col-span-1 text-right">Qty</span>
              <span className="col-span-2">Unit</span>
              <span className="col-span-2 text-right">Rate ({currency})</span>
              <span className="col-span-2">Discount</span>
              <span className="col-span-1 text-right">Amount</span>
            </div>
            <ol className="divide-y divide-border">
              {lines.fields.map((field, i) => {
                const le = errors.lines?.[i];
                const lineTotal = totals.lines[i]?.net ?? 0;
                return (
                  <li key={field.id} className="grid grid-cols-12 gap-2 px-4 py-3">
                    <div className="col-span-12 flex items-start gap-2 md:col-span-4">
                      <GripVertical className="mt-2 hidden size-4 shrink-0 text-subtle md:block" aria-hidden />
                      <div className="flex-1">
                        <Label htmlFor={`line-${i}-desc`} className="sr-only">
                          Description
                        </Label>
                        <Textarea id={`line-${i}-desc`} rows={1} placeholder="Description" {...register(`lines.${i}.description`)} aria-invalid={le?.description ? true : undefined} className="min-h-8 resize-y" />
                        {le?.description && <p className="mt-1 text-xs text-negative">{le.description.message}</p>}
                        {values.lines?.[i]?.expenseId && <p className="mt-1 text-2xs text-subtle">Billable expense</p>}
                      </div>
                    </div>
                    <div className="col-span-3 md:col-span-1">
                      <Label htmlFor={`line-${i}-qty`} className="md:sr-only">
                        Qty
                      </Label>
                      <Input id={`line-${i}-qty`} inputMode="decimal" {...register(`lines.${i}.quantity`)} aria-invalid={le?.quantity ? true : undefined} className="text-right" />
                    </div>
                    <div className="col-span-3 md:col-span-2">
                      <Label htmlFor={`line-${i}-unit`} className="md:sr-only">
                        Unit
                      </Label>
                      <Input id={`line-${i}-unit`} {...register(`lines.${i}.unit`)} placeholder="unit" />
                    </div>
                    <div className="col-span-6 md:col-span-2">
                      <Label htmlFor={`line-${i}-rate`} className="md:sr-only">
                        Rate ({currency})
                      </Label>
                      <Input id={`line-${i}-rate`} inputMode="decimal" placeholder="0.00" {...register(`lines.${i}.rate`)} aria-invalid={le?.rate ? true : undefined} className="text-right" />
                      {le?.rate && <p className="mt-1 text-xs text-negative">{le.rate.message}</p>}
                    </div>
                    <div className="col-span-8 flex items-start gap-1 md:col-span-2">
                      <Select aria-label="Line discount type" {...register(`lines.${i}.discountKind`)} className="w-[76px] shrink-0 px-2 text-xs">
                        <option value="none">No disc.</option>
                        <option value="percent">%</option>
                        <option value="fixed">{currency}</option>
                      </Select>
                      {values.lines?.[i]?.discountKind !== 'none' && (
                        <div className="flex-1">
                          <Input aria-label="Line discount" inputMode="decimal" {...register(`lines.${i}.discountValue`)} aria-invalid={le?.discountValue ? true : undefined} className="text-right" />
                          {le?.discountValue && <p className="mt-1 text-xs text-negative">{le.discountValue.message}</p>}
                        </div>
                      )}
                    </div>
                    <div className="col-span-4 flex items-start justify-end gap-1 md:col-span-1">
                      <span className="num pt-1.5 text-[13px] font-medium">
                        <Money value={lineTotal} currency={currency} />
                      </span>
                    </div>
                    <div className="col-span-12 flex flex-wrap items-center gap-x-4 gap-y-1 md:pl-6">
                      <span className="text-xs text-subtle">Tax:</span>
                      {taxRates.length === 0 && (
                        <Link to="/settings?tab=taxes" className="text-xs text-accent hover:underline">
                          Add tax rates in settings
                        </Link>
                      )}
                      {taxRates.map((t) => {
                        const checked = values.lines?.[i]?.taxRateIds?.includes(t.id) ?? false;
                        return (
                          <label key={t.id} className="flex items-center gap-1.5 text-xs text-muted">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(c) => {
                                const cur = getValues(`lines.${i}.taxRateIds`);
                                setValue(`lines.${i}.taxRateIds`, c ? [...cur, t.id] : cur.filter((x) => x !== t.id), { shouldDirty: true });
                              }}
                            />
                            {t.name} {t.rate}%
                          </label>
                        );
                      })}
                      <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Remove line ${i + 1}`} disabled={lines.fields.length === 1} onClick={() => lines.remove(i)}>
                        <Trash2 /> Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
              <div className="flex items-end gap-2">
                <Field label="Invoice discount" htmlFor="inv-disc-kind" className="w-32 shrink-0">
                  <Select {...register('discountKind')} id="inv-disc-kind">
                    <option value="none">None</option>
                    <option value="percent">Percent</option>
                    <option value="fixed">Amount</option>
                  </Select>
                </Field>
                {values.discountKind !== 'none' && (
                  <Field label={values.discountKind === 'percent' ? 'Percent' : `Amount (${currency})`} htmlFor="inv-disc" error={errors.discountValue?.message} className="flex-1">
                    <Input inputMode="decimal" {...register('discountValue')} {...errorProps('inv-disc', errors.discountValue?.message)} className="text-right" />
                  </Field>
                )}
              </div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[13px]">
                <dt className="text-subtle">Subtotal</dt>
                <dd className="num">
                  <Money value={totals.subtotal} currency={currency} />
                </dd>
                {totals.invoiceDiscount > 0 && (
                  <>
                    <dt className="text-subtle">Discount</dt>
                    <dd className="num">
                      <Money value={-totals.invoiceDiscount} currency={currency} />
                    </dd>
                  </>
                )}
                {totals.taxes.map((t) => (
                  <div className="contents" key={t.taxRateId}>
                    <dt className="text-subtle">
                      {t.name} {t.rate}%{values.taxMode === 'inclusive' ? ' (incl.)' : ''}
                    </dt>
                    <dd className="num">
                      <Money value={t.amount} currency={currency} />
                    </dd>
                  </div>
                ))}
                <dt className="border-t border-border pt-1 font-semibold">Total</dt>
                <dd className="num border-t border-border pt-1 font-semibold">
                  <Money value={totals.total} currency={currency} />
                </dd>
              </dl>
            </div>
          </Card>

          <Card className="mt-4 p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Notes" htmlFor="inv-notes" optional>
                <Textarea {...register('notes')} id="inv-notes" rows={3} />
              </Field>
              <Field label="Terms" htmlFor="inv-terms" optional>
                <Textarea {...register('terms')} id="inv-terms" rows={3} />
              </Field>
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                <label htmlFor="inv-rc" className="text-[13px]">
                  Reverse-charge note
                  <span className="block text-xs text-subtle">For cross-border B2B services in the EU/UK.</span>
                </label>
                <Switch id="inv-rc" checked={!!values.reverseCharge} onCheckedChange={(v) => setValue('reverseCharge', v, { shouldDirty: true })} />
              </div>
              <Field label="Repeat" htmlFor="inv-recur" hint={values.recurrence !== 'none' ? `A new draft is created ${FREQUENCY_LABEL[values.recurrence as Frequency].toLowerCase()} from the issue date.` : 'Create drafts automatically on a schedule.'}>
                <Select {...register('recurrence')} id="inv-recur">
                  <option value="none">Does not repeat</option>
                  {(['weekly', 'monthly', 'quarterly', 'yearly'] as Frequency[]).map((f) => (
                    <option key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>
        </form>
        <aside className="hidden xl:block">
          <div className="sticky top-16">
            <div className="mb-2 flex items-center justify-between text-xs text-subtle">
              <span>Live preview</span>
              <span>PDF matches this layout</span>
            </div>
            {preview}
          </div>
        </aside>
      </div>
    </div>
  );
}

function BillablePicker({ expenses, onAdd }: { expenses: { id: string; vendor: string; amount: number; currency: string; date: string; notes: string }[]; onAdd: (ids: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm">
          <Receipt /> Billable expenses ({expenses.length}) <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted">Add unbilled expenses for this client</div>
        <ul className="max-h-64 overflow-y-auto p-1">
          {expenses.map((e) => (
            <li key={e.id}>
              <label className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                <Checkbox checked={sel.includes(e.id)} onCheckedChange={(c) => setSel((s) => (c ? [...s, e.id] : s.filter((x) => x !== e.id)))} />
                <span className="min-w-0 flex-1 truncate">
                  {e.vendor}
                  <span className="block text-2xs text-subtle">{formatDate(e.date)}</span>
                </span>
                <Money value={e.amount} currency={e.currency} />
              </label>
            </li>
          ))}
        </ul>
        <div className="flex justify-end border-t border-border p-2">
          <Button
            size="sm"
            variant="primary"
            disabled={!sel.length}
            onClick={() => {
              onAdd(sel);
              setSel([]);
              setOpen(false);
            }}
          >
            Add {sel.length || ''} to invoice
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

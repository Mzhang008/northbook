import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, FilePlus2, Mail, Pencil, Trash2, UserX, Phone } from 'lucide-react';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { db } from '@/data/db';
import { deleteClients } from '@/data/repo';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState, PageSkeleton } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { Money, useFormat } from '@/components/ui/money';
import { InvoiceTable } from '../invoices/invoice-table';
import { countryName, flag } from '@/lib/countries';
import { termsLabel } from '@/domain/invoice';
import { formatDate, formatRelative } from '@/domain/dates';
import { PAYMENT_METHODS } from '@/lib/labels';
import { toastError, toastUndo } from '@/lib/toast';

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const { ledger } = useApp();
  const { openQuick } = useUI();
  const navigate = useNavigate();
  const f = useFormat();
  const [confirm, setConfirm] = useState(false);
  const contacts = useLiveQuery(() => db.contacts.where('clientId').equals(id).toArray(), [id]);
  const activity = useLiveQuery(() => db.activity.where('clientId').equals(id).reverse().sortBy('at'), [id]);

  if (!ledger) return <PageSkeleton />;
  const stats = ledger.clientStats(id);
  if (!stats)
    return (
      <EmptyState
        icon={UserX}
        title="Client not found"
        description="This client may have been deleted."
        action={
          <Button onClick={() => navigate('/clients')}>
            <ArrowLeft /> All clients
          </Button>
        }
      />
    );
  const c = stats.client;
  const invoices = ledger.invoices.filter((v) => v.invoice.clientId === id);
  const payments = invoices.flatMap((v) => v.payments.map((p) => ({ ...p, number: v.invoice.number, currency: v.invoice.currency }))).sort((a, b) => b.payment.date.localeCompare(a.payment.date));
  const fxTotal = payments.reduce((s, p) => s + p.fxGain, 0);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Back to clients" onClick={() => navigate('/clients')} className="mt-0.5">
            <ArrowLeft />
          </Button>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">{c.name}</h1>
            <p className="mt-0.5 text-[13px] text-subtle">
              {c.company && `${c.company} · `}
              <span aria-hidden>{flag(c.country)}</span> {countryName(c.country)} · billed in {c.currency} · {termsLabel(c.paymentTerms)}
            </p>
            {c.tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {c.tags.map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => navigate(`/invoices/new?client=${c.id}`)}>
            <FilePlus2 /> New invoice
          </Button>
          <Button onClick={() => openQuick('client', { id: c.id })}>
            <Pencil /> Edit
          </Button>
          <Button size="icon" variant="danger" aria-label="Delete client" onClick={() => setConfirm(true)}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Lifetime revenue" value={<Money value={stats.lifetimeRevenueD} />} sub={`${stats.invoiceCount} invoices · net of tax`} />
        <Kpi
          label="Outstanding balance"
          value={<Money value={stats.outstanding} currency={c.currency} />}
          sub={stats.overdueD > 0 ? <span className="text-negative">{f.money(stats.overdueD)} overdue</span> : c.currency !== f.currency ? `≈ ${f.money(stats.outstandingD)}` : 'Nothing overdue'}
        />
        <Kpi label="Average days to pay" value={stats.avgDaysToPay === null ? '—' : `${stats.avgDaysToPay} days`} sub={stats.avgDaysToPay === null ? 'No paid invoices yet' : `Terms are ${c.paymentTerms.days} days`} />
        <Kpi label="Exchange-rate gain/loss" value={c.currency === f.currency ? <span className="text-subtle">—</span> : <Money value={fxTotal} signed />} sub="On payments received" />
      </div>

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Invoices ({invoices.length})</TabsTrigger>
          <TabsTrigger value="payments">Payments ({payments.length})</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        <TabsContent value="invoices">
          <InvoiceTable
            data={invoices}
            hideClient
            emptyAction={
              <Button variant="primary" onClick={() => navigate(`/invoices/new?client=${c.id}`)}>
                <FilePlus2 /> Invoice {c.name}
              </Button>
            }
          />
        </TabsContent>
        <TabsContent value="payments">
          <Card>
            {payments.length === 0 ? (
              <p className="px-4 py-10 text-center text-[13px] text-subtle">No payments received from {c.name} yet.</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-border text-2xs uppercase tracking-wide text-subtle">
                    <th className="h-8 px-3 text-left font-medium">Date</th>
                    <th className="px-3 text-left font-medium">Invoice</th>
                    <th className="hidden px-3 text-left font-medium sm:table-cell">Method</th>
                    <th className="px-3 text-right font-medium">Amount</th>
                    <th className="hidden px-3 text-right font-medium sm:table-cell">In {f.currency}</th>
                    <th className="hidden px-3 text-right font-medium md:table-cell">FX gain/loss</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.payment.id} className="cursor-pointer border-b border-border last:border-0 hover:bg-surface-2/60" onClick={() => navigate(`/invoices/${p.invoiceId}`)}>
                      <td className="h-10 px-3">{formatDate(p.payment.date, f.locale)}</td>
                      <td className="px-3 font-medium">{p.number}</td>
                      <td className="hidden px-3 sm:table-cell">{PAYMENT_METHODS[p.payment.method]}</td>
                      <td className="num px-3">
                        <Money value={p.payment.amount} currency={p.currency} />
                      </td>
                      <td className="num hidden px-3 sm:table-cell">
                        <Money value={p.amount} />
                      </td>
                      <td className="num hidden px-3 md:table-cell">
                        <Money value={p.fxGain} signed />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="activity">
          <Card className="p-4">
            {activity && activity.length ? (
              <ol className="relative space-y-4 border-l border-border pl-4">
                {activity.slice(0, 60).map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 size-2 rounded-full border-2 border-surface bg-accent" aria-hidden />
                    <p className="text-[13px]">{a.message}</p>
                    <time className="text-xs text-subtle" dateTime={a.at}>
                      {formatDate(a.at.slice(0, 10), f.locale)} · {formatRelative(a.at)}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="py-6 text-center text-[13px] text-subtle">Invoices, payments and edits for this client will show up here.</p>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="details">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader title="Billing" />
              <dl className="grid grid-cols-[140px_1fr] gap-y-2 px-4 pb-4 pt-3 text-[13px]">
                <dt className="text-subtle">Email</dt>
                <dd>{c.email || '—'}</dd>
                <dt className="text-subtle">Address</dt>
                <dd className="whitespace-pre-line">{c.address || '—'}</dd>
                <dt className="text-subtle">Tax / VAT ID</dt>
                <dd>{c.taxId || '—'}</dd>
                <dt className="text-subtle">Default rate</dt>
                <dd>{c.defaultRate ? <Money value={c.defaultRate} currency={c.currency} /> : '—'}</dd>
                <dt className="text-subtle">Type</dt>
                <dd>{c.isBusiness ? 'Business' : 'Individual'}</dd>
                <dt className="text-subtle">Notes</dt>
                <dd className="whitespace-pre-line">{c.notes || '—'}</dd>
              </dl>
            </Card>
            <Card>
              <CardHeader title="Contacts" actions={<Button size="sm" variant="ghost" onClick={() => openQuick('client', { id: c.id })}>Manage</Button>} />
              {contacts && contacts.length ? (
                <ul className="divide-y divide-border pt-2">
                  {contacts.map((ct) => (
                    <li key={ct.id} className="px-4 py-2.5">
                      <div className="flex items-center gap-2 text-[13px] font-medium">
                        {ct.name} {ct.isPrimary && <Badge tone="accent">Primary</Badge>}
                      </div>
                      <div className="text-xs text-subtle">{ct.role}</div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs">
                        {ct.email && (
                          <a href={`mailto:${ct.email}`} className="inline-flex items-center gap-1 text-accent hover:underline">
                            <Mail className="size-3" /> {ct.email}
                          </a>
                        )}
                        {ct.phone && (
                          <span className="inline-flex items-center gap-1 text-muted">
                            <Phone className="size-3" /> {ct.phone}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 pb-4 pt-2 text-[13px] text-subtle">No contacts yet.</p>
              )}
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${c.name}?`}
        description={invoices.length ? `This also deletes ${invoices.length} invoice${invoices.length === 1 ? '' : 's'} and their payments. You can undo right after.` : 'You can undo right after deleting.'}
        onConfirm={async () => {
          setConfirm(false);
          try {
            const snap = await deleteClients([c.id]);
            navigate('/clients');
            toastUndo(`${c.name} deleted`, snap);
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-subtle">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-subtle">{sub}</div>}
    </Card>
  );
}

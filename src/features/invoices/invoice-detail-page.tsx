import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Banknote, Copy, Download, Pencil, Send, Trash2, Ban, MoreHorizontal, FileX2, Repeat, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { db } from '@/data/db';
import { deleteInvoices, deletePayments, duplicateInvoice, setInvoiceStatus, setRuleActive } from '@/data/repo';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState, PageSkeleton } from '@/components/ui/feedback';
import { InvoiceStatusBadge } from '@/components/ui/badge';
import { Money, useFormat } from '@/components/ui/money';
import { formatDate, formatRelative } from '@/domain/dates';
import { FREQUENCY_LABEL } from '@/domain/recurrence';
import { INVOICE_STATUS_LABEL } from '@/domain/invoice';
import { PAYMENT_METHODS } from '@/lib/labels';
import { toastError, toastUndo } from '@/lib/toast';
import { InvoicePreview } from './invoice-preview';
import { downloadInvoicePdf } from './invoice-pdf';

export function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const { ledger } = useApp();
  const { openQuick } = useUI();
  const navigate = useNavigate();
  const f = useFormat();
  const [confirm, setConfirm] = useState<'delete' | 'void' | null>(null);
  const rule = useLiveQuery(() => db.recurringRules.where('templateId').equals(id).first(), [id]);
  const activity = useLiveQuery(() => db.activity.where('entityId').equals(id).reverse().sortBy('at'), [id]);

  if (!ledger) return <PageSkeleton />;
  const v = ledger.invoiceById.get(id);
  if (!v)
    return (
      <EmptyState
        icon={FileX2}
        title="Invoice not found"
        description="It may have been deleted. Check the invoice list."
        action={
          <Button onClick={() => navigate('/invoices')}>
            <ArrowLeft /> All invoices
          </Button>
        }
      />
    );
  const inv = v.invoice;
  const profile = ledger.data.profile;
  const foreign = inv.currency !== f.currency;
  const pdf = () => void downloadInvoicePdf(v, profile, ledger.data.taxRates).catch((e: unknown) => toastError('PDF export failed', e));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Back to invoices" onClick={() => navigate('/invoices')} className="mt-0.5">
            <ArrowLeft />
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight">{inv.number}</h1>
              <InvoiceStatusBadge status={v.status} />
              {rule && (
                <span className="inline-flex items-center gap-1 text-xs text-subtle">
                  <Repeat className="size-3" /> {FREQUENCY_LABEL[rule.frequency]}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[13px] text-subtle">
              {v.client ? (
                <Link to={`/clients/${v.client.id}`} className="text-muted hover:text-fg hover:underline">
                  {v.client.name}
                </Link>
              ) : (
                'Deleted client'
              )}{' '}
              · issued {formatDate(inv.issueDate, f.locale)} · due {formatDate(inv.dueDate, f.locale)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {v.status === 'draft' && (
            <Button onClick={() => void setInvoiceStatus(inv.id, 'sent').then(() => toast.success('Marked as sent'))}>
              <Send /> Mark as sent
            </Button>
          )}
          {v.status !== 'void' && v.status !== 'paid' && (
            <Button variant="primary" onClick={() => openQuick('payment', { parentId: inv.id })}>
              <Banknote /> Record payment
            </Button>
          )}
          <Button onClick={pdf}>
            <Download /> PDF
          </Button>
          <Button onClick={() => navigate(`/invoices/${inv.id}/edit`)}>
            <Pencil /> Edit
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() =>
                  void duplicateInvoice(inv.id)
                    .then((nid) => {
                      toast.success('Duplicated as a new draft');
                      navigate(`/invoices/${nid}/edit`);
                    })
                    .catch((e: unknown) => toastError('Could not duplicate', e))
                }
              >
                <Copy /> Duplicate
              </DropdownMenuItem>
              {(v.status === 'sent' || v.status === 'overdue') && !v.paid && (
                <DropdownMenuItem onSelect={() => void setInvoiceStatus(inv.id, 'draft')}>
                  <Undo2 /> Revert to draft
                </DropdownMenuItem>
              )}
              {rule && (
                <DropdownMenuItem onSelect={() => void setRuleActive(rule.id, !rule.active).then(() => toast.success(rule.active ? 'Recurring paused' : 'Recurring resumed'))}>
                  <Repeat /> {rule.active ? 'Pause recurring' : 'Resume recurring'}
                </DropdownMenuItem>
              )}
              {v.status !== 'void' && v.status !== 'draft' && (
                <DropdownMenuItem onSelect={() => setConfirm('void')}>
                  <Ban /> Void invoice
                </DropdownMenuItem>
              )}
              {v.status === 'void' && (
                <DropdownMenuItem onSelect={() => void setInvoiceStatus(inv.id, 'sent')}>
                  <Undo2 /> Un-void
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setConfirm('delete')}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total" value={<Money value={v.totals.total} currency={inv.currency} />} sub={foreign ? <>≈ {f.money(v.totalD)}</> : `${v.lines.length} line${v.lines.length === 1 ? '' : 's'}`} />
        <Stat label="Paid" value={<Money value={v.paid} currency={inv.currency} />} sub={v.lastPaymentDate ? `Last on ${formatDate(v.lastPaymentDate, f.locale)}` : 'No payments yet'} />
        <Stat
          label="Balance due"
          value={<Money value={v.balance} currency={inv.currency} className={v.status === 'overdue' ? 'text-negative' : ''} />}
          sub={v.status === 'overdue' ? <span className="text-negative">{v.daysOverdue} days overdue</span> : v.status === 'paid' ? 'Settled' : `Due ${formatRelative(`${inv.dueDate}T23:59:59`)}`}
        />
        <Stat
          label="Exchange-rate gain/loss"
          value={foreign || inv.currency !== inv.baseCurrency ? <Money value={v.fxGainD} signed /> : <span className="text-subtle">—</span>}
          sub={inv.currency !== inv.baseCurrency ? `Issued at 1 ${inv.currency} = ${inv.fxRate.toPrecision(6)} ${inv.baseCurrency}` : 'Same currency as base'}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <InvoicePreview
          profile={profile}
          client={v.client}
          number={inv.number}
          issueDate={inv.issueDate}
          dueDate={inv.dueDate}
          currency={inv.currency}
          lines={v.lines}
          totals={v.totals}
          taxRates={ledger.data.taxRates}
          invoiceDiscount={inv.discount}
          taxMode={inv.taxMode}
          notes={inv.notes}
          terms={inv.terms}
          reverseCharge={inv.reverseCharge}
          paid={v.paid}
          balance={v.balance}
          statusLabel={v.status === 'paid' || v.status === 'void' || v.status === 'overdue' ? INVOICE_STATUS_LABEL[v.status] : undefined}
        />
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Payments"
              description={v.payments.length ? `${v.payments.length} recorded` : undefined}
              actions={
                v.status !== 'void' &&
                v.status !== 'paid' && (
                  <Button size="sm" onClick={() => openQuick('payment', { parentId: inv.id })}>
                    <Banknote /> Add
                  </Button>
                )
              }
            />
            {v.payments.length === 0 ? (
              <p className="px-4 pb-4 pt-2 text-[13px] text-subtle">{v.status === 'draft' ? 'Mark the invoice as sent, then record payments as they arrive.' : 'No payments yet. Record full or partial payments here.'}</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {v.payments.map((p) => (
                  <li key={p.payment.id} className="group flex items-start gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">
                        <Money value={p.payment.amount} currency={inv.currency} />
                        <span className="ml-2 text-xs font-normal text-subtle">{PAYMENT_METHODS[p.payment.method]}</span>
                      </div>
                      <div className="text-xs text-subtle">
                        {formatDate(p.payment.date, f.locale)}
                        {p.payment.fees ? ` · fees ${f.money(p.payment.fees, inv.currency)}` : ''}
                        {inv.currency !== p.payment.baseCurrency ? ` · rate ${p.payment.fxRate.toPrecision(6)}` : ''}
                      </div>
                      {p.fxGain !== 0 && (
                        <div className="text-xs">
                          FX <Money value={p.fxGain} signed />
                        </div>
                      )}
                    </div>
                    <div className="flex gap-0.5 opacity-70 group-hover:opacity-100">
                      <Button size="icon-sm" variant="ghost" aria-label="Edit payment" onClick={() => openQuick('payment', { parentId: inv.id, id: p.payment.id })}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete payment"
                        onClick={() =>
                          void deletePayments([p.payment.id])
                            .then((snap) => toastUndo('Payment deleted', snap))
                            .catch((e: unknown) => toastError('Could not delete', e))
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Activity" />
            {activity && activity.length ? (
              <ol className="space-y-2.5 px-4 pb-4 pt-3">
                {activity.slice(0, 12).map((a) => (
                  <li key={a.id} className="flex gap-2 text-xs">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-border-strong" aria-hidden />
                    <span className="flex-1 text-muted">{a.message}</span>
                    <time className="shrink-0 text-subtle" dateTime={a.at}>
                      {formatRelative(a.at)}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-4 pb-4 pt-2 text-xs text-subtle">Changes to this invoice will appear here.</p>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Delete ${inv.number}?`}
        description="The invoice and its payments will be removed from all reports. You can undo right after."
        onConfirm={async () => {
          setConfirm(null);
          try {
            const snap = await deleteInvoices([inv.id]);
            navigate('/invoices');
            toastUndo(`${inv.number} deleted`, snap);
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
      <ConfirmDialog
        open={confirm === 'void'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Void ${inv.number}?`}
        description="A void invoice stays on record but no longer counts toward revenue or receivables."
        confirmLabel="Void invoice"
        onConfirm={async () => {
          setConfirm(null);
          await setInvoiceStatus(inv.id, 'void');
          toast.success(`${inv.number} voided`);
        }}
      />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-subtle">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-subtle">{sub}</div>}
    </Card>
  );
}

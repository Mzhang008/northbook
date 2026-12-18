import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import { FileText, Plus, MoreHorizontal, Copy, Send, Trash2, Pencil, Ban, Banknote, Download } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable, selectColumn } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Money, useFormat } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/feedback';
import { InvoiceStatusBadge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/primitives';
import { deleteInvoices, duplicateInvoice, setInvoiceStatus } from '@/data/repo';
import { formatDate } from '@/domain/dates';
import { INVOICE_STATUS_LABEL } from '@/domain/invoice';
import { toMajor } from '@/domain/money';
import { useUI } from '@/app/ui-state';
import { toastError, toastUndo } from '@/lib/toast';
import type { InvoiceView } from '@/domain/ledger';
import type { InvoiceStatus } from '@/domain/types';
import { useApp } from '@/app/context';
import { downloadInvoicePdf } from './invoice-pdf';

const STATUSES: InvoiceStatus[] = ['draft', 'sent', 'partial', 'paid', 'overdue', 'void'];

export function InvoiceTable({ data, initialFilters, hideClient, emptyAction }: { data: InvoiceView[]; initialFilters?: ColumnFiltersState; hideClient?: boolean; emptyAction?: React.ReactNode }) {
  const navigate = useNavigate();
  const f = useFormat();
  const { openQuick } = useUI();
  const { ledger } = useApp();
  const [toDelete, setToDelete] = useState<string[] | null>(null);
  const clients = useMemo(() => [...new Map(data.filter((v) => v.client).map((v) => [v.client!.id, v.client!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);

  const columns = useMemo<ColumnDef<InvoiceView, unknown>[]>(() => {
    const cols: ColumnDef<InvoiceView, unknown>[] = [
      selectColumn<InvoiceView>(),
      {
        id: 'number',
        accessorFn: (v) => v.invoice.number,
        header: 'Number',
        meta: { label: 'Number', csv: (v) => v.invoice.number },
        cell: ({ row }) => (
          <span className="font-medium text-fg">
            {row.original.invoice.number}
            {row.original.invoice.recurringRuleId && <span className="ml-1.5 text-2xs font-normal text-subtle">recurring</span>}
          </span>
        ),
      },
      {
        id: 'client',
        accessorFn: (v) => v.invoice.clientId,
        header: 'Client',
        sortingFn: (a, b) => (a.original.client?.name ?? '').localeCompare(b.original.client?.name ?? ''),
        meta: { label: 'Client', csv: (v) => v.client?.name ?? '' },
        cell: ({ row }) => <span className="truncate">{row.original.client?.name ?? 'Deleted client'}</span>,
      },
      { id: 'status', accessorFn: (v) => v.status, header: 'Status', meta: { label: 'Status', csv: (v) => INVOICE_STATUS_LABEL[v.status] }, cell: ({ row }) => <InvoiceStatusBadge status={row.original.status} /> },
      { id: 'issueDate', accessorFn: (v) => v.invoice.issueDate, header: 'Issued', meta: { label: 'Issue date', csv: (v) => v.invoice.issueDate }, cell: ({ getValue }) => formatDate(getValue() as string, f.locale) },
      {
        id: 'dueDate',
        accessorFn: (v) => v.invoice.dueDate,
        header: 'Due',
        meta: { label: 'Due date', csv: (v) => v.invoice.dueDate },
        cell: ({ row }) => (
          <span className={row.original.status === 'overdue' ? 'text-negative' : undefined}>
            {formatDate(row.original.invoice.dueDate, f.locale)}
            {row.original.status === 'overdue' && <span className="ml-1 text-2xs">({row.original.daysOverdue}d late)</span>}
          </span>
        ),
      },
      { id: 'currency', accessorFn: (v) => v.invoice.currency, header: 'Cur.', meta: { label: 'Currency', csv: (v) => v.invoice.currency } },
      {
        id: 'total',
        accessorFn: (v) => v.totalD,
        header: 'Total',
        meta: { label: 'Total (original)', align: 'right', csv: (v) => toMajor(v.totals.total, v.invoice.currency) },
        cell: ({ row }) => (
          <div>
            <Money value={row.original.totals.total} currency={row.original.invoice.currency} />
            {row.original.invoice.currency !== f.currency && (
              <div className="text-2xs text-subtle">
                ≈ <Money value={row.original.totalD} tone="none" />
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'balance',
        accessorFn: (v) => v.balanceD,
        header: 'Balance',
        meta: { label: 'Balance (original)', align: 'right', csv: (v) => toMajor(v.balance, v.invoice.currency) },
        cell: ({ row }) => <Money value={row.original.balance} currency={row.original.invoice.currency} tone={row.original.balance ? 'none' : 'muted'} />,
      },
      {
        id: 'totalD',
        accessorFn: (v) => v.totalD,
        header: `Total (${f.currency})`,
        meta: { label: `Total (${f.currency})`, align: 'right', csv: (v) => toMajor(v.totalD, f.currency) },
        cell: ({ getValue }) => <Money value={getValue() as number} />,
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { hideOnCard: true, className: 'w-10' },
        cell: ({ row }) => {
          const v = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${v.invoice.number}`} onClick={(e) => e.stopPropagation()}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => navigate(`/invoices/${v.invoice.id}/edit`)}>
                  <Pencil /> Edit
                </DropdownMenuItem>
                {v.status !== 'void' && v.status !== 'paid' && (
                  <DropdownMenuItem onSelect={() => openQuick('payment', { parentId: v.invoice.id })}>
                    <Banknote /> Record payment
                  </DropdownMenuItem>
                )}
                {v.status === 'draft' && (
                  <DropdownMenuItem onSelect={() => void setInvoiceStatus(v.invoice.id, 'sent').then(() => toast.success(`${v.invoice.number} marked as sent`))}>
                    <Send /> Mark as sent
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() =>
                    void duplicateInvoice(v.invoice.id)
                      .then((id) => {
                        toast.success('Invoice duplicated as a draft');
                        navigate(`/invoices/${id}/edit`);
                      })
                      .catch((e: unknown) => toastError('Could not duplicate', e))
                  }
                >
                  <Copy /> Duplicate
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => ledger && void downloadInvoicePdf(v, ledger.data.profile, ledger.data.taxRates).catch((e: unknown) => toastError('PDF export failed', e))}>
                  <Download /> Download PDF
                </DropdownMenuItem>
                {v.status !== 'void' && v.status !== 'draft' && (
                  <DropdownMenuItem onSelect={() => void setInvoiceStatus(v.invoice.id, 'void').then(() => toast.success(`${v.invoice.number} voided`))}>
                    <Ban /> Void
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => setToDelete([v.invoice.id])}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ];
    return hideClient ? cols.filter((c) => c.id !== 'client') : cols;
  }, [f, navigate, openQuick, hideClient, ledger]);

  return (
    <>
      <DataTable
        data={data}
        columns={columns}
        getRowId={(v) => v.invoice.id}
        searchText={(v) => `${v.invoice.number} ${v.client?.name ?? ''} ${INVOICE_STATUS_LABEL[v.status]} ${v.lines.map((l) => l.description).join(' ')}`}
        searchPlaceholder="Search number, client, line item…"
        filters={[
          { columnId: 'status', label: 'Statuses', options: STATUSES.map((s) => ({ value: s, label: INVOICE_STATUS_LABEL[s] })) },
          ...(hideClient ? [] : [{ columnId: 'client', label: 'Clients', options: clients.map(([value, label]) => ({ value, label })) }]),
        ]}
        initialFilters={initialFilters}
        initialSorting={[{ id: 'issueDate', desc: true }]}
        initialHidden={{ currency: false, totalD: false }}
        storageKey={hideClient ? 'client-invoices' : 'invoices'}
        onRowClick={(v) => navigate(`/invoices/${v.invoice.id}`)}
        exportName="invoices"
        cardTitle="number"
        bulkActions={(sel, clear) => (
          <>
            {sel.some((v) => v.status === 'draft') && (
              <Button
                size="sm"
                onClick={() => {
                  const drafts = sel.filter((v) => v.status === 'draft');
                  void Promise.all(drafts.map((v) => setInvoiceStatus(v.invoice.id, 'sent'))).then(() => {
                    toast.success(`${drafts.length} invoice${drafts.length === 1 ? '' : 's'} marked as sent`);
                    clear();
                  });
                }}
              >
                <Send /> Mark sent
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={() => setToDelete(sel.map((v) => v.invoice.id))}>
              <Trash2 /> Delete
            </Button>
          </>
        )}
        empty={
          <EmptyState
            icon={FileText}
            title="No invoices yet"
            description="Create an invoice in your client’s currency. Totals, taxes and due dates are worked out for you."
            action={
              emptyAction ?? (
                <Button variant="primary" onClick={() => navigate('/invoices/new')}>
                  <Plus /> New invoice
                </Button>
              )
            }
          />
        }
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={toDelete?.length === 1 ? 'Delete this invoice?' : `Delete ${toDelete?.length ?? 0} invoices?`}
        description="Payments recorded against these invoices are deleted too. You can undo right after."
        onConfirm={async () => {
          const ids = toDelete ?? [];
          setToDelete(null);
          try {
            toastUndo(ids.length === 1 ? 'Invoice deleted' : `${ids.length} invoices deleted`, await deleteInvoices(ids));
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </>
  );
}

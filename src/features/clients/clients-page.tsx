import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { Users, Plus, MoreHorizontal, Pencil, Trash2, FilePlus2 } from 'lucide-react';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { DataTable, selectColumn } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Money, useFormat } from '@/components/ui/money';
import { EmptyState, PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/primitives';
import { deleteClients } from '@/data/repo';
import { termsLabel } from '@/domain/invoice';
import { toMajor } from '@/domain/money';
import { countryName, flag } from '@/lib/countries';
import { formatDate } from '@/domain/dates';
import { toastUndo, toastError } from '@/lib/toast';
import type { ClientStats } from '@/domain/ledger';

export function ClientsPage() {
  const { ledger } = useApp();
  const { openQuick } = useUI();
  const navigate = useNavigate();
  const f = useFormat();
  const [toDelete, setToDelete] = useState<string[] | null>(null);

  const rows = useMemo(() => (ledger ? ledger.data.clients.map((c) => ledger.clientStats(c.id)).filter((x): x is ClientStats => !!x) : []), [ledger]);
  const tags = useMemo(() => [...new Set(rows.flatMap((r) => r.client.tags))].sort(), [rows]);
  const countries = useMemo(() => [...new Set(rows.map((r) => r.client.country))].sort(), [rows]);

  const columns = useMemo<ColumnDef<ClientStats, unknown>[]>(
    () => [
      selectColumn<ClientStats>(),
      {
        id: 'name',
        accessorFn: (r) => r.client.name,
        header: 'Client',
        meta: { label: 'Client', csv: (r) => r.client.name },
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-fg">{row.original.client.name}</div>
            {row.original.client.company && <div className="truncate text-xs text-subtle">{row.original.client.company}</div>}
          </div>
        ),
      },
      {
        id: 'country',
        accessorFn: (r) => r.client.country,
        header: 'Country',
        meta: { label: 'Country', csv: (r) => r.client.country },
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            <span aria-hidden>{flag(row.original.client.country)}</span> {countryName(row.original.client.country)}
          </span>
        ),
      },
      { id: 'currency', accessorFn: (r) => r.client.currency, header: 'Currency', meta: { label: 'Currency', csv: (r) => r.client.currency } },
      { id: 'terms', accessorFn: (r) => r.client.paymentTerms.days, header: 'Terms', meta: { label: 'Terms', csv: (r) => termsLabel(r.client.paymentTerms) }, cell: ({ row }) => termsLabel(row.original.client.paymentTerms) },
      {
        id: 'tags',
        accessorFn: (r) => r.client.tags,
        header: 'Tags',
        enableSorting: false,
        meta: { label: 'Tags', csv: (r) => r.client.tags.join('; ') },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.client.tags.map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
        ),
      },
      { id: 'invoices', accessorFn: (r) => r.invoiceCount, header: 'Invoices', meta: { label: 'Invoices', align: 'right', csv: (r) => r.invoiceCount } },
      {
        id: 'lifetime',
        accessorFn: (r) => r.lifetimeRevenueD,
        header: 'Lifetime revenue',
        meta: { label: `Lifetime revenue (${f.currency})`, align: 'right', csv: (r) => toMajor(r.lifetimeRevenueD, f.currency) },
        cell: ({ getValue }) => <Money value={getValue() as number} />,
      },
      {
        id: 'outstanding',
        accessorFn: (r) => r.outstandingD,
        header: 'Outstanding',
        meta: { label: `Outstanding (${f.currency})`, align: 'right', csv: (r) => toMajor(r.outstandingD, f.currency) },
        cell: ({ row }) => (
          <div>
            <Money value={row.original.outstandingD} tone={row.original.outstandingD ? 'none' : 'muted'} />
            {row.original.overdueD > 0 && <div className="text-2xs text-negative">{f.money(row.original.overdueD)} overdue</div>}
          </div>
        ),
      },
      { id: 'avgDays', accessorFn: (r) => r.avgDaysToPay ?? -1, header: 'Avg. days to pay', meta: { label: 'Avg. days to pay', align: 'right', csv: (r) => r.avgDaysToPay ?? '' }, cell: ({ row }) => (row.original.avgDaysToPay === null ? <span className="text-subtle">—</span> : `${row.original.avgDaysToPay} d`) },
      { id: 'last', accessorFn: (r) => r.lastInvoiceDate ?? '', header: 'Last invoice', meta: { label: 'Last invoice', csv: (r) => r.lastInvoiceDate ?? '' }, cell: ({ row }) => formatDate(row.original.lastInvoiceDate, f.locale) },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Actions</span>,
        meta: { hideOnCard: true, className: 'w-10' },
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${row.original.client.name}`} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={() => navigate(`/invoices/new?client=${row.original.client.id}`)}>
                <FilePlus2 /> New invoice
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openQuick('client', { id: row.original.client.id })}>
                <Pencil /> Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setToDelete([row.original.client.id])}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [f, navigate, openQuick],
  );

  if (!ledger) return <PageSkeleton />;
  const deleting = toDelete?.map((id) => ledger.clientById.get(id)?.name).filter(Boolean) ?? [];
  const invoiceCount = toDelete ? ledger.invoices.filter((v) => toDelete.includes(v.invoice.clientId)).length : 0;

  return (
    <>
      <PageHeader
        title="Clients"
        description={`${rows.length} client${rows.length === 1 ? '' : 's'} · figures in ${f.currency}`}
        actions={
          <Button variant="primary" onClick={() => openQuick('client')}>
            <Plus /> New client
          </Button>
        }
      />
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.client.id}
        searchText={(r) => `${r.client.name} ${r.client.company} ${r.client.email} ${r.client.tags.join(' ')} ${countryName(r.client.country)}`}
        searchPlaceholder="Search clients…"
        filters={[
          { columnId: 'country', label: 'Countries', options: countries.map((c) => ({ value: c, label: countryName(c) })) },
          { columnId: 'tags', label: 'Tags', options: tags.map((t) => ({ value: t, label: t })) },
        ]}
        initialSorting={[{ id: 'lifetime', desc: true }]}
        initialHidden={{ terms: false, last: false }}
        storageKey="clients"
        onRowClick={(r) => navigate(`/clients/${r.client.id}`)}
        exportName="clients"
        cardTitle="name"
        bulkActions={(sel) => (
          <Button size="sm" variant="danger" onClick={() => setToDelete(sel.map((s) => s.client.id))}>
            <Trash2 /> Delete
          </Button>
        )}
        empty={
          <EmptyState
            icon={Users}
            title="No clients yet"
            description="Add the businesses you work with. Their currency and payment terms flow into every invoice."
            action={
              <Button variant="primary" onClick={() => openQuick('client')}>
                <Plus /> Add your first client
              </Button>
            }
          />
        }
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={deleting.length === 1 ? `Delete ${deleting[0]}?` : `Delete ${deleting.length} clients?`}
        description={invoiceCount ? `This also deletes ${invoiceCount} invoice${invoiceCount === 1 ? '' : 's'} and their payments. You can undo right after.` : 'You can undo right after deleting.'}
        onConfirm={async () => {
          const ids = toDelete ?? [];
          setToDelete(null);
          try {
            const snap = await deleteClients(ids);
            toastUndo(ids.length === 1 ? 'Client deleted' : `${ids.length} clients deleted`, snap);
          } catch (e) {
            toastError('Could not delete', e);
          }
        }}
      />
    </>
  );
}

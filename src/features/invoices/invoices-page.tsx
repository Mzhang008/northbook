import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { useFormat } from '@/components/ui/money';
import { Card } from '@/components/ui/primitives';
import { inRange, formatDate } from '@/domain/dates';
import { OPEN_STATUSES } from '@/domain/ledger';
import { AGING_LABEL, agingBucket, type AgingBucket } from '@/domain/aging';
import { InvoiceTable } from './invoice-table';
import type { ColumnFiltersState } from '@tanstack/react-table';

/**
 * Invoice list. Query params (used by dashboard drill-downs):
 *   status=<status>|open   client=<id>   from/to=<date>   aging=<bucket>
 */
export function InvoicesPage() {
  const { ledger } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const f = useFormat();
  const status = params.get('status');
  const client = params.get('client');
  const from = params.get('from');
  const to = params.get('to');
  const aging = params.get('aging') as AgingBucket | null;

  const data = useMemo(() => {
    if (!ledger) return [];
    return ledger.invoices.filter((v) => {
      if (from && to && !inRange(v.invoice.issueDate, { from, to })) return false;
      if (status === 'open' && !(OPEN_STATUSES.includes(v.status) && v.balance > 0)) return false;
      if (aging && !(OPEN_STATUSES.includes(v.status) && v.balance > 0 && agingBucket(v.invoice.dueDate, ledger.today) === aging)) return false;
      return true;
    });
  }, [ledger, from, to, status, aging]);

  const initialFilters = useMemo<ColumnFiltersState>(() => {
    const out: ColumnFiltersState = [];
    if (status && status !== 'open') out.push({ id: 'status', value: status });
    if (client) out.push({ id: 'client', value: client });
    return out;
  }, [status, client]);

  if (!ledger) return <PageSkeleton />;
  const outstanding = ledger.receivables();
  const overdue = ledger.overdueAmount();
  const drafts = ledger.invoices.filter((v) => v.status === 'draft').length;
  const scoped = from || status === 'open' || aging;

  return (
    <>
      <PageHeader
        title="Invoices"
        description={`${f.money(outstanding)} outstanding · ${f.money(overdue)} overdue · ${drafts} draft${drafts === 1 ? '' : 's'}`}
        actions={
          <Button variant="primary" onClick={() => navigate('/invoices/new')}>
            <Plus /> New invoice
          </Button>
        }
      />
      {scoped && (
        <Card className="mb-3 flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-muted">
          <span>Showing</span>
          {status === 'open' && <span className="font-medium text-fg">unpaid invoices</span>}
          {aging && <span className="font-medium text-fg">{AGING_LABEL[aging]} past due</span>}
          {from && to && (
            <span>
              issued {formatDate(from, f.locale)} – {formatDate(to, f.locale)}
            </span>
          )}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setParams({})}>
            <X /> Show all
          </Button>
        </Card>
      )}
      <InvoiceTable data={data} initialFilters={initialFilters} />
    </>
  );
}

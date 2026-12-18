import { useRef, useState } from 'react';
import { Download, Upload, Database, Trash2, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { clearAllData, exportBackup, parseBackup, restoreBackup, type BackupFile } from '@/data/backup';
import { loadDemoData } from '@/data/seed';
import { runRecurringJobs } from '@/data/jobs';
import { downloadText, toCSV, type CsvCell } from '@/lib/csv';
import { toMajor } from '@/domain/money';
import { INVOICE_STATUS_LABEL } from '@/domain/invoice';
import { toastError } from '@/lib/toast';
import { formatDate } from '@/domain/dates';

export function DataSettings() {
  const { ledger, displayCurrency: cur } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [confirm, setConfirm] = useState<'demo' | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearText, setClearText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!ledger) return null;

  const backup = async () => {
    try {
      const b = await exportBackup();
      downloadText(`northbook-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b), 'application/json');
      toast.success('Backup downloaded');
    } catch (e) {
      toastError('Backup failed', e);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
    } catch (e) {
      toastError('Can’t restore', e);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const csv = (name: string, head: string[], rows: CsvCell[][]) => downloadText(`northbook-${name}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(head, rows));
  const exports: { label: string; run: () => void }[] = [
    { label: 'Clients', run: () => csv('clients', ['Name', 'Company', 'Email', 'Country', 'Currency', 'Tax ID', 'Terms (days)', 'Tags'], ledger.data.clients.map((c) => [c.name, c.company, c.email, c.country, c.currency, c.taxId, c.paymentTerms.days, c.tags.join('; ')])) },
    {
      label: 'Invoices',
      run: () =>
        csv(
          'invoices',
          ['Number', 'Client', 'Status', 'Issue date', 'Due date', 'Currency', 'Net', 'Tax', 'Total', 'Paid', 'Balance', 'Rate to base', `Total (${cur})`],
          ledger.invoices.map((v) => [v.invoice.number, v.client?.name ?? '', INVOICE_STATUS_LABEL[v.status], v.invoice.issueDate, v.invoice.dueDate, v.invoice.currency, toMajor(v.totals.netTotal, v.invoice.currency), toMajor(v.totals.taxTotal, v.invoice.currency), toMajor(v.totals.total, v.invoice.currency), toMajor(v.paid, v.invoice.currency), toMajor(v.balance, v.invoice.currency), v.invoice.fxRate, toMajor(v.totalD, cur)]),
        ),
    },
    {
      label: 'Payments',
      run: () =>
        csv(
          'payments',
          ['Date', 'Invoice', 'Client', 'Method', 'Currency', 'Amount', 'Fees', 'Rate', `Amount (${cur})`, `FX gain/loss (${cur})`],
          ledger.payments.map((p) => {
            const v = ledger.invoiceById.get(p.invoiceId);
            const c = v?.invoice.currency ?? cur;
            return [p.payment.date, v?.invoice.number ?? '', v?.client?.name ?? '', p.payment.method, c, toMajor(p.payment.amount, c), toMajor(p.payment.fees, c), p.payment.fxRate, toMajor(p.amount, cur), toMajor(p.fxGain, cur)];
          }),
        ),
    },
    {
      label: 'Expenses',
      run: () =>
        csv(
          'expenses',
          ['Date', 'Vendor', 'Category', 'Currency', 'Amount', 'Rate', `Amount (${cur})`, 'Deductible', 'Billable', 'Notes'],
          ledger.expenses.map((e) => [e.expense.date, e.expense.vendor, e.category?.name ?? '', e.expense.currency, toMajor(e.expense.amount, e.expense.currency), e.expense.fxRate, toMajor(e.amountD, cur), e.expense.taxDeductible ? 'yes' : 'no', e.expense.billable ? 'yes' : 'no', e.expense.notes]),
        ),
    },
    { label: 'Subscriptions', run: () => csv('subscriptions', ['Name', 'Vendor', 'Status', 'Cycle', 'Currency', 'Cost', 'Next renewal'], ledger.data.subscriptions.map((s) => [s.name, s.vendor, s.status, s.billingCycle, s.currency, toMajor(s.cost, s.currency), s.nextRenewal])) },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Backup and restore" description="A full JSON backup includes every record, setting, cached rate and receipt. Restoring replaces everything on this device." />
        <div className="flex flex-wrap gap-2 p-4">
          <Button variant="primary" onClick={() => void backup()}>
            <Download /> Download backup
          </Button>
          <Button onClick={() => fileRef.current?.click()}>
            <Upload /> Restore from backup…
          </Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" aria-label="Backup file" onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>
      </Card>
      <Card>
        <CardHeader title="CSV exports" description={`Spreadsheet-friendly exports. Converted columns use ${cur}.`} />
        <div className="flex flex-wrap gap-2 p-4">
          {exports.map((x) => (
            <Button key={x.label} onClick={x.run}>
              <FileSpreadsheet /> {x.label}
            </Button>
          ))}
        </div>
      </Card>
      <Card>
        <CardHeader title="Demo data and reset" />
        <div className="flex flex-wrap gap-2 p-4">
          <Button onClick={() => setConfirm('demo')}>
            <Database /> Load demo data
          </Button>
          <Button variant="danger" onClick={() => (setClearOpen(true), setClearText(''))}>
            <Trash2 /> Clear all data
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title="Restore this backup?"
        description={pending ? `Backup from ${formatDate(pending.exportedAt.slice(0, 10))} with ${pending.tables.clients.length} clients, ${pending.tables.invoices.length} invoices and ${pending.tables.expenses.length} expenses. Everything currently on this device is replaced.` : ''}
        confirmLabel="Replace and restore"
        onConfirm={async () => {
          const b = pending;
          setPending(null);
          if (!b) return;
          try {
            await restoreBackup(b);
            toast.success('Backup restored');
          } catch (e) {
            toastError('Restore failed. Your existing data was kept', e);
          }
        }}
      />
      <ConfirmDialog
        open={confirm === 'demo'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Load demo data?"
        description="This replaces all current data with a year of sample clients, invoices, expenses, subscriptions and goals. Download a backup first if you want to keep your data."
        confirmLabel="Replace with demo data"
        onConfirm={async () => {
          setConfirm(null);
          try {
            const s = await loadDemoData();
            await runRecurringJobs();
            toast.success(`Demo data loaded: ${s.clients} clients, ${s.invoices} invoices, ${s.expenses} expenses`);
          } catch (e) {
            toastError('Could not load demo data', e);
          }
        }}
      />
      <Dialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Clear all data?"
        description="Every client, invoice, payment, expense, receipt, subscription and goal on this device is permanently deleted. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setClearOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={clearText.trim().toUpperCase() !== 'DELETE'}
              loading={busy}
              onClick={() => {
                setBusy(true);
                void clearAllData()
                  .then(() => {
                    toast.success('All data cleared');
                    setClearOpen(false);
                  })
                  .catch((e: unknown) => toastError('Could not clear data', e))
                  .finally(() => setBusy(false));
              }}
            >
              Delete everything
            </Button>
          </>
        }
      >
        <Label htmlFor="clear-confirm">Type DELETE to confirm</Label>
        <Input id="clear-confirm" className="mt-1.5" value={clearText} onChange={(e) => setClearText(e.target.value)} autoComplete="off" />
      </Dialog>
    </div>
  );
}

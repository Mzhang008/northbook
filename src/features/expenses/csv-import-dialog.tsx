import { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { FileUp, CheckCircle2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { parse as parseDateFns, isValid } from 'date-fns';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/input';
import { useApp } from '@/app/context';
import { importExpenses, type ExpenseInput } from '@/data/repo';
import { parseMoney, SUPPORTED_CURRENCIES, formatMoney } from '@/domain/money';
import { toISODate } from '@/domain/dates';
import { toastError } from '@/lib/toast';

type Target = 'date' | 'vendor' | 'amount' | 'currency' | 'category' | 'notes';
const TARGETS: { key: Target; label: string; required: boolean }[] = [
  { key: 'date', label: 'Date', required: true },
  { key: 'vendor', label: 'Vendor / description', required: true },
  { key: 'amount', label: 'Amount', required: true },
  { key: 'currency', label: 'Currency', required: false },
  { key: 'category', label: 'Category', required: false },
  { key: 'notes', label: 'Notes', required: false },
];
const GUESS: Record<Target, RegExp> = {
  date: /date|posted|day/i,
  vendor: /vendor|merchant|payee|description|name/i,
  amount: /amount|total|debit|value|sum/i,
  currency: /currency|ccy/i,
  category: /category|type/i,
  notes: /note|memo|reference|details/i,
};
const DATE_FORMATS = [
  { value: 'auto', label: 'Detect (YYYY-MM-DD)' },
  { value: 'MM/dd/yyyy', label: 'MM/DD/YYYY' },
  { value: 'dd/MM/yyyy', label: 'DD/MM/YYYY' },
  { value: 'dd.MM.yyyy', label: 'DD.MM.YYYY' },
];

function parseDate(s: string, fmt: string): string | null {
  const t = s.trim();
  if (fmt === 'auto') {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    const d = new Date(t);
    return isValid(d) && t.length >= 6 ? toISODate(d) : null;
  }
  const d = parseDateFns(t, fmt, new Date());
  return isValid(d) ? toISODate(d) : null;
}

export function CsvImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { ledger, profile } = useApp();
  const base = profile?.baseCurrency ?? 'USD';
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [map, setMap] = useState<Record<Target, string>>({ date: '', vendor: '', amount: '', currency: '', category: '', notes: '' });
  const [dateFmt, setDateFmt] = useState('auto');
  const [fixedCurrency, setFixedCurrency] = useState(base);
  const [defaultCat, setDefaultCat] = useState('');
  const [negatives, setNegatives] = useState<'abs' | 'skip'>('abs');
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = ledger?.data.categories ?? [];
  const fallbackCat = defaultCat || categories.find((c) => c.id === 'cat-other')?.id || categories[0]?.id || '';

  const reset = () => {
    setFileName('');
    setHeaders([]);
    setRows([]);
    setParseError(null);
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (res) => {
        const hs = (res.meta.fields ?? []).filter(Boolean);
        if (!hs.length || !res.data.length) {
          setParseError('That file has no rows or no header row.');
          return;
        }
        setFileName(file.name);
        setHeaders(hs);
        setRows(res.data);
        const guess = { date: '', vendor: '', amount: '', currency: '', category: '', notes: '' } as Record<Target, string>;
        for (const t of TARGETS) guess[t.key] = hs.find((h) => GUESS[t.key].test(h) && !Object.values(guess).includes(h)) ?? '';
        setMap(guess);
      },
      error: (err) => setParseError(`Could not read the file: ${err.message}`),
    });
  };

  const parsed = useMemo(() => {
    const ok: ExpenseInput[] = [];
    const errors: { row: number; reason: string }[] = [];
    if (!map.date || !map.vendor || !map.amount) return { ok, errors };
    const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
    rows.forEach((r, i) => {
      const currency = (map.currency ? r[map.currency]?.trim().toUpperCase() : fixedCurrency) || fixedCurrency;
      if (!SUPPORTED_CURRENCIES.includes(currency)) return errors.push({ row: i + 2, reason: `Unknown currency “${currency}”` });
      const date = parseDate(r[map.date] ?? '', dateFmt);
      if (!date) return errors.push({ row: i + 2, reason: `Unreadable date “${r[map.date] ?? ''}”` });
      let amount = parseMoney(r[map.amount] ?? '', currency);
      if (amount === null) return errors.push({ row: i + 2, reason: `Unreadable amount “${r[map.amount] ?? ''}”` });
      if (amount < 0) {
        if (negatives === 'skip') return;
        amount = Math.abs(amount);
      }
      if (amount === 0) return;
      const vendor = (r[map.vendor] ?? '').trim();
      if (!vendor) return errors.push({ row: i + 2, reason: 'Missing vendor' });
      const catName = map.category ? (r[map.category] ?? '').trim().toLowerCase() : '';
      ok.push({
        date,
        vendor: vendor.slice(0, 120),
        amount,
        currency,
        categoryId: catByName.get(catName) ?? fallbackCat,
        paymentMethod: 'card',
        taxDeductible: true,
        notes: map.notes ? (r[map.notes] ?? '').slice(0, 500) : '',
        attachmentId: null,
        billable: false,
        billableClientId: null,
      });
    });
    return { ok, errors };
  }, [rows, map, dateFmt, fixedCurrency, negatives, categories, fallbackCat]);

  const doImport = async () => {
    setBusy(true);
    try {
      const n = await importExpenses(parsed.ok);
      toast.success(`Imported ${n} expense${n === 1 ? '' : 's'}`);
      reset();
      onOpenChange(false);
    } catch (e) {
      toastError('Import failed', e);
    } finally {
      setBusy(false);
    }
  };

  const missingRequired = TARGETS.filter((t) => t.required && !map[t.key]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Import expenses from CSV"
      description="Map your file’s columns to expense fields. Nothing is saved until you confirm."
      className="max-w-2xl"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={!parsed.ok.length || missingRequired.length > 0} loading={busy} onClick={() => void doImport()}>
            Import {parsed.ok.length || ''} expense{parsed.ok.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      {!headers.length ? (
        <div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              onFile(e.dataTransfer.files[0]);
            }}
            className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong px-6 py-10 text-center transition-colors duration-150 hover:bg-surface-2"
          >
            <FileUp className="size-6 text-subtle" aria-hidden />
            <span className="text-[13px] font-medium">Choose a CSV file or drop it here</span>
            <span className="text-xs text-subtle">The first row must contain column names. Bank and card exports work well.</span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV file" onChange={(e) => onFile(e.target.files?.[0])} />
          {parseError && (
            <p role="alert" className="mt-3 text-xs text-negative">
              {parseError}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              <span className="font-medium text-fg">{fileName}</span> · {rows.length} rows
            </span>
            <Button size="sm" variant="ghost" onClick={reset}>
              Choose another file
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {TARGETS.map((t) => (
              <Field key={t.key} label={`${t.label}${t.required ? '' : ' (optional)'}`} htmlFor={`map-${t.key}`} error={t.required && !map[t.key] ? 'Required' : undefined}>
                <Select id={`map-${t.key}`} value={map[t.key]} onChange={(e) => setMap((m) => ({ ...m, [t.key]: e.target.value }))}>
                  <option value="">{t.required ? 'Choose column…' : 'Not in file'}</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
            <Field label="Date format" htmlFor="map-datefmt">
              <Select id="map-datefmt" value={dateFmt} onChange={(e) => setDateFmt(e.target.value)}>
                {DATE_FORMATS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </Field>
            {!map.currency && (
              <Field label="Currency for all rows" htmlFor="map-cur">
                <Select id="map-cur" value={fixedCurrency} onChange={(e) => setFixedCurrency(e.target.value)}>
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Default category" htmlFor="map-defcat" hint={map.category ? 'Used when a name doesn’t match' : undefined}>
              <Select id="map-defcat" value={fallbackCat} onChange={(e) => setDefaultCat(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Negative amounts" htmlFor="map-neg">
              <Select id="map-neg" value={negatives} onChange={(e) => setNegatives(e.target.value as 'abs' | 'skip')}>
                <option value="abs">Treat as expenses</option>
                <option value="skip">Skip (refunds/credits)</option>
              </Select>
            </Field>
          </div>
          {missingRequired.length === 0 && (
            <div className="rounded-md border border-border">
              <div className="flex items-center gap-3 border-b border-border px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1 text-positive">
                  <CheckCircle2 className="size-3.5" /> {parsed.ok.length} ready
                </span>
                {parsed.errors.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-warning">
                    <AlertTriangle className="size-3.5" /> {parsed.errors.length} skipped
                  </span>
                )}
              </div>
              <table className="w-full text-xs">
                <caption className="sr-only">Preview of the first rows</caption>
                <thead>
                  <tr className="text-left text-subtle">
                    <th className="px-3 py-1.5 font-medium">Date</th>
                    <th className="px-3 py-1.5 font-medium">Vendor</th>
                    <th className="px-3 py-1.5 font-medium">Category</th>
                    <th className="px-3 py-1.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.ok.slice(0, 5).map((r, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="px-3 py-1.5">{r.date}</td>
                      <td className="max-w-[200px] truncate px-3 py-1.5">{r.vendor}</td>
                      <td className="px-3 py-1.5">{categories.find((c) => c.id === r.categoryId)?.name}</td>
                      <td className="num px-3 py-1.5">{formatMoney(r.amount, r.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.errors.length > 0 && (
                <ul className="max-h-24 overflow-y-auto border-t border-border px-3 py-2 text-xs text-warning">
                  {parsed.errors.slice(0, 20).map((e) => (
                    <li key={e.row}>
                      Row {e.row}: {e.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

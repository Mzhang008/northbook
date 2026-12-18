import { useMemo, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Download, FileDown } from 'lucide-react';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Card, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { Input, Label, Select } from '@/components/ui/input';
import { PageHeader, PageSkeleton } from '@/components/ui/feedback';
import { useFormat } from '@/components/ui/money';
import { MonthlyChart, useChartColors } from '@/components/charts';
import { formatDate, formatMonth, monthsInRange } from '@/domain/dates';
import { AGING_BUCKETS, AGING_LABEL, agingBucket } from '@/domain/aging';
import { toMajor } from '@/domain/money';
import { downloadText, toCSV, type CsvCell } from '@/lib/csv';
import { downloadTablePdf } from '@/lib/pdf';
import { toastError } from '@/lib/toast';
import { cn } from '@/lib/cn';
import type { Ledger } from '@/domain/ledger';
import type { DateRange } from '@/domain/dates';

type Tab = 'pnl' | 'clients' | 'categories' | 'cashflow' | 'aging' | 'tax';
const TABS: { id: Tab; label: string }[] = [
  { id: 'pnl', label: 'Profit & loss' },
  { id: 'clients', label: 'Income by client' },
  { id: 'categories', label: 'Expenses by category' },
  { id: 'cashflow', label: 'Cash flow' },
  { id: 'aging', label: 'Receivables aging' },
  { id: 'tax', label: 'Tax summary' },
];

/** A report: display rows plus raw numeric rows for CSV. Money cells are minor units. */
interface Report {
  title: string;
  head: string[];
  rows: { cells: (string | number)[]; money: boolean[]; strong?: boolean; href?: string }[];
  foot?: { cells: (string | number)[]; money: boolean[] };
  note?: string;
  /** Column indexes shown with an explicit +/− sign and direction color. */
  signed?: number[];
}

type Granularity = 'month' | 'quarter' | 'year';

function periodKey(month: string, g: Granularity, fyStart: number): string {
  const [y, m] = month.split('-').map(Number);
  if (g === 'month') return month;
  // Fiscal periods: shift months so the fiscal year starts at fyStart.
  const shifted = (m - fyStart + 12) % 12; // 0..11 within fiscal year
  const fy = m >= fyStart ? y : y - 1;
  const fyLabel = fyStart === 1 ? `${fy}` : `FY${fy}/${String((fy + 1) % 100).padStart(2, '0')}`;
  if (g === 'year') return fyLabel;
  return `${fyLabel} Q${Math.floor(shifted / 3) + 1}`;
}

function pnl(ledger: Ledger, range: DateRange, g: Granularity, label: (m: string) => string): Report {
  const months = ledger.months(monthsInRange(range));
  const fy = ledger.data.profile.fiscalYearStartMonth;
  const groups = new Map<string, { rev: number; fx: number; exp: number; fees: number }>();
  for (const m of months) {
    const key = periodKey(m.month, g, fy);
    const r = { from: `${m.month}-01`, to: `${m.month}-31` };
    const clipped = { from: r.from < range.from ? range.from : r.from, to: r.to > range.to ? range.to : r.to };
    const cur = groups.get(key) ?? { rev: 0, fx: 0, exp: 0, fees: 0 };
    cur.rev += ledger.revenue(clipped);
    cur.fx += ledger.fxGain(clipped);
    cur.exp += ledger.expenseTotal(clipped);
    groups.set(key, cur);
  }
  const rows = [...groups.entries()].map(([k, v]) => {
    const profit = v.rev + v.fx - v.exp;
    const margin = v.rev ? `${Math.round((profit / v.rev) * 1000) / 10}%` : '—';
    return { cells: [g === 'month' ? label(k) : k, v.rev, v.fx, v.exp, profit, margin], money: [false, true, true, true, true, false] };
  });
  const tot = [...groups.values()].reduce((a, v) => ({ rev: a.rev + v.rev, fx: a.fx + v.fx, exp: a.exp + v.exp }), { rev: 0, fx: 0, exp: 0 });
  const tp = tot.rev + tot.fx - tot.exp;
  return {
    title: 'Profit and loss',
    signed: [2, 4],
    head: ['Period', 'Revenue', 'FX gain/loss', 'Expenses', 'Net profit', 'Margin'],
    rows,
    foot: { cells: ['Total', tot.rev, tot.fx, tot.exp, tp, tot.rev ? `${Math.round((tp / tot.rev) * 1000) / 10}%` : '—'], money: [false, true, true, true, true, false] },
    note: `${ledger.basis === 'accrual' ? 'Accrual basis: revenue is recognized on the invoice date at that day’s rate, net of tax. Exchange-rate gains or losses are realized when payments arrive.' : 'Cash basis: revenue is recognized when payments arrive, net of tax.'} Expenses include payment processor fees.`,
  };
}

export function ReportsPage() {
  const { ledger, range, today } = useApp();
  const f = useFormat();
  const navigate = useNavigate();
  const colors = useChartColors();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'pnl') as Tab;
  const [gran, setGran] = useState<Granularity>('month');
  const [asOf, setAsOf] = useState(today);

  const report = useMemo<Report | null>(() => {
    if (!ledger) return null;
    const label = (m: string) => formatMonth(m, f.locale);
    switch (tab) {
      case 'pnl':
        return pnl(ledger, range, gran, label);
      case 'clients': {
        const list = ledger.revenueByClient(range);
        const total = list.reduce((s, c) => s + c.amount, 0);
        return {
          title: 'Income by client',
          head: ['Client', 'Invoices', 'Revenue', 'Share', 'Outstanding'],
          rows: list.map((c) => ({
            cells: [c.name, ledger.invoicesIssuedIn(range).filter((v) => v.invoice.clientId === c.id && v.status !== 'void' && v.status !== 'draft').length, c.amount, total ? `${Math.round((c.amount / total) * 1000) / 10}%` : '—', ledger.clientStats(c.id)?.outstandingD ?? 0],
            money: [false, false, true, false, true],
            href: `/clients/${c.id}`,
          })),
          foot: { cells: ['Total', '', total, '100%', list.reduce((s, c) => s + (ledger.clientStats(c.id)?.outstandingD ?? 0), 0)], money: [false, false, true, false, true] },
          note: 'Revenue is net of tax. Outstanding is the current unpaid balance for each client.',
        };
      }
      case 'categories': {
        const list = ledger.expensesByCategory(range);
        const total = list.reduce((s, c) => s + c.amount, 0);
        const months = Math.max(1, monthsInRange(range).length);
        return {
          title: 'Expenses by category',
          head: ['Category', 'Amount', 'Share', 'Monthly average'],
          rows: list.map((c) => ({ cells: [c.name, c.amount, total ? `${Math.round((c.amount / total) * 1000) / 10}%` : '—', Math.round(c.amount / months)], money: [false, true, false, true], href: c.id.startsWith('__') ? undefined : `/expenses?category=${c.id}&from=${range.from}&to=${range.to}` })),
          foot: { cells: ['Total', total, '100%', Math.round(total / months)], money: [false, true, false, true] },
        };
      }
      case 'cashflow': {
        const rows = ledger.months(monthsInRange(range));
        let running = 0;
        return {
          title: 'Cash flow',
          signed: [3, 4],
          head: ['Month', 'Money in', 'Money out', 'Net', 'Cumulative'],
          rows: rows.map((r) => {
            running += r.net;
            return { cells: [label(r.month), r.inflow, r.outflow, r.net, running], money: [false, true, true, true, true] };
          }),
          foot: { cells: ['Total', rows.reduce((s, r) => s + r.inflow, 0), rows.reduce((s, r) => s + r.outflow, 0), running, running], money: [false, true, true, true, true] },
          note: 'Money in is payments received net of processor fees, at the rate on the payment date. Money out is expenses at the rate on their date.',
        };
      }
      case 'aging': {
        const open = ledger.openInvoices().filter((v) => v.invoice.issueDate <= asOf);
        const totals = Object.fromEntries(AGING_BUCKETS.map((b) => [b, 0])) as Record<string, number>;
        const rows = open
          .map((v) => {
            const b = agingBucket(v.invoice.dueDate, asOf);
            totals[b] += v.balanceD;
            return { v, b };
          })
          .sort((a, b) => a.v.invoice.dueDate.localeCompare(b.v.invoice.dueDate))
          .map(({ v, b }) => ({
            cells: [v.invoice.number, v.client?.name ?? '', formatDate(v.invoice.dueDate, f.locale), ...AGING_BUCKETS.map((k) => (k === b ? v.balanceD : 0))],
            money: [false, false, false, true, true, true, true, true],
            href: `/invoices/${v.invoice.id}`,
          }));
        return {
          title: 'Receivables aging',
          head: ['Invoice', 'Client', 'Due', ...AGING_BUCKETS.map((b) => AGING_LABEL[b])],
          rows,
          foot: { cells: ['Total', '', '', ...AGING_BUCKETS.map((b) => totals[b])], money: [false, false, false, true, true, true, true, true] },
          note: `Unpaid balances as of ${formatDate(asOf, f.locale)}, bucketed by days past the due date, at each invoice’s own exchange rate.`,
        };
      }
      case 'tax': {
        const collected = ledger.taxCollected(range);
        const totalTax = collected.reduce((s, t) => s + t.amount, 0);
        const deductible = ledger.deductibleExpenses(range);
        const profit = ledger.netProfit(range);
        const pct = ledger.data.profile.incomeTaxReservePct;
        return {
          title: 'Tax summary',
          head: ['Item', 'Taxable base', 'Amount'],
          rows: [
            ...collected.map((t) => ({ cells: [`${t.name} ${t.rate}% collected`, t.base, t.amount], money: [false, true, true] })),
            { cells: ['Total tax collected (owed to authorities)', '', totalTax], money: [false, false, true], strong: true },
            { cells: ['Revenue (net of tax)', '', ledger.revenue(range)], money: [false, false, true] },
            { cells: ['Deductible expenses (incl. processor fees)', '', deductible], money: [false, false, true] },
            { cells: ['Net profit', '', profit], money: [false, false, true] },
            { cells: [`Estimated income-tax reserve at ${pct}%`, profit, ledger.taxReserve(range)], money: [false, true, true], strong: true },
          ],
          note: `Change the reserve percentage in Settings → Invoicing & tax. This is an estimate, not tax advice.`,
        };
      }
    }
  }, [ledger, tab, range, gran, asOf, f.locale]);

  if (!ledger || !report) return <PageSkeleton />;
  const signed = new Set(report.signed ?? []);
  const fmtCell = (c: string | number, money: boolean, col = -1) => (money && typeof c === 'number' ? f.money(c, undefined, { sign: signed.has(col) }) : String(c));
  const tone = (c: string | number, money: boolean, col: number) => (money && typeof c === 'number' ? (c < 0 ? 'text-negative' : signed.has(col) && c > 0 ? 'text-positive' : '') : '');
  const subtitle = `${tab === 'aging' ? `As of ${formatDate(asOf, f.locale)}` : `${formatDate(range.from, f.locale)} – ${formatDate(range.to, f.locale)}`} · ${f.currency}`;
  const fileBase = `${report.title.toLowerCase().replace(/[^a-z]+/g, '-')}-${tab === 'aging' ? asOf : `${range.from}_${range.to}`}`;

  const exportCsv = () => {
    const toCsv = (cells: (string | number)[], money: boolean[]): CsvCell[] => cells.map((c, i) => (money[i] && typeof c === 'number' ? toMajor(c, f.currency) : c));
    const body = report.rows.map((r) => toCsv(r.cells, r.money));
    if (report.foot) body.push(toCsv(report.foot.cells, report.foot.money));
    downloadText(`${fileBase}.csv`, toCSV(report.head.map((h, i) => (i > 0 && report.rows[0]?.money[i] ? `${h} (${f.currency})` : h)), body));
  };
  const exportPdf = () =>
    void downloadTablePdf({
      filename: `${fileBase}.pdf`,
      title: report.title,
      subtitle,
      businessName: ledger.data.profile.name,
      head: report.head,
      body: report.rows.map((r) => r.cells.map((c, i) => fmtCell(c, r.money[i], i))),
      foot: report.foot?.cells.map((c, i) => fmtCell(c, report.foot!.money[i], i)),
      rightAlignFrom: tab === 'aging' ? 3 : 1,
    }).catch((e: unknown) => toastError('PDF export failed', e));

  const months = ledger.months(monthsInRange(range));

  return (
    <>
      <PageHeader
        title="Reports"
        description={subtitle}
        actions={
          <>
            <Button onClick={exportCsv}>
              <Download /> CSV
            </Button>
            <Button onClick={exportPdf}>
              <FileDown /> PDF
            </Button>
          </>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map((t) => (
          <TabsContent key={t.id} value={t.id}>
            {t.id === tab && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  {tab === 'pnl' && (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="r-gran">Group by</Label>
                      <Select id="r-gran" value={gran} onChange={(e) => setGran(e.target.value as Granularity)} className="w-36">
                        <option value="month">Month</option>
                        <option value="quarter">Quarter</option>
                        <option value="year">Year</option>
                      </Select>
                    </div>
                  )}
                  {tab === 'aging' && (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="r-asof">As of</Label>
                      <Input id="r-asof" type="date" value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)} className="w-44" />
                    </div>
                  )}
                  <p className="text-xs text-subtle">Use the date range in the top bar to change the period.</p>
                </div>
                {(tab === 'pnl' || tab === 'cashflow') && months.length > 1 && (
                  <Card className="p-3">
                    <MonthlyChart
                      height={220}
                      data={months.map((m) => (tab === 'pnl' ? { month: m.month, revenue: m.revenue, expenses: m.expenses, profit: m.profit } : { month: m.month, inflow: m.inflow, outflow: m.outflow, net: m.net }))}
                      series={
                        tab === 'pnl'
                          ? [
                              { key: 'revenue', name: 'Revenue', color: colors.s1 },
                              { key: 'expenses', name: 'Expenses', color: colors.s2 },
                              { key: 'profit', name: 'Net profit', color: colors.text, type: 'line' },
                            ]
                          : [
                              { key: 'inflow', name: 'Money in', color: colors.s1 },
                              { key: 'outflow', name: 'Money out', color: colors.s2 },
                              { key: 'net', name: 'Net', color: colors.text, type: 'line' },
                            ]
                      }
                    />
                  </Card>
                )}
                <Card className="overflow-x-auto">
                  {report.rows.length === 0 ? (
                    <p className="px-4 py-12 text-center text-[13px] text-subtle">No data for this period. Try a wider date range.</p>
                  ) : (
                    <table className="w-full text-[13px]">
                      <caption className="sr-only">{report.title}</caption>
                      <thead>
                        <tr className="border-b border-border">
                          {report.head.map((h, i) => (
                            <th key={h} scope="col" className={cn('h-9 whitespace-nowrap px-3 text-2xs font-medium uppercase tracking-wide text-subtle', i === 0 || (tab === 'aging' && i < 3) ? 'text-left' : 'text-right')}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.rows.map((r, k) => (
                          <tr key={k} className={cn('border-b border-border last:border-0', r.href && 'cursor-pointer hover:bg-surface-2/60', r.strong && 'font-semibold')} onClick={r.href ? () => navigate(r.href!) : undefined}>
                            {r.cells.map((c, i) => (
                              <td key={i} className={cn('h-9 px-3', i === 0 || (tab === 'aging' && i < 3) ? 'text-left' : 'num', tone(c, r.money[i], i), r.money[i] && c === 0 && tab === 'aging' && 'text-subtle')}>
                                {r.money[i] && c === 0 && tab === 'aging' ? '—' : fmtCell(c, r.money[i], i)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                      {report.foot && (
                        <tfoot>
                          <tr className="border-t border-border-strong font-semibold">
                            {report.foot.cells.map((c, i) => (
                              <td key={i} className={cn('h-9 px-3', i === 0 || (tab === 'aging' && i < 3) ? 'text-left' : 'num', tone(c, report.foot!.money[i], i))}>
                                {fmtCell(c, report.foot!.money[i], i)}
                              </td>
                            ))}
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  )}
                </Card>
                {report.note && <p className="text-xs text-subtle">{report.note}</p>}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}

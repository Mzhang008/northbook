import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, FileText, AlertTriangle, CalendarClock, Target, Activity, Plus, Sparkles } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '@/app/context';
import { useUI } from '@/app/ui-state';
import { db } from '@/data/db';
import { Card, CardHeader, Progress } from '@/components/ui/primitives';
import { PageHeader, PageSkeleton, EmptyState } from '@/components/ui/feedback';
import { Money, Delta, useFormat } from '@/components/ui/money';
import { Button, LinkButton } from '@/components/ui/button';
import { GoalStatusBadge } from '@/components/ui/badge';
import { BarList, ChartCard, MonthlyChart, MoneyTable, useChartColors } from '@/components/charts';
import { addDaysISO, daysBetween, formatDate, formatMonth, formatRelative, lastNMonths, monthsInRange, previousRange, RANGE_PRESET_LABELS } from '@/domain/dates';
import { AGING_BUCKETS, AGING_LABEL } from '@/domain/aging';
import { loadDemoData } from '@/data/seed';
import { toast } from 'sonner';
import { cn } from '@/lib/cn';
import { parseISO } from 'date-fns';

export function DashboardPage() {
  const { ledger, range, preset, today } = useApp();
  const { openQuick } = useUI();
  const navigate = useNavigate();
  const f = useFormat();
  const colors = useChartColors();
  const activity = useLiveQuery(() => db.activity.orderBy('at').reverse().limit(8).toArray(), []);

  const k = useMemo(() => {
    if (!ledger) return null;
    const prev = previousRange(range);
    const rev = ledger.revenue(range) + ledger.fxGain(range);
    const prevRev = ledger.revenue(prev) + ledger.fxGain(prev);
    const exp = ledger.expenseTotal(range);
    const prevExp = ledger.expenseTotal(prev);
    const profit = rev - exp;
    const prevProfit = prevRev - prevExp;
    const ch = (a: number, b: number) => (b === 0 ? null : (a - b) / Math.abs(b));
    return {
      rev,
      revDelta: ch(rev, prevRev),
      exp,
      expDelta: ch(exp, prevExp),
      profit,
      profitDelta: ch(profit, prevProfit),
      margin: rev ? profit / rev : null,
      prevMargin: prevRev ? prevProfit / prevRev : null,
      receivables: ledger.receivables(range),
      openCount: ledger.openInvoices(range).length,
      overdue: ledger.overdueAmount(range),
      overdueCount: ledger.openInvoices(range).filter((v) => v.status === 'overdue').length,
      reserve: ledger.taxReserve(range),
    };
  }, [ledger, range]);

  if (!ledger || !k) return <PageSkeleton />;
  const isEmpty = ledger.data.clients.length === 0 && ledger.expenses.length === 0 && ledger.data.subscriptions.length === 0;
  if (isEmpty)
    return (
      <>
        <PageHeader title="Dashboard" />
        <Card>
          <EmptyState
            icon={Sparkles}
            title="Welcome to Northbook"
            description="Start by adding a client and sending your first invoice, or load a year of realistic demo data to explore."
            action={
              <>
                <Button variant="primary" onClick={() => openQuick('client')}>
                  <Plus /> Add a client
                </Button>
                <Button onClick={() => void loadDemoData().then(() => toast.success('Demo data loaded'))}>Load demo data</Button>
              </>
            }
          />
        </Card>
      </>
    );

  const q = `from=${range.from}&to=${range.to}`;
  const endDate = range.to > today ? today : range.to;
  const months12 = lastNMonths(12, parseISO(`${endDate}T12:00:00`));
  const trend = ledger.months(months12);
  const rangeMonths = monthsInRange(range);
  const cashMonths = ledger.months(rangeMonths.length > 24 ? rangeMonths.slice(-24) : rangeMonths);
  const byCat = ledger.expensesByCategory(range);
  const byClient = ledger.revenueByClient(range);
  const aging = ledger.aging(today, range);
  const dueSoon = ledger.invoices.filter((v) => (v.status === 'sent' || v.status === 'partial') && v.invoice.dueDate <= addDaysISO(today, 14)).sort((a, b) => a.invoice.dueDate.localeCompare(b.invoice.dueDate));
  const overdue = ledger.invoices.filter((v) => v.status === 'overdue').sort((a, b) => b.daysOverdue - a.daysOverdue);
  const renewals = ledger.data.subscriptions
    .filter((s) => (s.status === 'active' || s.status === 'trial') && s.nextRenewal >= today && s.nextRenewal <= addDaysISO(today, 30))
    .sort((a, b) => a.nextRenewal.localeCompare(b.nextRenewal));
  const goals = ledger.data.goals.filter((g) => !g.archived);
  const monthRange = (m: string) => `from=${m}-01&to=${m}-31`;

  return (
    <>
      <PageHeader title="Dashboard" description={`${preset === 'custom' ? `${formatDate(range.from, f.locale)} – ${formatDate(range.to, f.locale)}` : RANGE_PRESET_LABELS[preset]} · ${f.currency} · ${ledger.basis === 'accrual' ? 'accrual basis' : 'cash basis'}`} />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Revenue" to={`/invoices?${q}`} value={<Money value={k.rev} />} foot={<Delta value={k.revDelta} />} hint="vs previous period" />
        <Kpi label="Outstanding receivables" to={`/invoices?status=open&${q}`} value={<Money value={k.receivables} />} foot={<span className="text-xs text-subtle">{k.openCount} open invoice{k.openCount === 1 ? '' : 's'}</span>} />
        <Kpi
          label="Overdue"
          to={`/invoices?status=overdue&${q}`}
          value={<Money value={k.overdue} className={k.overdue ? 'text-negative' : ''} />}
          foot={k.overdueCount ? <span className="inline-flex items-center gap-1 text-xs text-negative"><AlertTriangle className="size-3" /> {k.overdueCount} invoice{k.overdueCount === 1 ? '' : 's'}</span> : <span className="text-xs text-subtle">Nothing overdue</span>}
        />
        <Kpi label="Expenses" to={`/expenses?${q}`} value={<Money value={k.exp} />} foot={<Delta value={k.expDelta} inverse />} hint="vs previous period" />
        <Kpi label="Net profit" to="/reports?tab=pnl" value={<Money value={k.profit} />} foot={<Delta value={k.profitDelta} />} hint="vs previous period" />
        <Kpi label="Margin" to="/reports?tab=pnl" value={k.margin === null ? <span className="text-subtle">—</span> : <span className={k.margin < 0 ? 'text-negative' : ''}>{f.pct(k.margin)}</span>} foot={<span className="text-xs text-subtle">{k.prevMargin === null ? 'No prior data' : `${f.pct(k.prevMargin)} last period`}</span>} />
        <Kpi label="Subscription burn" to="/subscriptions" value={<Money value={ledger.monthlyBurn} />} foot={<span className="text-xs text-subtle">per month · {f.money(ledger.monthlyBurn * 12)}/yr</span>} />
        <Kpi label="Est. tax reserve" to="/reports?tab=tax" value={<Money value={k.reserve} />} foot={<span className="text-xs text-subtle">{ledger.data.profile.incomeTaxReservePct}% of net profit</span>} />
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="Revenue vs. expenses"
          description={`12 months to ${formatMonth(months12[11], f.locale)} · click a month for details`}
          table={<MoneyTable head={['Month', 'Revenue', 'Expenses', 'Profit']} rows={trend.map((r) => [formatMonth(r.month, f.locale), f.money(r.revenue), f.money(r.expenses), f.money(r.profit, undefined, { sign: true })])} />}
        >
          <MonthlyChart
            data={trend.map((r) => ({ month: r.month, revenue: r.revenue, expenses: r.expenses }))}
            series={[
              { key: 'revenue', name: 'Revenue', color: colors.s1 },
              { key: 'expenses', name: 'Expenses', color: colors.s2 },
            ]}
            onMonthClick={(m) => navigate(`/invoices?${monthRange(m)}`)}
          />
        </ChartCard>
        <ChartCard title="Expenses by category" description="Click a category to see its expenses" table={<MoneyTable head={['Category', 'Amount']} rows={byCat.map((c) => [c.name, f.money(c.amount)])} />}>
          <div className="max-h-[260px] overflow-y-auto">
            <BarList items={byCat.slice(0, 8).map((c) => ({ id: c.id, label: c.name, value: c.amount, color: c.color }))} empty="No expenses in this period." onSelect={(i) => i.id !== '__processor_fees' && navigate(`/expenses?category=${i.id}&${q}`)} />
          </div>
        </ChartCard>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="Cash flow"
          description="Money in (payments net of fees) vs. money out (expenses)"
          table={<MoneyTable head={['Month', 'In', 'Out', 'Net']} rows={cashMonths.map((r) => [formatMonth(r.month, f.locale), f.money(r.inflow), f.money(r.outflow), f.money(r.net, undefined, { sign: true })])} />}
        >
          <MonthlyChart
            data={cashMonths.map((r) => ({ month: r.month, inflow: r.inflow, outflow: r.outflow, net: r.net }))}
            series={[
              { key: 'inflow', name: 'Money in', color: colors.s1 },
              { key: 'outflow', name: 'Money out', color: colors.s2 },
              { key: 'net', name: 'Net', color: colors.text, type: 'line' },
            ]}
            onMonthClick={() => navigate('/reports?tab=cashflow')}
          />
        </ChartCard>
        <ChartCard title="Receivables aging" description="Unpaid balances by days past due" table={<MoneyTable head={['Bucket', 'Balance', 'Invoices']} rows={AGING_BUCKETS.map((b) => [AGING_LABEL[b], f.money(aging[b].amount), aging[b].invoices.length])} />}>
          <BarList
            items={AGING_BUCKETS.map((b) => ({ id: b, label: AGING_LABEL[b], value: aging[b].amount, sub: `${aging[b].invoices.length} invoice${aging[b].invoices.length === 1 ? '' : 's'}` }))}
            empty="No unpaid invoices."
            onSelect={(i) => navigate(`/invoices?aging=${i.id}&${q}`)}
          />
        </ChartCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard title="Revenue by client" description="Click a client to open it" table={<MoneyTable head={['Client', 'Revenue']} rows={byClient.map((c) => [c.name, f.money(c.amount)])} />}>
          <BarList items={byClient.slice(0, 8).map((c) => ({ id: c.id, label: c.name, value: c.amount }))} empty="No revenue in this period." onSelect={(i) => navigate(`/clients/${i.id}`)} />
        </ChartCard>
        <Panel title="Due in the next 14 days" icon={<FileText />} to="/invoices?status=sent" empty="No invoices due soon.">
          {dueSoon.slice(0, 6).map((v) => (
            <Row key={v.invoice.id} to={`/invoices/${v.invoice.id}`} title={`${v.invoice.number} · ${v.client?.name ?? ''}`} sub={`Due ${formatDate(v.invoice.dueDate, f.locale)} (${daysBetween(today, v.invoice.dueDate) === 0 ? 'today' : `in ${daysBetween(today, v.invoice.dueDate)}d`})`} right={<Money value={v.balance} currency={v.invoice.currency} />} />
          ))}
        </Panel>
        <Panel title="Overdue invoices" icon={<AlertTriangle />} to="/invoices?status=overdue" empty="Nothing overdue. Nice.">
          {overdue.slice(0, 6).map((v) => (
            <Row key={v.invoice.id} to={`/invoices/${v.invoice.id}`} title={`${v.invoice.number} · ${v.client?.name ?? ''}`} sub={<span className="text-negative">{v.daysOverdue} days late</span>} right={<Money value={v.balance} currency={v.invoice.currency} />} />
          ))}
        </Panel>
        <Panel title="Renewals in the next 30 days" icon={<CalendarClock />} to="/subscriptions" empty="No renewals coming up.">
          {renewals.slice(0, 6).map((s) => (
            <Row
              key={s.id}
              onClick={() => openQuick('subscription', { id: s.id })}
              title={s.name}
              sub={`${formatDate(s.nextRenewal, f.locale)}${s.status === 'trial' ? ' · trial ends' : ''}${s.reviewForCancellation ? ' · flagged for review' : ''}`}
              right={<Money value={s.cost} currency={s.currency} />}
            />
          ))}
        </Panel>
        <Panel title="Goal progress" icon={<Target />} to="/goals" empty="No goals yet." emptyAction={<Button size="sm" onClick={() => openQuick('goal')}>Create a goal</Button>}>
          {goals.slice(0, 4).map((g) => {
            const p = ledger.goalProjection(g);
            return (
              <li key={g.id}>
                <Link to={`/goals?focus=${g.id}`} className="block rounded-md px-2 py-2 hover:bg-surface-2">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="truncate font-medium">{g.name}</span>
                    <GoalStatusBadge status={p.status} />
                  </div>
                  <Progress className="mt-1.5" value={p.progress} tone={p.status === 'on_track' || p.status === 'completed' ? 'positive' : p.status === 'at_risk' ? 'warning' : 'negative'} label={`${g.name} progress`} />
                  <div className="mt-1 flex justify-between text-2xs text-subtle">
                    <span className="tabular-nums">
                      {f.money(p.current, g.currency)} of {f.money(p.target, g.currency)}
                    </span>
                    <span>{f.pct(p.progress, { digits: 0 })}</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </Panel>
        <Panel title="Recent activity" icon={<Activity />} empty="Activity will show up as you work.">
          {(activity ?? []).map((a) => (
            <li key={a.id} className="flex gap-2 px-2 py-1.5 text-xs">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
              <span className="flex-1 text-muted">{a.message}</span>
              <time className="shrink-0 text-subtle" dateTime={a.at}>
                {formatRelative(a.at)}
              </time>
            </li>
          ))}
        </Panel>
      </div>
    </>
  );
}

function Kpi({ label, value, foot, to, hint }: { label: string; value: ReactNode; foot: ReactNode; to: string; hint?: string }) {
  return (
    <Link to={to} className="group rounded-lg border border-border bg-surface p-3.5 transition-colors duration-150 hover:border-border-strong hover:bg-surface-2/40">
      <div className="flex items-center justify-between text-xs text-subtle">
        {label}
        <ArrowUpRight className="size-3.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100" aria-hidden />
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="mt-0.5 flex items-center gap-1.5" title={hint}>
        {foot}
      </div>
    </Link>
  );
}

function Panel({ title, icon, children, to, empty, emptyAction }: { title: string; icon: ReactNode; children: ReactNode; to?: string; empty: string; emptyAction?: ReactNode }) {
  const arr = Array.isArray(children) ? children : [children];
  const isEmpty = arr.filter(Boolean).length === 0;
  return (
    <Card className="flex flex-col">
      <CardHeader
        title={
          <span className="flex items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:text-subtle">
            {icon}
            {title}
          </span>
        }
        actions={
          to && (
            <LinkButton to={to} size="sm" variant="ghost">
              View all
            </LinkButton>
          )
        }
      />
      {isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center text-[13px] text-subtle">
          {empty}
          {emptyAction}
        </div>
      ) : (
        <ul className="px-2 pb-2 pt-1.5">{children}</ul>
      )}
    </Card>
  );
}

function Row({ title, sub, right, to, onClick }: { title: string; sub: ReactNode; right: ReactNode; to?: string; onClick?: () => void }) {
  const inner = (
    <>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{title}</div>
        <div className="truncate text-xs text-subtle">{sub}</div>
      </div>
      <div className="shrink-0 text-[13px] tabular-nums">{right}</div>
    </>
  );
  const cls = cn('flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-surface-2');
  return <li>{to ? <Link to={to} className={cls}>{inner}</Link> : <button onClick={onClick} className={cls}>{inner}</button>}</li>;
}


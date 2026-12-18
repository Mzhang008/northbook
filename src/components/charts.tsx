import { useEffect, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis, ReferenceLine } from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { useApp } from '@/app/context';
import { formatMonth } from '@/domain/dates';
import { formatMoney, toMajor, toMinor } from '@/domain/money';
import { Card, CardHeader } from './ui/primitives';
import { Button } from './ui/button';
import { cn } from '@/lib/cn';

export interface ChartColors {
  s1: string;
  s2: string;
  s3: string;
  grid: string;
  axis: string;
  text: string;
  surface: string;
  positive: string;
  negative: string;
}

function readVar(name: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? `rgb(${v.split(/\s+/).join(',')})` : '#888';
}

/** Recharts needs concrete colors; read them from the theme's CSS variables. */
export function useChartColors(): ChartColors {
  const { theme } = useApp();
  const [c, setC] = useState<ChartColors>(() => compute());
  function compute(): ChartColors {
    return { s1: readVar('--chart-1'), s2: readVar('--chart-2'), s3: readVar('--chart-3'), grid: readVar('--border'), axis: readVar('--subtle'), text: readVar('--fg'), surface: readVar('--surface'), positive: readVar('--positive'), negative: readVar('--negative') };
  }
  useEffect(() => {
    const id = requestAnimationFrame(() => setC(compute()));
    return () => cancelAnimationFrame(id);
  }, [theme]);
  return c;
}

export function usePrefersReducedMotion(): boolean {
  const [r, setR] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return r;
}

/** Card with a chart/table toggle so every chart has an accessible table view. */
export function ChartCard({ title, description, children, table, className, actions }: { title: string; description?: string; children: ReactNode; table: ReactNode; className?: string; actions?: ReactNode }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader
        title={title}
        description={description}
        actions={
          <>
            {actions}
            <Button size="icon-sm" variant="ghost" aria-label={showTable ? 'Show chart' : 'Show as table'} aria-pressed={showTable} onClick={() => setShowTable((s) => !s)}>
              {showTable ? <BarChart3 /> : <Table2 />}
            </Button>
          </>
        }
      />
      <div className="min-h-0 flex-1 px-2 pb-3 pt-2">{showTable ? <div className="max-h-72 overflow-auto px-2">{table}</div> : children}</div>
    </Card>
  );
}

interface TooltipPayload {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string | number;
}
function MoneyTooltip({ active, payload, label, currency, locale }: { active?: boolean; payload?: TooltipPayload[]; label?: string; currency: string; locale: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-2.5 py-2 text-xs shadow-pop">
      <div className="mb-1 font-medium text-fg">{label ? formatMonth(label, locale) : ''}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2">
          <span className="size-2 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span className="text-muted">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums text-fg">{formatMoney(toMinor(p.value ?? 0, currency), currency, { locale })}</span>
        </div>
      ))}
    </div>
  );
}

export interface SeriesDef {
  key: string;
  name: string;
  color: string;
  type?: 'bar' | 'line';
}

/** Monthly money chart. Values are minor units; converted to major for plotting. */
export function MonthlyChart({ data, series, onMonthClick, height = 240 }: { data: ({ month: string } & Record<string, number | string | undefined>)[]; series: SeriesDef[]; onMonthClick?: (month: string) => void; height?: number }) {
  const { displayCurrency: cur, profile } = useApp();
  const locale = profile?.locale ?? 'en-US';
  const colors = useChartColors();
  const reduced = usePrefersReducedMotion();
  const rows = data.map((d) => {
    const out: Record<string, number | string> = { month: d.month };
    for (const s of series) out[s.key] = toMajor(Number(d[s.key] ?? 0), cur);
    return out;
  });
  const hasLine = series.some((s) => s.type === 'line');
  const Chart = hasLine ? ComposedChart : BarChart;
  return (
    <div style={{ height }} role="img" aria-label={`Chart of ${series.map((s) => s.name).join(' and ')} by month`}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart
          data={rows}
          margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
          barGap={2}
          barCategoryGap="22%"
          onClick={(e: { activeLabel?: string | number } | null) => {
            if (onMonthClick && e?.activeLabel) onMonthClick(String(e.activeLabel));
          }}
          style={{ cursor: onMonthClick ? 'pointer' : undefined }}
        >
          <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="0" />
          <XAxis dataKey="month" tickFormatter={(m: string) => formatMonth(m, locale, false)} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tickFormatter={(v: number) => formatMoney(toMinor(v, cur), cur, { locale, compact: true })} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
          <ReferenceLine y={0} stroke={colors.axis} strokeOpacity={0.5} />
          <RTooltip cursor={{ fill: colors.grid, opacity: 0.5 }} content={<MoneyTooltip currency={cur} locale={locale} />} isAnimationActive={false} />
          <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 12, color: colors.axis, paddingTop: 4 }} />
          {series.map((s) =>
            s.type === 'line' ? (
              <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: colors.surface }} activeDot={{ r: 4 }} isAnimationActive={!reduced} animationDuration={200} />
            ) : (
              <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={!reduced} animationDuration={200} />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}

export interface BarItem {
  id: string;
  label: string;
  value: number;
  sub?: string;
  color?: string;
}

/** Horizontal bars in HTML: crisp labels, keyboard-focusable, each row clickable. */
export function BarList({ items, onSelect, empty, max }: { items: BarItem[]; onSelect?: (item: BarItem) => void; empty: ReactNode; max?: number }) {
  const { displayCurrency: cur, profile } = useApp();
  const locale = profile?.locale ?? 'en-US';
  if (!items.length) return <div className="px-2 py-8 text-center text-[13px] text-subtle">{empty}</div>;
  const top = max ?? Math.max(...items.map((i) => Math.abs(i.value)), 1);
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <ul className="space-y-1 px-2">
      {items.map((i) => {
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                {i.color && <span className="size-2 shrink-0 rounded-full" style={{ background: i.color }} aria-hidden />}
                <span className="truncate">{i.label}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatMoney(i.value, cur, { locale })}
                <span className="ml-1.5 text-xs text-subtle">{total ? `${Math.round((i.value / total) * 100)}%` : ''}</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-[rgb(var(--chart-1))] transition-[width] duration-200" style={{ width: `${Math.max(1.5, (Math.abs(i.value) / top) * 100)}%` }} />
            </div>
            {i.sub && <div className="mt-0.5 text-2xs text-subtle">{i.sub}</div>}
          </>
        );
        return (
          <li key={i.id}>
            {onSelect ? (
              <button className="w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-surface-2" onClick={() => onSelect(i)}>
                {content}
              </button>
            ) : (
              <div className="px-2 py-1.5">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function MoneyTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b border-border text-left text-subtle">
          {head.map((h, i) => (
            <th key={h} className={cn('py-1.5 font-medium', i > 0 && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, k) => (
          <tr key={k} className="border-b border-border last:border-0">
            {r.map((c, i) => (
              <td key={i} className={cn('py-1.5', i > 0 && 'num')}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

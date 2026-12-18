import { formatMoney, formatPercent } from '@/domain/money';
import { useApp } from '@/app/context';
import { cn } from '@/lib/cn';
import type { CurrencyCode, Minor } from '@/domain/types';

export function useFormat() {
  const { profile, displayCurrency } = useApp();
  const locale = profile?.locale ?? 'en-US';
  return {
    locale,
    currency: displayCurrency,
    money: (minor: Minor, currency: CurrencyCode = displayCurrency, opts: { compact?: boolean; sign?: boolean } = {}) => formatMoney(minor, currency, { locale, ...opts }),
    pct: (n: number, opts: { sign?: boolean; digits?: number } = {}) => formatPercent(n, locale, opts),
  };
}

export interface MoneyProps {
  value: Minor;
  currency?: CurrencyCode;
  /** Show +/− sign and color by direction. */
  signed?: boolean;
  /** Color negative values (with sign) even when not `signed`. */
  tone?: 'auto' | 'none' | 'muted';
  compact?: boolean;
  className?: string;
}

/** A right-alignable, tabular figure. Direction is shown with both a sign and a color, never color alone. */
export function Money({ value, currency, signed, tone = 'auto', compact, className }: MoneyProps) {
  const f = useFormat();
  const text = f.money(value, currency, { sign: signed, compact });
  const color = tone === 'none' ? '' : tone === 'muted' ? 'text-muted' : signed ? (value > 0 ? 'text-positive' : value < 0 ? 'text-negative' : 'text-muted') : value < 0 ? 'text-negative' : '';
  return <span className={cn('tabular-nums whitespace-nowrap', color, className)}>{text}</span>;
}

export function Delta({ value, className, inverse }: { value: number | null; className?: string; inverse?: boolean }) {
  const f = useFormat();
  if (value === null || !Number.isFinite(value)) return <span className={cn('text-xs text-subtle', className)}>No prior data</span>;
  const good = inverse ? value < 0 : value > 0;
  const bad = inverse ? value > 0 : value < 0;
  return (
    <span className={cn('text-xs font-medium tabular-nums', good && 'text-positive', bad && 'text-negative', !good && !bad && 'text-subtle', className)}>
      {value > 0 ? '▲' : value < 0 ? '▼' : '•'} {f.pct(value, { sign: true })}
    </span>
  );
}

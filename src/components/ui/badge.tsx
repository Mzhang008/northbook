import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { InvoiceStatus, SubscriptionStatus } from '@/domain/types';
import { INVOICE_STATUS_LABEL } from '@/domain/invoice';
import type { GoalStatus } from '@/domain/goals';
import { GOAL_STATUS_LABEL } from '@/domain/goals';

export type Tone = 'neutral' | 'accent' | 'positive' | 'negative' | 'warning' | 'info';
const tones: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted border-border',
  accent: 'bg-accent/10 text-accent border-accent/25',
  positive: 'bg-positive/10 text-positive border-positive/25',
  negative: 'bg-negative/10 text-negative border-negative/25',
  warning: 'bg-warning/10 text-warning border-warning/25',
  info: 'bg-info/10 text-info border-info/25',
};

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-2xs font-medium', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

const invoiceTone: Record<InvoiceStatus, Tone> = { draft: 'neutral', sent: 'info', partial: 'accent', paid: 'positive', overdue: 'negative', void: 'neutral' };
export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <Badge tone={invoiceTone[status]} dot className={status === 'void' ? 'line-through' : undefined}>
      {INVOICE_STATUS_LABEL[status]}
    </Badge>
  );
}

const subTone: Record<SubscriptionStatus, Tone> = { trial: 'info', active: 'positive', paused: 'warning', cancelled: 'neutral' };
export const SUB_STATUS_LABEL: Record<SubscriptionStatus, string> = { trial: 'Trial', active: 'Active', paused: 'Paused', cancelled: 'Cancelled' };
export function SubscriptionStatusBadge({ status }: { status: SubscriptionStatus }) {
  return (
    <Badge tone={subTone[status]} dot>
      {SUB_STATUS_LABEL[status]}
    </Badge>
  );
}

const goalTone: Record<GoalStatus, Tone> = { completed: 'positive', on_track: 'positive', at_risk: 'warning', behind: 'negative', over_budget: 'negative' };
export function GoalStatusBadge({ status }: { status: GoalStatus }) {
  return (
    <Badge tone={goalTone[status]} dot>
      {GOAL_STATUS_LABEL[status]}
    </Badge>
  );
}

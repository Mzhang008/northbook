import type { Ledger } from './ledger';
import { addDaysISO, daysBetween, monthKey } from './dates';
import { formatMoney } from './money';
import { GOAL_MILESTONES } from './goals';
import type { NotificationPrefs } from './types';

export type NotificationKind = 'overdue' | 'renewal' | 'trial' | 'budget' | 'goal';

export interface AppNotification {
  key: string;
  kind: NotificationKind;
  severity: 'info' | 'warning' | 'critical' | 'success';
  title: string;
  body: string;
  href: string;
  date: string;
}

/** Derive in-app notifications from current data. Keys are stable so read/dismissed state persists. */
export function deriveNotifications(ledger: Ledger, prefs: NotificationPrefs): AppNotification[] {
  const out: AppNotification[] = [];
  const { today, currency } = ledger;
  const locale = ledger.data.profile.locale;
  const fmt = (m: number, c = currency) => formatMoney(m, c, { locale });

  if (prefs.overdueInvoices) {
    for (const v of ledger.invoices) {
      if (v.status !== 'overdue') continue;
      out.push({
        key: `overdue:${v.invoice.id}`,
        kind: 'overdue',
        severity: v.daysOverdue > 30 ? 'critical' : 'warning',
        title: `${v.invoice.number} is overdue`,
        body: `${v.client?.name ?? 'Client'} owes ${fmt(v.balance, v.invoice.currency)}, ${v.daysOverdue} day${v.daysOverdue === 1 ? '' : 's'} past due.`,
        href: `/invoices/${v.invoice.id}`,
        date: v.invoice.dueDate,
      });
    }
  }
  const horizon = addDaysISO(today, prefs.renewalLeadDays);
  for (const s of ledger.data.subscriptions) {
    if (prefs.renewals && s.status === 'active' && s.nextRenewal >= today && s.nextRenewal <= horizon) {
      const days = daysBetween(today, s.nextRenewal);
      out.push({
        key: `renewal:${s.id}:${s.nextRenewal}`,
        kind: 'renewal',
        severity: s.reviewForCancellation ? 'warning' : 'info',
        title: `${s.name} renews ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`,
        body: `${fmt(s.cost, s.currency)} will be charged${s.reviewForCancellation ? '. Flagged for cancellation review.' : '.'}`,
        href: `/subscriptions?focus=${s.id}`,
        date: s.nextRenewal,
      });
    }
    if (prefs.trials && s.status === 'trial' && s.trialEndDate && s.trialEndDate >= today && s.trialEndDate <= horizon) {
      const days = daysBetween(today, s.trialEndDate);
      out.push({
        key: `trial:${s.id}:${s.trialEndDate}`,
        kind: 'trial',
        severity: 'warning',
        title: `${s.name} trial ends ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`,
        body: `It converts to a paid plan at ${fmt(s.cost, s.currency)} unless you cancel.`,
        href: `/subscriptions?focus=${s.id}`,
        date: s.trialEndDate,
      });
    }
  }
  if (prefs.budgets) {
    const month = monthKey(today);
    for (const b of ledger.budgetStatus(month)) {
      if (b.ratio < 1) continue;
      out.push({
        key: `budget:${b.budget.id}:${month}`,
        kind: 'budget',
        severity: 'warning',
        title: `${b.category?.name ?? 'Budget'} is over budget`,
        body: `${fmt(b.spent)} spent of ${fmt(b.limit)} this month.`,
        href: '/expenses?tab=budgets',
        date: `${month}-01`,
      });
    }
  }
  if (prefs.goals) {
    for (const g of ledger.data.goals) {
      if (g.archived || g.type === 'spending_cap') continue;
      const p = ledger.goalProjection(g);
      const hit = GOAL_MILESTONES.filter((m) => p.progress >= m);
      const top = hit[hit.length - 1];
      if (!top) continue;
      out.push({
        key: `goal:${g.id}:${top}`,
        kind: 'goal',
        severity: 'success',
        title: top >= 1 ? `${g.name} reached` : `${g.name} is ${Math.round(top * 100)}% there`,
        body: `${fmt(p.current, g.currency)} of ${fmt(p.target, g.currency)}.`,
        href: `/goals?focus=${g.id}`,
        date: today,
      });
    }
  }
  return out.sort((a, b) => (a.severity === 'critical' ? -1 : 0) - (b.severity === 'critical' ? -1 : 0) || b.date.localeCompare(a.date));
}

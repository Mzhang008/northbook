import { Bell, AlertTriangle, CalendarClock, Hourglass, PiggyBank, Trophy, X, CheckCheck, BellOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '@/app/use-notifications';
import { useUI } from '@/app/ui-state';
import { markNotifications } from '@/data/repo';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/primitives';
import { Button } from '../ui/button';
import { cn } from '@/lib/cn';
import { formatDate } from '@/domain/dates';
import type { NotificationKind } from '@/domain/notifications';

const ICON: Record<NotificationKind, typeof Bell> = { overdue: AlertTriangle, renewal: CalendarClock, trial: Hourglass, budget: PiggyBank, goal: Trophy };

export function NotificationCenter() {
  const { items, unread } = useNotifications();
  const { notificationsOpen, setNotificationsOpen } = useUI();
  const navigate = useNavigate();
  return (
    <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="relative">
          <Bell />
          {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-negative px-1 text-[10px] font-semibold leading-none text-white">{unread > 9 ? '9+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <h2 className="text-[13px] font-semibold">Notifications</h2>
          <Button size="sm" variant="ghost" disabled={!unread} onClick={() => void markNotifications(items.map((i) => i.key), 'read')}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <BellOff className="mb-2 size-5 text-subtle" aria-hidden />
            <p className="text-[13px] font-medium">You’re all caught up</p>
            <p className="mt-1 text-xs text-subtle">Overdue invoices, renewals, ending trials, budget overruns and goal milestones show up here.</p>
          </div>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto">
            {items.map((n) => {
              const Icon = ICON[n.kind];
              return (
                <li key={n.key} className={cn('group relative flex gap-3 px-3 py-2.5 hover:bg-surface-2/60', !n.read && 'bg-accent-soft/30')}>
                  <Icon className={cn('mt-0.5 size-4 shrink-0', n.severity === 'critical' ? 'text-negative' : n.severity === 'warning' ? 'text-warning' : n.severity === 'success' ? 'text-positive' : 'text-info')} aria-hidden />
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      void markNotifications([n.key], 'read');
                      setNotificationsOpen(false);
                      navigate(n.href);
                    }}
                  >
                    <div className="flex items-center gap-2 text-[13px] font-medium">
                      {!n.read && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                      <span className="truncate">{n.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{n.body}</p>
                    <p className="mt-0.5 text-2xs text-subtle">{formatDate(n.date)}</p>
                  </button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Dismiss: ${n.title}`} className="opacity-60 group-hover:opacity-100" onClick={() => void markNotifications([n.key], 'dismiss')}>
                    <X />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

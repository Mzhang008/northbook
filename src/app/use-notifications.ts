import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { deriveNotifications, type AppNotification } from '@/domain/notifications';
import { useApp } from './context';

export interface NotificationItem extends AppNotification {
  read: boolean;
}

export function useNotifications(): { items: NotificationItem[]; unread: number; loading: boolean } {
  const { ledger, profile } = useApp();
  const states = useLiveQuery(() => db.notificationState.toArray(), []);
  return useMemo(() => {
    if (!ledger || !profile || !states) return { items: [], unread: 0, loading: true };
    const byKey = new Map(states.map((s) => [s.key, s]));
    const items = deriveNotifications(ledger, profile.notificationPrefs)
      .filter((n) => !byKey.get(n.key)?.dismissedAt)
      .map((n) => ({ ...n, read: !!byKey.get(n.key)?.readAt }));
    return { items, unread: items.filter((i) => !i.read).length, loading: false };
  }, [ledger, profile, states]);
}

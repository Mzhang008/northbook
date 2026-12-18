import { useApp } from '@/app/context';
import { Card, CardHeader, Switch } from '@/components/ui/primitives';
import { Input, Label, Select } from '@/components/ui/input';
import { updateProfile } from '@/data/repo';
import type { NotificationPrefs } from '@/domain/types';

const PREFS: { key: keyof Omit<NotificationPrefs, 'renewalLeadDays'>; label: string; hint: string }[] = [
  { key: 'overdueInvoices', label: 'Overdue invoices', hint: 'When an invoice passes its due date unpaid.' },
  { key: 'renewals', label: 'Upcoming renewals', hint: 'Subscriptions renewing soon.' },
  { key: 'trials', label: 'Ending trials', hint: 'Free trials about to convert to paid plans.' },
  { key: 'budgets', label: 'Budget overruns', hint: 'When a category goes over its monthly budget.' },
  { key: 'goals', label: 'Goal milestones', hint: 'At 25%, 50%, 75% and 100% of a goal.' },
];

export function PreferencesSettings() {
  const { profile, setTheme } = useApp();
  if (!profile) return null;
  const prefs = profile.notificationPrefs;
  const set = (patch: Partial<NotificationPrefs>) => void updateProfile({ notificationPrefs: { ...prefs, ...patch } });
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Appearance" />
        <div className="p-4">
          <Label htmlFor="pref-theme">Theme</Label>
          <Select id="pref-theme" className="mt-1.5 w-48" value={profile.theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light' | 'system')}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">Match system</option>
          </Select>
          <p className="mt-2 text-xs text-subtle">Animations follow your system’s reduced-motion setting.</p>
        </div>
      </Card>
      <Card>
        <CardHeader title="Notifications" description="Shown in the bell menu in the top bar." />
        <ul className="mt-2 divide-y divide-border">
          {PREFS.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <label htmlFor={`np-${p.key}`} className="text-[13px]">
                {p.label}
                <span className="block text-xs text-subtle">{p.hint}</span>
              </label>
              <Switch id={`np-${p.key}`} checked={prefs[p.key]} onCheckedChange={(v) => set({ [p.key]: v })} />
            </li>
          ))}
          <li className="flex items-center justify-between gap-4 px-4 py-2.5">
            <label htmlFor="np-lead" className="text-[13px]">
              Renewal and trial lead time
              <span className="block text-xs text-subtle">How many days ahead to warn.</span>
            </label>
            <Input id="np-lead" type="number" min={1} max={60} value={prefs.renewalLeadDays} onChange={(e) => set({ renewalLeadDays: Math.max(1, Math.min(60, Number(e.target.value) || 7)) })} className="w-20 text-right" />
          </li>
        </ul>
      </Card>
    </div>
  );
}

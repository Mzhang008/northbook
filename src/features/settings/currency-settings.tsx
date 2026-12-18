import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, Trash2, Plus, Wifi, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/app/context';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/primitives';
import { Field, Input, Select, Label } from '@/components/ui/input';
import { db } from '@/data/db';
import { getSetting, updateProfile } from '@/data/repo';
import { removeManualRate, setManualRate, syncRates } from '@/data/rates';
import { getRate, latestRateDate } from '@/domain/fx';
import { SUPPORTED_CURRENCIES, currencyName } from '@/domain/money';
import { formatDate, formatRelative, todayISO } from '@/domain/dates';

const LOCALES = ['en-US', 'en-GB', 'en-CA', 'en-AU', 'de-DE', 'fr-FR', 'es-ES', 'nl-NL', 'ja-JP'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function CurrencySettings() {
  const { ledger, profile, setDisplayCurrency } = useApp();
  const [busy, setBusy] = useState(false);
  const [mDate, setMDate] = useState(todayISO());
  const [mCode, setMCode] = useState('EUR');
  const [mRate, setMRate] = useState('');
  const [mError, setMError] = useState<string | null>(null);
  const lastSync = useLiveQuery(() => getSetting('rates.lastSync'), []);
  const manual = useLiveQuery(() => db.exchangeRates.where('source').equals('manual').toArray(), []);
  const apiCount = useLiveQuery(() => db.exchangeRates.where('source').equals('api').count(), []);
  if (!ledger || !profile) return null;
  const base = profile.baseCurrency;
  const latest = latestRateDate(ledger.data.rateIndex);

  const refresh = async () => {
    setBusy(true);
    await db.settings.delete('rates.lastSync');
    const r = await syncRates();
    setBusy(false);
    if (r.status === 'ok') toast.success(`Rates updated through ${formatDate(r.latest)} (${r.added} days)`);
    else if (r.status === 'fresh') toast.success('Rates are already up to date');
    else toast.error(r.message);
  };

  const addManual = async () => {
    const n = Number(mRate.replace(',', '.'));
    if (!(n > 0)) return setMError('Enter how many units of the currency 1 USD buys, e.g. 0.92 for EUR.');
    if (mCode === 'USD') return setMError('USD is the quoting currency and is always 1.');
    await setManualRate(mDate, mCode, n);
    setMRate('');
    setMError(null);
    toast.success('Manual rate saved. Records on or after this date without their own rate use it.');
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Currency & region" />
        <div className="grid gap-4 p-4 sm:grid-cols-3">
          <Field label="Base currency" htmlFor="cur-base" hint="New records are converted to this currency. Existing records keep their original amounts and rates; reports convert historically.">
            <Select
              id="cur-base"
              value={base}
              onChange={(e) => {
                void updateProfile({ baseCurrency: e.target.value }).then(() => {
                  setDisplayCurrency(null);
                  toast.success(`Base currency set to ${e.target.value}`);
                });
              }}
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c} · {currencyName(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Number & date format" htmlFor="cur-locale">
            <Select id="cur-locale" value={profile.locale} onChange={(e) => void updateProfile({ locale: e.target.value })}>
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {l} · {new Intl.NumberFormat(l, { style: 'currency', currency: base }).format(1234.5)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Fiscal year starts" htmlFor="cur-fy">
            <Select id="cur-fy" value={profile.fiscalYearStartMonth} onChange={(e) => void updateProfile({ fiscalYearStartMonth: Number(e.target.value) })}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Exchange rates"
          description="Daily ECB reference rates from Frankfurter, cached on this device so Northbook works offline."
          actions={
            <Button size="sm" onClick={() => void refresh()} loading={busy}>
              <RefreshCw /> Refresh now
            </Button>
          }
        />
        <div className="flex flex-wrap gap-4 px-4 pt-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            {navigator.onLine ? <Wifi className="size-3.5 text-positive" /> : <WifiOff className="size-3.5 text-warning" />}
            {navigator.onLine ? 'Online' : 'Offline · using cached rates'}
          </span>
          <span>Latest rate date: {latest ? formatDate(latest, profile.locale) : '—'}</span>
          <span>Last sync: {lastSync ? formatRelative(lastSync) : 'never'}</span>
          <span>{apiCount ?? 0} days cached from the API</span>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-[13px] sm:grid-cols-3 lg:grid-cols-4">
          {SUPPORTED_CURRENCIES.filter((c) => c !== base).map((c) => {
            const r = getRate(ledger.data.rateIndex, c, base, todayISO());
            return (
              <div key={c} className="flex justify-between border-b border-border py-1">
                <span className="text-muted">1 {c}</span>
                <span className="tabular-nums">{r ? `${r.toPrecision(6)} ${base}` : '—'}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardHeader title="Manual rate overrides" description="Override the rate for a date (quoted per 1 USD). Manual rates win over downloaded ones. Records already saved keep the rate stored on them." />
        {manual && manual.length > 0 && (
          <ul className="mt-2 divide-y divide-border">
            {manual
              .flatMap((m) => Object.entries(m.rates).filter(([k]) => k !== 'USD').map(([code, rate]) => ({ date: m.date, code, rate })))
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((r) => (
                <li key={`${r.date}-${r.code}`} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                  <span className="w-32">{formatDate(r.date, profile.locale)}</span>
                  <span className="flex-1 tabular-nums">
                    1 USD = {r.rate} {r.code}
                  </span>
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.code} override for ${r.date}`} onClick={() => void removeManualRate(r.date, r.code)}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t border-border p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mr-date">Date</Label>
            <Input id="mr-date" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} className="w-40" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mr-code">Currency</Label>
            <Select id="mr-code" value={mCode} onChange={(e) => setMCode(e.target.value)} className="w-24">
              {SUPPORTED_CURRENCIES.filter((c) => c !== 'USD').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mr-rate">Units per 1 USD</Label>
            <Input id="mr-rate" inputMode="decimal" value={mRate} onChange={(e) => setMRate(e.target.value)} className="w-32 text-right" placeholder="0.92" />
          </div>
          <Button onClick={() => void addManual()}>
            <Plus /> Add override
          </Button>
          {mError && (
            <p role="alert" className="w-full text-xs text-negative">
              {mError}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}

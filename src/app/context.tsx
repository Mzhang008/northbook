import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { loadDataset } from '@/data/load';
import { buildLedger, type Ledger } from '@/domain/ledger';
import { rangeForPreset, todayISO, type DateRange, type RangePreset } from '@/domain/dates';
import { updateProfile } from '@/data/repo';
import type { BusinessProfile, CurrencyCode } from '@/domain/types';

interface RangeState {
  preset: RangePreset;
  custom: DateRange;
}

export interface AppState {
  ledger: Ledger | undefined;
  profile: BusinessProfile | undefined;
  displayCurrency: CurrencyCode;
  setDisplayCurrency: (c: CurrencyCode | null) => void;
  range: DateRange;
  preset: RangePreset;
  setPreset: (p: RangePreset, custom?: DateRange) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light' | 'system') => void;
  today: string;
}

const Ctx = createContext<AppState | null>(null);

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function resolveTheme(t: 'dark' | 'light' | 'system'): 'dark' | 'light' {
  if (t === 'system') return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  return t;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const dataset = useLiveQuery(loadDataset, []);
  const profile = dataset?.profile;
  const [today, setToday] = useState(todayISO());
  const [displayOverride, setDisplayOverride] = useState<CurrencyCode | null>(() => readJSON<CurrencyCode | null>('northbook.displayCurrency', null));
  const [rangeState, setRangeState] = useState<RangeState>(() => readJSON<RangeState>('northbook.range', { preset: 'last_12m', custom: rangeForPreset('this_month', new Date()) }));
  const [themePref, setThemePref] = useState<'dark' | 'light' | 'system'>(() => (localStorage.getItem('northbook.theme') as 'dark' | 'light' | 'system' | null) ?? 'dark');
  const theme = resolveTheme(themePref);

  // Roll the date over at midnight so overdue statuses stay correct in long sessions.
  useEffect(() => {
    const id = window.setInterval(() => setToday(todayISO()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Keep the theme in sync with the profile preference once loaded (e.g. after restoring a backup).
  useEffect(() => {
    if (profile && profile.theme !== themePref) {
      setThemePref(profile.theme);
      localStorage.setItem('northbook.theme', profile.theme);
    }
  }, [profile?.theme]);

  const displayCurrency = displayOverride ?? profile?.baseCurrency ?? 'USD';
  const ledger = useMemo(() => (dataset ? buildLedger(dataset, { displayCurrency, today }) : undefined), [dataset, displayCurrency, today]);

  const range = useMemo(
    () => (rangeState.preset === 'custom' ? rangeState.custom : rangeForPreset(rangeState.preset, new Date(`${today}T12:00:00`), profile?.fiscalYearStartMonth ?? 1)),
    [rangeState, today, profile?.fiscalYearStartMonth],
  );

  const setDisplayCurrency = useCallback((c: CurrencyCode | null) => {
    setDisplayOverride(c);
    localStorage.setItem('northbook.displayCurrency', JSON.stringify(c));
  }, []);
  const setPreset = useCallback((preset: RangePreset, custom?: DateRange) => {
    setRangeState((s) => {
      const next = { preset, custom: custom ?? s.custom };
      localStorage.setItem('northbook.range', JSON.stringify(next));
      return next;
    });
  }, []);
  const setTheme = useCallback((t: 'dark' | 'light' | 'system') => {
    setThemePref(t);
    localStorage.setItem('northbook.theme', t);
    void updateProfile({ theme: t });
  }, []);

  const value: AppState = { ledger, profile, displayCurrency, setDisplayCurrency, range, preset: rangeState.preset, setPreset, theme, setTheme, today };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}

/** The ledger plus formatting helpers, or undefined while loading. */
export function useLedger(): Ledger | undefined {
  return useApp().ledger;
}

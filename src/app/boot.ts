import { db } from '@/data/db';
import { ensureBaseData } from '@/data/repo';
import { loadDemoData } from '@/data/seed';
import { runRecurringJobs, type JobResult } from '@/data/jobs';
import { migrateLegacyDatabase } from '@/data/legacy';
import { syncRates, type RateSyncResult } from '@/data/rates';

let bootPromise: Promise<JobResult> | null = null;

/** First launch seeds demo data; every launch runs the recurring-items job. Safe to call repeatedly. */
export function boot(): Promise<JobResult> {
  if (!bootPromise) {
    bootPromise = (async () => {
      await migrateLegacyDatabase();
      await db.open();
      const existing = await db.profile.get('profile');
      if (!existing) await loadDemoData();
      else await ensureBaseData();
      return runRecurringJobs();
    })();
  }
  return bootPromise;
}

let ratePromise: Promise<RateSyncResult> | null = null;
export function syncRatesOnce(): Promise<RateSyncResult> {
  if (!ratePromise) ratePromise = syncRates().catch((e: unknown) => ({ status: 'error' as const, message: e instanceof Error ? e.message : 'Rate sync failed' }));
  return ratePromise;
}
export function resetRateSync(): void {
  ratePromise = null;
}

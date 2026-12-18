import Dexie from 'dexie';
import { db, NorthbookDB, ALL_TABLES } from './db';

/** The app was called Finora before; its data lived in an IndexedDB database of that name. */
export const LEGACY_DB_NAME = 'finora';

/**
 * Moves data from the pre-rename database into the current one, once.
 * Runs only when the old database exists and the current one has no business profile yet,
 * so it never overwrites data. The old database is deleted after a successful copy.
 */
export async function migrateLegacyDatabase(): Promise<boolean> {
  if (db.name === LEGACY_DB_NAME || !(await Dexie.exists(LEGACY_DB_NAME))) return false;
  await db.open();
  if (await db.profile.get('profile')) return false;
  const legacy = new NorthbookDB(LEGACY_DB_NAME);
  try {
    await legacy.open();
    if (!(await legacy.profile.get('profile'))) return false;
    const data = new Map<string, unknown[]>();
    for (const name of ALL_TABLES) data.set(name, await legacy.table(name).toArray());
    await db.transaction('rw', ALL_TABLES.map((n) => db.table(n)), async () => {
      for (const name of ALL_TABLES) {
        const rows = data.get(name) ?? [];
        if (rows.length) await db.table(name).bulkPut(rows);
      }
    });
  } finally {
    legacy.close();
  }
  await Dexie.delete(LEGACY_DB_NAME);
  return true;
}

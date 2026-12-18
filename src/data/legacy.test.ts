import Dexie from 'dexie';
import { setDatabase, db } from './db';
import { loadDemoData } from './seed';
import { migrateLegacyDatabase, LEGACY_DB_NAME } from './legacy';
import { exportBackup, parseBackup } from './backup';

describe('rename from Finora', () => {
  it('moves data from the old database into an empty new one, then deletes the old one', async () => {
    setDatabase(LEGACY_DB_NAME);
    await loadDemoData();
    const clients = await db.clients.count();
    const invoices = await db.invoices.count();
    db.close();

    setDatabase('northbook-migration-test');
    expect(await migrateLegacyDatabase()).toBe(true);
    expect(await db.clients.count()).toBe(clients);
    expect(await db.invoices.count()).toBe(invoices);
    expect(await Dexie.exists(LEGACY_DB_NAME)).toBe(false);
    expect(await migrateLegacyDatabase()).toBe(false);
  });

  it('never overwrites a database that already has data', async () => {
    setDatabase(LEGACY_DB_NAME);
    await loadDemoData();
    db.close();
    setDatabase('northbook-migration-test-2');
    await loadDemoData();
    const before = await db.clients.count();
    expect(await migrateLegacyDatabase()).toBe(false);
    expect(await db.clients.count()).toBe(before);
    expect(await Dexie.exists(LEGACY_DB_NAME)).toBe(true);
    await Dexie.delete(LEGACY_DB_NAME);
  });

  it('still restores backups made under the old name', async () => {
    setDatabase('northbook-migration-test-3');
    await loadDemoData();
    const old = { ...(await exportBackup()), format: 'finora-backup' };
    expect(parseBackup(JSON.stringify(old)).format).toBe('northbook-backup');
  });
});

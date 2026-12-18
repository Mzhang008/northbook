import { z } from 'zod';
import { db, ALL_TABLES, type TableName } from './db';
import { ensureBaseData } from './repo';
import { invalidateRates } from './rates';
import type { Attachment } from '@/domain/types';

export const BACKUP_FORMAT = 'northbook-backup';
export const BACKUP_VERSION = 1;

interface SerializedAttachment extends Omit<Attachment, 'blob'> {
  dataBase64: string;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  tables: Record<TableName, unknown[]>;
}

const backupSchema = z.object({
  // Backups made before the rename to Northbook carry the old format name.
  format: z.enum([BACKUP_FORMAT, 'finora-backup']),
  version: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.string(),
  tables: z.record(z.string(), z.array(z.unknown())),
});

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode(...buf.subarray(i, i + chunk));
  return btoa(bin);
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function exportBackup(): Promise<BackupFile> {
  const tables = {} as Record<TableName, unknown[]>;
  for (const name of ALL_TABLES) {
    if (name === 'attachments') {
      const rows = await db.attachments.toArray();
      const out: SerializedAttachment[] = [];
      for (const { blob, ...rest } of rows) out.push({ ...rest, dataBase64: await blobToBase64(blob) });
      tables.attachments = out;
    } else {
      tables[name] = await db.table(name).toArray();
    }
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), tables };
}

export function parseBackup(text: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) throw new Error('This file is not a Northbook backup.');
  const tables = {} as Record<TableName, unknown[]>;
  for (const name of ALL_TABLES) tables[name] = parsed.data.tables[name] ?? [];
  return { ...parsed.data, format: BACKUP_FORMAT, tables };
}

function isSerializedAttachment(x: unknown): x is SerializedAttachment {
  return typeof x === 'object' && x !== null && 'dataBase64' in x && 'id' in x;
}

/** Replace all data with the backup's contents, atomically. */
export async function restoreBackup(backup: BackupFile): Promise<void> {
  await db.transaction('rw', ALL_TABLES.map((n) => db.table(n)), async () => {
    for (const name of ALL_TABLES) {
      await db.table(name).clear();
      const rows = backup.tables[name] ?? [];
      if (!rows.length) continue;
      if (name === 'attachments') {
        const atts: Attachment[] = rows.filter(isSerializedAttachment).map(({ dataBase64, ...rest }) => ({ ...rest, blob: base64ToBlob(dataBase64, rest.type) }));
        await db.attachments.bulkAdd(atts);
      } else {
        await db.table(name).bulkAdd(rows);
      }
    }
  });
  invalidateRates();
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', ALL_TABLES.map((n) => db.table(n)), async () => {
    for (const name of ALL_TABLES) await db.table(name).clear();
  });
  invalidateRates();
  await ensureBaseData();
}

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileText, ImageIcon } from 'lucide-react';
import { db } from '@/data/db';

/** Opens a stored receipt (Blob in IndexedDB) in a new tab via an object URL. */
export function AttachmentLink({ id, compact }: { id: string; compact?: boolean }) {
  const att = useLiveQuery(() => db.attachments.get(id), [id]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!att) return;
    const u = URL.createObjectURL(att.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [att]);
  if (!att || !url) return <span className="text-xs text-subtle">{att === undefined ? 'Loading…' : 'Missing file'}</span>;
  const Icon = att.type.startsWith('image/') ? ImageIcon : FileText;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-accent hover:underline" onClick={(e) => e.stopPropagation()} aria-label={`Open receipt ${att.name}`}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {!compact && <span className="truncate">{att.name}</span>}
    </a>
  );
}

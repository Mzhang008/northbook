import { toast } from 'sonner';
import { restoreSnapshot, type Snapshot } from '@/data/repo';

/** Show a toast with an Undo action that restores the deleted records. */
export function toastUndo(message: string, snapshot: Snapshot): void {
  toast(message, {
    duration: 7000,
    action: {
      label: 'Undo',
      onClick: () => {
        restoreSnapshot(snapshot)
          .then(() => toast.success('Restored'))
          .catch((e: unknown) => toast.error(`Could not restore: ${e instanceof Error ? e.message : 'unknown error'}`));
      },
    },
  });
}

export function toastError(prefix: string, e: unknown): void {
  toast.error(`${prefix}: ${e instanceof Error ? e.message : 'unknown error'}`);
}

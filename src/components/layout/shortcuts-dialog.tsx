import { useUI } from '@/app/ui-state';
import { NAV } from '@/app/nav';
import { MOD_LABEL } from '@/lib/hotkeys';
import { Dialog } from '../ui/dialog';
import { Kbd } from '../ui/primitives';

const SECTIONS: { title: string; items: [string, string[]][] }[] = [
  {
    title: 'General',
    items: [
      ['Command palette & search', [MOD_LABEL, 'K']],
      ['Search', ['/']],
      ['Keyboard shortcuts', ['?']],
      ['Toggle sidebar', ['[']],
      ['Toggle light/dark mode', ['T']],
      ['Close dialog or drawer', ['Esc']],
    ],
  },
  {
    title: 'Create',
    items: [
      ['New invoice', ['N', 'I']],
      ['New client', ['N', 'C']],
      ['New expense', ['N', 'E']],
      ['New subscription', ['N', 'S']],
      ['New goal', ['N', 'G']],
    ],
  },
  { title: 'Navigate', items: NAV.map((n) => [n.label, ['G', n.shortcut.toUpperCase()]]) },
];

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUI();
  return (
    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} title="Keyboard shortcuts" description="Two-key shortcuts are pressed one after the other." className="max-w-2xl">
      <div className="grid gap-6 sm:grid-cols-3">
        {SECTIONS.map((s) => (
          <section key={s.title}>
            <h3 className="mb-2 text-2xs font-medium uppercase tracking-wide text-subtle">{s.title}</h3>
            <dl className="space-y-1.5">
              {s.items.map(([label, keys]) => (
                <div key={label} className="flex items-center justify-between gap-2 text-[13px]">
                  <dt className="text-muted">{label}</dt>
                  <dd className="flex gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

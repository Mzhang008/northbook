import { Command } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { FilePlus2, UserPlus, ReceiptText, Repeat, Target, Moon, Sun, Keyboard, FileText, Users, Receipt, PanelLeft, Bell } from 'lucide-react';
import { useUI } from '@/app/ui-state';
import { useApp } from '@/app/context';
import { NAV } from '@/app/nav';
import { formatMoney } from '@/domain/money';
import { INVOICE_STATUS_LABEL } from '@/domain/invoice';
import type { ReactNode } from 'react';

function Item({ onSelect, icon, children, hint, value }: { onSelect: () => void; icon: ReactNode; children: ReactNode; hint?: ReactNode; value: string }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-muted aria-selected:bg-surface-2 aria-selected:text-fg [&_svg]:size-4 [&_svg]:shrink-0">
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </Command.Item>
  );
}

const group = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-subtle';

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, openQuick, setShortcutsOpen, toggleSidebar, setNotificationsOpen } = useUI();
  const { ledger, theme, setTheme, profile } = useApp();
  const navigate = useNavigate();
  const locale = profile?.locale ?? 'en-US';
  const run = (fn: () => void) => {
    setPaletteOpen(false);
    // Let the dialog close before opening another layer.
    window.setTimeout(fn, 0);
  };

  return (
    <DialogPrimitive.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/50" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 animate-scale-in overflow-hidden rounded-xl border border-border bg-surface shadow-pop">
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Search records, navigate and create</DialogPrimitive.Description>
          <Command label="Command palette" loop>
            <Command.Input autoFocus placeholder="Search clients, invoices, expenses… or type a command" className="h-11 w-full border-b border-border bg-transparent px-4 text-sm text-fg placeholder:text-subtle focus:outline-none" />
            <Command.List className="max-h-[55vh] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-[13px] text-subtle">No matches. Try a client name, invoice number or vendor.</Command.Empty>
              <Command.Group heading="Create" className={group}>
                <Item value="new invoice create" icon={<FilePlus2 />} hint="N I" onSelect={() => run(() => navigate('/invoices/new'))}>
                  New invoice
                </Item>
                <Item value="new client create" icon={<UserPlus />} hint="N C" onSelect={() => run(() => openQuick('client'))}>
                  New client
                </Item>
                <Item value="new expense create" icon={<ReceiptText />} hint="N E" onSelect={() => run(() => openQuick('expense'))}>
                  New expense
                </Item>
                <Item value="new subscription create" icon={<Repeat />} hint="N S" onSelect={() => run(() => openQuick('subscription'))}>
                  New subscription
                </Item>
                <Item value="new goal create" icon={<Target />} hint="N G" onSelect={() => run(() => openQuick('goal'))}>
                  New goal
                </Item>
              </Command.Group>
              <Command.Group heading="Go to" className={group}>
                {NAV.map((n) => (
                  <Item key={n.to} value={`go ${n.label}`} icon={<n.icon />} hint={`G ${n.shortcut.toUpperCase()}`} onSelect={() => run(() => navigate(n.to))}>
                    {n.label}
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Actions" className={group}>
                <Item value="toggle theme dark light mode" icon={theme === 'dark' ? <Sun /> : <Moon />} hint="T" onSelect={() => run(() => setTheme(theme === 'dark' ? 'light' : 'dark'))}>
                  Switch to {theme === 'dark' ? 'light' : 'dark'} mode
                </Item>
                <Item value="toggle sidebar collapse" icon={<PanelLeft />} hint="[" onSelect={() => run(toggleSidebar)}>
                  Toggle sidebar
                </Item>
                <Item value="notifications" icon={<Bell />} onSelect={() => run(() => setNotificationsOpen(true))}>
                  Open notifications
                </Item>
                <Item value="keyboard shortcuts help" icon={<Keyboard />} hint="?" onSelect={() => run(() => setShortcutsOpen(true))}>
                  Keyboard shortcuts
                </Item>
              </Command.Group>
              {ledger && (
                <>
                  <Command.Group heading="Clients" className={group}>
                    {ledger.data.clients.map((c) => (
                      <Item key={c.id} value={`client ${c.name} ${c.company} ${c.email} ${c.country} ${c.tags.join(' ')}`} icon={<Users />} hint={c.currency} onSelect={() => run(() => navigate(`/clients/${c.id}`))}>
                        {c.name}
                      </Item>
                    ))}
                  </Command.Group>
                  <Command.Group heading="Invoices" className={group}>
                    {[...ledger.invoices]
                      .sort((a, b) => b.invoice.issueDate.localeCompare(a.invoice.issueDate))
                      .map((v) => (
                        <Item
                          key={v.invoice.id}
                          value={`invoice ${v.invoice.number} ${v.client?.name ?? ''} ${INVOICE_STATUS_LABEL[v.status]}`}
                          icon={<FileText />}
                          hint={formatMoney(v.totals.total, v.invoice.currency, { locale })}
                          onSelect={() => run(() => navigate(`/invoices/${v.invoice.id}`))}
                        >
                          {v.invoice.number} · {v.client?.name ?? 'Unknown client'} · {INVOICE_STATUS_LABEL[v.status]}
                        </Item>
                      ))}
                  </Command.Group>
                  <Command.Group heading="Expenses" className={group}>
                    {[...ledger.expenses]
                      .sort((a, b) => b.expense.date.localeCompare(a.expense.date))
                      .slice(0, 300)
                      .map((e) => (
                        <Item
                          key={e.expense.id}
                          value={`expense ${e.expense.vendor} ${e.category?.name ?? ''} ${e.expense.notes} ${e.expense.date}`}
                          icon={<Receipt />}
                          hint={formatMoney(e.expense.amount, e.expense.currency, { locale })}
                          onSelect={() => run(() => openQuick('expense', { id: e.expense.id }))}
                        >
                          {e.expense.vendor} · {e.expense.date}
                        </Item>
                      ))}
                  </Command.Group>
                  <Command.Group heading="Subscriptions & goals" className={group}>
                    {ledger.data.subscriptions.map((s) => (
                      <Item key={s.id} value={`subscription ${s.name} ${s.vendor}`} icon={<Repeat />} hint={formatMoney(s.cost, s.currency, { locale })} onSelect={() => run(() => openQuick('subscription', { id: s.id }))}>
                        {s.name}
                      </Item>
                    ))}
                    {ledger.data.goals.map((g) => (
                      <Item key={g.id} value={`goal ${g.name}`} icon={<Target />} onSelect={() => run(() => navigate(`/goals?focus=${g.id}`))}>
                        {g.name}
                      </Item>
                    ))}
                  </Command.Group>
                </>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

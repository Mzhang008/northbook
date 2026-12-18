import { Menu, Search, Plus, Moon, Sun, Keyboard, FilePlus2, UserPlus, ReceiptText, Repeat, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useUI } from '@/app/ui-state';
import { useApp } from '@/app/context';
import { MOD_LABEL } from '@/lib/hotkeys';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Tooltip } from '../ui/primitives';
import { DateRangePicker } from './date-range-picker';
import { CurrencySwitcher } from './currency-switcher';
import { NotificationCenter } from './notification-center';

export function Topbar() {
  const { setPaletteOpen, setMobileNavOpen, setShortcutsOpen, openQuick } = useUI();
  const { theme, setTheme } = useApp();
  const navigate = useNavigate();
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-bg/85 px-3 backdrop-blur md:px-5">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>
        <Menu />
      </Button>
      <button
        onClick={() => setPaletteOpen(true)}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] text-subtle transition-colors duration-150 hover:border-border-strong sm:max-w-sm"
        aria-label="Search or run a command"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Search or jump to…</span>
        <span className="ml-auto hidden gap-0.5 sm:flex">
          <kbd className="kbd">{MOD_LABEL}</kbd>
          <kbd className="kbd">K</kbd>
        </span>
      </button>
      <div className="ml-auto flex items-center gap-1.5">
        <DateRangePicker />
        <CurrencySwitcher />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="primary" size="sm" aria-label="Create new">
              <Plus /> <span className="hidden lg:inline">New</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => navigate('/invoices/new')}>
              <FilePlus2 /> Invoice <span className="ml-auto text-2xs text-subtle">N I</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openQuick('client')}>
              <UserPlus /> Client <span className="ml-auto text-2xs text-subtle">N C</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openQuick('expense')}>
              <ReceiptText /> Expense <span className="ml-auto text-2xs text-subtle">N E</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openQuick('subscription')}>
              <Repeat /> Subscription <span className="ml-auto text-2xs text-subtle">N S</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openQuick('goal')}>
              <Target /> Goal <span className="ml-auto text-2xs text-subtle">N G</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <NotificationCenter />
        <Tooltip content={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode (T)`}>
          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
        <Tooltip content="Keyboard shortcuts (?)">
          <Button variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
            <Keyboard />
          </Button>
        </Tooltip>
      </div>
    </header>
  );
}

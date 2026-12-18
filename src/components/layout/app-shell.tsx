import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { CommandPalette } from './command-palette';
import { ShortcutsDialog } from './shortcuts-dialog';
import { QuickCreateHost } from '@/features/quick-create-host';
import { useUI } from '@/app/ui-state';
import { useApp } from '@/app/context';
import { useHotkeys } from '@/lib/hotkeys';
import { NAV } from '@/app/nav';
import { ErrorBoundary } from '../ui/feedback';

export function AppShell() {
  const ui = useUI();
  const { theme, setTheme } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  useHotkeys([
    { keys: 'mod+k', allowInInput: true, handler: () => ui.setPaletteOpen(!ui.paletteOpen) },
    { keys: '/', handler: () => ui.setPaletteOpen(true) },
    { keys: '?', handler: () => ui.setShortcutsOpen(true) },
    { keys: 'shift+?', handler: () => ui.setShortcutsOpen(true) },
    { keys: '[', handler: ui.toggleSidebar },
    { keys: 't', handler: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
    ...NAV.map((n) => ({ keys: `g ${n.shortcut}`, handler: () => navigate(n.to) })),
    { keys: 'n i', handler: () => navigate('/invoices/new') },
    { keys: 'n c', handler: () => ui.openQuick('client') },
    { keys: 'n e', handler: () => ui.openQuick('expense') },
    { keys: 'n s', handler: () => ui.openQuick('subscription') },
    { keys: 'n g', handler: () => ui.openQuick('goal') },
  ]);

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-3 py-5 md:px-6 md:py-6" tabIndex={-1}>
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette />
      <ShortcutsDialog />
      <QuickCreateHost />
    </div>
  );
}

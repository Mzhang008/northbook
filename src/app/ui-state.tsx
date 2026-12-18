import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type QuickKind = 'client' | 'expense' | 'subscription' | 'goal' | 'payment' | 'contribution';
export interface QuickState {
  kind: QuickKind;
  id?: string;
  /** Extra context, e.g. the invoice id for a payment or goal id for a contribution. */
  parentId?: string;
}

interface UIState {
  quick: QuickState | null;
  openQuick: (kind: QuickKind, opts?: { id?: string; parentId?: string }) => void;
  closeQuick: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (v: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (v: boolean) => void;
  notificationsOpen: boolean;
  setNotificationsOpen: (v: boolean) => void;
}

const Ctx = createContext<UIState | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const [quick, setQuick] = useState<QuickState | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sidebarCollapsed, setCollapsed] = useState(() => localStorage.getItem('northbook.sidebar') === 'collapsed');
  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      localStorage.setItem('northbook.sidebar', c ? 'expanded' : 'collapsed');
      return !c;
    });
  }, []);
  const openQuick = useCallback((kind: QuickKind, opts: { id?: string; parentId?: string } = {}) => setQuick({ kind, ...opts }), []);
  const closeQuick = useCallback(() => setQuick(null), []);
  const value = useMemo(
    () => ({ quick, openQuick, closeQuick, paletteOpen, setPaletteOpen, shortcutsOpen, setShortcutsOpen, sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen, notificationsOpen, setNotificationsOpen }),
    [quick, openQuick, closeQuick, paletteOpen, shortcutsOpen, sidebarCollapsed, toggleSidebar, mobileNavOpen, notificationsOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUI(): UIState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUI must be used inside UIProvider');
  return v;
}

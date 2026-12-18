import { NavLink } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { NAV } from '@/app/nav';
import { useUI } from '@/app/ui-state';
import { useApp } from '@/app/context';
import { cn } from '@/lib/cn';
import { Tooltip } from '../ui/primitives';
import { Button } from '../ui/button';

function Logo({ collapsed }: { collapsed?: boolean }) {
  const { profile } = useApp();
  return (
    <div className="flex h-12 items-center gap-2.5 px-3">
      <div className="grid size-7 shrink-0 place-items-center rounded-md bg-accent text-sm font-bold text-accent-fg" aria-hidden>
        N
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="text-[13px] font-semibold">Northbook</div>
          <div className="truncate text-2xs text-subtle">{profile?.name ?? 'Business finance'}</div>
        </div>
      )}
    </div>
  );
}

function NavList({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 px-2">
      {NAV.map((item) => {
        const link = (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg',
                isActive && 'bg-surface-2 text-fg',
                collapsed && 'justify-center px-0',
              )
            }
          >
            <item.icon className="size-4 shrink-0" aria-hidden />
            {collapsed ? <span className="sr-only">{item.label}</span> : <span className="flex-1">{item.label}</span>}
            {!collapsed && <span className="hidden text-2xs text-subtle lg:inline">G {item.shortcut.toUpperCase()}</span>}
          </NavLink>
        );
        return collapsed ? (
          <Tooltip key={item.to} content={`${item.label} · G ${item.shortcut.toUpperCase()}`} side="right">
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

export function Sidebar() {
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen } = useUI();
  return (
    <>
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 md:flex', sidebarCollapsed ? 'w-[52px]' : 'w-56')}>
        <Logo collapsed={sidebarCollapsed} />
        <div className="mt-2 flex-1 overflow-y-auto">
          <NavList collapsed={sidebarCollapsed} />
        </div>
        <div className={cn('border-t border-border p-2', sidebarCollapsed && 'flex justify-center')}>
          <Button variant="ghost" size={sidebarCollapsed ? 'icon-sm' : 'sm'} onClick={toggleSidebar} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className={sidebarCollapsed ? '' : 'w-full justify-start'}>
            {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!sidebarCollapsed && (
              <>
                Collapse <span className="kbd ml-auto">[</span>
              </>
            )}
          </Button>
        </div>
      </aside>
      <DialogPrimitive.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/50 md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-64 animate-slide-in-left flex-col border-r border-border bg-surface md:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Main navigation</DialogPrimitive.Description>
            <div className="flex items-center justify-between pr-2">
              <Logo />
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close navigation">
                  <X />
                </Button>
              </DialogPrimitive.Close>
            </div>
            <div className="mt-2 flex-1 overflow-y-auto">
              <NavList onNavigate={() => setMobileNavOpen(false)} />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}

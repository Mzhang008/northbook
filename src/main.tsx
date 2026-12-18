import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import '@fontsource-variable/inter';
import './index.css';
import { router } from './app/router';
import { AppProvider, useApp } from './app/context';
import { UIProvider } from './app/ui-state';
import { TooltipProvider } from './components/ui/primitives';
import { boot, syncRatesOnce } from './app/boot';
import { ErrorState } from './components/ui/feedback';

window.addEventListener('unhandledrejection', (e) => {
  e.preventDefault();
  const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
  toast.error(`Something went wrong: ${msg}`);
});

function ThemedToaster() {
  const { theme } = useApp();
  return <Toaster theme={theme} position="bottom-right" closeButton toastOptions={{ className: 'font-sans text-[13px]' }} />;
}

function Root() {
  const [state, setState] = useState<'booting' | 'ready' | 'error'>('booting');
  const [error, setError] = useState('');
  useEffect(() => {
    boot()
      .then((r) => {
        setState('ready');
        const made = r.invoices + r.expenses + r.renewals;
        if (made) toast.success(`Recurring items created: ${[r.invoices && `${r.invoices} invoice draft${r.invoices > 1 ? 's' : ''}`, r.expenses && `${r.expenses} expense${r.expenses > 1 ? 's' : ''}`, r.renewals && `${r.renewals} renewal${r.renewals > 1 ? 's' : ''}`].filter(Boolean).join(', ')}`);
        void syncRatesOnce();
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Unknown error');
        setState('error');
      });
  }, []);
  if (state === 'error')
    return (
      <div className="grid min-h-screen place-items-center bg-bg">
        <ErrorState title="Northbook couldn’t open its database" message={`${error}. Private browsing modes can block IndexedDB storage. Try a regular window.`} onRetry={() => window.location.reload()} />
      </div>
    );
  if (state === 'booting')
    return (
      <div className="grid min-h-screen place-items-center bg-bg" aria-busy="true" aria-label="Loading Northbook">
        <div className="flex items-center gap-3 text-[13px] text-subtle">
          <div className="grid size-8 animate-shimmer place-items-center rounded-md bg-accent font-bold text-accent-fg">N</div>
          Loading your books…
        </div>
      </div>
    );
  return (
    <AppProvider>
      <UIProvider>
        <TooltipProvider>
          <RouterProvider router={router} />
          <ThemedToaster />
        </TooltipProvider>
      </UIProvider>
    </AppProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);

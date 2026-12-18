import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { EmptyState, PageSkeleton } from '@/components/ui/feedback';
import { LinkButton } from '@/components/ui/button';

const DashboardPage = lazy(() => import('@/features/dashboard/dashboard-page').then((m) => ({ default: m.DashboardPage })));
const ClientsPage = lazy(() => import('@/features/clients/clients-page').then((m) => ({ default: m.ClientsPage })));
const ClientDetailPage = lazy(() => import('@/features/clients/client-detail-page').then((m) => ({ default: m.ClientDetailPage })));
const InvoicesPage = lazy(() => import('@/features/invoices/invoices-page').then((m) => ({ default: m.InvoicesPage })));
const InvoiceEditorPage = lazy(() => import('@/features/invoices/invoice-editor-page').then((m) => ({ default: m.InvoiceEditorPage })));
const InvoiceDetailPage = lazy(() => import('@/features/invoices/invoice-detail-page').then((m) => ({ default: m.InvoiceDetailPage })));
const ExpensesPage = lazy(() => import('@/features/expenses/expenses-page').then((m) => ({ default: m.ExpensesPage })));
const SubscriptionsPage = lazy(() => import('@/features/subscriptions/subscriptions-page').then((m) => ({ default: m.SubscriptionsPage })));
const GoalsPage = lazy(() => import('@/features/goals/goals-page').then((m) => ({ default: m.GoalsPage })));
const ReportsPage = lazy(() => import('@/features/reports/reports-page').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('@/features/settings/settings-page').then((m) => ({ default: m.SettingsPage })));

const page = (el: ReactNode) => <Suspense fallback={<PageSkeleton />}>{el}</Suspense>;

function NotFound() {
  return (
    <EmptyState
      icon={Compass}
      title="Page not found"
      description="The page you’re looking for doesn’t exist or was moved."
      action={
        <LinkButton to="/" variant="primary">
          Go to dashboard
        </LinkButton>
      }
    />
  );
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: page(<DashboardPage />) },
      { path: 'clients', element: page(<ClientsPage />) },
      { path: 'clients/:id', element: page(<ClientDetailPage />) },
      { path: 'invoices', element: page(<InvoicesPage />) },
      { path: 'invoices/new', element: page(<InvoiceEditorPage key="new" />) },
      { path: 'invoices/:id', element: page(<InvoiceDetailPage />) },
      { path: 'invoices/:id/edit', element: page(<InvoiceEditorPage />) },
      { path: 'expenses', element: page(<ExpensesPage />) },
      { path: 'subscriptions', element: page(<SubscriptionsPage />) },
      { path: 'goals', element: page(<GoalsPage />) },
      { path: 'reports', element: page(<ReportsPage />) },
      { path: 'settings', element: page(<SettingsPage />) },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

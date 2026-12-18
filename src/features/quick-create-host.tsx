import { useUI } from '@/app/ui-state';
import { ClientForm } from './clients/client-form';
import { ExpenseForm } from './expenses/expense-form';
import { SubscriptionForm } from './subscriptions/subscription-form';
import { GoalForm, ContributionForm } from './goals/goal-forms';
import { PaymentForm } from './invoices/payment-form';

/** Renders the create/edit drawers that can be opened from anywhere (palette, shortcuts, pages). */
export function QuickCreateHost() {
  const { quick, closeQuick } = useUI();
  const onOpenChange = (o: boolean) => {
    if (!o) closeQuick();
  };
  return (
    <>
      <ClientForm open={quick?.kind === 'client'} onOpenChange={onOpenChange} clientId={quick?.kind === 'client' ? quick.id : undefined} />
      <ExpenseForm open={quick?.kind === 'expense'} onOpenChange={onOpenChange} expenseId={quick?.kind === 'expense' ? quick.id : undefined} />
      <SubscriptionForm open={quick?.kind === 'subscription'} onOpenChange={onOpenChange} subscriptionId={quick?.kind === 'subscription' ? quick.id : undefined} />
      <GoalForm open={quick?.kind === 'goal'} onOpenChange={onOpenChange} goalId={quick?.kind === 'goal' ? quick.id : undefined} />
      {quick?.kind === 'payment' && quick.parentId && <PaymentForm open onOpenChange={onOpenChange} invoiceId={quick.parentId} paymentId={quick.id} />}
      {quick?.kind === 'contribution' && quick.parentId && <ContributionForm open onOpenChange={onOpenChange} goalId={quick.parentId} />}
    </>
  );
}

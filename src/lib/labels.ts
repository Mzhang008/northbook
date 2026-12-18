import type { PaymentMethod } from '@/domain/types';

export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  card: 'Card',
  paypal: 'PayPal',
  stripe: 'Stripe',
  wise: 'Wise',
  cash: 'Cash',
  check: 'Check',
  other: 'Other',
};

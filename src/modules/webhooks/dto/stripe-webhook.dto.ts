export enum StripeWebhookType {
  INVOICE_PAID = 'invoice.paid',
  PAYMENT_INTENT_SUCCEEDED = 'payment_intent.succeeded',
  PAYMENT_INTENT_FAILED = 'payment_intent.failed',
  CUSTOMER_SUBSCRIPTION_UPDATED = 'customer.subscription.updated',
  CUSTOMER_SUBSCRIPTION_DELETED = 'customer.subscription.deleted',
  CHECKOUT_SESSION_COMPLETED = 'checkout.session.completed',
}

export class StripeWebhookDto {
  id: string;
  type: StripeWebhookType;
  data: {
    object: any;
  };
  created?: number;
  livemode?: string;
}

export class WebhookResponseDto {
  success: boolean;
  message?: string;
  eventId?: string;
  processedAt?: Date;
}

export class WebhookEvent {
  id: string;
  eventId: string;
  type: string;
  payload: any;
  processed: boolean;
  attempts: number;
  error?: string;
  metadata?: any;
  receivedAt: Date;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

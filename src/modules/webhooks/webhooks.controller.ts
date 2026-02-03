import { Controller, Post, Headers, HttpCode, Req } from '@nestjs/common';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {
    console.log('WebhooksController initialized');
  }

  @Post('stripe')
  @HttpCode(200)
  async handleStripeWebhook(@Headers('stripe-signature') signature: string, @Req() req: any) {
    const payload = req.body as Buffer;
    return await this.webhooksService.handleStripeWebhook(signature, payload);
  }
}

import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { LoggerService } from '../logger/logger.service';
import { CreateCheckoutSessionDto } from './dto/create-checkout-session.dto';

@Injectable()
export class StripeService {
  private stripe: Stripe;

  public constructor(
    private readonly configService: ConfigService,
    private readonly loggerService: LoggerService
  ) {
    this.stripe = new Stripe(this.configService.getOrThrow('STRIPE_SECRET_KEY'));
  }

  public async createCustomer(userId: string, dto: CreateCustomerDto) {
    try {
      this.loggerService.debug({
        msg: 'Начало создания пользователя в Stripe',
        data: dto,
      });

      const customer = await this.stripe.customers.create({
        email: dto.email,
        metadata: { userId },
      });

      this.loggerService.debug({
        msg: 'Пользователь создан в Stripe',
        data: { customerId: customer.id },
      });

      return {
        stripeCustomerId: customer.id,
        email: customer.email,
        created: customer.created,
      };
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при создании пользователя в Stripe',
        error: error.message,
        data: dto,
      });
      throw error;
    }
  }

  public async createCheckoutSession(params: CreateCheckoutSessionDto) {
    try {
      this.loggerService.debug({
        msg: 'Создание Checkout Session',
        data: params,
      });

      const session = await this.stripe.checkout.sessions.create({
        customer: params.customerId,
        line_items: [
          {
            price: params.priceId,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
        metadata: params.metadata,
      });

      this.loggerService.debug({
        msg: 'Checkout Session создан',
        data: { sessionId: session.id, url: session.url },
      });

      return session;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка создания Checkout Session',
        error: error.message,
        data: params,
      });
      throw error;
    }
  }

  public async verifyWebhookSignature(payload: Buffer, signature: string): Promise<Stripe.Event> {
    try {
      const webhookSecret = this.configService.getOrThrow('STRIPE_WEBHOOK_SECRET');

      return this.stripe.webhooks.constructEvent(payload, signature, webhookSecret);
    } catch (error) {
      this.loggerService.error({
        msg: 'Невалидная подпись вебхука',
        error: error.message,
      });
      throw new BadRequestException('Invalid webhook signature');
    }
  }

  public async getPaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
    try {
      this.loggerService.debug({
        msg: 'Начало получения PaymentIntent из Stripe',
        data: { paymentIntentId },
      });

      const paymentIntent = await this.stripe.paymentIntents.retrieve(paymentIntentId);

      this.loggerService.debug({
        msg: 'PaymentIntent успешно получен',
        data: {
          paymentIntentId: paymentIntent.id,
          status: paymentIntent.status,
          amount: paymentIntent.amount,
          customer: paymentIntent.customer,
        },
      });

      return paymentIntent;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка получения PaymentIntent',
        data: { paymentIntentId },
        error: error.message,
      });
      throw error;
    }
  }

  public async findCustomerByPaymentIntent(paymentIntentId: string): Promise<{
    customerId?: string;
    customerEmail?: string;
  }> {
    try {
      this.loggerService.debug({
        msg: 'Поиск customer по PaymentIntent',
        data: { paymentIntentId },
      });

      const paymentIntent = await this.stripe.paymentIntents.retrieve(paymentIntentId);

      let customerId: string | undefined;
      let customerEmail: string | undefined;

      if (paymentIntent.customer) {
        customerId =
          typeof paymentIntent.customer === 'string'
            ? paymentIntent.customer
            : paymentIntent.customer.id;

        if (customerId) {
          const customer = await this.stripe.customers.retrieve(customerId);

          if (!customer.deleted) {
            customerEmail = customer.email || undefined;
          }
        }
      }

      this.loggerService.debug({
        msg: 'Customer данные получены из PaymentIntent',
        data: {
          paymentIntentId,
          customerId,
          customerEmail,
          hasCustomer: !!customerId,
        },
      });

      return { customerId, customerEmail };
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка поиска customer по PaymentIntent',
        data: { paymentIntentId },
        error: error.message,
      });
      return {};
    }
  }
}

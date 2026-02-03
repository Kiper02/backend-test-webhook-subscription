import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { LoggerService } from '../lib/logger/logger.service';
import { StripeService } from '../lib/stripe/stripe.service';
import { Prisma, User } from '@prisma/client';
import Stripe from 'stripe';

@Injectable()
export class WebhooksService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly loggerService: LoggerService,
    private readonly stripeService: StripeService
  ) {}

  public async handleStripeWebhook(signature: string, payload: Buffer) {
    const event = await this.stripeService.verifyWebhookSignature(payload, signature);

    this.loggerService.info({
      msg: 'Stripe вебхук получен',
      data: {
        eventId: event.id,
        type: event.type,
      },
    });

    const existingEvent = await this.prismaService.webhookEvent.findUnique({
      where: { eventId: event.id },
    });

    if (existingEvent?.processed) {
      this.loggerService.warn({
        msg: 'Вебхук уже обработан',
        data: { eventId: event.id },
      });
      return { success: true, message: 'Event already processed' };
    }

    const webhookEvent = await this.prismaService.webhookEvent.upsert({
      where: { eventId: event.id },
      update: { attempts: { increment: 1 } },
      create: {
        eventId: event.id,
        type: event.type,
        payload: event as any,
      },
    });

    try {
      await this.prismaService.$transaction(async tx => {
        switch (event.type) {
          case 'checkout.session.completed':
            return await this.handleCheckoutCompleted(event, tx);
          case 'invoice.paid':
            return await this.handleInvoicePaid(event, tx);
          case 'customer.subscription.updated':
            return await this.handleSubscriptionUpdated(event, tx);
          case 'customer.subscription.deleted':
            return await this.handleSubscriptionDeleted(event, tx);
          default:
            this.loggerService.debug({
              msg: 'Необрабатываемый тип события',
              data: { type: event.type },
            });
            return { success: true };
        }
      });

      await this.prismaService.webhookEvent.update({
        where: { id: webhookEvent.id },
        data: {
          processed: true,
          processedAt: new Date(),
        },
      });

      this.loggerService.info({
        msg: 'Вебхук успешно обработан',
        data: {
          eventId: event.id,
          type: event.type,
        },
      });

      return { success: true, eventId: event.id };
    } catch (error) {
      await this.prismaService.webhookEvent.update({
        where: { id: webhookEvent.id },
        data: {
          error: error.message,
          attempts: { increment: 1 },
        },
      });

      this.loggerService.error({
        msg: 'Ошибка обработки вебхука',
        data: {
          eventId: event.id,
          error: error.message,
          stack: error.stack,
        },
      });
      throw error;
    }
  }

  private async handleCheckoutCompleted(event: Stripe.Event, tx: Prisma.TransactionClient) {
    try {
      const session = event.data.object as Stripe.Checkout.Session;

      this.loggerService.debug({
        msg: 'Начало обработки checkout.session.completed',
        data: {
          sessionId: session.id,
          customer: session.customer,
          paymentIntent: session.payment_intent,
        },
      });

      if (!session.customer || !session.id || !session.metadata) {
        throw new BadRequestException('Отсутствуют необходимые данные сеанса');
      }

      const { userId, subscriptionPlanName, userEmail } = session.metadata;

      if (!subscriptionPlanName) {
        throw new BadRequestException('Отсутствует имя плана подписки в метаданных');
      }


      if (session.payment_intent) {
        const existingPayment = await tx.payment.findUnique({
          where: {
            externalPaymentId: session.payment_intent as string,
          },
          include: { user: true },
        });

        if (existingPayment) {
          this.loggerService.info({
            msg: 'Платеж уже обработан, пропускаем дубликат',
            data: {
              externalPaymentId: session.payment_intent,
              paymentId: existingPayment.id,
              userId: existingPayment.userId,
            },
          });

          return {
            success: true,
            message: 'Payment already processed',
            alreadyProcessed: true,
          };
        }
      }

      let user: null | User = null;
      const where: any = {};

      if (userId) {
        where['id'] = userId;
        this.loggerService.debug({
          msg: 'Поиск пользователя по userId',
          data: { userId },
        });
      }

      if (userEmail) {
        where['email'] = userEmail;
        this.loggerService.debug({
          msg: 'Поиск пользователя по email',
          data: { email: userEmail },
        });
      }

      if (userId || userEmail) {
        user = await tx.user.findUnique({ where });
      }

      if (!user && session.payment_intent) {
        this.loggerService.debug({
          msg: 'Поиск пользователя через Stripe API по payment_intent',
          data: { paymentIntent: session.payment_intent },
        });

        const customerData = await this.stripeService.findCustomerByPaymentIntent(
          session.payment_intent as string
        );

        if (customerData.customerId) {
          user = await tx.user.findFirst({
            where: { externalId: customerData.customerId },
          });

          if (user) {
            this.loggerService.info({
              msg: 'Пользователь найден по externalId из Stripe API',
              data: {
                userId: user.id,
                email: user.email,
                externalId: customerData.customerId,
              },
            });
          }
        }
      }

      if (!user && session.customer_email) {
        this.loggerService.debug({
          msg: 'Поиск пользователя по email из Stripe сессии',
          data: { email: session.customer_email },
        });

        user = await tx.user.findUnique({
          where: { email: session.customer_email },
        });

        if (user) {
          this.loggerService.info({
            msg: 'Пользователь найден по email из Stripe сессии',
            data: {
              userId: user.id,
              email: user.email,
            },
          });
        }
      }
      if (!user && session.customer) {
        const customerId =
          typeof session.customer === 'string' ? session.customer : session.customer.id;

        this.loggerService.debug({
          msg: 'Поиск пользователя по externalId (Stripe Customer ID)',
          data: { externalId: customerId },
        });

        user = await tx.user.findFirst({
          where: { externalId: customerId },
        });

        if (user) {
          this.loggerService.info({
            msg: 'Пользователь найден по externalId',
            data: {
              userId: user.id,
              email: user.email,
              externalId: customerId,
            },
          });
        }
      }

      if (!user && userId) {
        this.loggerService.warn({
          msg: 'Пользователь не найден при обработке вебхука, делаем retry...',
          data: { userId, eventId: event.id },
        });

        await new Promise(resolve => setTimeout(resolve, 2000));
        user = await tx.user.findUnique({ where: { id: userId } });
      }

      if (!user) {
        this.loggerService.error({
          msg: 'Пользователь не найден после всех попыток поиска',
          data: {
            eventId: event.id,
            metadata: session.metadata,
            customerEmail: session.customer_email,
            customerId: session.customer,
            paymentIntent: session.payment_intent,
            strategiesUsed: ['metadata', 'payment', 'session_email', 'externalId'],
          },
        });

        await tx.webhookEvent.update({
          where: { eventId: event.id },
          data: {
            error: `User not found. Metadata: ${JSON.stringify(session.metadata)}`,
            requiresManualReview: true,
            metadata: {
              customerId:
                typeof session.customer === 'string' ? session.customer : session.customer?.id,
              customerEmail: session.customer_email,
              paymentIntent: session.payment_intent,
              subscription: session.subscription,
              amountTotal: session.amount_total,
              currency: session.currency,
            } as any,
          },
        });

        return {
          success: false,
          message: 'User not found, marked for manual review',
          requiresManualReview: true,
        };
      }

      const subscriptionPlan = await tx.subscription.findUnique({
        where: { name: subscriptionPlanName },
      });

      if (!subscriptionPlan) {
        throw new NotFoundException(`Подписка ${subscriptionPlanName} не найдена`);
      }

      const expectedAmount = subscriptionPlan.price
      const receivedAmount = session.amount_total ? session.amount_total / 100 : 0;

      const tolerance = 0.01;

      if (Math.abs(receivedAmount - expectedAmount) > tolerance) {
        this.loggerService.error({
          msg: 'Сумма в вебхуке не соответствует цене плана',
          data: {
            expectedAmount,
            receivedAmount,
            difference: Math.abs(receivedAmount - expectedAmount),
            subscriptionPlanName: subscriptionPlan.name,
            sessionId: session.id,
            paymentIntent: session.payment_intent
          }
        });

        await tx.webhookEvent.update({
          where: { eventId: event.id },
          data: {
            error: `Amount mismatch: expected ${expectedAmount}, received ${receivedAmount}`,
            requiresManualReview: true
          }
        });
        return {
          success: false,
          requiresManualReview: true,
          message: 'Amount mismatch, requires manual review'
        };
      }

      const customerId =
        typeof session.customer === 'string' ? session.customer : session.customer.id;

      if (!user.externalId) {
        await tx.user.update({
          where: { id: user.id },
          data: { externalId: customerId },
        });

        this.loggerService.debug({
          msg: 'Обновлен externalId пользователя',
          data: { userId: user.id, externalId: customerId },
        });
      }

      const existingSubscription = await tx.userSubscription.findFirst({
        where: {
          userId: user.id,
          status: 'ACTIVE',
        },
      });

      const periodEnd = this.calculatePeriodEnd(subscriptionPlan.name);

      const userSubscription = await tx.userSubscription.create({
        data: {
          userId: user.id,
          subscriptionId: subscriptionPlan.id,
          status: 'ACTIVE',
          currentPeriodEnd: periodEnd,
          externalId: (session.subscription as string) || null,
        },
      });

      if (existingSubscription) {
        await tx.userSubscription.update({
          where: { id: existingSubscription.id },
          data: { status: 'CANCELED' },
        });

        this.loggerService.info({
          msg: 'Старая активная подписка отменена',
          data: {
            oldSubscriptionId: existingSubscription.id,
            newSubscriptionId: userSubscription.id,
          },
        });
      }

      const payment = await tx.payment.create({
        data: {
          externalPaymentId: session.payment_intent as string,
          userId: user.id,
          subscriptionId: userSubscription.id,
          amount: session.amount_total ? session.amount_total / 100 : subscriptionPlan.price,
          currency: session.currency || 'usd',
          status: 'COMPLETED',
          payload: session as any,
        },
      });

      this.loggerService.info({
        msg: 'Подписка создана после Checkout',
        data: {
          userId: user.id,
          userEmail: user.email,
          subscriptionId: userSubscription.id,
          planName: subscriptionPlan.name,
          periodEnd: periodEnd.toISOString(),
          paymentId: payment.id,
          amount: payment.amount,
          currency: payment.currency,
        },
      });

      return {
        success: true,
        subscriptionId: userSubscription.id,
        paymentId: payment.id,
        userId: user.id,
      };
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при обработке checkout.session.completed',
        error: error.message,
      });
      throw error;
    }
  }



  private calculatePeriodEnd(planName: string): Date {
    const periodEnd = new Date();

    switch (planName) {
      case 'MONTHLY':
        periodEnd.setMonth(periodEnd.getMonth() + 1);
        break;
      case 'YEARLY':
        periodEnd.setFullYear(periodEnd.getFullYear() + 1);
        break;
      default:
        periodEnd.setDate(periodEnd.getDate() + 30);
    }

    return periodEnd;
  }

  // TODO: реализовать остальные handlers
  private async handleInvoicePaid(event: Stripe.Event, tx: Prisma.TransactionClient) {
    return { success: true };
  }

  private async handleSubscriptionUpdated(event: Stripe.Event, tx: Prisma.TransactionClient) {
    return { success: true };
  }

  private async handleSubscriptionDeleted(event: Stripe.Event, tx: Prisma.TransactionClient) {
    return { success: true };
  }
}

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { LoggerService } from '../lib/logger/logger.service';
import { EnumSubscriptionStatus, User } from '@prisma/client';
import { CreateCheckoutDto } from './dto/create-checkout.dto';
import { StripeService } from '../lib/stripe/stripe.service';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SubscriptionsService {
  public constructor(
    private readonly prismaService: PrismaService,
    private readonly loggerService: LoggerService,
    private readonly stripeService: StripeService,
    private readonly configService: ConfigService
  ) {}
  public async create(createSubscriptionDto: CreateSubscriptionDto) {
    try {
      this.loggerService.debug({
        msg: 'Начало создания подписки',
        data: {
          ...createSubscriptionDto,
        },
      });

      const subscription = await this.prismaService.subscription.create({
        data: {
          ...createSubscriptionDto,
        },
      });

      this.loggerService.debug({
        msg: 'Подписка успешно создана',
        data: {
          ...subscription,
        },
      });

      return subscription;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при создании подписки',
        data: {
          ...createSubscriptionDto,
        },
        error,
      });
    }
  }

  public async findAll() {
    try {
      this.loggerService.debug({
        msg: 'Начало получения подписок',
      });

      const subscriptions = await this.prismaService.subscription.findMany();
      this.loggerService.debug({
        msg: 'Подписки получены',
        data: {
          size: subscriptions.length,
        },
      });

      return subscriptions;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении подписок',
        error,
      });
    }
  }

  public async findById(id: string) {
    try {
      this.loggerService.debug({
        msg: 'Начало получения подписки по id',
        data: { id },
      });

      const subscription = await this.prismaService.subscription.findUnique({
        where: { id: id },
      });

      this.loggerService.debug({
        msg: 'Подписка по id успешно получена',
        data: { ...subscription },
      });

      return subscription;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении подписки по id',
        data: {
          id,
        },
        error,
      });
    }
  }

  public async findByName(name: string) {
    try {
      this.loggerService.debug({
        msg: 'Начало получения подписки по названию',
        data: { name },
      });

      const subscription = await this.prismaService.subscription.findUnique({
        where: { name: name },
      });

      this.loggerService.debug({
        msg: 'Подписка по названию успешно получена',
        data: { ...subscription },
      });

      return subscription;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении подписки по названию',
        data: {
          name,
        },
        error,
      });
    }
  }

  public async findUserSubscription(userId: string, status: EnumSubscriptionStatus) {
    try {
      this.loggerService.debug({
        msg: 'Начало получения подписки пользователя по userId',
        data: { userId, status },
      });

      const userSubscription = await this.prismaService.userSubscription.findFirst({
        where: {
          userId,
          status,
        },
        include: {
          subscription: true,
        },
      });
      this.loggerService.debug({
        msg: 'Подписка пользователя по userId успешно получена',
        data: { ...userSubscription },
      });

      return userSubscription;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении подписки пользователя по userId',
        data: {
          userId,
          status,
        },
        error,
      });
    }
  }

  public async createCheckoutSession(user: User, dto: CreateCheckoutDto) {
    const userId = user.id;
    try {
      this.loggerService.debug({
        msg: 'Начало создания checkout сессии',
        data: { ...dto, userId },
      });

      const subscriptionPlan = await this.findByName(dto.planName);
      if (!subscriptionPlan) {
        throw new NotFoundException('План подписки не найден');
      }

      let stripeCustomerId = user.externalId;
      if (!stripeCustomerId) {
        const customer = await this.stripeService.createCustomer(userId, {
          email: user.email,
        });
        stripeCustomerId = customer.stripeCustomerId;

        await this.prismaService.user.update({
          where: { id: userId },
          data: { externalId: stripeCustomerId },
        });
      }

      const frontendUrl = this.configService.getOrThrow('FRONTEND_URL');
      const session = await this.stripeService.createCheckoutSession({
        customerId: stripeCustomerId,
        priceId: this.getPriceIdForPlan(subscriptionPlan.name),
        successUrl: `${frontendUrl}/subscription/payments/success`,
        cancelUrl: `${frontendUrl}/subscription/payments/cancel`,
        metadata: {
          userId,
          userEmail: user.email,
          subscriptionPlanName: subscriptionPlan.name,
        },
      });

      this.loggerService.debug({
        msg: 'Checkout сессия создана',
        data: { sessionId: session.id, userId },
      });

      return { url: session.url };
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка создания checkout сессии',
        data: { ...dto, userId },
        error,
      });
      throw error;
    }
  }

  private getPriceIdForPlan(planName: string): string {
    const priceMap = {
      MONTHLY: 'price_1SwPbHRxiWYDX95ylTMngzrY',
      YEARLY: 'price_1SwPbURxiWYDX95yMXuwLrMZ',
    };
    return priceMap[planName] || '';
  }
}

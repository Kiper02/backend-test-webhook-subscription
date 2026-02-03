import { Injectable } from '@nestjs/common';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { LoggerService } from '../lib/logger/logger.service';
import { User } from '@prisma/client';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

@Injectable()
export class PaymentsService {
  public constructor(
    private readonly prismaService: PrismaService,
    private readonly loggerService: LoggerService,
    private readonly subscriptionsService: SubscriptionsService
  ) {}

  public async create(createPaymentDto: CreatePaymentDto, user: User) {
    try {
      this.loggerService.debug({
        msg: 'Начало создания платежа',
        data: {
          ...createPaymentDto,
        },
      });

      const subscription = await this.subscriptionsService.findUserSubscription(user.id, 'ACTIVE');
      if (!subscription) {
        this.loggerService.error({
          msg: 'Не найдена активная подписка пользователя',
          data: {
            userId: user.id,
          },
        });
      }
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при создании платежа',
        data: {
          ...createPaymentDto,
        },
      });
    }
  }

  public async findByExternalId(externalPaymentId: string) {
    return this.prismaService.payment.findUnique({
      where: { externalPaymentId },
    });
  }

  public async getUserPayments(userId: string, limit = 10) {
    return this.prismaService.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}

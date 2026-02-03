import { MiddlewareConsumer, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { LoggerModule } from 'src/modules/lib/logger/logger.module';
import { RequestContextMiddleware } from 'src/shared/middlewares/logger.middleware';
import { RedisModule } from './redis/redis.module';
import { StripeModule } from '../modules/lib/stripe/stripe.module';
import { AuthModule } from '../modules/auth/auth.module';
import { PaymentsModule } from '../modules/payments/payments.module';
import { SubscriptionsModule } from '../modules/subscriptions/subscriptions.module';
import { UsersModule } from '../modules/users/users.module';
import { WebhooksModule } from '../modules/webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    PrismaModule,
    LoggerModule,
    RedisModule,
    StripeModule,
    AuthModule,
    UsersModule,
    PaymentsModule,
    SubscriptionsModule,
    WebhooksModule,
  ],
})
export class CoreModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}

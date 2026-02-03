import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService],
  imports: [SubscriptionsModule],
})
export class PaymentsModule {}

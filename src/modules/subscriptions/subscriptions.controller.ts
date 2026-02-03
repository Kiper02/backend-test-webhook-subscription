import { Controller, Post, Body, Get } from '@nestjs/common';
import { SubscriptionsService } from './subscriptions.service';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { Auth } from '../../shared/decorators/auth.decorator';
import { Authorized } from '../../shared/decorators/authorized.decorator';
import { User } from '@prisma/client';
import { CreateCheckoutDto } from './dto/create-checkout.dto';

@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}
  @Post()
  async create(@Body() createSubscriptionDto: CreateSubscriptionDto) {
    return this.subscriptionsService.create(createSubscriptionDto);
  }
  @Get()
  async findAll() {
    return this.subscriptionsService.findAll();
  }

  @Get('plans')
  async getPlans() {
    return this.subscriptionsService.findAll();
  }

  @Post('checkout')
  @Auth()
  async createCheckoutSession(
    @Authorized() user: User,
    @Body() createCheckoutDto: CreateCheckoutDto
  ) {
    return this.subscriptionsService.createCheckoutSession(user, createCheckoutDto);
  }

  @Get('my')
  @Auth()
  async getMySubscription(@Authorized('id') userId: string) {
    return this.subscriptionsService.findUserSubscription(userId, 'ACTIVE');
  }
}

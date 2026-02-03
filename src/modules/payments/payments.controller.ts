import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { User } from '@prisma/client';
import { Auth } from '../../shared/decorators/auth.decorator';
import { Authorized } from '../../shared/decorators/authorized.decorator';
import { PaymentsService } from './payments.service';

@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @Auth()
  public async create(@Body() createPaymentDto: CreatePaymentDto, @Authorized() user: User) {
    return this.paymentsService.create(createPaymentDto, user);
  }

  @Get(':externalId')
  public async findByExternalId(@Param('externalId') externalPaymentId: string) {
    return this.paymentsService.findByExternalId(externalPaymentId);
  }

  @Get()
  @Auth()
  public async getUserPayments(@Authorized('id') userId: string, @Query('limit') limit = 10) {
    return this.paymentsService.getUserPayments(userId, limit);
  }
}

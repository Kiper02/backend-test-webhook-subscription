import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { LoggerService } from '../lib/logger/logger.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { hash } from 'argon2';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

@Injectable()
export class UsersService {
  public constructor(
    private readonly prismaService: PrismaService,
    private readonly loggerService: LoggerService,
    private readonly subscriptionsService: SubscriptionsService
  ) {}

  public async create(dto: CreateUserDto) {
    try {
      this.loggerService.debug({
        msg: 'Создание пользователя',
        data: {
          ...dto,
        },
      });

      const existingEmail = await this.prismaService.user.findUnique({
        where: { email: dto.email },
      });

      if (existingEmail) {
        this.loggerService.error({
          msg: 'Ошибка создания пользователя: Пользователь с таким email уже существует',
          data: { email: dto.email },
        });
        throw new ConflictException('Пользователь с таким email уже существует');
      }

      const subscriptionPlan = await this.subscriptionsService.findByName('FREE');
      if (!subscriptionPlan) {
        this.loggerService.error({
          msg: 'Ошибка создания пользователя: Не найден бесплатный план подписки',
          data: { user: dto.email },
        });
        throw new NotFoundException('Не найден бесплатный план подписки');
      }

      const user = await this.prismaService.user.create({
        data: {
          ...dto,
          password: await hash(dto.password),
        },
      });

      await this.prismaService.userSubscription.create({
        data: {
          userId: user.id,
          subscriptionId: subscriptionPlan.id,
          status: 'ACTIVE',
        },
      });

      this.loggerService.debug({
        msg: 'Пользователь успешно создан с бесплатной подпиской',
        data: {
          userId: user.id,
          email: user.email,
          subscription: 'FREE',
        },
      });

      return user;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при создании пользователя',
        data: {
          ...dto,
        },
        error,
      });
      throw error;
    }
  }

  public async findAll() {
    try {
      this.loggerService.debug({
        msg: 'Начало получения пользователей',
      });

      const users = await this.prismaService.user.findMany();

      this.loggerService.debug({
        msg: 'Пользователи успешно получены',
        data: {
          count: users.length,
        },
      });
      return users;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении пользователей',
        error,
      });
    }
  }

  public async findById(id: string) {
    try {
      this.loggerService.debug({
        msg: 'Начало получения пользователя по id',
        data: {
          id,
        },
      });

      const user = await this.prismaService.user.findUnique({
        where: {
          id,
        },
      });
      this.loggerService.debug({
        msg: 'Пользователь успешно найден по id',
        data: {
          ...user,
        },
      });

      return user;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении пользователя по id',
        error,
      });
    }
  }

  public async findByEmail(email: string) {
    try {
      this.loggerService.debug({
        msg: 'Начало получения пользователя по email',
        data: {
          email,
        },
      });

      const user = await this.prismaService.user.findUnique({
        where: {
          email,
        },
      });
      this.loggerService.debug({
        msg: 'Пользователь успешно найден по email',
        data: {
          ...user,
        },
      });

      return user;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при получении пользователя по email',
        error,
      });
    }
  }

  public async update(userId: string, dto: UpdateUserDto) {
    try {
      this.loggerService.debug({
        msg: 'Начало обновления пользователя',
        data: {
          userId,
          ...dto,
        },
      });

      const user = await this.prismaService.user.update({
        where: {
          id: userId,
        },
        data: {
          ...dto,
        },
      });

      this.loggerService.debug({
        msg: 'Пользователь успешно обновлен',
        data: {
          ...user,
        },
      });

      return user;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка обновления пользователя',
        error,
      });
    }
  }
}

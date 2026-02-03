import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { LoggerService } from '../lib/logger/logger.service';
import { RegisterDto } from './dto/register.dto';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { getSessionMetadata } from '../../shared/utils/session-metadata.util';
import { saveSession } from '../../shared/utils/session.util';
import type { Request } from 'express';

@Injectable()
export class AuthService {
  public constructor(
    private readonly loggerService: LoggerService,
    private readonly usersService: UsersService
  ) {}

  public async register(req: Request, dto: RegisterDto) {
    try {
      this.loggerService.debug({
        msg: 'Начало регистрации пользователя',
        data: {
          user: {
            email: dto.email,
          },
        },
      });

      const userData = await this.usersService.create({
        ...dto,
      });

      if (!userData) {
        throw new InternalServerErrorException('Не удалось создать пользователя');
      }

      this.loggerService.debug({
        msg: 'Пользователь создан в базе данных',
        data: {
          userId: userData.id,
          email: userData.email,
        },
      });

      if (!userData?.email) {
        this.loggerService.error({
          msg: 'Не удалось получить email пользователя после создания',
          data: {
            userData,
          },
        });
        throw new InternalServerErrorException('Не удалось создать пользователя');
      }
      this.loggerService.debug({
        msg: 'Регистрация успешно завершена',
        data: {
          userId: userData.id,
          email: userData.email,
        },
      });

      return userData;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при регистрации пользователя',
        data: {
          user: {
            email: dto.email,
          },
        },
        error,
      });
      throw error;
    }
  }

  public async login(req: Request, dto: LoginDto, userAgent: string) {
    this.loggerService.debug({
      msg: 'Попытка входа в систему',
      data: {
        email: dto.email,
        userAgent: userAgent.substring(0, 50) + '...',
      },
    });

    try {
      const existingUser = await this.usersService.findByEmail(dto.email);

      if (!existingUser) {
        this.loggerService.warn({
          msg: 'Пользователь не найден при входе',
          data: { email: dto.email },
        });
        throw new NotFoundException('Пользователь не найден');
      }

      this.loggerService.debug({
        msg: 'Пользователь найден',
        data: { userId: existingUser.id, email: existingUser.email },
      });

      const metadata = getSessionMetadata(req, userAgent);

      this.loggerService.debug({
        msg: 'Сохранение сессии',
        data: {
          userId: existingUser.id,
          metadata,
        },
      });

      await saveSession(req, existingUser, metadata);

      this.loggerService.info({
        msg: 'Успешный вход в систему',
        data: { userId: existingUser.id, email: existingUser.email },
      });

      return existingUser;
    } catch (error) {
      this.loggerService.error({
        msg: 'Ошибка при входе в систему',
        data: { email: dto.email },
        error,
      });
      throw error;
    }
  }
}

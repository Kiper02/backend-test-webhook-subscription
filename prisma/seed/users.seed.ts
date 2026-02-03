import { hash } from 'argon2';
import { users } from './consts/users.const';
import { prisma } from './prisma-client';
import { NotFoundException } from '@nestjs/common';

export default async function usersSeed() {
  try {
    console.log('Начало сидирования пользователей');

    await Promise.all(
      users.map(async user => {
        const existingUser = await prisma.user.findUnique({
          where: {
            email: user.email,
          },
        });

        if (existingUser) {
          return null;
        }

        const existingSubscription = await prisma.subscription.findUnique({
          where: {
            name: 'FREE',
          },
        });

        if (!existingSubscription) {
          throw new NotFoundException('Не удалось получить бесплатную подписку');
        }

        const userData = await prisma.user.create({
          data: {
            ...user,
            password: await hash(user.password),
          },
        });

        let currentPeriodEnd: Date | undefined = undefined;

        if (existingSubscription.name !== 'FREE' && existingSubscription.duration) {
          const periodEnd = new Date();
          periodEnd.setDate(periodEnd.getDate() + existingSubscription.duration);
          currentPeriodEnd = periodEnd;
        }

        await prisma.userSubscription.create({
          data: {
            userId: userData.id,
            subscriptionId: existingSubscription.id,
            status: 'ACTIVE',
            currentPeriodEnd: currentPeriodEnd,
          },
        });
      })
    );

    console.log('Сидирование пользователей завершено');
  } catch (error) {
    console.log('Ошибка при сидировании пользователей', error);
    throw error;
  }
}

import { prisma } from './prisma-client';
import { subscriptions } from './consts/subscriptions.const';

export default async function subscriptionsSeed() {
  try {
    console.log('Начало сидирования подписок');

    await Promise.all(
      subscriptions.map(async subscription => {
        const existingSubscription = await prisma.subscription.findUnique({
          where: {
            name: subscription.name,
          },
        });

        if (existingSubscription) {
          return null;
        }
        await prisma.subscription.create({
          data: subscription,
        });
      })
    );

    console.log('Сидирование подписок завершено');
  } catch (error) {
    console.log('Ошибка при сидировании подписок', error);
  }
}

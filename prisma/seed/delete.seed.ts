import { prisma } from './prisma-client';

export default async function deleteSeed() {
  try {
    console.log('Начала очистки базы данных');

    await prisma.userSubscription.deleteMany();
    await prisma.subscription.deleteMany();
    await prisma.user.deleteMany();

    console.log('Очистка базы данных завершена');
  } catch (_error) {
    console.log('Ошибка при очистке базы данных');
  }
}

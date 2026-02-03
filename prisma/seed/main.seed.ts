import 'dotenv/config';
import deleteSeed from './delete.seed';
import { prisma } from './prisma-client';
import usersSeed from './users.seed';
import subscriptionsSeed from './subscriptions.seed';

async function mainSeed() {
  console.log('Начало сидирования базы данных...');

  await deleteSeed();
  await subscriptionsSeed();
  await usersSeed();

  console.log('Сидирование завершено успешно!');
}

mainSeed()
  .catch(e => {
    console.error('Ошибка сидирования:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

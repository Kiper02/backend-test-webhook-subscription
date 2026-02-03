interface ISubscription {
  name: string;
  price: number;
  duration: number | undefined;
  features: string[];
  externalId?: string;
}

export const subscriptions: ISubscription[] = [
  {
    name: 'FREE',
    price: 0,
    duration: undefined,
    features: ['Базовые функции'],
  },
  {
    name: 'MONTHLY',
    price: 1.0,
    duration: 30,
    features: ['Все функции', 'Поддержка'],
    externalId: 'price_1SwPbHRxiWYDX95ylTMngzrY',
  },
  {
    name: 'YEARLY',
    price: 2.0,
    duration: 365,
    features: ['Все функции', 'Поддержка', 'Приоритет'],
    externalId: 'price_1SwPbURxiWYDX95yMXuwLrMZ',
  },
];

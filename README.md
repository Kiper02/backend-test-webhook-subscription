# Тестовое задание: Надежный webhook платежа и подписка

## Часть 1. Схема данных и уникальности

### Таблица `users`
**Поля:**
- `id` (UUID, PRIMARY KEY) - уникальный идентификатор пользователя
- `email` (string, UNIQUE) - уникальный email для входа, предотвращает дубликаты пользователей
- `password` (string) - хэшированный пароль
- `external_id` (string, NULLABLE) - Stripe Customer ID для связи с платежной системой
- `created_at`, `updated_at` - временные метки

**Индексы:**
- `email` - для быстрого поиска по email (уникальность)
- `external_id` - для быстрого поиска пользователя по Stripe Customer ID

### Таблица `subscriptions`
**Поля:**
- `id` (UUID, PRIMARY KEY) - уникальный идентификатор плана подписки
- `name` (string, UNIQUE) - название плана (MONTHLY, YEARLY, FREE), уникальное для предотвращения дублей
- `price` (float) - стоимость подписки
- `duration` (int, NULLABLE) - продолжительность в днях
- `features` (string[]) - массив доступных функций
- `external_id` (string, NULLABLE, UNIQUE) - Stripe Price ID, уникальный для связи с Stripe

### Таблица `user_subscriptions`
**Поля:**
- `id` (UUID, PRIMARY KEY) - уникальный идентификатор подписки пользователя
- `user_id` (FK → users.id) - ссылка на пользователя
- `subscription_id` (FK → subscriptions.id, NULLABLE) - ссылка на план подписки
- `status` (Enum: ACTIVE, CANCELED, EXPIRED, PAST_DUE) - текущий статус подписки
- `current_period_end` (datetime, NULLABLE) - дата окончания текущего периода
- `external_id` (string, NULLABLE, UNIQUE) - Stripe Subscription ID, уникальный для связи с Stripe
- `created_at`, `updated_at` - временные метки

**Индексы:**
- `(user_id, status)` - составной индекс для быстрого поиска активных подписок пользователя
- `current_period_end` - для крон-джобов проверки истекших подписок
- `external_id` - для быстрого поиска по Stripe Subscription ID

### Таблица `payments`
**Поля:**
- `id` (UUID, PRIMARY KEY) - уникальный идентификатор платежа
- `external_payment_id` (string, UNIQUE) - Stripe Payment Intent ID, уникальный для идемпотентности
- `user_id` (FK → users.id) - ссылка на пользователя
- `subscription_id` (FK → user_subscriptions.id, NULLABLE) - ссылка на подписку
- `amount` (float) - сумма платежа
- `currency` (string, default: "USD") - валюта платежа
- `status` (Enum: PENDING, COMPLETED, FAILED, REFUNDED) - статус платежа
- `payload` (JSON, NULLABLE) - полный payload вебхука для дебага
- `created_at` - временная метка создания

**Индексы:**
- `external_payment_id` - для быстрой проверки дубликатов платежей (идемпотентность)
- `user_id` - для поиска платежей пользователя
- `(status, created_at)` - для аналитики и отчетности

### Таблица `webhook_events`
**Поля:**
- `id` (UUID, PRIMARY KEY) - уникальный идентификатор записи
- `event_id` (string, UNIQUE) - Stripe Event ID, уникальный для дедупликации
- `type` (string) - тип события Stripe
- `payload` (JSON) - полный payload события для дебага
- `processed` (boolean, default: false) - флаг обработки события
- `attempts` (int, default: 0) - количество попыток обработки
- `error` (string, NULLABLE) - ошибка обработки (если была)
- `requires_manual_review` (boolean, NULLABLE) - флаг для ручной обработки
- `received_at`, `processed_at` - временные метки
- `created_at`, `updated_at` - временные метки

**Индексы:**
- `(event_id, processed)` - для быстрой проверки дубликатов
- `(type, processed, received_at)` - для обработки событий по типам
- `(processed, attempts)` - для ретраев неудачных обработок

---

## Часть 2. Пошаговая логика обработчика webhook

### Псевдокод обработчика `handleStripeWebhook`:

```javascript
1. ВАЛИДАЦИЯ ВХОДА:
   - Проверить наличие заголовка stripe-signature
   - Проверить что payload не пустой

2. ПРОВЕРКА ПОДПИСИ:
   - Получить webhook_secret из конфигурации
   - Вызвать stripe.webhooks.constructEvent(payload, signature, secret)
   - Если ошибка → вернуть 400 Bad Request

3. ЛОГИРОВАНИЕ ПОЛУЧЕНИЯ:
   - Записать в лог: event_id, type, timestamp

4. ДЕДУПЛИКАЦИЯ:
   - Найти запись в webhook_events по event_id
   - Если запись существует И processed = true → вернуть 200 OK (уже обработано)
   - Если запись существует И processed = false → увеличить attempts

5. ТРАНЗАКЦИЯ (ACID):
   - Начать транзакцию БД
   - Сохранить вебхук в webhook_events с processed = false

6. ОБРАБОТКА ПО ТИПУ СОБЫТИЯ:
   SWITCH event.type:
     CASE 'checkout.session.completed':
       ОБРАБОТКА НОВОЙ ПОДПИСКИ:
        1. Извлечь session из event.data.object
        2. Проверить обязательные поля: customer, metadata, payment_intent
        3. ПОИСК ПОЛЬЗОВАТЕЛЯ (цепочка fallback):
           - По userId из metadata
           - По userEmail из metadata
           - По externalPaymentId (ищем платеж → находим пользователя)
           - По customer_email из сессии
           - По externalId (Stripe Customer ID)
        4. Если пользователь не найден:
           - Пометить requires_manual_review = true
           - Вернуть 200 OK (не ретраить)
        5. ПОЛУЧЕНИЕ ПЛАНА ПОДПИСКИ:
           - Найти subscription по subscriptionPlanName из metadata
           - Если не найден → вернуть 404 Not Found
        6. ПРОВЕРКА СУММЫ:
           - Сравнить amount_total из сессии с price плана
           - Если разница > 0.01 → пометить для manual review, вернуть 200
        7. ПРОВЕРКА ОПОЗДАВШЕГО ВЕБХУКА:
           - Если session.created старше 72 часов → дополнительная проверка
           - Если старше 168 часов → manual review
        8. СОЗДАНИЕ ПОДПИСКИ:
           - Найти существующую активную ПЛАТНУЮ подписку пользователя
           - Если есть → обновить статус на CANCELED
           - Создать новую user_subscription со status=ACTIVE
           - Рассчитать current_period_end по типу плана
        9. СОЗДАНИЕ ПЛАТЕЖА:
           - Создать payment с external_payment_id = payment_intent
           - status=COMPLETED, сохранить payload для дебага
        10. ОБНОВЛЕНИЕ ПОЛЬЗОВАТЕЛЯ:
            - Если у пользователя нет external_id → сохранить customer_id

     CASE 'invoice.paid':
       ОБРАБОТКА ПРОДЛЕНИЯ ПОДПИСКИ:
        1. Извлечь invoice из event.data.object
        2. Найти user_subscription по subscription из invoice
        3. Проверить дубликат платежа по payment_intent
        4. Создать запись payment
        5. Обновить current_period_end подписки

     CASE 'customer.subscription.updated':
       СИНХРОНИЗАЦИЯ СТАТУСА:
        1. Найти подписку по external_id
        2. Обновить status и current_period_end

     CASE 'customer.subscription.deleted':
       ОТМЕНА ПОДПИСКИ:
        1. Найти подписку по external_id
        2. Обновить status = CANCELED

7. КОММИТ ТРАНЗАКЦИИ:
   - Обновить webhook_events: processed = true, processed_at = now()
   - Зафиксировать транзакцию

8. ВОЗВРАТ РЕЗУЛЬТАТА:
   - Успех → 200 OK с {success: true, event_id: ...}
   - Если ошибка ВНУТРИ транзакции → откат транзакции

9. ОБРАБОТКА ОШИБОК:
   - 400 Bad Request: невалидная подпись, отсутствуют обязательные поля
   - 404 Not Found: план подписки не найден, пользователь не найден
   - 409 Conflict: конфликтующие операции (редко)
   - 500 Internal Server Error: непредвиденные ошибки сервера, ошибки БД
   - 200 OK с флагами для manual review: пользователь не найден, сумма не совпадает, поздний вебхук
```

## Почему такие статусы:

  200 OK: Успешная обработка или уже обработанный вебхук (идемпотентность)

  400 Bad Request: Клиентские ошибки (невалидная подпись, отсутствуют поля)

  404 Not Found: Ресурсы не найдены (план подписки, пользователь)

  500 Internal Server Error: Серверные ошибки (БД, сеть, Stripe API)

  200 OK с флагами: Для edge cases, где не хотим ретрай от Stripe


---

## Часть 3. Edge Cases

### 1. Webhook пришел дважды

**Решение:** Идемпотентность через external_payment_id и event_id

- Проверяем существующий payment по external_payment_id
- Проверяем processed вебхук по event_id
- Если уже обработано → возвращаем 200 OK без действий

### 2. Webhook пришел раньше создания user

**Решение:** Цепочка fallback поиска + retry механизм

- Ищем пользователя по userId из metadata
- Если не найден → ждем 2 секунды → повторный поиск
- Если все еще не найден → помечаем requires_manual_review = true
- Возвращаем 200 OK (не ретраить)

### 3. Webhook пришел без email, но есть externalPaymentId

**Решение:** Поиск через Stripe API

- Получаем payment_intent из Stripe API
- Извлекаем customer_id из payment_intent
- Ищем пользователя по external_id = customer_id
- Если не найден → запрашиваем customer из Stripe → ищем по email

### 4. Webhook пришел с другой суммой, чем план

**Решение:** Security check + manual review

- Сравниваем amount_total из сессии с price плана
- Допустимая погрешность: 0.01 (округление валют)
- Если разница > 0.01 → security alert в логах
- Помечаем requires_manual_review = true
- Возвращаем 200 OK (не активируем подписку)

### 5. Webhook пришел через неделю

**Решение:** Пропустил этот кейс. На данный момент обрабатывается так же как и остальные хуки.


### 6. Сервер упал после записи payment, но до subscription

**Решение:** Транзакции + reconciliation job

- Все операции в одной транзакции: либо все успешно, либо откат
- Если сервер упал → транзакция не коммитится
- Добавляем reconciliation job (каждые 5 минут):
  - Находит payments без subscription
  - Пытается создать subscription
  - Логирует ошибки для manual review

---

## Часть 4. Debuggability и наблюдаемость

Обязательные поля для логирования:

### 1. При получении вебхука

- event_id, type, received_at
- signature (первые 8 символов для безопасности)

### 2. При обработке checkout.session.completed

- session_id, customer_id, payment_intent
- metadata (userId, subscriptionPlanName, userEmail)
- amount_total, currency
- session.created (для проверки задержки)

### 3. При поиске пользователя

- Все использованные стратегии поиска
- Результат каждой стратегии
- Итоговый user_id (если найден)

### 4. При создании/обновлении ресурсов

- payment_id, external_payment_id
- subscription_id, status, current_period_end
- user_id, plan_name, price

### 5. При ошибках

- Полный stack trace
- Контекстные данные (session, user, subscription)
- Тип ошибки (валидация, БД, Stripe API)
- Флаг requires_manual_review
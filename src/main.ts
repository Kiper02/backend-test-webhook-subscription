import { NestFactory } from '@nestjs/core';
import { CoreModule } from './core/core.module';
import { ConfigService } from '@nestjs/config';
import * as cookieParser from 'cookie-parser';
import * as expressSession from 'express-session';
import { RedisStore } from 'connect-redis';
import { msUtil } from './shared/utils/ms.util';
import { parseBooleanUtil } from './shared/utils/parse-boolean.util';
import { RedisService } from './core/redis/redis.service';
import * as bodyParser from 'body-parser';

async function bootstrap() {
  const app = await NestFactory.create(CoreModule, {
    bodyParser: false,
  });
  const config = app.get(ConfigService);

  const redis = app.get(RedisService);

  app.use(
    '/api/webhooks/stripe',
    bodyParser.raw({
      type: 'application/json',
      limit: '10mb',
    })
  );

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  });

  app.use(cookieParser(config.getOrThrow<string>('COOKIE_SECRET')));

  app.use(
    expressSession({
      secret: config.getOrThrow<string>('SESSION_SECRET'),
      name: config.getOrThrow<string>('SESSION_NAME'),
      resave: false,
      saveUninitialized: true,
      cookie: {
        domain: config.getOrThrow<string>('SESSION_DOMAIN'),
        maxAge: msUtil(config.getOrThrow<string>('SESSION_MAX_AGE')),
        httpOnly: parseBooleanUtil(config.getOrThrow<string>('SESSION_HTTP_ONLY')),
        secure: parseBooleanUtil(config.getOrThrow<string>('SESSION_SECURE')),
        sameSite: 'lax',
      },
      store: new RedisStore({
        client: redis,
        prefix: config.getOrThrow<string>('SESSION_FOLDER'),
      }),
    })
  );

  await app.listen(config.getOrThrow<string>('APPLICATION_PORT'));
}
bootstrap();

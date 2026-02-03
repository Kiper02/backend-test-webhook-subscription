import { Injectable } from '@nestjs/common';
import pino from 'pino';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import { AsyncLocalStorage } from 'async_hooks';

interface ILogData {
  msg: string;
  data?: any;
  error?: any;
}

const logsDirectory = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logsDirectory)) {
  fs.mkdirSync(logsDirectory, { recursive: true });
}

export const asyncLocalStorage = new AsyncLocalStorage<{ requestId: string }>();

const serializers = {
  headers(headers: Record<string, string>) {
    const safe = { ...headers };
    if (safe.authorization) safe.authorization = 'Bearer ***';
    if (safe.cookie) safe.cookie = '***';
    return safe;
  },
  body(body: any) {
    if (!body || typeof body !== 'object') return body;
    const sensitiveFields = ['password', 'token'];
    const safe = { ...body };
    sensitiveFields.forEach(field => {
      if (safe[field]) safe[field] = '***';
    });
    return safe;
  },
  err: pino.stdSerializers.err,
};

const setupStderrInterceptor = () => {
  const originalStdErrWrite = process.stderr.write;

  process.stderr.write = (buffer: string | Uint8Array, ...args: any[]): boolean => {
    const str = buffer.toString();

    if (str.includes('exceed the column limit') || str.includes('column limit of 257')) {
      return true;
    }

    return originalStdErrWrite.call(process.stderr, buffer, ...args);
  };

  return () => {
    process.stderr.write = originalStdErrWrite;
  };
};

const setupConsoleErrorInterceptor = () => {
  const originalConsoleError = console.error;

  console.error = (...args: any[]): void => {
    const errorString = args
      .map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg)))
      .join(' ');

    if (
      errorString.includes('exceed the column limit') ||
      errorString.includes('column limit of 257')
    ) {
      return;
    }

    originalConsoleError.apply(console, args);
  };

  return () => {
    console.error = originalConsoleError;
  };
};

let cleanupStderr: () => void;
let cleanupConsoleError: () => void;

export const initErrorInterceptors = () => {
  if (!cleanupStderr) {
    cleanupStderr = setupStderrInterceptor();
  }
  if (!cleanupConsoleError) {
    cleanupConsoleError = setupConsoleErrorInterceptor();
  }
};

export const cleanupErrorInterceptors = () => {
  if (cleanupStderr) cleanupStderr();
  if (cleanupConsoleError) cleanupConsoleError();
};

initErrorInterceptors();

@Injectable()
export class LoggerService {
  private readonly logger: pino.Logger;

  constructor(private configService: ConfigService) {
    this.logger = this.createLogger();
  }

  private createLogger(): pino.Logger {
    const serviceName = this.configService.get('SERVICE_NAME') || 'nestjs-app';
    const localName = this.configService.get('APP_NAME') || 'local';

    const pinoSettings: pino.LoggerOptions = {
      level: this.configService.get('LOG_LEVEL') || 'debug',
      base: {
        service: `${serviceName}(${localName})`,
      },
      timestamp: pino.stdTimeFunctions.isoTime,
      errorKey: 'error',
      serializers,
      mixin: () => {
        const store = asyncLocalStorage.getStore();
        return { requestId: store?.requestId || 'unknown-request-id' };
      },
    };

    const isProduction = this.configService.get('NODE_ENV') === 'production';
    const targets: any[] = [
      {
        target: 'pino-pretty',
        level: 'debug',
        options: {
          colorize: !isProduction,
          translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
          singleLine: false,
          hideObject: false,
        },
      },
      {
        level: 'debug',
        target: 'pino-roll',
        options: {
          file: path.join(logsDirectory, 'app.log'),
          dateFormat: 'yyyy-MM-dd',
          size: '10m',
          frequency: 'daily',
          mkdir: true,
          limit: {
            count: 30,
            removeOtherLogFiles: true,
          },
        },
      },
      {
        level: 'error',
        target: 'pino-roll',
        options: {
          file: path.join(logsDirectory, 'app-error.log'),
          dateFormat: 'yyyy-MM-dd',
          size: '10m',
          frequency: 'daily',
          mkdir: true,
          limit: {
            count: 30,
            removeOtherLogFiles: true,
          },
        },
      },
    ];

    const axiomDataset = this.configService.get('AXIOM_DATASET');
    const axiomToken = this.configService.get('AXIOM_TOKEN');

    if (axiomDataset && axiomToken) {
      const disableAxiomInDevelopment = this.configService.get('DISABLE_AXIOM_IN_DEV') !== 'false';

      if (isProduction || !disableAxiomInDevelopment) {
        targets.push({
          target: '@axiomhq/pino',
          level: 'info',
          options: {
            dataset: axiomDataset,
            token: axiomToken,
          },
        });
      }
    }

    const transport = pino.transport({
      targets,
    });

    transport.on('error', () => {});

    return pino(pinoSettings, transport);
  }

  private truncateLogData(data: any): any {
    if (!data || typeof data !== 'object') return data;

    const MAX_FIELDS = 200;
    const keys = Object.keys(data);

    if (keys.length <= MAX_FIELDS) return data;

    const truncated: any = {};

    keys.slice(0, MAX_FIELDS).forEach(key => {
      const value = data[key];

      if (key === 'error' && value && typeof value === 'object') {
        truncated[key] = {
          message: value.message,
          name: value.name,
          stack: value.stack,
          code: value.code,
          _truncated: true,
        };
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nestedKeys = Object.keys(value);
        if (nestedKeys.length > 5) {
          truncated[key] = {
            _truncated: true,
            _originalKeys: nestedKeys.length,
            ...Object.fromEntries(nestedKeys.slice(0, 5).map(k => [k, value[k]])),
          };
        } else {
          truncated[key] = value;
        }
      } else {
        truncated[key] = value;
      }
    });

    if (keys.length > MAX_FIELDS) {
      truncated._logTruncated = true;
      truncated._originalFieldCount = keys.length;
      truncated._truncatedFieldCount = keys.length - MAX_FIELDS;
    }

    return truncated;
  }

  debug(data: ILogData) {
    const logData = this.truncateLogData({ ...data.data, error: data.error });
    this.logger.debug(logData, data.msg);
  }

  info(data: ILogData): void {
    const logData = this.truncateLogData({ ...data.data, error: data.error });
    this.logger.info(logData, data.msg);
  }

  warn(data: ILogData) {
    const logData = this.truncateLogData({ ...data.data, error: data.error });
    this.logger.warn(logData, data.msg);
  }

  error(data: ILogData) {
    const logData = this.truncateLogData({ ...data.data, error: data.error });
    this.logger.error(logData, data.msg);
  }

  fatal(data: ILogData) {
    const logData = this.truncateLogData({ ...data.data, error: data.error });
    this.logger.fatal(logData, data.msg);
  }
}

import 'reflect-metadata';
import { config } from './config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import cookieParser from 'cookie-parser';
import type { ServerOptions } from 'socket.io';
import { AppModule } from './app.module';
import { ErrorsFilter } from './common/errors.filter';
import { createRedis } from './common/redis';

/** Socket.IO with the Redis adapter, so more API instances can be added later. */
class RedisIoAdapter extends IoAdapter {
  private adapter?: ReturnType<typeof createAdapter>;
  async connect() {
    const pub = createRedis();
    const sub = pub.duplicate();
    this.adapter = createAdapter(pub, sub, { key: `${config.redisPrefix}socket.io` });
  }
  createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, { ...options, path: '/socket.io', transports: ['websocket', 'polling'] } as ServerOptions);
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'warn', 'error'] });
  // nginx → web (Next) → api all live on private addresses: skip them to find the real client IP for rate limits
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(cookieParser());
  // API answers are live data: no browser, proxy or CDN may cache them (images override this).
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // CSV imports and profile pictures are bigger than the 100 KB default
  app.useBodyParser('json', { limit: '3mb' });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ErrorsFilter());
  app.enableCors({ origin: config.webOrigin, credentials: true });
  const io = new RedisIoAdapter(app);
  await io.connect();
  app.useWebSocketAdapter(io);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  new Logger('Bootstrap').log(`API listening on :${config.port}`);
}
bootstrap();

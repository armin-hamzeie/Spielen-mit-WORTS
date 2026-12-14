import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import type Redis from 'ioredis';
import { createDb, DB, runMigrations } from '../db/db';
import { createRedis, REDIS } from './redis';

const { pool, db } = createDb();

@Global()
@Module({
  providers: [
    {
      provide: DB,
      useFactory: async () => {
        await runMigrations(db);
        return db;
      },
    },
    { provide: REDIS, useFactory: () => createRedis() },
  ],
  exports: [DB, REDIS],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onApplicationShutdown() {
    await pool.end().catch(() => undefined);
    this.redis.disconnect();
  }
}

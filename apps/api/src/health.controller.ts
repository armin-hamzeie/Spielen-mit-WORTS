import { Controller, Get, Inject } from '@nestjs/common';
import type Redis from 'ioredis';
import { sql } from 'drizzle-orm';
import { REDIS } from './common/redis';
import { DB, Db } from './db/db';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async health() {
    await this.db.execute(sql`select 1`);
    await this.redis.ping();
    return { ok: true, time: Date.now() };
  }
}

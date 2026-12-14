import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { randomBytes } from 'node:crypto';
import { REDIS } from '../common/redis';
import { config } from '../config';

/** Login sessions live only in Redis with a 10-day TTL. */
@Injectable()
export class SessionsService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async create(userId: string) {
    const token = randomBytes(32).toString('base64url');
    await this.redis
      .multi()
      .set(`sess:${token}`, userId, 'EX', config.sessionTtlSec)
      .sadd(`usess:${userId}`, token)
      .expire(`usess:${userId}`, config.sessionTtlSec)
      .exec();
    return token;
  }

  async resolve(token: string | undefined | null): Promise<string | null> {
    if (!token || token.length > 100) return null;
    return this.redis.get(`sess:${token}`);
  }

  async destroy(token: string) {
    const userId = await this.redis.get(`sess:${token}`);
    await this.redis.del(`sess:${token}`);
    if (userId) await this.redis.srem(`usess:${userId}`, token);
  }

  async destroyAllForUser(userId: string) {
    const tokens = await this.redis.smembers(`usess:${userId}`);
    const m = this.redis.multi();
    for (const t of tokens) m.del(`sess:${t}`);
    m.del(`usess:${userId}`);
    await m.exec();
  }
}

import Redis from 'ioredis';
import { config } from '../config';

export const REDIS = Symbol('REDIS');

export function createRedis() {
  return new Redis(config.redisUrl, { keyPrefix: config.redisPrefix, maxRetriesPerRequest: 3 });
}

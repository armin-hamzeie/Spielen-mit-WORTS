import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS } from '../common/redis';
import type { User } from '../db/schema';
import { RealtimeService } from './realtime.service';

export interface OnlineEntry {
  id: string;
  displayName: string;
  avatar: string;
  phone: string;
  since: number;
  roomId?: string | null;
}

/** Who is connected right now. Counts sockets per user so several tabs work. */
@Injectable()
export class PresenceService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly rt: RealtimeService,
  ) {}

  async connected(user: User) {
    const n = await this.redis.incr(`onlinecount:${user.id}`);
    await this.redis.expire(`onlinecount:${user.id}`, 86400);
    if (n === 1) {
      const entry: OnlineEntry = {
        id: user.id,
        displayName: user.displayName || 'بازیکن',
        avatar: user.avatar,
        phone: user.phone,
        since: Date.now(),
      };
      await this.redis.hset('online', user.id, JSON.stringify(entry));
      this.changed();
    }
  }

  async disconnected(userId: string) {
    const n = await this.redis.decr(`onlinecount:${userId}`);
    if (n <= 0) {
      await this.redis.multi().del(`onlinecount:${userId}`).hdel('online', userId).exec();
      this.changed();
      return true;
    }
    return false;
  }

  async isOnline(userId: string) {
    return (await this.redis.hexists('online', userId)) === 1;
  }

  async onlineSet(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const vals = await this.redis.hmget('online', ...ids);
    return new Set(ids.filter((_, i) => vals[i]));
  }

  async list(): Promise<OnlineEntry[]> {
    const all = await this.redis.hvals('online');
    const entries = all.map((v) => JSON.parse(v) as OnlineEntry);
    if (entries.length) {
      const rooms = await this.redis.mget(...entries.map((e) => `userroom:${e.id}`));
      entries.forEach((e, i) => (e.roomId = rooms[i]));
    }
    return entries.sort((a, b) => a.since - b.since);
  }

  /** Clears stale presence after a restart (no sockets survive one). */
  async reset() {
    const keys = await this.redis.hkeys('online');
    const m = this.redis.multi().del('online');
    for (const k of keys) m.del(`onlinecount:${k}`);
    await m.exec();
  }

  private timer: NodeJS.Timeout | null = null;
  /** Throttled push of the online list to the admin panel. */
  changed() {
    if (this.timer) return;
    this.timer = setTimeout(async () => {
      this.timer = null;
      this.rt.toAdmins('admin:online', await this.list());
    }, 300);
  }
}

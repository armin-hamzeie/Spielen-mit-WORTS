import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DB, Db } from '../db/db';
import { User, users } from '../db/schema';
import { config } from '../config';

export interface PublicUser {
  id: string;
  displayName: string;
  avatar: string;
}

export function toPublic(u: Pick<User, 'id' | 'displayName' | 'avatar'>): PublicUser {
  return { id: u.id, displayName: u.displayName || 'بازیکن', avatar: u.avatar };
}

export function isAdmin(u: Pick<User, 'phone'>) {
  return !!config.adminPhone && u.phone === config.adminPhone;
}

/** Returns a reason string when the user may not use the app right now. */
export function blockedReason(u: User): string | null {
  if (u.status === 'BANNED') return 'BANNED';
  if (u.status === 'SUSPENDED' && (!u.suspendedUntil || u.suspendedUntil > new Date())) return 'SUSPENDED';
  return null;
}

@Injectable()
export class UsersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async byId(id: string) {
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    return u ?? null;
  }

  async byPhone(phone: string) {
    const [u] = await this.db.select().from(users).where(eq(users.phone, phone));
    return u ?? null;
  }

  async byIds(ids: string[]) {
    if (!ids.length) return [];
    return this.db.select().from(users).where(inArray(users.id, ids));
  }

  async findOrCreate(phone: string) {
    const existing = await this.byPhone(phone);
    if (existing) return existing;
    const seed = Math.random().toString(36).slice(2, 10);
    const [u] = await this.db
      .insert(users)
      .values({ phone, avatar: `adventurer:${seed}` })
      .onConflictDoNothing()
      .returning();
    return u ?? (await this.byPhone(phone))!;
  }

  async update(id: string, patch: Partial<User>) {
    const [u] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    return u;
  }

  async touch(id: string) {
    await this.db.update(users).set({ lastSeenAt: sql`now()` }).where(eq(users.id, id));
  }
}

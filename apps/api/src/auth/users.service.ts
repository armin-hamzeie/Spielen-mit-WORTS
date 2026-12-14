import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { DB, Db } from '../db/db';
import { avatarImages, User, users } from '../db/schema';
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

/** Main admin or a content editor the main admin promoted. */
export function canEditContent(u: Pick<User, 'phone' | 'isEditor'>) {
  return isAdmin(u) || u.isEditor;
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

  /** True when the uploaded picture (32-hex id) belongs to this user. */
  async ownsPhoto(userId: string, hex: string) {
    const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    const [row] = await this.db.select({ id: avatarImages.id }).from(avatarImages).where(and(eq(avatarImages.id, id), eq(avatarImages.userId, userId)));
    return !!row;
  }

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
    if (existing) return existing.friendCode ? existing : this.ensureFriendCode(existing);
    const seed = Math.random().toString(36).slice(2, 10);
    const [u] = await this.db
      .insert(users)
      .values({ phone, avatar: `adventurer:${seed}` })
      .onConflictDoNothing()
      .returning();
    const created = u ?? (await this.byPhone(phone))!;
    return created.friendCode ? created : this.ensureFriendCode(created);
  }

  /** Gives the user a unique 6-digit friend code if they have none yet. */
  async ensureFriendCode(u: User): Promise<User> {
    if (u.friendCode) return u;
    for (let i = 0; i < 20; i++) {
      const code = String(randomInt(100000, 1000000));
      try {
        const [row] = await this.db
          .update(users)
          .set({ friendCode: code })
          .where(sql`${users.id} = ${u.id} and ${users.friendCode} is null`)
          .returning();
        return row ?? (await this.byId(u.id))!;
      } catch (e) {
        // unique violation: another user has this code, try a new one
        if ((e as { code?: string }).code !== '23505' && (e as { cause?: { code?: string } }).cause?.code !== '23505') throw e;
      }
    }
    throw new Error('could not allocate a friend code');
  }

  /** Backfills friend codes for accounts created before friends existed. */
  async backfillFriendCodes() {
    const rows = await this.db.select().from(users).where(isNull(users.friendCode));
    for (const u of rows) await this.ensureFriendCode(u);
    return rows.length;
  }

  async byFriendCode(code: string) {
    const [u] = await this.db.select().from(users).where(eq(users.friendCode, code));
    return u ?? null;
  }

  async update(id: string, patch: Partial<User>) {
    const [u] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    return u;
  }

  async touch(id: string) {
    await this.db.update(users).set({ lastSeenAt: sql`now()` }).where(eq(users.id, id));
  }
}

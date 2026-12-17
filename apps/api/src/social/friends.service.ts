import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { and, desc, eq, or } from 'drizzle-orm';
import type Redis from 'ioredis';
import { REDIS } from '../common/redis';
import { blockedReason, toPublic, UsersService } from '../auth/users.service';
import { DB, Db } from '../db/db';
import { friendRequests, friendships, User, users } from '../db/schema';
import { GameService } from '../game/game.service';
import { PresenceService } from '../game/presence.service';
import { RealtimeService } from '../game/realtime.service';
import { ChatService } from './chat.service';
import { PushService } from './push.service';

const MODE_FA: Record<string, string> = { CLASSIC: 'کلاسیک', ARTICLE_BLITZ: 'آرتیکل', SPEED_RACE: 'مسابقه سرعت', MIX: 'ترکیبی' };

@Injectable()
export class FriendsService implements OnApplicationBootstrap {
  private readonly log = new Logger('Friends');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly usersSvc: UsersService,
    private readonly presence: PresenceService,
    private readonly rt: RealtimeService,
    private readonly push: PushService,
    private readonly chat: ChatService,
    private readonly game: GameService,
  ) {}

  async onApplicationBootstrap() {
    const n = await this.usersSvc.backfillFriendCodes();
    if (n) this.log.log(`assigned friend codes to ${n} existing users`);
  }

  async list(userId: string) {
    const rows = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, xp: users.xp, lastSeenAt: users.lastSeenAt, since: friendships.createdAt })
      .from(friendships)
      .innerJoin(users, eq(users.id, friendships.friendId))
      .where(eq(friendships.userId, userId))
      .orderBy(desc(friendships.createdAt));
    const online = await this.presence.onlineSet(rows.map((r) => r.id));
    const rooms = rows.length ? await this.redis.mget(...rows.map((r) => `userroom:${r.id}`)) : [];
    return rows
      .map((r, i) => ({
        id: r.id,
        displayName: r.displayName || 'بازیکن',
        avatar: r.avatar,
        xp: r.xp,
        online: online.has(r.id),
        inGame: !!rooms[i],
        lastSeenAt: r.lastSeenAt.toISOString(),
      }))
      .sort((a, b) => Number(b.online) - Number(a.online));
  }

  /** Adds a friend by their 6-digit code. Friendship is mutual. */
  async add(me: User, code: string) {
    const key = `friendtry:${me.id}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 3600);
    if (n > 30) throw new HttpException({ message: 'تلاش زیاد. کمی بعد دوباره امتحان کنید.' }, HttpStatus.TOO_MANY_REQUESTS);

    const other = await this.usersSvc.byFriendCode(code);
    if (!other || other.status === 'BANNED') throw new NotFoundException({ message: 'کاربری با این کد پیدا نشد', code: 'BAD_CODE' });
    if (other.id === me.id) throw new BadRequestException({ message: 'این کد خودتان است', code: 'SELF' });
    if (await this.chat.areFriends(me.id, other.id)) throw new ConflictException({ message: 'این کاربر از قبل در لیست دوستان شماست', code: 'ALREADY' });

    await this.db
      .insert(friendships)
      .values([
        { userId: me.id, friendId: other.id },
        { userId: other.id, friendId: me.id },
      ])
      .onConflictDoNothing();
    const mePub = toPublic(me);
    this.rt.toUser(other.id, 'friend:added', { user: mePub });
    if (!(await this.presence.isOnline(other.id))) {
      this.push.send([other.id], { title: 'دوست جدید', body: `${mePub.displayName} شما را به دوستانش اضافه کرد`, url: '/friends', tag: 'friend' });
    }
    return { user: { ...toPublic(other), online: await this.presence.isOnline(other.id) } };
  }

  private async pushIfOffline(userId: string, title: string, body: string, tag: string) {
    if (!(await this.presence.isOnline(userId))) this.push.send([userId], { title, body, url: '/friends', tag });
  }

  private async makeFriends(a: string, b: string) {
    await this.db
      .insert(friendships)
      .values([
        { userId: a, friendId: b },
        { userId: b, friendId: a },
      ])
      .onConflictDoNothing();
    await this.db
      .delete(friendRequests)
      .where(or(and(eq(friendRequests.fromId, a), eq(friendRequests.toId, b)), and(eq(friendRequests.fromId, b), eq(friendRequests.toId, a))));
  }

  /** Friend request to someone met in a game room. If they already asked us, it is accepted right away. */
  async request(me: User, toId: string) {
    if (toId === me.id) throw new BadRequestException({ message: 'این خودتان هستید', code: 'SELF' });
    const key = `friendreq:${me.id}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 3600);
    if (n > 40) throw new HttpException({ message: 'درخواست زیاد. کمی بعد دوباره امتحان کنید.' }, HttpStatus.TOO_MANY_REQUESTS);
    const [other] = await this.usersSvc.byIds([toId]);
    if (!other || other.status === 'BANNED') throw new NotFoundException({ message: 'کاربر پیدا نشد' });
    if (await this.chat.areFriends(me.id, toId)) return { status: 'FRIENDS' as const };
    const mePub = toPublic(me);
    const [reverse] = await this.db.select().from(friendRequests).where(and(eq(friendRequests.fromId, toId), eq(friendRequests.toId, me.id)));
    if (reverse) {
      await this.makeFriends(me.id, toId);
      this.rt.toUser(toId, 'friend:added', { user: mePub });
      await this.pushIfOffline(toId, 'دوست جدید 🤝', `${mePub.displayName} درخواست دوستی شما را پذیرفت`, 'friend');
      return { status: 'FRIENDS' as const };
    }
    const [inserted] = await this.db.insert(friendRequests).values({ fromId: me.id, toId }).onConflictDoNothing().returning();
    if (inserted) {
      this.rt.toUser(toId, 'friend:request', { from: mePub });
      if (!(await this.presence.isOnline(toId))) {
        this.push.send([toId], { title: 'درخواست دوستی', body: `${mePub.displayName} می‌خواهد با شما دوست شود`, url: '/friends', tag: `freq-${me.id}` });
      }
    }
    return { status: 'SENT' as const };
  }

  /** Relation of the viewer to some users, for the in-room player sheet. */
  async relations(meId: string, ids: string[]) {
    const out: Record<string, 'FRIENDS' | 'SENT' | 'RECEIVED' | 'NONE'> = {};
    for (const id of ids) {
      if (id === meId) continue;
      if (await this.chat.areFriends(meId, id)) out[id] = 'FRIENDS';
      else {
        const rows = await this.db
          .select()
          .from(friendRequests)
          .where(or(and(eq(friendRequests.fromId, meId), eq(friendRequests.toId, id)), and(eq(friendRequests.fromId, id), eq(friendRequests.toId, meId))));
        out[id] = rows.some((r) => r.fromId === meId) ? 'SENT' : rows.length ? 'RECEIVED' : 'NONE';
      }
    }
    return out;
  }

  async incoming(userId: string) {
    const rows = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, at: friendRequests.createdAt })
      .from(friendRequests)
      .innerJoin(users, eq(users.id, friendRequests.fromId))
      .where(eq(friendRequests.toId, userId))
      .orderBy(desc(friendRequests.createdAt));
    return rows.map((r) => ({ ...toPublic(r), at: r.at.toISOString() }));
  }

  async answer(me: User, fromId: string, accept: boolean) {
    const [req] = await this.db.select().from(friendRequests).where(and(eq(friendRequests.fromId, fromId), eq(friendRequests.toId, me.id)));
    if (!req) throw new NotFoundException({ message: 'این درخواست دیگر وجود ندارد' });
    if (accept) {
      await this.makeFriends(me.id, fromId);
      this.rt.toUser(fromId, 'friend:added', { user: toPublic(me) });
      await this.pushIfOffline(fromId, 'دوست جدید 🤝', `${toPublic(me).displayName} درخواست دوستی شما را پذیرفت`, 'friend');
    } else {
      await this.db.delete(friendRequests).where(and(eq(friendRequests.fromId, fromId), eq(friendRequests.toId, me.id)));
      // the request is cancelled: the sender can ask again later
      this.rt.toUser(fromId, 'friend:declined', { userId: me.id });
    }
    return { ok: true };
  }

  async remove(userId: string, friendId: string) {
    await this.db
      .delete(friendships)
      .where(or(and(eq(friendships.userId, userId), eq(friendships.friendId, friendId)), and(eq(friendships.userId, friendId), eq(friendships.friendId, userId))));
    this.rt.toUser(friendId, 'friend:removed', { userId });
    return { ok: true };
  }

  async openChat(userId: string, friendId: string) {
    if (!(await this.chat.areFriends(userId, friendId))) throw new ForbiddenException({ message: 'این کاربر در لیست دوستان شما نیست', code: 'NOT_FRIENDS' });
    return { conversationId: await this.chat.getOrCreateDirect(userId, friendId) };
  }

  /**
   * Invites friends to a waiting room. Invited users may join a private room without the code.
   * Online friends get an in-app invite; the others a push notification.
   */
  async invite(me: User, roomId: string, friendIds: string[]) {
    const room = await this.game.get(roomId);
    if (!room || room.kind !== 'MULTI' || room.status !== 'WAITING') throw new ConflictException({ message: 'دعوت فقط برای اتاقی که منتظر شروع است ممکن است', code: 'NOT_WAITING' });
    if (!room.players.some((p) => p.id === me.id && !p.left)) throw new ForbiddenException({ message: 'شما عضو این اتاق نیستید', code: 'NOT_MEMBER' });

    const ids = [...new Set(friendIds)].filter((id) => id !== me.id && !room.players.some((p) => p.id === id));
    const valid: string[] = [];
    for (const id of ids) if (await this.chat.areFriends(me.id, id)) valid.push(id);
    if (!valid.length) return { invited: [] };
    const targets = (await this.usersSvc.byIds(valid)).filter((u) => !blockedReason(u));
    if (!targets.length) return { invited: [] };

    await this.redis.sadd(`room:${roomId}:invited`, ...targets.map((t) => t.id));
    await this.redis.expire(`room:${roomId}:invited`, 86400);

    const from = toPublic(me);
    const invite = { roomId, roomName: room.name, level: room.level, mode: room.settings.mode, isPrivate: room.isPrivate, from, at: Date.now() };
    const online = await this.presence.onlineSet(targets.map((t) => t.id));
    for (const t of targets) this.rt.toUser(t.id, 'room:invite', invite);
    this.push.send(
      targets.filter((t) => !online.has(t.id)).map((t) => t.id),
      {
        title: `${from.displayName} شما را به بازی دعوت کرد`,
        body: `اتاق «${room.name}» · سطح ${room.level} · ${MODE_FA[room.settings.mode] ?? ''}`,
        url: `/room/${roomId}`,
        tag: `invite-${roomId}`,
      },
    );
    return { invited: targets.map((t) => t.id) };
  }
}

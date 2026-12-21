import { ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type Redis from 'ioredis';
import { REDIS } from '../common/redis';
import { DB, Db } from '../db/db';
import { conversationMembers, conversations, friendships, Message, messages, users } from '../db/schema';
import { PresenceService } from '../game/presence.service';
import { RealtimeService } from '../game/realtime.service';
import { PushService } from './push.service';

export const MAX_MESSAGE = 1000;
const PAGE = 50;

export interface ChatMember {
  id: string;
  displayName: string;
  avatar: string;
  lastReadId: number;
}

export interface PublicMessage {
  id: number;
  conversationId: string;
  senderId: string;
  body: string;
  deleted: boolean;
  /** written by the admin from the chats page */
  asAdmin: boolean;
  clientId: string | null;
  createdAt: string;
}

export function toPublicMessage(m: Message): PublicMessage {
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    body: m.deleted ? '' : m.body,
    deleted: m.deleted,
    asAdmin: m.asAdmin,
    clientId: m.clientId,
    createdAt: m.createdAt.toISOString(),
  };
}

export const directKey = (a: string, b: string) => [a, b].sort().join(':');

/** Room chats and private chats between friends: stored in Postgres, delivered over Socket.IO. */
@Injectable()
export class ChatService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly rt: RealtimeService,
    private readonly presence: PresenceService,
    private readonly push: PushService,
  ) {}

  // ───────────── conversations ─────────────

  /** One chat per multiplayer room; players are added as they join and stay members after it closes. */
  async addRoomMember(roomId: string, roomName: string, userId: string) {
    await this.db.insert(conversations).values({ kind: 'ROOM', roomId, title: roomName }).onConflictDoNothing();
    const [c] = await this.db.select({ id: conversations.id }).from(conversations).where(eq(conversations.roomId, roomId));
    await this.db.insert(conversationMembers).values({ conversationId: c.id, userId }).onConflictDoNothing();
    return c.id;
  }

  async roomConversationId(roomId: string) {
    const [c] = await this.db.select({ id: conversations.id }).from(conversations).where(eq(conversations.roomId, roomId));
    return c?.id ?? null;
  }

  async getOrCreateDirect(a: string, b: string) {
    const key = directKey(a, b);
    await this.db.insert(conversations).values({ kind: 'DIRECT', directKey: key }).onConflictDoNothing();
    const [c] = await this.db.select({ id: conversations.id }).from(conversations).where(eq(conversations.directKey, key));
    await this.db
      .insert(conversationMembers)
      .values([
        { conversationId: c.id, userId: a },
        { conversationId: c.id, userId: b },
      ])
      .onConflictDoNothing();
    return c.id;
  }

  private async conversation(id: string) {
    const [c] = await this.db.select().from(conversations).where(eq(conversations.id, id));
    if (!c) throw new NotFoundException({ message: 'گفتگو پیدا نشد', code: 'NO_CHAT' });
    return c;
  }

  async members(conversationId: string): Promise<ChatMember[]> {
    const rows = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, lastReadId: conversationMembers.lastReadId })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(eq(conversationMembers.conversationId, conversationId));
    return rows.map((r) => ({ ...r, displayName: r.displayName || 'بازیکن' }));
  }

  /** Members (or the admin) may read; returns whether the viewer is a member. */
  private async access(conversationId: string, userId: string, isAdmin: boolean) {
    const [m] = await this.db
      .select({ u: conversationMembers.userId, clearedId: conversationMembers.clearedId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));
    if (!m && !isAdmin) throw new ForbiddenException({ message: 'شما عضو این گفتگو نیستید', code: 'NOT_MEMBER' });
    return { isMember: !!m, floor: m?.clearedId ?? 0 };
  }

  /** Header + members + the latest page of messages. */
  async detail(conversationId: string, userId: string, isAdmin: boolean) {
    const { isMember, floor } = await this.access(conversationId, userId, isAdmin);
    const c = await this.conversation(conversationId);
    const [members, page] = await Promise.all([this.members(conversationId), this.page(conversationId, {}, floor)]);
    const online = await this.presence.onlineSet(members.map((m) => m.id));
    let canSend = isMember;
    if (c.kind === 'DIRECT' && isMember) {
      const other = members.find((m) => m.id !== userId);
      canSend = !!other && (await this.areFriends(userId, other.id));
    }
    if (isAdmin) canSend = true;
    return {
      id: c.id,
      kind: c.kind,
      roomId: c.roomId,
      title: c.title,
      isMember,
      canSend,
      members: members.map((m) => ({ ...m, online: online.has(m.id) })),
      messages: page.messages,
      hasMore: page.hasMore,
    };
  }

  /** `floor`: the viewer cleared the chat up to this message id (they only see newer ones). */
  async page(conversationId: string, opts: { before?: number; after?: number; limit?: number }, floor = 0) {
    const limit = Math.min(opts.limit ?? PAGE, 100);
    if (opts.after !== undefined) {
      const rows = await this.db
        .select()
        .from(messages)
        .where(and(eq(messages.conversationId, conversationId), gt(messages.id, Math.max(opts.after, floor))))
        .orderBy(messages.id)
        .limit(200);
      return { messages: rows.map(toPublicMessage), hasMore: false };
    }
    const rows = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), gt(messages.id, floor), opts.before ? lt(messages.id, opts.before) : undefined))
      .orderBy(desc(messages.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    return { messages: rows.slice(0, limit).reverse().map(toPublicMessage), hasMore };
  }

  async messagesFor(conversationId: string, userId: string, isAdmin: boolean, opts: { before?: number; after?: number }) {
    const { floor } = await this.access(conversationId, userId, isAdmin);
    return this.page(conversationId, opts, floor);
  }

  /**
   * «حذف گفتگو» from the user's own chats page: hides the conversation and its messages for this user
   * only (the others keep theirs). A new message later brings it back, showing only what came after.
   */
  async clearForMe(userId: string, conversationId: string) {
    const [last] = await this.db
      .select({ id: sql<number>`coalesce(max(${messages.id}), 0)` })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    const upTo = Number(last?.id ?? 0);
    const res = await this.db
      .update(conversationMembers)
      .set({ clearedId: upTo, lastReadId: sql`greatest(${conversationMembers.lastReadId}, ${upTo})` })
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
      .returning({ u: conversationMembers.userId });
    if (!res.length) throw new ForbiddenException({ message: 'شما عضو این گفتگو نیستید', code: 'NOT_MEMBER' });
    this.rt.toUser(userId, 'chat:cleared', { conversationId });
    return { ok: true };
  }

  /** The user's chats, newest first, with last message and unread count. */
  async list(userId: string) {
    const res = await this.db.execute<{
      id: string;
      kind: 'ROOM' | 'DIRECT';
      room_id: string | null;
      title: string | null;
      created_at: Date;
      last_message_at: Date | null;
      last_read_id: string;
      unread: string;
      m_id: string | null;
      m_body: string | null;
      m_sender: string | null;
      m_deleted: boolean | null;
      m_at: Date | null;
    }>(sql`
      select c.id, c.kind, c.room_id, c.title, c.created_at, c.last_message_at, m.last_read_id,
        (select count(*) from messages x where x.conversation_id = c.id and x.id > greatest(m.last_read_id, m.cleared_id) and x.sender_id <> ${userId} and not x.deleted) as unread,
        lm.id as m_id, lm.body as m_body, lm.sender_id as m_sender, lm.deleted as m_deleted, lm.created_at as m_at
      from conversation_members m
      join conversations c on c.id = m.conversation_id
      left join lateral (select id, body, sender_id, deleted, created_at from messages where conversation_id = c.id order by id desc limit 1) lm on true
      where m.user_id = ${userId} and c.last_message_at is not null and lm.id > m.cleared_id
      order by c.last_message_at desc
      limit 100`);
    const rows = res.rows;
    const ids = rows.map((r) => r.id);
    const memberRows = ids.length
      ? await this.db
          .select({ conversationId: conversationMembers.conversationId, id: users.id, displayName: users.displayName, avatar: users.avatar })
          .from(conversationMembers)
          .innerJoin(users, eq(users.id, conversationMembers.userId))
          .where(inArray(conversationMembers.conversationId, ids))
      : [];
    const online = await this.presence.onlineSet([...new Set(memberRows.map((m) => m.id))]);
    const byConv = new Map<string, { id: string; displayName: string; avatar: string; online: boolean }[]>();
    for (const m of memberRows) {
      const list = byConv.get(m.conversationId) ?? [];
      list.push({ id: m.id, displayName: m.displayName || 'بازیکن', avatar: m.avatar, online: online.has(m.id) });
      byConv.set(m.conversationId, list);
    }
    const items = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      roomId: r.room_id,
      title: r.title,
      unread: Number(r.unread),
      updatedAt: new Date(r.last_message_at ?? r.created_at).toISOString(),
      members: byConv.get(r.id) ?? [],
      lastMessage: r.m_id
        ? { id: Number(r.m_id), senderId: r.m_sender!, body: r.m_deleted ? '' : r.m_body!, deleted: !!r.m_deleted, createdAt: new Date(r.m_at!).toISOString() }
        : null,
    }));
    return { items, unread: items.reduce((s, i) => s + i.unread, 0) };
  }

  async unreadTotal(userId: string) {
    const res = await this.db.execute<{ n: string }>(sql`
      select count(*) as n from conversation_members m
      join messages x on x.conversation_id = m.conversation_id and x.id > greatest(m.last_read_id, m.cleared_id) and x.sender_id <> ${userId} and not x.deleted
      where m.user_id = ${userId}`);
    return Number(res.rows[0]?.n ?? 0);
  }

  async areFriends(a: string, b: string) {
    const [f] = await this.db
      .select({ u: friendships.userId })
      .from(friendships)
      .where(and(eq(friendships.userId, a), eq(friendships.friendId, b)));
    return !!f;
  }

  // ───────────── messages ─────────────

  private async rateLimit(userId: string) {
    const key = `chatrate:${userId}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 10);
    if (n > 15) throw new HttpException({ message: 'خیلی سریع پیام می‌دهید، چند ثانیه صبر کنید', code: 'SLOW_DOWN' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  async send(sender: { id: string; displayName: string | null }, isAdmin: boolean, conversationId: string, rawBody: string, clientId?: string) {
    const body = rawBody.replace(/\r\n/g, '\n').trim();
    if (!body) throw new HttpException({ message: 'پیام خالی است' }, HttpStatus.BAD_REQUEST);
    if (body.length > MAX_MESSAGE) throw new HttpException({ message: `پیام حداکثر ${MAX_MESSAGE} حرف است` }, HttpStatus.BAD_REQUEST);

    const c = await this.conversation(conversationId);
    const members = await this.members(conversationId);
    const isMember = members.some((m) => m.id === sender.id);
    if (!isMember && !isAdmin) throw new ForbiddenException({ message: 'شما عضو این گفتگو نیستید', code: 'NOT_MEMBER' });
    // the admin writing into somebody else's chat (from the admin chats page) speaks as «مدیر Frage»
    const asAdmin = isAdmin && !isMember;
    if (c.kind === 'DIRECT' && !asAdmin) {
      const other = members.find((m) => m.id !== sender.id);
      if (!other || !(await this.areFriends(sender.id, other.id))) {
        throw new ForbiddenException({ message: 'فقط با دوستانتان می‌توانید گفتگو کنید', code: 'NOT_FRIENDS' });
      }
    }
    await this.rateLimit(sender.id);

    const [inserted] = await this.db
      .insert(messages)
      .values({ conversationId, senderId: sender.id, body, clientId: clientId ?? null, asAdmin })
      .onConflictDoNothing()
      .returning();
    if (!inserted) {
      // Same clientId sent twice (retry after a network blip): return the stored one.
      const [existing] = await this.db
        .select()
        .from(messages)
        .where(and(eq(messages.senderId, sender.id), eq(messages.clientId, clientId!)));
      return toPublicMessage(existing);
    }
    await this.db.update(conversations).set({ lastMessageAt: inserted.createdAt }).where(eq(conversations.id, conversationId));
    if (isMember) {
      await this.db
        .update(conversationMembers)
        .set({ lastReadId: inserted.id })
        .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, sender.id)));
    }

    const msg = toPublicMessage(inserted);
    const event = { conversationId, kind: c.kind, title: c.title, roomId: c.roomId, message: msg };
    for (const m of members) this.rt.toUser(m.id, 'chat:message', event);
    this.rt.toAdmins('admin:chat', event);

    // Private chats (and the admin writing in a room chat): a push for members not in the app right now.
    if (c.kind === 'DIRECT' || asAdmin) {
      const others = members.filter((m) => m.id !== sender.id);
      const online = await this.presence.onlineSet(others.map((m) => m.id));
      const offline = [];
      for (const m of others) {
        if (online.has(m.id)) continue;
        // a burst of messages gives one push; the admin's messages are never held back by a friend's
        const fresh = await this.redis.set(`pushdm:${conversationId}:${m.id}:${asAdmin ? 'admin' : 'user'}`, '1', 'EX', 8, 'NX');
        if (fresh) offline.push(m.id);
      }
      this.push.send(offline, {
        title: asAdmin ? (c.kind === 'ROOM' ? `پیام مدیر Frage در «${c.title ?? 'اتاق'}»` : 'پیام از مدیر Frage') : `پیام از ${sender.displayName || 'یک دوست'}`,
        body: body.length > 120 ? `${body.slice(0, 117)}…` : body,
        url: `/chats/${conversationId}`,
        tag: `chat-${conversationId}`,
      });
    }
    return msg;
  }

  async markRead(userId: string, conversationId: string, messageId: number) {
    await this.db
      .update(conversationMembers)
      .set({ lastReadId: sql`greatest(${conversationMembers.lastReadId}, ${messageId})` })
      .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));
    const members = await this.members(conversationId);
    if (!members.some((m) => m.id === userId)) return { ok: true };
    const me = members.find((m) => m.id === userId)!;
    for (const m of members) this.rt.toUser(m.id, 'chat:read', { conversationId, userId, lastReadId: me.lastReadId });
    return { ok: true };
  }

  async typing(user: { id: string; displayName: string | null }, conversationId: string) {
    const members = await this.members(conversationId);
    if (!members.some((m) => m.id === user.id)) return { ok: false };
    for (const m of members) if (m.id !== user.id) this.rt.toUser(m.id, 'chat:typing', { conversationId, userId: user.id, displayName: user.displayName });
    return { ok: true };
  }

  // ───────────── admin ─────────────

  async adminList(opts: { kind?: 'ROOM' | 'DIRECT'; q?: string; page: number }) {
    const PAGE_SIZE = 30;
    const q = opts.q?.trim();
    const res = await this.db.execute<{
      id: string;
      kind: 'ROOM' | 'DIRECT';
      room_id: string | null;
      title: string | null;
      created_at: Date;
      last_message_at: Date | null;
      count: string;
      m_body: string | null;
      m_sender: string | null;
      m_deleted: boolean | null;
    }>(sql`
      select c.id, c.kind, c.room_id, c.title, c.created_at, c.last_message_at,
        (select count(*) from messages x where x.conversation_id = c.id) as count,
        lm.body as m_body, lm.sender_id as m_sender, lm.deleted as m_deleted
      from conversations c
      left join lateral (select body, sender_id, deleted from messages where conversation_id = c.id order by id desc limit 1) lm on true
      where c.last_message_at is not null
        and exists (select 1 from messages x where x.conversation_id = c.id and not x.deleted)
        ${opts.kind ? sql`and c.kind = ${opts.kind}` : sql``}
        ${
          q
            ? sql`and (c.title ilike ${'%' + q + '%'} or exists (
                select 1 from conversation_members cm join users u on u.id = cm.user_id
                where cm.conversation_id = c.id and (u.display_name ilike ${'%' + q + '%'} or u.phone like ${'%' + q + '%'})))`
            : sql``
        }
      order by c.last_message_at desc
      limit ${PAGE_SIZE + 1} offset ${(opts.page - 1) * PAGE_SIZE}`);
    const rows = res.rows.slice(0, PAGE_SIZE);
    const ids = rows.map((r) => r.id);
    const memberRows = ids.length
      ? await this.db
          .select({ conversationId: conversationMembers.conversationId, id: users.id, displayName: users.displayName, avatar: users.avatar, phone: users.phone })
          .from(conversationMembers)
          .innerJoin(users, eq(users.id, conversationMembers.userId))
          .where(inArray(conversationMembers.conversationId, ids))
      : [];
    return {
      hasMore: res.rows.length > PAGE_SIZE,
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        roomId: r.room_id,
        title: r.title,
        count: Number(r.count),
        updatedAt: new Date(r.last_message_at ?? r.created_at).toISOString(),
        lastMessage: r.m_sender ? { senderId: r.m_sender, body: r.m_deleted ? '' : r.m_body!, deleted: !!r.m_deleted } : null,
        members: memberRows
          .filter((m) => m.conversationId === r.id)
          .map((m) => ({ id: m.id, displayName: m.displayName || 'بازیکن', avatar: m.avatar, phone: m.phone })),
      })),
    };
  }

  /** Deletes a whole chat (messages included) for everybody. */
  async adminDeleteConversation(conversationId: string) {
    const members = await this.members(conversationId);
    const [c] = await this.db.delete(conversations).where(eq(conversations.id, conversationId)).returning({ id: conversations.id });
    if (!c) throw new NotFoundException({ message: 'گفتگو پیدا نشد', code: 'NO_CHAT' });
    const event = { conversationId };
    for (const u of members) this.rt.toUser(u.id, 'chat:removed', event);
    this.rt.toAdmins('admin:chat-removed', event);
    return { ok: true };
  }

  async adminDelete(messageId: number) {
    const [m] = await this.db.update(messages).set({ deleted: true }).where(eq(messages.id, messageId)).returning();
    if (!m) throw new NotFoundException({ message: 'پیام پیدا نشد' });
    const members = await this.members(m.conversationId);
    const event = { conversationId: m.conversationId, message: toPublicMessage(m) };
    for (const u of members) this.rt.toUser(u.id, 'chat:update', event);
    this.rt.toAdmins('admin:chat-update', event);
    return { ok: true };
  }
}

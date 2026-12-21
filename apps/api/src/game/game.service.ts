import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type Redis from 'ioredis';
import { randomInt } from 'node:crypto';
import { REDIS } from '../common/redis';
import { DB, Db } from '../db/db';
import { AnswerRecord, Level, QuestionSnapshot, RoomSettings, rooms, User } from '../db/schema';
import { QuestionBankService } from '../questions/question-bank.service';
import { toPublic } from '../auth/users.service';
import { ChatService } from '../social/chat.service';
import { PushService } from '../social/push.service';
import { PresenceService } from './presence.service';
import { RealtimeService } from './realtime.service';
import { ResultsService } from './results.service';
import { COUNTDOWN_MS, FEEDBACK_MS, GRACE_MS, LivePlayer, LiveRoom, PlayerResult, Progress, PublicQuestion, REVEAL_MS, WAIT_START_MS, FINISHED_IDLE_MS, AWAY_IN_GAME_MS, AWAY_IN_LOBBY_MS } from './types';

const SWEEP_MS = Number(process.env.ROOM_SWEEP_MS) || 5_000;
const FINISHED_KEEP_SEC = 15 * 60;
/** speed race: points for the first correct answer of a question (nobody else scores on it) */
const SPEED_POINTS = 100;
const LOBBY_ORDER: Record<string, number> = { WAITING: 0, FINISHED: 1, PLAYING: 2, COUNTDOWN: 2, CLOSED: 3 };

export interface RoomPatch {
  name?: string;
  level?: Level;
  isPrivate?: boolean;
  settings?: Partial<RoomSettings>;
}

export interface CreateRoomInput {
  name: string;
  level: Level;
  isPrivate: boolean;
  settings: RoomSettings;
}

@Injectable()
export class GameService implements OnApplicationBootstrap {
  private readonly log = new Logger('Game');
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DB) private readonly db: Db,
    private readonly bank: QuestionBankService,
    private readonly rt: RealtimeService,
    private readonly presence: PresenceService,
    private readonly results: ResultsService,
    private readonly chat: ChatService,
    private readonly push: PushService,
  ) {}

  /** Push notification for room members who are not in the app right now. */
  private async pushOffline(room: LiveRoom, exceptId: string | null, title: string, body: string) {
    const ids = room.players.filter((p) => !p.left && p.id !== exceptId).map((p) => p.id);
    if (!ids.length) return;
    const online = await this.presence.onlineSet(ids);
    this.push.send(
      ids.filter((id) => !online.has(id)),
      { title, body, url: `/room/${room.id}`, tag: `room-${room.id}` },
    );
  }

  // ───────────────────────── infrastructure ─────────────────────────

  /** Serialises all mutations of one room (single API process). */
  private withLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(roomId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.locks.set(roomId, tail);
    tail.then(() => {
      if (this.locks.get(roomId) === tail) this.locks.delete(roomId);
    });
    return next;
  }

  private schedule(roomId: string, at: number, fn: () => Promise<unknown>) {
    this.clearTimer(roomId);
    const t = setTimeout(() => {
      this.timers.delete(roomId);
      fn().catch((e) => this.log.error(`timer for ${roomId} failed: ${e?.stack ?? e}`));
    }, Math.max(0, at - Date.now()));
    this.timers.set(roomId, t);
  }

  private clearTimer(roomId: string) {
    const t = this.timers.get(roomId);
    if (t) clearTimeout(t);
    this.timers.delete(roomId);
  }

  async onApplicationBootstrap() {
    await this.presence.reset();
    // Resume games that were running when the process stopped.
    const ids = await this.redis.smembers('rooms:live');
    for (const id of ids) {
      const room = await this.get(id);
      if (!room) {
        await this.redis.srem('rooms:live', id);
        continue;
      }
      if (room.status === 'COUNTDOWN' || room.status === 'PLAYING') {
        if (room.settings.mode === 'SPEED_RACE') this.schedule(id, Date.now() + 1000, () => this.withLock(id, () => this.speedAdvance(id, room.currentIdx ?? 0)));
        else this.schedule(id, room.endsAt ?? Date.now(), () => this.finish(id));
      }
    }
    setInterval(() => this.sweep().catch((e) => this.log.warn(`sweep failed: ${e?.message ?? e}`)), SWEEP_MS).unref();
  }

  /**
   * Runs every few seconds over the live multiplayer rooms:
   * - a waiting room not started within 5 minutes closes (players released);
   * - a finished room nobody continues closes after 10 minutes;
   * - a player whose app is closed (no connection) stops holding up a round after 20 s: the others get
   *   their results and are told; in the waiting room they are released after 60 s, and when it is the
   *   host, the room closes.
   */
  async sweep(now = Date.now()) {
    const ids = await this.redis.smembers('rooms:live');
    for (const id of ids) {
      const peek = await this.get(id);
      if (!peek || peek.kind !== 'MULTI' || peek.status === 'CLOSED') continue;
      await this.withLock(id, async () => {
        const room = await this.get(id);
        if (!room || room.kind !== 'MULTI' || room.status === 'CLOSED') return;
        if (room.status === 'WAITING' && now - (room.waitingSince ?? room.createdAt) > WAIT_START_MS) return this.closeInternal(id, 'NOT_STARTED');
        if (room.status === 'FINISHED' && now - room.lastActivity > FINISHED_IDLE_MS) return this.closeInternal(id, 'IDLE');
        await this.checkAway(room, now);
      });
    }
  }

  /** Caller holds the room lock. */
  private async checkAway(room: LiveRoom, now: number) {
    const active = room.players.filter((p) => !p.left);
    const online = await this.presence.onlineSet(active.map((p) => p.id));
    const away = { ...(room.awaySince ?? {}) };
    let changed = false;
    for (const p of active) {
      if (online.has(p.id)) {
        if (away[p.id]) {
          delete away[p.id];
          changed = true;
        }
      } else if (!away[p.id]) {
        away[p.id] = now;
        changed = true;
      }
    }
    const inGame = room.status === 'PLAYING' || room.status === 'COUNTDOWN';
    const limit = inGame ? AWAY_IN_GAME_MS : AWAY_IN_LOBBY_MS;
    // in a round only someone still playing holds the others up; whoever finished just waits for results
    const done = inGame ? await this.allProgress(room.id) : {};
    const gone = active.filter((p) => away[p.id] && now - away[p.id] >= limit && !done[p.id]?.finishedAt);
    if (!gone.length) {
      if (changed) {
        room.awaySince = away;
        await this.redis.set(`room:${room.id}`, JSON.stringify(room)); // no save(): being away is not activity
      }
      return;
    }
    for (const p of gone) delete away[p.id];
    room.awaySince = away;
    if (!inGame && gone.some((p) => p.id === room.hostId)) return this.closeInternal(room.id, 'HOST_LEFT');
    for (const p of gone) {
      if (inGame) {
        p.left = true;
        if (p.id === room.hostId) room.hostLeft = true;
      } else {
        room.players = room.players.filter((x) => x.id !== p.id);
        if ((await this.redis.get(`userroom:${p.id}`)) === room.id) await this.redis.del(`userroom:${p.id}`);
        this.rt.leaveRoom(p.id, room.id);
      }
      this.rt.toRoom(room.id, 'room:player-gone', { roomId: room.id, user: { id: p.id, displayName: p.displayName, avatar: p.avatar }, reason: 'OFFLINE' });
    }
    if (!room.players.some((p) => !p.left)) return this.closeInternal(room.id, 'EMPTY');
    await this.save(room);
    await this.broadcastRoom(room);
    if (inGame) await this.maybeFinishEarly(room);
    this.lobbyChanged();
  }

  async get(roomId: string): Promise<LiveRoom | null> {
    const raw = await this.redis.get(`room:${roomId}`);
    return raw ? (JSON.parse(raw) as LiveRoom) : null;
  }

  private async save(room: LiveRoom, ttlSec?: number) {
    room.lastActivity = Date.now();
    if (ttlSec) await this.redis.set(`room:${room.id}`, JSON.stringify(room), 'EX', ttlSec);
    else await this.redis.set(`room:${room.id}`, JSON.stringify(room));
  }

  private async getQuestions(roomId: string): Promise<QuestionSnapshot[]> {
    const raw = await this.redis.get(`room:${roomId}:qs`);
    return raw ? JSON.parse(raw) : [];
  }

  private async getProgress(roomId: string, userId: string): Promise<Progress | null> {
    const raw = await this.redis.hget(`room:${roomId}:prog`, userId);
    return raw ? JSON.parse(raw) : null;
  }

  private async allProgress(roomId: string): Promise<Record<string, Progress>> {
    const all = await this.redis.hgetall(`room:${roomId}:prog`);
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, JSON.parse(v) as Progress]));
  }

  private async setProgress(roomId: string, userId: string, p: Progress) {
    await this.redis.hset(`room:${roomId}:prog`, userId, JSON.stringify(p));
  }

  // ───────────────────────── views ─────────────────────────

  async publicRoom(room: LiveRoom, viewer?: { id: string; isAdmin: boolean }) {
    const online = await this.presence.onlineSet(room.players.map((p) => p.id));
    const prog = room.status === 'PLAYING' || room.status === 'COUNTDOWN' ? await this.allProgress(room.id) : {};
    const canSeeCode = viewer && (viewer.isAdmin || viewer.id === room.hostId);
    return {
      id: room.id,
      name: room.name,
      level: room.level,
      isPrivate: room.isPrivate,
      code: canSeeCode ? room.code : null,
      hostId: room.hostId,
      status: room.status,
      kind: room.kind,
      gameId: room.gameId ?? room.id,
      settings: room.settings,
      startAt: room.startAt ?? null,
      endsAt: room.endsAt ?? null,
      closesAt: room.kind === 'MULTI' && room.status === 'WAITING' ? (room.waitingSince ?? room.createdAt) + WAIT_START_MS : null,
      currentIdx: room.currentIdx ?? null,
      qStartAt: room.qStartAt ?? null,
      qEndsAt: room.qEndsAt ?? null,
      serverNow: Date.now(),
      results: room.status === 'FINISHED' ? room.results ?? null : null,
      players: room.players.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        avatar: p.avatar,
        connected: online.has(p.id),
        left: !!p.left,
        answered: prog[p.id]?.answers.length ?? 0,
        finished: !!prog[p.id]?.finishedAt,
      })),
    };
  }

  async listLobby() {
    const ids = await this.redis.smembers('rooms:live');
    if (!ids.length) return [];
    const raws = await this.redis.mget(...ids.map((id) => `room:${id}`));
    return raws
      .filter((r): r is string => !!r)
      .map((r) => JSON.parse(r) as LiveRoom)
      .filter((r) => r.kind === 'MULTI' && r.status !== 'CLOSED')
      .sort((a, b) => (a.status === b.status ? b.createdAt - a.createdAt : LOBBY_ORDER[a.status] - LOBBY_ORDER[b.status]))
      .map((r) => ({
        id: r.id,
        name: r.name,
        level: r.level,
        isPrivate: r.isPrivate,
        status: r.status,
        mode: r.settings.mode,
        types: QuestionBankService.typesFor(r.settings),
        questionCount: r.settings.questionCount,
        durationSec: r.settings.durationSec,
        maxPlayers: r.settings.maxPlayers,
        players: r.players.filter((p) => !p.left).map((p) => ({ id: p.id, displayName: p.displayName, avatar: p.avatar })),
        hostId: r.hostId,
        createdAt: r.createdAt,
      }));
  }

  private lobbyTimer: NodeJS.Timeout | null = null;
  /** Coalesces lobby refreshes so a burst of joins sends one update. */
  private lobbyChanged() {
    if (this.lobbyTimer) return;
    this.lobbyTimer = setTimeout(async () => {
      this.lobbyTimer = null;
      const list = await this.listLobby();
      this.rt.toLobby('lobby:rooms', list);
      this.rt.toAdmins('admin:rooms', list);
    }, 150);
  }

  private async broadcastRoom(room: LiveRoom) {
    const base = await this.publicRoom(room);
    this.rt.toRoom(room.id, 'room:state', base);
    // host and admins get the code separately
    if (room.code) this.rt.toUser(room.hostId, 'room:code', { roomId: room.id, code: room.code });
  }

  private publicQuestion(qs: QuestionSnapshot[], i: number): PublicQuestion | null {
    const q = qs[i];
    if (!q) return null;
    return { index: i, total: qs.length, type: q.type, prompt: q.prompt, options: q.options, image: q.image ?? null };
  }

  // ───────────────────────── lifecycle ─────────────────────────

  async currentRoomOf(userId: string) {
    return this.redis.get(`userroom:${userId}`);
  }

  private async releaseCurrentRoom(userId: string, exceptRoomId?: string) {
    const current = await this.currentRoomOf(userId);
    if (!current || current === exceptRoomId) return;
    const room = await this.get(current);
    if (!room || room.status === 'CLOSED' || (room.status === 'FINISHED' && room.kind !== 'MULTI')) {
      await this.redis.del(`userroom:${userId}`);
      return;
    }
    if (room.status === 'WAITING' || room.status === 'FINISHED') {
      await this.leave(userId, current);
      return;
    }
    const p = room.players.find((x) => x.id === userId);
    if (p && !p.left) throw new ConflictException({ message: 'شما در یک بازی در حال اجرا هستید', code: 'IN_GAME', roomId: current });
  }

  private async newCode(roomId: string) {
    for (let i = 0; i < 50; i++) {
      const code = String(randomInt(1000, 10000));
      const ok = await this.redis.set(`roomcode:${code}`, roomId, 'NX');
      if (ok) return code;
    }
    throw new ConflictException('کد آزاد پیدا نشد، دوباره تلاش کنید');
  }

  async create(user: User, input: CreateRoomInput) {
    await this.releaseCurrentRoom(user.id);
    if (input.settings.mode === 'SPEED_RACE') {
      input.settings.durationSec = input.settings.questionCount * (input.settings.perQuestionSec ?? 15);
    }
    input.settings.types = QuestionBankService.typesFor(input.settings);
    const [row] = await this.db
      .insert(rooms)
      .values({ name: input.name, level: input.level, isPrivate: input.isPrivate, hostId: user.id, settings: input.settings, kind: 'MULTI' })
      .returning();
    const code = input.isPrivate ? await this.newCode(row.id) : null;
    if (code) await this.db.update(rooms).set({ code }).where(eq(rooms.id, row.id));
    const room: LiveRoom = {
      id: row.id,
      name: input.name,
      level: input.level,
      isPrivate: input.isPrivate,
      code,
      hostId: user.id,
      status: 'WAITING',
      settings: input.settings,
      players: [this.player(user)],
      createdAt: Date.now(),
      lastActivity: Date.now(),
      waitingSince: Date.now(),
      kind: 'MULTI',
      gameId: row.id,
    };
    await this.save(room);
    await this.redis.multi().sadd('rooms:live', room.id).set(`userroom:${user.id}`, room.id).exec();
    await this.chat.addRoomMember(room.id, room.name, user.id);
    this.rt.joinRoom(user.id, room.id);
    this.lobbyChanged();
    return this.publicRoom(room, { id: user.id, isAdmin: false });
  }

  private player(user: User): LivePlayer {
    const pub = toPublic(user);
    return { id: user.id, displayName: pub.displayName, avatar: pub.avatar, joinedAt: Date.now() };
  }

  async roomIdByCode(code: string) {
    const id = await this.redis.get(`roomcode:${code}`);
    if (!id) throw new NotFoundException({ message: 'اتاقی با این کد پیدا نشد', code: 'BAD_CODE' });
    return id;
  }

  /** Join as a player, or (admin) watch. Re-joining an own room just re-subscribes. */
  async join(user: User, roomId: string, opts: { code?: string; isAdmin: boolean }) {
    const pre = await this.get(roomId);
    if (!pre || pre.status === 'CLOSED') throw new NotFoundException({ message: 'این اتاق دیگر وجود ندارد', code: 'NO_ROOM' });
    if (!pre.players.some((p) => p.id === user.id)) await this.releaseCurrentRoom(user.id, roomId);

    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room || room.status === 'CLOSED') throw new NotFoundException({ message: 'این اتاق دیگر وجود ندارد', code: 'NO_ROOM' });
      const me = room.players.find((p) => p.id === user.id);
      let spectator = false;

      if (me) {
        let dirty = false;
        if (me.left && room.status === 'PLAYING') {
          me.left = false;
          if (me.id === room.hostId) room.hostLeft = undefined; // came back before the round ended
          dirty = true;
        }
        // name/avatar may have changed since joining (e.g. picked right after sign-up)
        const fresh = this.player(user);
        if (me.avatar !== fresh.avatar || me.displayName !== fresh.displayName) {
          me.avatar = fresh.avatar;
          me.displayName = fresh.displayName;
          dirty = true;
        }
        if (dirty) {
          await this.save(room);
          this.lobbyChanged();
        }
      } else if (await this.redis.sismember(`room:${roomId}:kicked`, user.id)) {
        throw new ForbiddenException({ message: 'شما از این اتاق اخراج شده‌اید', code: 'KICKED' });
      } else if (room.status !== 'WAITING' || room.kind !== 'MULTI') {
        if (!opts.isAdmin) {
          if (room.status === 'FINISHED') throw new ConflictException({ message: 'این اتاق بین دو دست است؛ کمی بعد دوباره امتحان کن', code: 'BETWEEN_ROUNDS' });
          throw new ConflictException({ message: 'بازی این اتاق شروع شده است', code: 'STARTED' });
        }
        spectator = true;
      } else {
        const invited = room.isPrivate && (await this.redis.sismember(`room:${roomId}:invited`, user.id));
        if (room.isPrivate && !opts.isAdmin && !invited && opts.code !== room.code) {
          throw new ForbiddenException({ message: 'کد اتاق اشتباه است', code: 'BAD_CODE' });
        }
        if (room.players.length >= room.settings.maxPlayers) {
          if (!opts.isAdmin) throw new ConflictException({ message: 'ظرفیت اتاق تکمیل است', code: 'FULL' });
          spectator = true;
        } else {
          room.players.push(this.player(user));
          await this.save(room);
          await this.redis.set(`userroom:${user.id}`, room.id);
          await this.chat.addRoomMember(room.id, room.name, user.id);
          this.lobbyChanged();
          this.presence.changed();
        }
      }
      this.rt.joinRoom(user.id, room.id);
      if (!spectator) await this.broadcastRoom(room);
      return this.sync(user, roomId, opts.isAdmin);
    });
  }

  /** Full state for (re)connecting clients: room + own progress + current question. */
  async sync(user: User, roomId: string, isAdmin: boolean) {
    const room = await this.get(roomId);
    if (!room) throw new NotFoundException({ message: 'این اتاق دیگر وجود ندارد', code: 'NO_ROOM' });
    const isPlayer = room.players.some((p) => p.id === user.id);
    if (!isPlayer && !isAdmin) throw new ForbiddenException({ message: 'شما عضو این اتاق نیستید', code: 'NOT_MEMBER' });
    const pub = await this.publicRoom(room, { id: user.id, isAdmin });
    let question: PublicQuestion | null = null;
    let progress: { idx: number; correct: number; finished: boolean; answers: AnswerRecord[] } | null = null;
    if (isPlayer && (room.status === 'PLAYING' || room.status === 'COUNTDOWN')) {
      const qs = await this.getQuestions(roomId);
      const p = await this.getProgress(roomId, user.id);
      if (p) {
        const idx = room.settings.mode === 'SPEED_RACE' ? room.currentIdx ?? 0 : p.idx;
        const answeredCurrent = room.settings.mode === 'SPEED_RACE' && p.answers.some((a) => a.key === qs[idx]?.key);
        question = p.finishedAt || answeredCurrent ? null : this.publicQuestion(qs, idx);
        progress = { idx: p.idx, correct: p.answers.filter((a) => a.correct).length, finished: !!p.finishedAt, answers: p.answers };
      }
    }
    return { room: pub, question, progress, spectator: !isPlayer };
  }

  async leave(userId: string, roomId: string) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      this.rt.leaveRoom(userId, roomId);
      if ((await this.redis.get(`userroom:${userId}`)) === roomId) await this.redis.del(`userroom:${userId}`);
      if (!room) return { ok: true };
      const idx = room.players.findIndex((p) => p.id === userId);
      if (idx < 0) return { ok: true };

      if (room.status === 'WAITING' || room.status === 'FINISHED') {
        // the host leaving closes the room: everybody is released to join or create another one
        if (room.hostId === userId && room.kind === 'MULTI') return this.closeInternal(roomId, 'HOST_LEFT');
        room.players.splice(idx, 1);
        if (!room.players.length) return this.closeInternal(roomId, 'EMPTY');
        if (room.hostId === userId) room.hostId = room.players[0].id;
        await this.save(room);
        await this.broadcastRoom(room);
      } else if (room.status === 'PLAYING' || room.status === 'COUNTDOWN') {
        room.players[idx].left = true;
        const gone = room.players[idx];
        this.rt.toRoom(roomId, 'room:player-gone', { roomId, user: { id: gone.id, displayName: gone.displayName, avatar: gone.avatar }, reason: 'LEFT' });
        // mid-round the game goes on for the others; the room closes once the results are out
        if (room.hostId === userId && room.kind === 'MULTI') room.hostLeft = true;
        await this.save(room);
        await this.broadcastRoom(room);
        await this.maybeFinishEarly(room);
      }
      this.lobbyChanged();
      this.presence.changed();
      return { ok: true };
    });
  }

  async start(user: User, roomId: string, isAdmin: boolean) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room) throw new NotFoundException({ message: 'این اتاق دیگر وجود ندارد' });
      if (room.hostId !== user.id && !isAdmin) throw new ForbiddenException({ message: 'فقط سازنده اتاق می‌تواند بازی را شروع کند' });
      if (room.status !== 'WAITING') throw new ConflictException({ message: 'بازی قبلاً شروع شده است' });
      const qs = await this.bank.build(room.level, room.settings);
      if (qs.length < Math.min(3, room.settings.questionCount)) {
        throw new BadRequestException({ message: 'برای این سطح هنوز سوال کافی وجود ندارد', code: 'NO_QUESTIONS' });
      }
      await this.begin(room, qs);
      return { ok: true };
    });
  }

  /** Shared by multiplayer start, practice and daily games. Caller holds the lock. */
  private async begin(room: LiveRoom, qs: QuestionSnapshot[]) {
    const now = Date.now();
    room.settings.questionCount = qs.length;
    if (room.settings.mode === 'SPEED_RACE') room.settings.durationSec = qs.length * (room.settings.perQuestionSec ?? 15);
    room.status = 'PLAYING';
    room.startAt = now + COUNTDOWN_MS;
    room.endsAt = room.startAt + room.settings.durationSec * 1000;
    if (room.settings.mode === 'SPEED_RACE') {
      room.currentIdx = 0;
      room.qStartAt = room.startAt;
      room.qEndsAt = room.startAt + (room.settings.perQuestionSec ?? 15) * 1000;
    }
    await this.redis.set(`room:${room.id}:qs`, JSON.stringify(qs));
    const m = this.redis.multi();
    for (const p of room.players) m.hset(`room:${room.id}:prog`, p.id, JSON.stringify({ idx: 0, shownAt: room.startAt, answers: [] } satisfies Progress));
    await m.exec();
    await this.save(room);
    await this.db.update(rooms).set({ status: 'PLAYING', startedAt: new Date(room.startAt), questions: qs, settings: room.settings }).where(eq(rooms.id, room.gameId ?? room.id));

    this.rt.toRoom(room.id, 'game:start', {
      startAt: room.startAt,
      endsAt: room.endsAt,
      serverNow: Date.now(),
      question: this.publicQuestion(qs, 0),
      mode: room.settings.mode,
      qEndsAt: room.qEndsAt ?? null,
    });
    await this.broadcastRoom(room);
    this.lobbyChanged();
    if (room.kind === 'MULTI') await this.pushOffline(room, room.hostId, 'بازی شروع شد! 🎮', `اتاق «${room.name}»؛ زود برگرد تا سؤال‌ها را از دست ندهی`);
    if (room.settings.mode === 'SPEED_RACE') {
      this.schedule(room.id, room.qEndsAt!, () => this.withLock(room.id, () => this.speedAdvance(room.id, 0)));
    } else {
      this.schedule(room.id, room.endsAt + GRACE_MS, () => this.finish(room.id));
    }
  }

  async answer(userId: string, roomId: string, index: number, choice: number) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room || room.status !== 'PLAYING') throw new ConflictException({ message: 'بازی در جریان نیست', code: 'NOT_PLAYING' });
      const now = Date.now();
      if (now < room.startAt! - 200) throw new ConflictException({ message: 'هنوز شروع نشده', code: 'TOO_EARLY' });
      const player = room.players.find((p) => p.id === userId);
      if (!player) throw new ForbiddenException({ message: 'شما عضو این اتاق نیستید' });
      const qs = await this.getQuestions(roomId);
      const p = await this.getProgress(roomId, userId);
      if (!p || p.finishedAt) throw new ConflictException({ message: 'پاسخ‌های شما ثبت شده است', code: 'DONE' });

      if (room.settings.mode === 'SPEED_RACE') return this.speedAnswer(room, qs, p, userId, index, choice, now);

      if (index !== p.idx) return { stale: true, next: this.publicQuestion(qs, p.idx) };
      if (now > room.endsAt! + GRACE_MS) throw new ConflictException({ message: 'زمان تمام شد', code: 'TIME_UP' });
      const q = qs[p.idx];
      const valid = Number.isInteger(choice) && choice >= 0 && choice < q.options.length;
      const correct = valid && choice === q.correctIndex;
      p.answers.push({ key: q.key, chosenIndex: valid ? choice : null, correct, timeMs: Math.max(0, now - p.shownAt) });
      p.idx++;
      p.shownAt = now + FEEDBACK_MS;
      if (p.idx >= qs.length) p.finishedAt = now;
      await this.setProgress(roomId, userId, p);

      this.rt.toRoom(roomId, 'game:progress', { userId, answered: p.answers.length, finished: !!p.finishedAt });
      if (p.finishedAt) await this.maybeFinishEarly(room);
      return {
        correct,
        correctIndex: q.correctIndex,
        explanation: q.explanation ?? null,
        next: this.publicQuestion(qs, p.idx),
        finished: !!p.finishedAt,
        score: p.answers.filter((a) => a.correct).length,
      };
    });
  }

  // ── speed race: everyone on the same question; only the first correct answer scores and closes the question ──

  private async speedAnswer(room: LiveRoom, qs: QuestionSnapshot[], p: Progress, userId: string, index: number, choice: number, now: number) {
    const idx = room.currentIdx ?? 0;
    const q = qs[idx];
    if (index !== idx || p.answers.some((a) => a.key === q.key)) return { stale: true, next: null };
    // answers are only taken while the question is open on everybody's screen (small grace for the network)
    if (now < (room.qStartAt ?? 0) - 250) return { stale: true, next: null };
    if (now > (room.qEndsAt ?? 0) + 300) throw new ConflictException({ message: 'زمان این سوال تمام شد', code: 'TIME_UP' });
    const all = await this.allProgress(room.id);
    // somebody already got it: the question is closed (we are inside the room lock, so arrival order decides)
    const winner = Object.entries(all).find(([, o]) => o.answers.some((a) => a.key === q.key && a.correct));
    if (winner) return { stale: true, next: null, taken: true, firstCorrectUserId: winner[0], correctIndex: q.correctIndex };

    const valid = Number.isInteger(choice) && choice >= 0 && choice < q.options.length;
    const correct = valid && choice === q.correctIndex;
    const timeMs = Math.min(Math.max(0, now - (room.qStartAt ?? now)), (room.settings.perQuestionSec ?? 15) * 1000);
    const points = correct ? SPEED_POINTS : 0;
    p.answers.push({ key: q.key, chosenIndex: valid ? choice : null, correct, timeMs, points });
    p.idx = idx + 1;
    await this.setProgress(room.id, userId, p);
    all[userId] = p;
    this.rt.toRoom(room.id, 'game:progress', { userId, answered: p.answers.length, finished: false, first: correct || undefined });

    // first correct answer, or everyone still in the game answered (all wrong) → reveal now
    const active = room.players.filter((x) => !x.left);
    if (correct || active.every((x) => all[x.id]?.answers.some((a) => a.key === q.key))) {
      this.schedule(room.id, Date.now() + (correct ? 150 : 400), () => this.withLock(room.id, () => this.speedAdvance(room.id, idx)));
    }
    return { correct, correctIndex: q.correctIndex, explanation: q.explanation ?? null, next: null, points, first: correct, finished: false };
  }

  private async speedAdvance(roomId: string, idx: number) {
    const room = await this.get(roomId);
    if (!room || room.status !== 'PLAYING' || (room.currentIdx ?? 0) !== idx) return;
    const qs = await this.getQuestions(roomId);
    const all = await this.allProgress(roomId);
    const q = qs[idx];
    const firstCorrect = Object.entries(all)
      .map(([uid, p]) => ({ uid, a: p.answers.find((a) => a.key === q.key && a.correct) }))
      .filter((x) => x.a)
      .sort((a, b) => a.a!.timeMs - b.a!.timeMs)[0]; // at most one: the first correct answer closes the question
    const totals = Object.fromEntries(Object.entries(all).map(([uid, p]) => [uid, p.answers.reduce((s, a) => s + (a.points ?? 0), 0)]));
    this.rt.toRoom(roomId, 'game:reveal', { index: idx, correctIndex: q.correctIndex, explanation: q.explanation ?? null, firstCorrectUserId: firstCorrect?.uid ?? null, totals });

    const nextIdx = idx + 1;
    if (nextIdx >= qs.length) {
      this.schedule(roomId, Date.now() + REVEAL_MS, () => this.finish(roomId));
      return;
    }
    const limit = (room.settings.perQuestionSec ?? 15) * 1000;
    room.currentIdx = nextIdx;
    room.qStartAt = Date.now() + REVEAL_MS;
    room.qEndsAt = room.qStartAt + limit;
    await this.save(room);
    this.rt.toRoom(roomId, 'game:question', { question: this.publicQuestion(qs, nextIdx), qStartAt: room.qStartAt, qEndsAt: room.qEndsAt, serverNow: Date.now() });
    this.schedule(roomId, room.qEndsAt + 300, () => this.withLock(roomId, () => this.speedAdvance(roomId, nextIdx)));
  }

  /** Ends the game as soon as nobody is left playing (instead of waiting for the clock). */
  private async maybeFinishEarly(room: LiveRoom) {
    if (room.settings.mode === 'SPEED_RACE') {
      if (room.players.every((p) => p.left)) this.schedule(room.id, Date.now() + 200, () => this.finish(room.id));
      return;
    }
    const all = await this.allProgress(room.id);
    const waiting = room.players.filter((p) => !p.left && !all[p.id]?.finishedAt);
    if (!waiting.length) this.schedule(room.id, Date.now() + 600, () => this.finish(room.id));
  }

  async finish(roomId: string) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room || room.status !== 'PLAYING') return;
      this.clearTimer(roomId);
      const qs = await this.getQuestions(roomId);
      const all = await this.allProgress(roomId);
      const kicked = new Set(await this.redis.smembers(`room:${roomId}:kicked`));
      const players = room.players.filter((p) => !kicked.has(p.id));
      const results: PlayerResult[] = await this.results.finalize(room, qs, players, all);

      room.status = 'FINISHED';
      room.results = results;
      if (room.kind === 'MULTI') {
        // The room lives on between rounds: same players, code and chat, ready for «یک دست دیگر».
        await this.save(room);
        const m = this.redis.multi().del(`room:${roomId}:prog`).expire(`room:${roomId}:qs`, FINISHED_KEEP_SEC);
        for (const p of room.players) if (p.left) m.del(`userroom:${p.id}`);
        await m.exec();
      } else {
        await this.save(room, FINISHED_KEEP_SEC);
        const m = this.redis.multi().srem('rooms:live', roomId).del(`room:${roomId}:prog`).expire(`room:${roomId}:qs`, FINISHED_KEEP_SEC);
        if (room.code) m.del(`roomcode:${room.code}`);
        for (const p of room.players) m.del(`userroom:${p.id}`);
        await m.exec();
      }

      // One message so every client reveals the podium at the same instant.
      this.rt.toRoom(roomId, 'game:results', { roomId, gameId: room.gameId ?? room.id, results, serverNow: Date.now() });
      await this.broadcastRoom(room);
      if (room.kind === 'MULTI' && room.hostLeft) await this.closeInternal(roomId, 'HOST_LEFT');
      this.lobbyChanged();
      this.presence.changed();
    });
  }

  // ───────────────────────── solo games (practice / daily) ─────────────────────────

  async startSolo(user: User, kind: 'PRACTICE' | 'DAILY', level: Level, qs: QuestionSnapshot[], durationSec: number, dailyDate?: string) {
    await this.releaseCurrentRoom(user.id);
    const settings: RoomSettings = { questionCount: qs.length, durationSec, types: [], maxPlayers: 1, mode: 'CLASSIC' };
    const name = kind === 'DAILY' ? 'چالش روزانه' : 'تمرین اشتباه‌ها';
    const [row] = await this.db.insert(rooms).values({ name, level, isPrivate: true, hostId: user.id, settings, kind, dailyDate }).returning();
    const room: LiveRoom = {
      id: row.id,
      name,
      level,
      isPrivate: true,
      code: null,
      hostId: user.id,
      status: 'WAITING',
      settings,
      players: [this.player(user)],
      createdAt: Date.now(),
      lastActivity: Date.now(),
      kind,
    };
    await this.save(room);
    await this.redis.multi().sadd('rooms:live', room.id).set(`userroom:${user.id}`, room.id).exec();
    this.rt.joinRoom(user.id, room.id);
    await this.withLock(room.id, () => this.begin(room, qs));
    return { roomId: room.id };
  }

  /**
   * «یک دست دیگر»: any player of a finished room brings the whole room back to the waiting
   * room (same room, players, code and chat); the host then starts the next round.
   */
  async rematch(user: User, roomId: string, isAdmin = false) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room || room.status === 'CLOSED' || room.kind !== 'MULTI') throw new ConflictException({ message: 'این اتاق دیگر وجود ندارد', code: 'NO_ROOM' });
      const me = room.players.find((p) => p.id === user.id && !p.left);
      if (!me && !isAdmin) throw new ForbiddenException({ message: 'شما عضو این اتاق نیستید', code: 'NOT_MEMBER' });
      if (room.status === 'PLAYING' || room.status === 'COUNTDOWN') throw new ConflictException({ message: 'دست بعدی همین حالا شروع شده است', code: 'STARTED' });
      if (room.status === 'FINISHED') {
        const kicked = new Set(await this.redis.smembers(`room:${roomId}:kicked`));
        room.players = room.players.filter((p) => !p.left && !kicked.has(p.id));
        if (!room.players.some((p) => p.id === room.hostId)) return this.closeInternal(roomId, 'HOST_LEFT');
        const [row] = await this.db
          .insert(rooms)
          .values({ name: room.name, level: room.level, isPrivate: room.isPrivate, code: room.code, hostId: room.hostId, settings: room.settings, kind: 'MULTI' })
          .returning({ id: rooms.id });
        room.gameId = row.id;
        room.status = 'WAITING';
        room.results = undefined;
        room.startAt = room.endsAt = room.currentIdx = room.qStartAt = room.qEndsAt = undefined;
        room.hostLeft = undefined;
        room.waitingSince = Date.now();
        room.awaySince = undefined;
        await this.save(room);
        await this.redis.del(`room:${roomId}:qs`, `room:${roomId}:prog`);
        const m = this.redis.multi();
        for (const p of room.players) m.set(`userroom:${p.id}`, roomId);
        await m.exec();
        this.rt.toRoom(roomId, 'room:rematch', { roomId, by: toPublic(user) });
        await this.pushOffline(room, user.id, 'یک دست دیگر! 🔁', `${toPublic(user).displayName} در اتاق «${room.name}» یک دست دیگر خواست`);
        await this.broadcastRoom(room);
        this.lobbyChanged();
      }
      return this.sync(user, roomId, isAdmin);
    });
  }

  /** Host (in the waiting room) or admin edits the room: name, level, privacy and game settings. */
  async update(actor: User, roomId: string, isAdmin: boolean, patch: RoomPatch) {
    const room = await this.get(roomId);
    if (!room || room.status === 'CLOSED') throw new NotFoundException({ message: 'اتاق پیدا نشد' });
    if (!isAdmin && room.hostId !== actor.id) throw new ForbiddenException({ message: 'فقط سازنده اتاق می‌تواند تنظیمات را عوض کند' });
    if (!isAdmin && room.status !== 'WAITING') throw new ConflictException({ message: 'تنظیمات فقط در اتاق انتظار قابل تغییر است', code: 'NOT_WAITING' });
    return this.adminUpdate(roomId, patch);
  }

  // ───────────────────────── admin ─────────────────────────

  async kick(roomId: string, userId: string) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room) throw new NotFoundException({ message: 'اتاق پیدا نشد' });
      const idx = room.players.findIndex((p) => p.id === userId);
      if (idx < 0) throw new NotFoundException({ message: 'این کاربر در اتاق نیست' });
      await this.redis.sadd(`room:${roomId}:kicked`, userId);
      await this.redis.expire(`room:${roomId}:kicked`, 86400);
      if (room.status === 'WAITING' || room.status === 'FINISHED') {
        room.players.splice(idx, 1);
        if (room.hostId === userId && room.players.length) room.hostId = room.players[0].id;
      } else {
        room.players[idx].left = true;
      }
      await this.redis.del(`userroom:${userId}`);
      this.rt.toUser(userId, 'room:kicked', { roomId, roomName: room.name });
      this.rt.leaveRoom(userId, roomId);
      if (!room.players.length) return this.closeInternal(roomId, 'EMPTY');
      await this.save(room);
      await this.broadcastRoom(room);
      if (room.status === 'PLAYING') await this.maybeFinishEarly(room);
      this.lobbyChanged();
      this.presence.changed();
      return { ok: true };
    });
  }

  async adminUpdate(roomId: string, patch: RoomPatch) {
    return this.withLock(roomId, async () => {
      const room = await this.get(roomId);
      if (!room) throw new NotFoundException({ message: 'اتاق پیدا نشد' });
      if (patch.name) room.name = patch.name;
      if (room.status === 'WAITING') {
        if (patch.level) room.level = patch.level;
        if (patch.settings) {
          const next = { ...room.settings, ...patch.settings };
          if (next.maxPlayers < room.players.length) throw new BadRequestException({ message: `الان ${room.players.length} نفر در اتاق هستند؛ ظرفیت نمی‌تواند کمتر باشد` });
          if (next.mode === 'SPEED_RACE') next.durationSec = next.questionCount * (next.perQuestionSec ?? 15);
          else delete next.perQuestionSec;
          next.types = QuestionBankService.typesFor(next);
          room.settings = next;
        }
        if (patch.isPrivate !== undefined && patch.isPrivate !== room.isPrivate) {
          room.isPrivate = patch.isPrivate;
          if (room.isPrivate) room.code = await this.newCode(room.id);
          else if (room.code) {
            await this.redis.del(`roomcode:${room.code}`);
            room.code = null;
          }
        }
      }
      await this.save(room);
      await this.db
        .update(rooms)
        .set({ name: room.name, level: room.level, isPrivate: room.isPrivate, code: room.code, settings: room.settings })
        .where(eq(rooms.id, room.gameId ?? roomId));
      await this.broadcastRoom(room);
      this.lobbyChanged();
      return this.publicRoom(room, { id: '', isAdmin: true });
    });
  }

  async close(roomId: string) {
    return this.withLock(roomId, () => this.closeInternal(roomId, 'ADMIN'));
  }

  private async closeInternal(roomId: string, reason: 'ADMIN' | 'EMPTY' | 'IDLE' | 'HOST_LEFT' | 'NOT_STARTED') {
    const room = await this.get(roomId);
    this.clearTimer(roomId);
    const m = this.redis.multi().srem('rooms:live', roomId).del(`room:${roomId}`, `room:${roomId}:qs`, `room:${roomId}:prog`);
    if (room?.code) m.del(`roomcode:${room.code}`);
    for (const p of room?.players ?? []) m.del(`userroom:${p.id}`);
    await m.exec();
    // rounds that were played keep their FINISHED row (history); an unplayed round is marked closed
    await this.db
      .update(rooms)
      .set({ status: 'CLOSED', endedAt: new Date() })
      .where(and(inArray(rooms.id, [...new Set([roomId, room?.gameId ?? roomId])]), inArray(rooms.status, ['WAITING', 'PLAYING'])));
    this.rt.toRoom(roomId, 'room:closed', { roomId, reason });
    if (room && room.kind === 'MULTI' && (reason === 'ADMIN' || reason === 'HOST_LEFT' || reason === 'NOT_STARTED')) {
      const ids = room.players.filter((p) => !p.left && p.id !== (reason === 'HOST_LEFT' ? room.hostId : '')).map((p) => p.id);
      const online = await this.presence.onlineSet(ids);
      this.push.send(
        ids.filter((id) => !online.has(id)),
        { title: 'اتاق بسته شد', body: `اتاق «${room.name}» ${reason === 'ADMIN' ? 'توسط مدیر حذف شد' : reason === 'NOT_STARTED' ? 'چون ۵ دقیقه شروع نشد بسته شد' : 'با خروج سازنده بسته شد'}؛ می‌توانی به اتاق دیگری بروی`, url: '/', tag: `room-${roomId}` },
      );
    }
    this.rt.server?.in(`room:${roomId}`).socketsLeave(`room:${roomId}`);
    this.lobbyChanged();
    this.presence.changed();
    return { ok: true };
  }

  async liveRooms() {
    const ids = await this.redis.smembers('rooms:live');
    const out = [];
    for (const id of ids) {
      const r = await this.get(id);
      if (r) out.push(await this.publicRoom(r, { id: '', isAdmin: true }));
    }
    return out.sort((a, b) => (a.status === b.status ? 0 : a.status === 'PLAYING' ? -1 : 1));
  }
}

import { Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import { isAdmin, toPublic } from '../auth/users.service';
import { DB, Db } from '../db/db';
import { roomPlayers, rooms, User, users } from '../db/schema';
import { AiReviewService } from './ai-review.service';
import { ReviewService } from './review.service';

@Controller('history')
@UseGuards(AuthGuard)
export class HistoryController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly review: ReviewService,
    private readonly ai: AiReviewService,
  ) {}

  @Get()
  async list(@CurrentUser() user: User, @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const rows = await this.db
      .select({
        roomId: rooms.id,
        name: rooms.name,
        level: rooms.level,
        kind: rooms.kind,
        mode: rooms.settings,
        startedAt: rooms.startedAt,
        endedAt: rooms.endedAt,
        rank: roomPlayers.rank,
        correct: roomPlayers.correct,
        total: roomPlayers.total,
        timeMs: roomPlayers.timeMs,
        xpGained: roomPlayers.xpGained,
      })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(and(eq(roomPlayers.userId, user.id), eq(rooms.status, 'FINISHED')))
      .orderBy(desc(rooms.endedAt))
      .limit(20)
      .offset((p - 1) * 20);
    const ids = rows.map((r) => r.roomId);
    const counts = ids.length
      ? await this.db.select({ roomId: roomPlayers.roomId }).from(roomPlayers).where(inArray(roomPlayers.roomId, ids))
      : [];
    return rows.map(({ mode, ...r }) => ({ ...r, mode: mode.mode, players: counts.filter((c) => c.roomId === r.roomId).length }));
  }

  private async load(user: User, roomId: string) {
    const [room] = await this.db.select().from(rooms).where(eq(rooms.id, roomId));
    if (!room || room.status !== 'FINISHED') throw new NotFoundException({ message: 'بازی پیدا نشد' });
    const players = await this.db
      .select({ rp: roomPlayers, u: users })
      .from(roomPlayers)
      .innerJoin(users, eq(users.id, roomPlayers.userId))
      .where(eq(roomPlayers.roomId, roomId))
      .orderBy(roomPlayers.rank);
    const mine = players.find((p) => p.u.id === user.id);
    if (!mine && !isAdmin(user)) throw new ForbiddenException({ message: 'شما در این بازی نبودید' });
    return { room, players, mine };
  }

  @Get(':roomId')
  async detail(@CurrentUser() user: User, @Param('roomId', ParseUUIDPipe) roomId: string) {
    const { room, players, mine } = await this.load(user, roomId);
    const qs = room.questions ?? [];
    const avg = players.length ? Math.round(players.reduce((s, p) => s + (p.rp.total ? (p.rp.correct / p.rp.total) * 100 : 0), 0) / players.length) : null;
    const host = players.find((p) => p.u.id === room.hostId);
    return {
      room: {
        id: room.id,
        name: room.name,
        level: room.level,
        kind: room.kind,
        isPrivate: room.isPrivate,
        settings: room.settings,
        createdAt: room.createdAt,
        startedAt: room.startedAt,
        endedAt: room.endedAt,
        host: host ? toPublic(host.u) : null,
      },
      results: players.map((p) => ({
        user: toPublic(p.u),
        rank: p.rp.rank,
        correct: p.rp.correct,
        total: p.rp.total,
        percent: p.rp.total ? Math.round((p.rp.correct / p.rp.total) * 100) : 0,
        timeMs: p.rp.timeMs,
        points: p.rp.points,
        xpGained: p.rp.xpGained,
        kicked: p.rp.kicked,
      })),
      review: mine ? this.review.build(qs, mine.rp.answers, players.length > 1 ? avg : null) : null,
      aiAvailable: this.ai.available,
    };
  }

  @Post(':roomId/ai')
  async aiReview(@CurrentUser() user: User, @Param('roomId', ParseUUIDPipe) roomId: string) {
    const { room, mine } = await this.load(user, roomId);
    if (!mine) throw new ForbiddenException({ message: 'شما در این بازی نبودید' });
    const review = this.review.build(room.questions ?? [], mine.rp.answers);
    return { text: await this.ai.explain(room.id, user.id, room.level, review) };
  }
}

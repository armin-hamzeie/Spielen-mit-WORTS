import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { and, count, desc, eq, gte, ilike, or, sql, SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard } from '../auth/auth.guard';
import { SessionsService } from '../auth/sessions.service';
import { isAdmin, UsersService } from '../auth/users.service';
import { parseCsv } from '../common/csv';
import { parse } from '../common/util';
import { DB, Db } from '../db/db';
import { ARTICLES, GAME_MODES, LEVELS, QUESTION_TYPES, questions, roomPlayers, rooms, users, words } from '../db/schema';
import { GameService } from '../game/game.service';
import { PresenceService } from '../game/presence.service';
import { RealtimeService } from '../game/realtime.service';
import { todayStr } from '../game/results.service';

const questionSchema = z
  .object({
    type: z.enum(QUESTION_TYPES),
    level: z.enum(LEVELS),
    prompt: z.string().trim().min(1).max(500),
    options: z.array(z.string().trim().min(1).max(300)).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3),
    explanation: z.string().trim().max(1000).nullish(),
    tags: z.array(z.string().max(30)).max(10).default([]),
    active: z.boolean().default(true),
  })
  .refine((q) => q.correctIndex < q.options.length, { message: 'گزینه درست خارج از محدوده است', path: ['correctIndex'] });

const wordSchema = z.object({
  level: z.enum(LEVELS),
  german: z.string().trim().min(1).max(80),
  article: z.enum(ARTICLES).nullish(),
  plural: z.string().trim().max(80).nullish(),
  persian: z.string().trim().min(1).max(120),
  example: z.string().trim().max(300).nullish(),
  active: z.boolean().default(true),
});

const PAGE = 30;

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly game: GameService,
    private readonly presence: PresenceService,
    private readonly sessions: SessionsService,
    private readonly usersSvc: UsersService,
    private readonly rt: RealtimeService,
  ) {}

  // ── dashboard ──

  @Get('overview')
  async overview() {
    const since = new Date(`${todayStr()}T00:00:00+03:30`);
    const [[u], [q], [w], [g], [n]] = await Promise.all([
      this.db.select({ c: count() }).from(users),
      this.db.select({ c: count() }).from(questions).where(eq(questions.active, true)),
      this.db.select({ c: count() }).from(words).where(eq(words.active, true)),
      this.db.select({ c: count() }).from(rooms).where(and(eq(rooms.status, 'FINISHED'), gte(rooms.endedAt, since))),
      this.db.select({ c: count() }).from(users).where(gte(users.createdAt, since)),
    ]);
    return {
      online: await this.presence.list(),
      rooms: await this.game.liveRooms(),
      stats: { users: u.c, questions: q.c, words: w.c, gamesToday: g.c, newUsersToday: n.c },
    };
  }

  // ── users ──

  @Get('users')
  async users(@Query('q') q = '', @Query('page') page = '1', @Query('status') status = '') {
    const p = Math.max(1, Number(page) || 1);
    const conds: SQL[] = [];
    if (q.trim()) conds.push(or(ilike(users.phone, `%${q.trim()}%`), ilike(users.displayName, `%${q.trim()}%`))!);
    if (status === 'ACTIVE' || status === 'SUSPENDED' || status === 'BANNED') conds.push(eq(users.status, status));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await this.db.select().from(users).where(where).orderBy(desc(users.lastSeenAt)).limit(PAGE).offset((p - 1) * PAGE);
    const [{ c }] = await this.db.select({ c: count() }).from(users).where(where);
    const online = await this.presence.onlineSet(rows.map((r) => r.id));
    return {
      total: c,
      page: p,
      pageSize: PAGE,
      items: rows.map((r) => ({ ...r, isAdmin: isAdmin(r), online: online.has(r.id) })),
    };
  }

  @Get('users/:id')
  async user(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.usersSvc.byId(id);
    if (!u) throw new NotFoundException({ message: 'کاربر پیدا نشد' });
    const games = await this.db
      .select({ roomId: rooms.id, name: rooms.name, level: rooms.level, kind: rooms.kind, endedAt: rooms.endedAt, rank: roomPlayers.rank, correct: roomPlayers.correct, total: roomPlayers.total, kicked: roomPlayers.kicked })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(eq(roomPlayers.userId, id))
      .orderBy(desc(rooms.endedAt))
      .limit(50);
    return { user: { ...u, isAdmin: isAdmin(u), online: await this.presence.isOnline(id) }, games, currentRoomId: await this.game.currentRoomOf(id) };
  }

  private async restrict(id: string, patch: Partial<typeof users.$inferInsert>, event: string) {
    const u = await this.usersSvc.byId(id);
    if (!u) throw new NotFoundException({ message: 'کاربر پیدا نشد' });
    if (isAdmin(u)) throw new BadRequestException({ message: 'نمی‌توانید ادمین را محدود کنید' });
    const updated = await this.usersSvc.update(id, patch);
    const roomId = await this.game.currentRoomOf(id);
    if (roomId) await this.game.kick(roomId, id).catch(() => undefined);
    await this.sessions.destroyAllForUser(id);
    this.rt.toUser(id, event, { until: updated.suspendedUntil, reason: updated.statusReason });
    setTimeout(() => this.rt.disconnectUser(id), 300);
    return updated;
  }

  @Post('users/:id/suspend')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { days, reason } = parse(z.object({ days: z.number().min(0.04).max(365), reason: z.string().max(200).optional() }), body);
    return this.restrict(id, { status: 'SUSPENDED', suspendedUntil: new Date(Date.now() + days * 86400_000), statusReason: reason ?? null }, 'account:suspended');
  }

  @Post('users/:id/ban')
  ban(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().max(200).optional() }), body ?? {});
    return this.restrict(id, { status: 'BANNED', suspendedUntil: null, statusReason: reason ?? null }, 'account:banned');
  }

  @Post('users/:id/restore')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersSvc.update(id, { status: 'ACTIVE', suspendedUntil: null, statusReason: null });
  }

  // ── rooms ──

  @Get('rooms')
  liveRooms() {
    return this.game.liveRooms();
  }

  @Get('rooms/history')
  async roomHistory(@Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const rows = await this.db
      .select({ id: rooms.id, name: rooms.name, level: rooms.level, kind: rooms.kind, status: rooms.status, isPrivate: rooms.isPrivate, createdAt: rooms.createdAt, endedAt: rooms.endedAt, host: users.displayName, players: sql<number>`(select count(*) from room_players rp where rp.room_id = ${rooms.id})::int` })
      .from(rooms)
      .innerJoin(users, eq(users.id, rooms.hostId))
      .where(eq(rooms.kind, 'MULTI'))
      .orderBy(desc(rooms.createdAt))
      .limit(PAGE)
      .offset((p - 1) * PAGE);
    return rows;
  }

  @Patch('rooms/:id')
  updateRoom(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const d = parse(
      z.object({
        name: z.string().trim().min(2).max(40).optional(),
        level: z.enum(LEVELS).optional(),
        isPrivate: z.boolean().optional(),
        settings: z
          .object({
            mode: z.enum(GAME_MODES).optional(),
            types: z.array(z.enum(QUESTION_TYPES)).min(1).optional(),
            questionCount: z.number().int().min(5).max(30).optional(),
            durationSec: z.number().int().min(60).max(900).optional(),
            perQuestionSec: z.number().int().min(8).max(40).optional(),
            maxPlayers: z.number().int().min(2).max(5).optional(),
          })
          .optional(),
      }),
      body,
    );
    return this.game.adminUpdate(id, d);
  }

  @Post('rooms/:id/kick')
  kick(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { userId } = parse(z.object({ userId: z.string().uuid() }), body);
    return this.game.kick(id, userId);
  }

  @Post('rooms/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.game.close(id);
  }

  // ── questions ──

  @Get('questions')
  async listQuestions(@Query('q') q = '', @Query('level') level = '', @Query('type') type = '', @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const conds: SQL[] = [];
    if (q.trim()) conds.push(ilike(questions.prompt, `%${q.trim()}%`));
    if ((LEVELS as readonly string[]).includes(level)) conds.push(eq(questions.level, level as (typeof LEVELS)[number]));
    if ((QUESTION_TYPES as readonly string[]).includes(type)) conds.push(eq(questions.type, type as (typeof QUESTION_TYPES)[number]));
    const where = conds.length ? and(...conds) : undefined;
    const items = await this.db.select().from(questions).where(where).orderBy(desc(questions.id)).limit(PAGE).offset((p - 1) * PAGE);
    const [{ c }] = await this.db.select({ c: count() }).from(questions).where(where);
    return { items, total: c, page: p, pageSize: PAGE };
  }

  @Post('questions')
  async createQuestion(@Body() body: unknown) {
    const [row] = await this.db.insert(questions).values(parse(questionSchema, body)).returning();
    return row;
  }

  @Patch('questions/:id')
  async updateQuestion(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const [row] = await this.db.update(questions).set(parse(questionSchema, body)).where(eq(questions.id, id)).returning();
    if (!row) throw new NotFoundException({ message: 'سوال پیدا نشد' });
    return row;
  }

  @Delete('questions/:id')
  async deleteQuestion(@Param('id', ParseIntPipe) id: number) {
    await this.db.delete(questions).where(eq(questions.id, id));
    return { ok: true };
  }

  /** CSV columns: type,level,prompt,option1,option2,option3,option4,correct(1-4),explanation */
  @Post('questions/import')
  async importQuestions(@Body() body: unknown) {
    const { csv } = parse(z.object({ csv: z.string().min(1).max(2_000_000) }), body);
    const rows = parseCsv(csv);
    const errors: { line: number; message: string }[] = [];
    const ok: (typeof questions.$inferInsert)[] = [];
    rows.forEach((r, i) => {
      if (i === 0 && /type|نوع/i.test(r[0])) return; // header
      const options = r.slice(3, 7).filter(Boolean);
      const res = questionSchema.safeParse({
        type: r[0]?.toUpperCase(),
        level: r[1]?.toUpperCase(),
        prompt: r[2],
        options,
        correctIndex: Number(r[7]) - 1,
        explanation: r[8] || null,
      });
      if (res.success) ok.push(res.data);
      else errors.push({ line: i + 1, message: res.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('، ') });
    });
    if (ok.length) await this.db.insert(questions).values(ok);
    return { imported: ok.length, errors };
  }

  // ── words ──

  @Get('words')
  async listWords(@Query('q') q = '', @Query('level') level = '', @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const conds: SQL[] = [];
    if (q.trim()) conds.push(or(ilike(words.german, `%${q.trim()}%`), ilike(words.persian, `%${q.trim()}%`))!);
    if ((LEVELS as readonly string[]).includes(level)) conds.push(eq(words.level, level as (typeof LEVELS)[number]));
    const where = conds.length ? and(...conds) : undefined;
    const items = await this.db.select().from(words).where(where).orderBy(desc(words.id)).limit(PAGE).offset((p - 1) * PAGE);
    const [{ c }] = await this.db.select({ c: count() }).from(words).where(where);
    return { items, total: c, page: p, pageSize: PAGE };
  }

  @Post('words')
  async createWord(@Body() body: unknown) {
    const d = parse(wordSchema, body);
    const [row] = await this.db
      .insert(words)
      .values(d)
      .onConflictDoNothing()
      .returning();
    if (!row) throw new BadRequestException({ message: 'این لغت در این سطح قبلاً ثبت شده است' });
    return row;
  }

  @Patch('words/:id')
  async updateWord(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const [row] = await this.db.update(words).set(parse(wordSchema, body)).where(eq(words.id, id)).returning();
    if (!row) throw new NotFoundException({ message: 'لغت پیدا نشد' });
    return row;
  }

  @Delete('words/:id')
  async deleteWord(@Param('id', ParseIntPipe) id: number) {
    await this.db.delete(words).where(eq(words.id, id));
    return { ok: true };
  }

  /** CSV columns: level,german,article(der/die/das or empty),plural,persian,example */
  @Post('words/import')
  async importWords(@Body() body: unknown) {
    const { csv } = parse(z.object({ csv: z.string().min(1).max(2_000_000) }), body);
    const rows = parseCsv(csv);
    const errors: { line: number; message: string }[] = [];
    const ok: (typeof words.$inferInsert)[] = [];
    rows.forEach((r, i) => {
      if (i === 0 && /level|سطح/i.test(r[0])) return;
      const res = wordSchema.safeParse({ level: r[0]?.toUpperCase(), german: r[1], article: r[2]?.toLowerCase() || null, plural: r[3] || null, persian: r[4], example: r[5] || null });
      if (res.success) ok.push(res.data);
      else errors.push({ line: i + 1, message: res.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('، ') });
    });
    let imported = 0;
    if (ok.length) imported = (await this.db.insert(words).values(ok).onConflictDoNothing().returning({ id: words.id })).length;
    return { imported, skipped: ok.length - imported, errors };
  }
}


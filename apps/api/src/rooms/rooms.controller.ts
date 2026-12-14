import { Body, ConflictException, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import { isAdmin } from '../auth/users.service';
import { parse, shuffle } from '../common/util';
import { DB, Db } from '../db/db';
import { GAME_MODES, LEVELS, mistakes, QUESTION_TYPES, roomPlayers, rooms, User, users } from '../db/schema';
import { GameService } from '../game/game.service';
import { todayStr, TZ } from '../game/results.service';
import { QuestionBankService } from '../questions/question-bank.service';

const createSchema = z.object({
  name: z.string().trim().min(2).max(40),
  level: z.enum(LEVELS),
  isPrivate: z.boolean(),
  mode: z.enum(GAME_MODES).default('CLASSIC'),
  types: z.array(z.enum(QUESTION_TYPES)).min(1).max(5).default(['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE']),
  questionCount: z.number().int().min(5).max(30),
  durationSec: z.number().int().min(60).max(900),
  perQuestionSec: z.number().int().min(8).max(40).default(15),
  maxPlayers: z.number().int().min(2).max(5).default(5),
});

@Controller()
@UseGuards(AuthGuard)
export class RoomsController {
  constructor(
    private readonly game: GameService,
    private readonly bank: QuestionBankService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get('rooms')
  list() {
    return this.game.listLobby();
  }

  @Get('rooms/availability')
  availability() {
    return this.bank.availability();
  }

  @Post('rooms')
  create(@CurrentUser() user: User, @Body() body: unknown) {
    const d = parse(createSchema, body);
    return this.game.create(user, {
      name: d.name,
      level: d.level,
      isPrivate: d.isPrivate,
      settings: {
        mode: d.mode,
        types: d.mode === 'ARTICLE_BLITZ' ? ['ARTICLE'] : d.types,
        questionCount: d.questionCount,
        durationSec: d.durationSec,
        perQuestionSec: d.mode === 'SPEED_RACE' ? d.perQuestionSec : undefined,
        maxPlayers: d.maxPlayers,
      },
    });
  }

  @Post('rooms/by-code')
  async byCode(@CurrentUser() user: User, @Body() body: unknown) {
    const { code } = parse(z.object({ code: z.string().regex(/^\d{4}$/) }), body);
    const roomId = await this.game.roomIdByCode(code);
    return this.game.join(user, roomId, { code, isAdmin: isAdmin(user) });
  }

  @Get('rooms/current')
  async current(@CurrentUser() user: User) {
    return { roomId: await this.game.currentRoomOf(user.id) };
  }

  // ── practice from the mistakes notebook ──

  @Get('mistakes')
  async mistakesList(@CurrentUser() user: User) {
    const rows = await this.db
      .select()
      .from(mistakes)
      .where(eq(mistakes.userId, user.id))
      .orderBy(asc(mistakes.mastered), desc(mistakes.wrongCount), desc(mistakes.lastWrongAt))
      .limit(200);
    return rows.map((m) => ({
      key: m.key,
      type: m.question.type,
      prompt: m.question.prompt,
      answer: m.question.options[m.question.correctIndex],
      explanation: m.question.explanation ?? null,
      wrongCount: m.wrongCount,
      correctStreak: m.correctStreak,
      mastered: m.mastered,
      lastWrongAt: m.lastWrongAt,
    }));
  }

  @Post('practice')
  async practice(@CurrentUser() user: User) {
    const due = await this.db
      .select()
      .from(mistakes)
      .where(and(eq(mistakes.userId, user.id), eq(mistakes.mastered, false)))
      .orderBy(desc(mistakes.wrongCount), asc(mistakes.updatedAt))
      .limit(10);
    if (!due.length) throw new ConflictException({ message: 'دفتر اشتباه‌هایت خالی است! اول چند بازی کن.', code: 'EMPTY' });
    const qs = shuffle(due.map((m) => m.question));
    return this.game.startSolo(user, 'PRACTICE', user.preferredLevel, qs, Math.max(60, qs.length * 20));
  }

  // ── daily challenge: the same 7 questions for everyone at a level, once a day ──

  @Get('daily')
  async dailyStatus(@CurrentUser() user: User) {
    const today = todayStr();
    const [played] = await this.db
      .select({ roomId: rooms.id, correct: roomPlayers.correct, total: roomPlayers.total })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(and(eq(roomPlayers.userId, user.id), eq(rooms.kind, 'DAILY'), eq(rooms.dailyDate, today)));
    const board = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, correct: roomPlayers.correct, total: roomPlayers.total, timeMs: roomPlayers.timeMs })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .innerJoin(users, eq(users.id, roomPlayers.userId))
      .where(and(eq(rooms.kind, 'DAILY'), eq(rooms.dailyDate, today), eq(rooms.level, user.preferredLevel)))
      .orderBy(desc(roomPlayers.correct), asc(roomPlayers.timeMs))
      .limit(20);
    return {
      date: today,
      level: user.preferredLevel,
      played: played ?? null,
      streak: this.effectiveStreak(user),
      bestStreak: user.bestStreak,
      board,
    };
  }

  private effectiveStreak(u: User) {
    const today = todayStr();
    const yesterday = todayStr(new Date(Date.now() - 86400_000));
    return u.lastDailyDate === today || u.lastDailyDate === yesterday ? u.streak : 0;
  }

  @Post('daily')
  async daily(@CurrentUser() user: User) {
    const status = await this.dailyStatus(user);
    if (status.played) throw new ConflictException({ message: 'چالش امروز را انجام داده‌ای. فردا دوباره بیا!', code: 'DONE' });
    // deterministic per day+level: build once and cache the set in the first daily room's snapshot
    const [first] = await this.db
      .select({ questions: rooms.questions })
      .from(rooms)
      .where(and(eq(rooms.kind, 'DAILY'), eq(rooms.dailyDate, status.date), eq(rooms.level, user.preferredLevel), sql`${rooms.questions} is not null`))
      .limit(1);
    const qs =
      first?.questions ??
      (await this.bank.build(user.preferredLevel, {
        mode: 'CLASSIC',
        types: ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE'],
        questionCount: 7,
        durationSec: 150,
        maxPlayers: 1,
      }));
    if (qs.length < 3) throw new ConflictException({ message: 'برای این سطح هنوز سوال کافی نیست', code: 'NO_QUESTIONS' });
    return this.game.startSolo(user, 'DAILY', user.preferredLevel, qs, 150, status.date);
  }

  // ── global leaderboard ──

  @Get('leaderboard')
  async leaderboard(@CurrentUser() user: User) {
    const top = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, xp: users.xp, gamesPlayed: users.gamesPlayed })
      .from(users)
      .where(and(eq(users.status, 'ACTIVE'), gt(users.gamesPlayed, 0)))
      .orderBy(desc(users.xp), asc(users.createdAt))
      .limit(50);
    const [{ ahead }] = await this.db
      .select({ ahead: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.status, 'ACTIVE'), gt(users.xp, user.xp)));
    // weekly: XP earned in the last 7 days
    const weekly = await this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        avatar: users.avatar,
        xp: sql<number>`sum(${roomPlayers.xpGained})::int`,
      })
      .from(roomPlayers)
      .innerJoin(users, eq(users.id, roomPlayers.userId))
      .where(and(gt(roomPlayers.joinedAt, sql`now() - interval '7 days'`), eq(users.status, 'ACTIVE')))
      .groupBy(users.id)
      .orderBy(desc(sql`sum(${roomPlayers.xpGained})`))
      .limit(50);
    return { top, weekly, me: { id: user.id, xp: user.xp, rank: ahead + 1 }, tz: TZ };
  }

  // ── profile stats ──

  @Get('me/stats')
  async stats(@CurrentUser() user: User) {
    const [agg] = await this.db
      .select({
        games: sql<number>`count(*)::int`,
        wins: sql<number>`count(*) filter (where ${roomPlayers.rank} = 1 and ${rooms.kind} = 'MULTI')::int`,
        correct: sql<number>`coalesce(sum(${roomPlayers.correct}),0)::int`,
        total: sql<number>`coalesce(sum(${roomPlayers.total}),0)::int`,
      })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(eq(roomPlayers.userId, user.id));
    const [m] = await this.db
      .select({ open: sql<number>`count(*) filter (where not ${mistakes.mastered})::int`, mastered: sql<number>`count(*) filter (where ${mistakes.mastered})::int` })
      .from(mistakes)
      .where(eq(mistakes.userId, user.id));
    return { ...agg, accuracy: agg.total ? Math.round((agg.correct / agg.total) * 100) : 0, mistakesOpen: m.open, mistakesMastered: m.mastered, streak: this.effectiveStreak(user), bestStreak: user.bestStreak, xp: user.xp };
  }

  @Post('me/level')
  async setLevel(@CurrentUser() user: User, @Body() body: unknown) {
    const { level } = parse(z.object({ level: z.enum(LEVELS) }), body);
    await this.db.update(users).set({ preferredLevel: level }).where(eq(users.id, user.id));
    return { level };
  }
}


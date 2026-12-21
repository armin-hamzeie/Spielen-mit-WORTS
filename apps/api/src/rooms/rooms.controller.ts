import { Body, ConflictException, Controller, Get, Inject, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import { isAdmin } from '../auth/users.service';
import { parse, shuffle } from '../common/util';
import { DB, Db } from '../db/db';
import { LEVELS, mistakes, roomPlayers, rooms, User, users } from '../db/schema';
import { GameService } from '../game/game.service';
import { todayStr, TZ } from '../game/results.service';
import { QuestionBankService } from '../questions/question-bank.service';
import { roomCreateSchema, roomPatchSchema } from './room.schemas';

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
    const d = parse(roomCreateSchema, body);
    return this.game.create(user, {
      name: d.name,
      level: d.level,
      isPrivate: d.isPrivate,
      settings: {
        mode: d.mode,
        types: d.types,
        questionCount: d.questionCount,
        durationSec: d.durationSec,
        perQuestionSec: d.mode === 'SPEED_RACE' ? d.perQuestionSec : undefined,
        maxPlayers: d.maxPlayers,
      },
    });
  }

  /** Host edits the room in the waiting room (admin: any time, via the admin panel too). */
  @Patch('rooms/:id')
  update(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.game.update(user, id, isAdmin(user), parse(roomPatchSchema, body));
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
      image: m.question.image ?? null,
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

  // ── daily challenge: 7 fresh random questions a day; nothing answered correctly in an earlier daily comes back ──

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
    // a new random set for this player: questions whose last daily answer was correct are not asked again;
    // ones answered wrong (or left unanswered) may come back so they can be learned
    const mastered = await this.dailyMastered(user.id);
    const qs = await this.bank.build(
      user.preferredLevel,
      { mode: 'CLASSIC', types: ['VOCAB', 'GRAMMAR', 'ARTICLE', 'DE_FA', 'FA_DE'], questionCount: 7, durationSec: 150, maxPlayers: 1 },
      mastered,
    );
    if (qs.length < 3) throw new ConflictException({ message: 'برای این سطح هنوز سوال کافی نیست', code: 'NO_QUESTIONS' });
    return this.game.startSolo(user, 'DAILY', user.preferredLevel, qs, 150, status.date);
  }

  /** keys whose most recent answer in a daily challenge was correct */
  private async dailyMastered(userId: string) {
    const res = await this.db.execute<{ key: string }>(sql`
      select key from (
        select distinct on (a->>'key') a->>'key' as key, (a->>'correct')::boolean as correct
        from room_players rp
        join rooms r on r.id = rp.room_id
        cross join lateral jsonb_array_elements(rp.answers) a
        where rp.user_id = ${userId} and r.kind = 'DAILY'
        order by a->>'key', r.created_at desc
      ) last where correct`);
    return new Set(res.rows.map((r) => r.key));
  }

  // ── global leaderboard ──

  @Get('leaderboard')
  async leaderboard(@CurrentUser() user: User) {
    const top = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, xp: users.xp, level: users.preferredLevel, streak: users.streak, lastDailyDate: users.lastDailyDate, games: users.gamesPlayed })
      .from(users)
      .where(and(eq(users.status, 'ACTIVE'), gt(users.gamesPlayed, 0)))
      .orderBy(desc(users.xp), asc(users.createdAt))
      .limit(100);
    const [{ ahead, players }] = await this.db
      .select({
        ahead: sql<number>`(count(*) filter (where ${users.xp} > ${user.xp}))::int`,
        players: sql<number>`(count(*) filter (where ${users.gamesPlayed} > 0))::int`,
      })
      .from(users)
      .where(eq(users.status, 'ACTIVE'));
    // weekly: XP earned in the last 7 days
    const weekXp = sql<number>`sum(${roomPlayers.xpGained})::int`;
    const weekly = await this.db
      .select({ id: users.id, displayName: users.displayName, avatar: users.avatar, xp: weekXp, level: users.preferredLevel, streak: users.streak, lastDailyDate: users.lastDailyDate, games: sql<number>`count(*)::int` })
      .from(roomPlayers)
      .innerJoin(users, eq(users.id, roomPlayers.userId))
      .where(and(gt(roomPlayers.joinedAt, sql`now() - interval '7 days'`), eq(users.status, 'ACTIVE')))
      .groupBy(users.id)
      .having(sql`sum(${roomPlayers.xpGained}) > 0`)
      .orderBy(desc(sql`sum(${roomPlayers.xpGained})`), asc(users.createdAt))
      .limit(100);
    // my place this week, also when I am outside the top 100
    const res = await this.db.execute<{ xp: number; ahead: number; players: number }>(sql`
      with w as (
        select rp.user_id, sum(rp.xp_gained)::int as xp from room_players rp join users u on u.id = rp.user_id
        where rp.joined_at > now() - interval '7 days' and u.status = 'ACTIVE' group by rp.user_id having sum(rp.xp_gained) > 0
      )
      select coalesce((select xp from w where user_id = ${user.id}), 0)::int as xp,
        (select count(*) from w where xp > coalesce((select xp from w where user_id = ${user.id}), 0))::int as ahead,
        (select count(*) from w)::int as players`);
    const wk = res.rows[0] ?? { xp: 0, ahead: 0, players: 0 };
    // a streak only counts while it is alive (played today or yesterday)
    const live = <R extends { streak: number; lastDailyDate: string | null }>({ lastDailyDate, ...r }: R) => ({ ...r, streak: this.effectiveStreak({ ...r, lastDailyDate } as unknown as User) });
    return {
      top: top.map(live),
      weekly: weekly.map(live),
      me: { id: user.id, xp: user.xp, rank: ahead + 1, players },
      meWeekly: { xp: Number(wk.xp), rank: wk.xp > 0 ? Number(wk.ahead) + 1 : null, players: Number(wk.players) },
      tz: TZ,
    };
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


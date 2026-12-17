import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB, Db } from '../db/db';
import { mistakes, QuestionSnapshot, roomPlayers, rooms, users } from '../db/schema';
import type { LivePlayer, LiveRoom, PlayerResult, Progress } from './types';

export const TZ = 'Asia/Tehran';
export function todayStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function yesterdayStr() {
  return todayStr(new Date(Date.now() - 86400_000));
}

const RANK_BONUS = [30, 15, 5];

/** Turns raw progress into ranked results and persists everything once, at the end. */
@Injectable()
export class ResultsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  rank(room: LiveRoom, qs: QuestionSnapshot[], players: LivePlayer[], all: Record<string, Progress>): PlayerResult[] {
    const total = qs.length;
    const speed = room.settings.mode === 'SPEED_RACE';
    const rows = players.map((p) => {
      const prog = all[p.id] ?? { idx: 0, shownAt: 0, answers: [] };
      const correct = prog.answers.filter((a) => a.correct).length;
      const timeMs = speed
        ? prog.answers.reduce((s, a) => s + a.timeMs, 0)
        : Math.max(0, (prog.finishedAt ?? room.endsAt ?? Date.now()) - (room.startAt ?? 0));
      const points = speed ? prog.answers.reduce((s, a) => s + (a.points ?? 0), 0) : correct * 10;
      return {
        user: { id: p.id, displayName: p.displayName, avatar: p.avatar },
        correct,
        total,
        percent: total ? Math.round((correct / total) * 100) : 0,
        timeMs,
        points,
        rank: 0,
        xpGained: 0,
        left: p.left || undefined,
      } satisfies PlayerResult;
    });
    rows.sort((a, b) => (speed ? b.points - a.points : 0) || b.correct - a.correct || a.timeMs - b.timeMs);
    rows.forEach((r, i) => {
      // equal score and time share a rank
      const prev = rows[i - 1];
      r.rank = prev && prev.correct === r.correct && prev.timeMs === r.timeMs && prev.points === r.points ? prev.rank : i + 1;
      const multi = room.kind === 'MULTI' && rows.length > 1;
      r.xpGained = r.correct * 10 + (multi && r.correct > 0 ? RANK_BONUS[r.rank - 1] ?? 0 : 0) + (room.kind === 'DAILY' ? 20 : 0);
    });
    return rows;
  }

  async finalize(room: LiveRoom, qs: QuestionSnapshot[], players: LivePlayer[], all: Record<string, Progress>) {
    const results = this.rank(room, qs, players, all);
    const byKey = new Map(qs.map((q) => [q.key, q]));
    const today = todayStr();

    await this.db.transaction(async (tx) => {
      await tx.update(rooms).set({ status: 'FINISHED', endedAt: new Date() }).where(eq(rooms.id, room.gameId ?? room.id));
      if (results.length) {
        await tx.insert(roomPlayers).values(
          results.map((r) => {
            const prog = all[r.user.id];
            // pad unanswered questions so the review can list them
            const answered = new Set(prog?.answers.map((a) => a.key));
            const answers = [...(prog?.answers ?? []), ...qs.filter((q) => !answered.has(q.key)).map((q) => ({ key: q.key, chosenIndex: null, correct: false, timeMs: 0 }))];
            return {
              roomId: room.gameId ?? room.id,
              userId: r.user.id,
              rank: r.rank,
              correct: r.correct,
              total: r.total,
              timeMs: r.timeMs,
              points: r.points,
              xpGained: r.xpGained,
              answers,
            };
          }),
        );
      }
      for (const r of results) {
        await tx
          .update(users)
          .set({ xp: sql`${users.xp} + ${r.xpGained}`, gamesPlayed: sql`${users.gamesPlayed} + 1` })
          .where(eq(users.id, r.user.id));
      }

      // Mistakes notebook: wrong answers are added, right answers in practice count toward mastery.
      for (const r of results) {
        const prog = all[r.user.id];
        if (!prog) continue;
        const wrong = prog.answers.filter((a) => !a.correct && a.chosenIndex !== null);
        for (const a of wrong) {
          const q = byKey.get(a.key);
          if (!q) continue;
          await tx
            .insert(mistakes)
            .values({ userId: r.user.id, key: q.key, question: q })
            .onConflictDoUpdate({
              target: [mistakes.userId, mistakes.key],
              set: { wrongCount: sql`${mistakes.wrongCount} + 1`, correctStreak: 0, mastered: false, lastWrongAt: new Date(), updatedAt: new Date(), question: q },
            });
        }
        const right = prog.answers.filter((a) => a.correct).map((a) => a.key);
        if (right.length) {
          await tx
            .update(mistakes)
            .set({
              correctStreak: sql`${mistakes.correctStreak} + 1`,
              mastered: sql`${mistakes.correctStreak} + 1 >= 2`,
              updatedAt: new Date(),
            })
            .where(and(eq(mistakes.userId, r.user.id), inArray(mistakes.key, right)));
        }
      }

      if (room.kind === 'DAILY') {
        for (const r of results) {
          const [u] = await tx.select().from(users).where(eq(users.id, r.user.id));
          if (!u || u.lastDailyDate === today) continue;
          const streak = u.lastDailyDate === yesterdayStr() ? u.streak + 1 : 1;
          await tx
            .update(users)
            .set({ streak, bestStreak: Math.max(streak, u.bestStreak), lastDailyDate: today })
            .where(eq(users.id, u.id));
        }
      }
    });
    return results;
  }
}

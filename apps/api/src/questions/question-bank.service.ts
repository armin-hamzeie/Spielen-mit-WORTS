import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { DB, Db } from '../db/db';
import { ARTICLES, Level, LEVELS, QuestionSnapshot, QuestionType, questions, RoomSettings, words, Word } from '../db/schema';
import { sample, shuffle } from '../common/util';

const withArticle = (w: Word) => (w.article ? `${w.article} ${w.german}` : w.german);

/**
 * Builds the question set for a game. Hand-written questions come from `questions`;
 * ARTICLE / DE_FA / FA_DE questions are also generated from the word bank so the
 * admin only needs to add a word once.
 */
@Injectable()
export class QuestionBankService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Exact level first, then lower levels as a fallback when the pool is small. */
  private levelsFor(level: Level): Level[] {
    const i = LEVELS.indexOf(level);
    return [level, ...LEVELS.slice(0, i).reverse()];
  }

  async build(level: Level, settings: RoomSettings): Promise<QuestionSnapshot[]> {
    const types: QuestionType[] = settings.mode === 'ARTICLE_BLITZ' ? ['ARTICLE'] : settings.types;
    const count = settings.questionCount;
    const levels = this.levelsFor(level);

    const pools = new Map<QuestionType, QuestionSnapshot[]>();
    for (const lv of levels) {
      const handWritten = await this.db
        .select()
        .from(questions)
        .where(and(eq(questions.level, lv), eq(questions.active, true), inArray(questions.type, types)));
      const wordRows = await this.db.select().from(words).where(and(eq(words.level, lv), eq(words.active, true)));
      for (const t of types) {
        const pool = pools.get(t) ?? [];
        if (pool.length >= count) continue;
        for (const q of shuffle(handWritten.filter((h) => h.type === t))) {
          pool.push({
            key: `q:${q.id}`,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
          });
        }
        pool.push(...this.generate(t, wordRows));
        pools.set(t, pool);
      }
    }

    // Round-robin across the chosen types so a 10-question game gets a fair mix.
    const used = new Set<string>();
    const result: QuestionSnapshot[] = [];
    const order = shuffle(types);
    let guard = 0;
    while (result.length < count && guard++ < count * types.length * 4) {
      const t = order[result.length % order.length];
      const pool = pools.get(t) ?? [];
      const next = pool.find((q) => !used.has(q.key.replace(/:(DE_FA|FA_DE|ARTICLE)$/, '')));
      if (!next) {
        // this type ran dry: drop it from the rotation
        order.splice(order.indexOf(t), 1);
        if (!order.length) break;
        continue;
      }
      used.add(next.key.replace(/:(DE_FA|FA_DE|ARTICLE)$/, ''));
      result.push(next);
    }
    return shuffle(result);
  }

  private generate(type: QuestionType, rows: Word[]): QuestionSnapshot[] {
    const out: QuestionSnapshot[] = [];
    if (type === 'ARTICLE') {
      for (const w of shuffle(rows.filter((r) => r.article && (ARTICLES as readonly string[]).includes(r.article)))) {
        out.push({
          key: `w:${w.id}:ARTICLE`,
          type,
          prompt: w.german,
          options: [...ARTICLES],
          correctIndex: ARTICLES.indexOf(w.article as (typeof ARTICLES)[number]),
          explanation: `${withArticle(w)}${w.plural ? ` (جمع: die ${w.plural})` : ''} — ${w.persian}`,
          noun: w.german,
        });
      }
    }
    if (type === 'DE_FA' || type === 'FA_DE') {
      if (rows.length < 4) return out;
      for (const w of shuffle(rows)) {
        // prefer distractors of the same kind (noun vs verb/adjective) so the answer can't be guessed from the form
        const others = rows.filter((r) => r.id !== w.id && r.persian !== w.persian && r.german !== w.german);
        const same = others.filter((r) => !!r.article === !!w.article);
        const distractors = sample(same, 3);
        if (distractors.length < 3) distractors.push(...sample(others.filter((r) => !distractors.includes(r)), 3 - distractors.length));
        if (distractors.length < 3) continue;
        const all = shuffle([w, ...distractors]);
        out.push({
          key: `w:${w.id}:${type}`,
          type,
          prompt: type === 'DE_FA' ? withArticle(w) : w.persian,
          options: all.map((x) => (type === 'DE_FA' ? x.persian : withArticle(x))),
          correctIndex: all.indexOf(w),
          explanation: `${withArticle(w)} = ${w.persian}${w.example ? `\n${w.example}` : ''}`,
        });
      }
    }
    return out;
  }

  /** Count of available questions per level, for the create-room screen. */
  async availability() {
    const q = await this.db.select({ level: questions.level, type: questions.type }).from(questions).where(eq(questions.active, true));
    const w = await this.db
      .select({ level: words.level, article: words.article })
      .from(words)
      .where(eq(words.active, true));
    const res: Record<string, Record<string, number>> = {};
    for (const lv of LEVELS) res[lv] = { VOCAB: 0, GRAMMAR: 0, ARTICLE: 0, DE_FA: 0, FA_DE: 0 };
    for (const r of q) res[r.level][r.type]++;
    for (const r of w) {
      res[r.level].DE_FA++;
      res[r.level].FA_DE++;
      if (r.article) res[r.level].ARTICLE++;
    }
    return res;
  }
}

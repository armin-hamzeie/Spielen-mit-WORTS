import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { DB, Db } from '../db/db';
import { ARTICLES, Level, LEVELS, QUESTION_TYPES, QuestionSnapshot, QuestionType, questions, RoomSettings, words, Word } from '../db/schema';
import { shuffle } from '../common/util';
import { pickDistractors } from './distractors';
import { Picture, PICTURES } from './pictures';

const picUrl = (p: Picture) => `/pics/${p.slug}.svg`;
const picName = (p: Picture) => `${p.article} ${p.german}`;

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

  /** Question types a room really draws from: Blitz is article-only, Mix uses every type. */
  static typesFor(settings: Pick<RoomSettings, 'mode' | 'types'>): QuestionType[] {
    if (settings.mode === 'ARTICLE_BLITZ') return ['ARTICLE'];
    if (settings.mode === 'MIX') return [...QUESTION_TYPES];
    return settings.types.length ? settings.types : [...QUESTION_TYPES];
  }

  /**
   * `avoid`: question keys this player should not see again (daily challenge: answered correctly before).
   * They are only used when nothing fresh is left, so a round is never short.
   */
  async build(level: Level, settings: RoomSettings, avoid?: Set<string>): Promise<QuestionSnapshot[]> {
    const fresh = (q: QuestionSnapshot) => !avoid?.has(q.key);
    const types = QuestionBankService.typesFor(settings);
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
        if (pool.filter(fresh).length >= count) continue;
        for (const q of shuffle(handWritten.filter((h) => h.type === t))) {
          pool.push({
            key: `q:${q.id}`,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
            ...(q.image ? { image: q.image } : {}),
          });
        }
        pool.push(...(t === 'PICTURE' ? this.pictures(lv) : this.generate(t, wordRows)));
        pools.set(t, pool);
      }
    }
    // fresh questions first (keeping the shuffled order), already-mastered ones only as a last resort
    if (avoid?.size) for (const [t, pool] of pools) pools.set(t, [...pool.filter(fresh), ...pool.filter((q) => !fresh(q))]);

    // Only the chosen types ever appear. Classic: round-robin for a fair mix; Mix: a random type for every question.
    const used = new Set<string>();
    const result: QuestionSnapshot[] = [];
    const order = shuffle(types.filter((t) => pools.get(t)?.length));
    const baseKey = (k: string) => k.replace(/:(DE_FA|FA_DE|ARTICLE)$/, '');
    let guard = 0;
    while (result.length < count && order.length && guard++ < count * types.length * 4) {
      const t = settings.mode === 'MIX' ? order[Math.floor(Math.random() * order.length)] : order[result.length % order.length];
      const pool = pools.get(t) ?? [];
      const next = pool.find((q) => !used.has(baseKey(q.key)));
      if (!next) {
        // this type ran dry: drop it from the rotation
        order.splice(order.indexOf(t), 1);
        continue;
      }
      used.add(baseKey(next.key));
      result.push(next);
    }
    return settings.mode === 'MIX' ? result : shuffle(result);
  }

  /** PICTURE questions from the built-in picture set: "what is this?" or "which article?". */
  private pictures(level: Level): QuestionSnapshot[] {
    const here = PICTURES.filter((p) => p.level === level);
    const out: QuestionSnapshot[] = [];
    for (const p of shuffle(here)) {
      const explanation = `${picName(p)} = ${p.persian}`;
      const roll = Math.random();
      if (roll < 0.25) {
        out.push({
          key: `p:${p.slug}`,
          type: 'PICTURE',
          image: picUrl(p),
          prompt: 'der, die oder das?',
          options: [...ARTICLES],
          correctIndex: ARTICLES.indexOf(p.article),
          explanation,
          noun: p.german,
        });
        continue;
      }
      // distractors: other pictures of this level (same article where possible), then any level
      let distractors = pickDistractors(p, here);
      if (distractors.length < 3) distractors = [...distractors, ...pickDistractors(p, PICTURES.filter((o) => !distractors.includes(o)), 3 - distractors.length)];
      const all = shuffle([p, ...distractors]);
      const persian = roll < 0.4 && (level === 'A1' || level === 'A2');
      out.push({
        key: `p:${p.slug}`,
        type: 'PICTURE',
        image: picUrl(p),
        prompt: persian ? 'این تصویر چیست؟' : 'Was ist das?',
        options: all.map((o) => (persian ? o.persian : picName(o))),
        correctIndex: all.indexOf(p),
        explanation,
      });
    }
    return out;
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
        // wrong options of the same kind, article and length, never with the same meaning (see distractors.ts)
        const distractors = pickDistractors(w, rows);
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
    for (const lv of LEVELS) res[lv] = { VOCAB: 0, GRAMMAR: 0, ARTICLE: 0, DE_FA: 0, FA_DE: 0, PICTURE: 0 };
    for (const p of PICTURES) res[p.level].PICTURE++;
    for (const r of q) res[r.level][r.type]++;
    for (const r of w) {
      res[r.level].DE_FA++;
      res[r.level].FA_DE++;
      if (r.article) res[r.level].ARTICLE++;
    }
    return res;
  }
}

import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { ALL_WORDS, CONTENT_VERSION } from './content';
import { DB, Db } from './db';
import { appMeta, LEVELS, questions, words } from './schema';
import { SEED_QUESTIONS } from './seed-data';

const KEY = 'content_version';

/**
 * Adds the built-in word bank and questions. Runs once per CONTENT_VERSION: a new version adds only what is
 * missing (same word + level, or same question prompt + level), so the admin's edits stay and deleted items
 * from an older version are not brought back.
 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger('Seed');
  constructor(@Inject(DB) private readonly db: Db) {}

  async onApplicationBootstrap() {
    const [row] = await this.db.select().from(appMeta).where(eq(appMeta.key, KEY));
    const applied = Number(row?.value ?? 0);
    if (applied >= CONTENT_VERSION) return;

    let addedWords = 0;
    let addedQuestions = 0;
    await this.db.transaction(async (tx) => {
      for (const level of LEVELS) {
        const w = ALL_WORDS[level].map(([german, article, plural, persian, example]) => ({ level, german, article, plural, persian, example: example ?? null }));
        for (let i = 0; i < w.length; i += 200) {
          const res = await tx.insert(words).values(w.slice(i, i + 200)).onConflictDoNothing().returning({ id: words.id });
          addedWords += res.length;
        }
        const q = SEED_QUESTIONS[level];
        if (!q.length) continue;
        const existing = await tx
          .select({ prompt: questions.prompt })
          .from(questions)
          .where(and(eq(questions.level, level), inArray(questions.prompt, q.map((x) => x[1]))));
        const have = new Set(existing.map((e) => e.prompt));
        const fresh = q.filter((x) => !have.has(x[1])).map(([type, prompt, options, correctIndex, explanation]) => ({ level, type, prompt, options, correctIndex, explanation }));
        if (fresh.length) addedQuestions += (await tx.insert(questions).values(fresh).returning({ id: questions.id })).length;
      }
      await tx
        .insert(appMeta)
        .values({ key: KEY, value: String(CONTENT_VERSION) })
        .onConflictDoUpdate({ target: appMeta.key, set: { value: String(CONTENT_VERSION) } });
    });
    this.log.log(`Content v${CONTENT_VERSION}: added ${addedWords} words and ${addedQuestions} questions`);
  }
}

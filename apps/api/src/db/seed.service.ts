import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { count } from 'drizzle-orm';
import { DB, Db } from './db';
import { LEVELS, questions, words } from './schema';
import { SEED_QUESTIONS, SEED_WORDS } from './seed-data';

/** Fills an empty database with a starter word bank and questions so the game is playable at once. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  constructor(@Inject(DB) private readonly db: Db) {}

  async onApplicationBootstrap() {
    const [{ c }] = await this.db.select({ c: count() }).from(words);
    const [{ c: qc }] = await this.db.select({ c: count() }).from(questions);
    if (c > 0 || qc > 0) return;
    for (const level of LEVELS) {
      const w = SEED_WORDS[level].map(([german, article, plural, persian, example]) => ({ level, german, article, plural, persian, example: example ?? null }));
      if (w.length) await this.db.insert(words).values(w).onConflictDoNothing();
      const q = SEED_QUESTIONS[level].map(([type, prompt, options, correctIndex, explanation]) => ({ level, type, prompt, options, correctIndex, explanation }));
      if (q.length) await this.db.insert(questions).values(q);
    }
    new Logger('Seed').log('Inserted starter words and questions');
  }
}

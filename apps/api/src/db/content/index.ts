import type { Level } from '../schema';
import { SEED_QUESTIONS, SEED_WORDS } from '../seed-data';
import { QUESTIONS_A1 } from './questions-a1';
import { QUESTIONS_A2 } from './questions-a2';
import { QUESTIONS_B1 } from './questions-b1';
import { QUESTIONS_B2 } from './questions-b2';
import type { SeedQuestion, WordRow } from './types';
import { WORDS_A1 } from './words-a1';
import { WORDS_A1_MORE } from './words-a1-more';
import { WORDS_A2 } from './words-a2';
import { WORDS_A2_MORE } from './words-a2-more';
import { WORDS_B1 } from './words-b1';
import { WORDS_B1_MORE } from './words-b1-more';
import { WORDS_B2 } from './words-b2';
import { WORDS_B2_MORE } from './words-b2-more';

/**
 * Bump when words or questions are added, so existing databases receive them once on the next start.
 * Words the admin deleted are not brought back after their version has been applied.
 */
export const CONTENT_VERSION = 3;

export const ALL_WORDS: Record<Level, WordRow[]> = {
  A1: [...SEED_WORDS.A1, ...WORDS_A1, ...WORDS_A1_MORE],
  A2: [...SEED_WORDS.A2, ...WORDS_A2, ...WORDS_A2_MORE],
  B1: [...SEED_WORDS.B1, ...WORDS_B1, ...WORDS_B1_MORE],
  B2: [...SEED_WORDS.B2, ...WORDS_B2, ...WORDS_B2_MORE],
};

/** Hand-written questions: the first starter set plus the v3 set (about 60 grammar + 60 vocabulary per level). */
export const ALL_QUESTIONS: Record<Level, SeedQuestion[]> = {
  A1: [...(SEED_QUESTIONS.A1 as SeedQuestion[]), ...QUESTIONS_A1],
  A2: [...(SEED_QUESTIONS.A2 as SeedQuestion[]), ...QUESTIONS_A2],
  B1: [...(SEED_QUESTIONS.B1 as SeedQuestion[]), ...QUESTIONS_B1],
  B2: [...(SEED_QUESTIONS.B2 as SeedQuestion[]), ...QUESTIONS_B2],
};

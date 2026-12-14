import type { Level } from '../schema';
import { SEED_WORDS } from '../seed-data';
import type { WordRow } from './types';
import { WORDS_A1 } from './words-a1';
import { WORDS_A2 } from './words-a2';
import { WORDS_B1 } from './words-b1';
import { WORDS_B2 } from './words-b2';

/**
 * Bump when words or questions are added, so existing databases receive them once on the next start.
 * Words the admin deleted are not brought back after their version has been applied.
 */
export const CONTENT_VERSION = 2;

export const ALL_WORDS: Record<Level, WordRow[]> = {
  A1: [...SEED_WORDS.A1, ...WORDS_A1],
  A2: [...SEED_WORDS.A2, ...WORDS_A2],
  B1: [...SEED_WORDS.B1, ...WORDS_B1],
  B2: [...SEED_WORDS.B2, ...WORDS_B2],
};

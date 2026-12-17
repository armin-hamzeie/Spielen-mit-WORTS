import { shuffle } from '../common/util';

/** The parts of a word that matter for picking wrong options. */
export interface WordLike {
  german: string;
  article: string | null;
  persian: string;
}

type Kind = 'noun' | 'verb' | 'other';

export function kindOf(w: WordLike): Kind {
  if (w.article) return 'noun';
  const g = w.german.trim();
  if (/^sich /.test(g) || (/^[a-zäöü]/.test(g) && /(en|ern|eln)$/.test(g) && !g.includes(' '))) return 'verb';
  return 'other';
}

/** Meaning parts ("شیر (نوشیدنی)؛ لبنیات" → ["شیر", "لبنیات"]), without notes in parentheses. */
export function meaningParts(persian: string): string[] {
  return persian
    .split(/[،؛,]/)
    .map((p) => p.replace(/\([^)]*\)/g, '').trim())
    .filter(Boolean);
}

const prefixLen = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

/**
 * Picks `n` wrong options that are hard to rule out by form alone:
 * - same kind of word (noun / verb / other), so the grammar of the options gives nothing away;
 * - for nouns, several with the same article, so "der/die/das" is not a hint;
 * - similar length, and sometimes a similar beginning (Fahrer / Fahrrad);
 * - never a word that shares a meaning with the answer (that would make two options right).
 * A little randomness keeps the same word from always getting the same three options.
 */
export function pickDistractors<T extends WordLike>(target: T, pool: T[], n = 3, random: () => number = Math.random): T[] {
  const kind = kindOf(target);
  const parts = new Set(meaningParts(target.persian));
  const g = target.german.toLowerCase();
  const candidates = pool.filter(
    (w) => w !== target && w.german !== target.german && w.persian !== target.persian && !meaningParts(w.persian).some((p) => parts.has(p)),
  );
  const score = (w: T) => {
    let s = 0;
    if (kindOf(w) === kind) s += 10;
    if (kind === 'noun' && w.article === target.article) s += 3;
    const lenRatio = Math.min(w.german.length, target.german.length) / Math.max(w.german.length, target.german.length);
    s += lenRatio * 2;
    const faRatio = Math.min(w.persian.length, target.persian.length) / Math.max(w.persian.length, target.persian.length);
    s += faRatio;
    if (prefixLen(w.german.toLowerCase(), g) >= 3) s += 2;
    return s + random() * 3;
  };
  // look at a random slice of the pool, so big word banks stay fast and the choice varies
  const slice = shuffle(candidates).slice(0, 60);
  const ranked = slice.map((w) => ({ w, s: score(w) })).sort((a, b) => b.s - a.s);
  const chosen: T[] = [];
  for (const { w } of ranked) {
    if (chosen.length >= n) break;
    // two options with the same meaning would also be confusing
    if (chosen.some((c) => meaningParts(c.persian).some((p) => meaningParts(w.persian).includes(p)))) continue;
    chosen.push(w);
  }
  return chosen;
}

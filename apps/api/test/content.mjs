// Checks the built-in word bank for mistakes that would produce wrong or ambiguous questions.
// Run after `pnpm build`: node test/content.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ALL_WORDS } = require('../dist/db/content/index.js');
const { SEED_QUESTIONS } = require('../dist/db/seed-data.js');

const errors = [];
const seen = new Map();
const norm = (s) => s.replace(/\([^)]*\)/g, '').trim();
const parts = (fa) => fa.split(/[،؛]/).map((p) => p.trim()).filter(Boolean);

for (const [level, rows] of Object.entries(ALL_WORDS)) {
  const meaningOwner = new Map();
  for (const [german, article, plural, persian] of rows) {
    const where = `${level} ${german}`;
    if (seen.has(german)) errors.push(`${where}: duplicate (also in ${seen.get(german)})`);
    seen.set(german, level);
    const isNoun = /^[A-ZÄÖÜ]/.test(german);
    if (isNoun && !article) errors.push(`${where}: noun without article`);
    if (!isNoun && article) errors.push(`${where}: article on a non-noun`);
    if (article && !['der', 'die', 'das'].includes(article)) errors.push(`${where}: bad article ${article}`);
    if (plural && !isNoun) errors.push(`${where}: plural on a non-noun`);
    if (plural && !/^[A-ZÄÖÜ]/.test(plural)) errors.push(`${where}: plural must be capitalised`);
    if (!persian || /[A-Za-z]/.test(persian)) errors.push(`${where}: Persian meaning missing or contains Latin letters`);
    if (german !== german.trim() || /\s{2,}/.test(german)) errors.push(`${where}: stray spaces`);
    // a meaning part is ambiguous if another word has the same part, or if one of them is the bare form
    // of the other (e.g. "دختر" and "دختر (فرزند)"); different notes in parentheses are fine
    for (const p of parts(persian)) {
      const clash = meaningOwner.get(`x:${p}`) ?? (p === norm(p) ? meaningOwner.get(`s:${p}`) : meaningOwner.get(`b:${norm(p)}`));
      if (clash && clash !== german) errors.push(`${level}: meaning "${p}" clashes between ${clash} and ${german} (ambiguous meaning questions)`);
      meaningOwner.set(`x:${p}`, german);
      meaningOwner.set(`s:${norm(p)}`, german);
      if (p === norm(p)) meaningOwner.set(`b:${p}`, german);
    }
  }
}
for (const [level, qs] of Object.entries(SEED_QUESTIONS)) {
  for (const [type, prompt, options, correct] of qs) {
    if (options.length < 2 || options.length > 4) errors.push(`${level} "${prompt}": needs 2–4 options`);
    if (correct < 0 || correct >= options.length) errors.push(`${level} "${prompt}": correct index out of range`);
    if (new Set(options).size !== options.length) errors.push(`${level} "${prompt}": duplicate options`);
    if (!type) errors.push(`${level} "${prompt}": missing type`);
  }
}
const total = Object.values(ALL_WORDS).reduce((n, r) => n + r.length, 0);
const nouns = Object.values(ALL_WORDS).flat().filter((r) => r[1]).length;
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`CONTENT CHECK FAILED: ${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`CONTENT OK: ${total} words (${nouns} nouns), ${Object.values(SEED_QUESTIONS).flat().length} questions`);

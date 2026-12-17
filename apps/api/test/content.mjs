// Checks the built-in word bank for mistakes that would produce wrong or ambiguous questions.
// Run after `pnpm build`: node test/content.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ALL_WORDS, ALL_QUESTIONS: SEED_QUESTIONS } = require('../dist/db/content/index.js');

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
const MIN_PER_TYPE = 60;
const WORDS_MIN = 1500;
for (const [level, qs] of Object.entries(SEED_QUESTIONS)) {
  const prompts = new Set();
  const perType = {};
  let longest = 0;
  let positions = [0, 0, 0, 0];
  for (const [type, prompt, options, correct, explanation] of qs) {
    perType[type] = (perType[type] ?? 0) + 1;
    // the database keeps one question per prompt and level, so a repeated prompt would silently be lost
    if (prompts.has(prompt)) errors.push(`${level} "${prompt}": prompt used twice`);
    prompts.add(prompt);
    if (!explanation || explanation.trim().length < 5) errors.push(`${level} "${prompt}": explanation missing`);
    if (options.some((o) => !o.trim())) errors.push(`${level} "${prompt}": empty option`);
    if (/___/.test(prompt) && options.some((o) => o.includes('___'))) errors.push(`${level} "${prompt}": option contains a blank`);
    if (options.length === 4) {
      positions[correct]++;
      const lens = options.map((o) => o.length);
      if (lens[correct] === Math.max(...lens) && lens.filter((l) => l === lens[correct]).length === 1) longest++;
    }
    if (options.length < 2 || options.length > 4) errors.push(`${level} "${prompt}": needs 2–4 options`);
    if (correct < 0 || correct >= options.length) errors.push(`${level} "${prompt}": correct index out of range`);
    if (new Set(options).size !== options.length) errors.push(`${level} "${prompt}": duplicate options`);
    if (!type) errors.push(`${level} "${prompt}": missing type`);
  }
  for (const t of ['GRAMMAR', 'VOCAB']) if ((perType[t] ?? 0) < MIN_PER_TYPE) errors.push(`${level}: only ${perType[t] ?? 0} ${t} questions (at least ${MIN_PER_TYPE})`);
  // guessing tricks must not work: the right answer should not usually be the longest one or sit in one place
  const four = positions.reduce((a, b) => a + b, 0);
  if (longest / four > 0.45) errors.push(`${level}: the right answer is the longest option in ${Math.round((100 * longest) / four)}% of questions (max 45%)`);
  if (Math.max(...positions) / four > 0.4) errors.push(`${level}: right answers bunch up in one position (${positions.join('/')})`);
  console.log(`${level}: ${perType.GRAMMAR} grammar, ${perType.VOCAB} vocabulary; right answer longest in ${Math.round((100 * longest) / four)}%, positions ${positions.join('/')}`);
}
// generated questions: wrong options must be three, never share a meaning with the answer, and mostly be the same kind of word
const { pickDistractors, kindOf, meaningParts } = require('../dist/questions/distractors.js');
for (const [level, rows] of Object.entries(ALL_WORDS)) {
  const pool = rows.map(([german, article, , persian]) => ({ german, article, persian }));
  let sameKind = 0;
  let sameArticle = 0;
  let nouns = 0;
  for (const w of pool) {
    const d = pickDistractors(w, pool);
    if (d.length !== 3) errors.push(`${level} ${w.german}: only ${d.length} wrong options`);
    const parts = meaningParts(w.persian);
    for (const x of d) if (meaningParts(x.persian).some((p) => parts.includes(p))) errors.push(`${level} ${w.german}: wrong option ${x.german} has the same meaning`);
    sameKind += d.filter((x) => kindOf(x) === kindOf(w)).length;
    if (w.article) {
      nouns++;
      sameArticle += d.filter((x) => x.article === w.article).length;
    }
  }
  const kindShare = sameKind / (pool.length * 3);
  if (kindShare < 0.9) errors.push(`${level}: only ${Math.round(kindShare * 100)}% of wrong options are the same kind of word`);
  console.log(`${level}: wrong options same kind ${Math.round(kindShare * 100)}%, nouns with the same article ${Math.round((100 * sameArticle) / (nouns * 3))}%`);
}
const total = Object.values(ALL_WORDS).reduce((n, r) => n + r.length, 0);
if (total < WORDS_MIN) errors.push(`word bank has ${total} words (at least ${WORDS_MIN})`);
const nouns = Object.values(ALL_WORDS).flat().filter((r) => r[1]).length;
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`CONTENT CHECK FAILED: ${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`CONTENT OK: ${total} words (${nouns} nouns), ${Object.values(SEED_QUESTIONS).flat().length} questions`);

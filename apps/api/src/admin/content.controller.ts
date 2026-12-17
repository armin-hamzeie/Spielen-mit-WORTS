import { BadRequestException, Body, Controller, Get, Inject, Post, Query, UseGuards } from '@nestjs/common';
import { and, count, desc, eq, ilike, inArray, or, SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ContentGuard, CurrentUser } from '../auth/auth.guard';
import { parseCsv } from '../common/csv';
import { parse } from '../common/util';
import { DB, Db } from '../db/db';
import { sniffImage } from '../avatars/avatars.controller';
import { ARTICLES, LEVELS, QUESTION_TYPES, questionImages, questions, User, users, words } from '../db/schema';

const QIMG_MAX_BYTES = 200 * 1024;

export const questionSchema = z
  .object({
    type: z.enum(QUESTION_TYPES),
    level: z.enum(LEVELS),
    prompt: z.string().trim().min(1).max(500),
    options: z.array(z.string().trim().min(1).max(300)).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3),
    explanation: z.string().trim().max(1000).nullish(),
    /** PICTURE questions: an uploaded image (/api/qimg/<id>) or a built-in one (/pics/<slug>.svg) */
    image: z
      .string()
      .regex(/^(\/api\/qimg\/[0-9a-f]{32}|\/pics\/[a-z0-9-]+\.svg)$/)
      .nullish(),
    tags: z.array(z.string().max(30)).max(10).default([]),
    active: z.boolean().default(true),
  })
  .refine((q) => q.correctIndex < q.options.length, { message: 'گزینه درست خارج از محدوده است', path: ['correctIndex'] })
  .refine((q) => q.type !== 'PICTURE' || !!q.image, { message: 'برای سؤال تصویری یک عکس بگذارید', path: ['image'] });

export const wordSchema = z.object({
  level: z.enum(LEVELS),
  german: z.string().trim().min(1).max(80),
  article: z.enum(ARTICLES).nullish(),
  plural: z.string().trim().max(80).nullish(),
  persian: z.string().trim().min(1).max(120),
  example: z.string().trim().max(300).nullish(),
  active: z.boolean().default(true),
});

const PAGE = 30;

/**
 * Listing and adding questions and words. Open to the main admin and to content editors;
 * editing and deleting stay in AdminController (main admin only).
 */
@Controller('admin')
@UseGuards(ContentGuard)
export class ContentController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Adds the name of whoever added each row. */
  private async withCreators<T extends { createdBy: string | null }>(rows: T[]) {
    const ids = [...new Set(rows.map((r) => r.createdBy).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (ids.length) {
      const found = await this.db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, ids));
      for (const u of found) names.set(u.id, u.name || 'بی‌نام');
    }
    return rows.map((r) => ({ ...r, createdByName: r.createdBy ? (names.get(r.createdBy) ?? null) : null }));
  }

  // ── questions ──

  @Get('questions')
  async listQuestions(@Query('q') q = '', @Query('level') level = '', @Query('type') type = '', @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const conds: SQL[] = [];
    if (q.trim()) conds.push(ilike(questions.prompt, `%${q.trim()}%`));
    if ((LEVELS as readonly string[]).includes(level)) conds.push(eq(questions.level, level as (typeof LEVELS)[number]));
    if ((QUESTION_TYPES as readonly string[]).includes(type)) conds.push(eq(questions.type, type as (typeof QUESTION_TYPES)[number]));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await this.db.select().from(questions).where(where).orderBy(desc(questions.id)).limit(PAGE).offset((p - 1) * PAGE);
    const [{ c }] = await this.db.select({ c: count() }).from(questions).where(where);
    return { items: await this.withCreators(rows), total: c, page: p, pageSize: PAGE };
  }

  /** Image for a PICTURE question (the phone already shrank it). */
  @Post('question-images')
  async uploadImage(@CurrentUser() user: User, @Body() body: unknown) {
    const { data } = parse(z.object({ data: z.string().min(16).max(Math.ceil((QIMG_MAX_BYTES * 4) / 3) + 8) }), body);
    const buf = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
    const mime = sniffImage(buf);
    if (!mime) throw new BadRequestException({ message: 'فقط عکس JPG، PNG یا WebP', code: 'BAD_IMAGE' });
    if (buf.length > QIMG_MAX_BYTES) throw new BadRequestException({ message: 'حجم عکس زیاد است', code: 'TOO_LARGE' });
    const [row] = await this.db.insert(questionImages).values({ mime, data: buf, createdBy: user.id }).returning({ id: questionImages.id });
    return { image: `/api/qimg/${row.id.replace(/-/g, '')}` };
  }

  @Post('questions')
  async createQuestion(@CurrentUser() user: User, @Body() body: unknown) {
    const [row] = await this.db.insert(questions).values({ ...parse(questionSchema, body), createdBy: user.id }).returning();
    return row;
  }

  /** CSV columns: type,level,prompt,option1,option2,option3,option4,correct(1-4),explanation */
  @Post('questions/import')
  async importQuestions(@CurrentUser() user: User, @Body() body: unknown) {
    const { csv } = parse(z.object({ csv: z.string().min(1).max(2_000_000) }), body);
    const rows = parseCsv(csv);
    const errors: { line: number; message: string }[] = [];
    const ok: (typeof questions.$inferInsert)[] = [];
    rows.forEach((r, i) => {
      if (i === 0 && /type|نوع/i.test(r[0])) return; // header
      const options = r.slice(3, 7).filter(Boolean);
      const res = questionSchema.safeParse({
        type: r[0]?.toUpperCase(),
        level: r[1]?.toUpperCase(),
        prompt: r[2],
        options,
        correctIndex: Number(r[7]) - 1,
        explanation: r[8] || null,
      });
      if (res.success) ok.push({ ...res.data, createdBy: user.id });
      else errors.push({ line: i + 1, message: res.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('، ') });
    });
    if (ok.length) await this.db.insert(questions).values(ok);
    return { imported: ok.length, errors };
  }

  // ── words ──

  @Get('words')
  async listWords(@Query('q') q = '', @Query('level') level = '', @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const conds: SQL[] = [];
    if (q.trim()) conds.push(or(ilike(words.german, `%${q.trim()}%`), ilike(words.persian, `%${q.trim()}%`))!);
    if ((LEVELS as readonly string[]).includes(level)) conds.push(eq(words.level, level as (typeof LEVELS)[number]));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await this.db.select().from(words).where(where).orderBy(desc(words.id)).limit(PAGE).offset((p - 1) * PAGE);
    const [{ c }] = await this.db.select({ c: count() }).from(words).where(where);
    return { items: await this.withCreators(rows), total: c, page: p, pageSize: PAGE };
  }

  @Post('words')
  async createWord(@CurrentUser() user: User, @Body() body: unknown) {
    const d = parse(wordSchema, body);
    const [row] = await this.db
      .insert(words)
      .values({ ...d, createdBy: user.id })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new BadRequestException({ message: 'این لغت در این سطح قبلاً ثبت شده است' });
    return row;
  }

  /** CSV columns: level,german,article(der/die/das or empty),plural,persian,example */
  @Post('words/import')
  async importWords(@CurrentUser() user: User, @Body() body: unknown) {
    const { csv } = parse(z.object({ csv: z.string().min(1).max(2_000_000) }), body);
    const rows = parseCsv(csv);
    const errors: { line: number; message: string }[] = [];
    const ok: (typeof words.$inferInsert)[] = [];
    rows.forEach((r, i) => {
      if (i === 0 && /level|سطح/i.test(r[0])) return;
      const res = wordSchema.safeParse({ level: r[0]?.toUpperCase(), german: r[1], article: r[2]?.toLowerCase() || null, plural: r[3] || null, persian: r[4], example: r[5] || null });
      if (res.success) ok.push({ ...res.data, createdBy: user.id });
      else errors.push({ line: i + 1, message: res.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('، ') });
    });
    let imported = 0;
    if (ok.length) imported = (await this.db.insert(words).values(ok).onConflictDoNothing().returning({ id: words.id })).length;
    return { imported, skipped: ok.length - imported, errors };
  }
}

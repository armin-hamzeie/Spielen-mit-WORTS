import { Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AdminGuard, AuthGuard, CurrentUser } from '../auth/auth.guard';
import { parse } from '../common/util';
import { DB, Db } from '../db/db';
import { announcementReads, announcements, User, users } from '../db/schema';
import { RealtimeService } from '../game/realtime.service';
import { PushService } from '../social/push.service';

const createSchema = z.object({
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(2).max(1500),
});

/**
 * One-time dialogs: release notes and admin announcements. Each one is shown once to every
 * user who already had an account when it was published (not to people who sign up later).
 */
@Controller()
export class AnnouncementsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly rt: RealtimeService,
    private readonly push: PushService,
  ) {}

  @Get('announcements')
  @UseGuards(AuthGuard)
  async pending(@CurrentUser() user: User) {
    const res = await this.db.execute<{ id: number; kind: string; title: string; body: string; created_at: Date }>(sql`
      select a.id, a.kind, a.title, a.body, a.created_at from announcements a
      where a.created_at >= ${user.createdAt}
        and not exists (select 1 from announcement_reads r where r.announcement_id = a.id and r.user_id = ${user.id})
      order by a.id`);
    return res.rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: new Date(r.created_at).toISOString() }));
  }

  @Post('announcements/:id/read')
  @UseGuards(AuthGuard)
  async read(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    await this.db.insert(announcementReads).values({ announcementId: id, userId: user.id }).onConflictDoNothing();
    return { ok: true };
  }

  // ── admin ──

  @Get('admin/announcements')
  @UseGuards(AdminGuard)
  async list() {
    const rows = await this.db.select().from(announcements).orderBy(desc(announcements.id)).limit(50);
    const out = [];
    for (const a of rows) {
      const [{ audience }] = await this.db.select({ audience: count() }).from(users).where(sql`${users.createdAt} <= ${a.createdAt}`);
      const [{ seen }] = await this.db.select({ seen: count() }).from(announcementReads).where(eq(announcementReads.announcementId, a.id));
      out.push({ ...a, audience, seen });
    }
    return out;
  }

  @Post('admin/announcements')
  @UseGuards(AdminGuard)
  async create(@CurrentUser() user: User, @Body() body: unknown) {
    const d = parse(createSchema, body);
    const [row] = await this.db.insert(announcements).values({ ...d, kind: 'ADMIN', createdBy: user.id }).returning();
    // the admin who wrote it has already seen it
    await this.db.insert(announcementReads).values({ announcementId: row.id, userId: user.id }).onConflictDoNothing();
    // people in the app right now see it immediately; everybody else gets a notification
    this.rt.toLobby('announcement:new', { id: row.id });
    const audience = await this.db.select({ id: users.id }).from(users).where(sql`${users.createdAt} <= ${row.createdAt} and ${users.status} <> 'BANNED'`);
    this.push.send(
      audience.map((u) => u.id).filter((id) => id !== user.id),
      { title: `📢 ${row.title}`, body: row.body.length > 120 ? `${row.body.slice(0, 117)}…` : row.body, url: '/', tag: `ann-${row.id}` },
    );
    return row;
  }

  @Delete('admin/announcements/:id')
  @UseGuards(AdminGuard)
  async remove(@Param('id', ParseIntPipe) id: number) {
    const [row] = await this.db.delete(announcements).where(eq(announcements.id, id)).returning({ id: announcements.id });
    if (!row) throw new NotFoundException({ message: 'اطلاعیه پیدا نشد' });
    return { ok: true };
  }
}

import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Inject, NotFoundException, Param, Post, Res, UseGuards } from '@nestjs/common';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import type { Response } from 'express';
import type Redis from 'ioredis';
import { z } from 'zod';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import { REDIS } from '../common/redis';
import { parse } from '../common/util';
import { DB, Db } from '../db/db';
import { avatarImages, questionImages, User } from '../db/schema';

const MAX_BYTES = 300 * 1024;
const KEEP_PER_USER = 3;

/** "photo:<32 hex>" in users.avatar points at a row of avatar_images. */
export const PHOTO_AVATAR = /^photo:([0-9a-f]{32})$/;
export const photoIdToUuid = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

export function sniffImage(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

@Controller()
export class AvatarsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Upload a profile picture (the phone already cropped and shrank it). Returns the avatar id to save in the profile. */
  @Post('me/avatar-photo')
  @UseGuards(AuthGuard)
  async upload(@CurrentUser() user: User, @Body() body: unknown) {
    const { data } = parse(z.object({ data: z.string().min(16).max(Math.ceil((MAX_BYTES * 4) / 3) + 8) }), body);
    const key = `avatarup:${user.id}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 3600);
    if (n > 20) throw new HttpException({ message: 'تعداد آپلود زیاد است. کمی بعد دوباره امتحان کنید.' }, HttpStatus.TOO_MANY_REQUESTS);

    const buf = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
    const mime = sniffImage(buf);
    if (!mime) throw new BadRequestException({ message: 'فقط عکس JPG، PNG یا WebP', code: 'BAD_IMAGE' });
    if (buf.length > MAX_BYTES) throw new BadRequestException({ message: 'حجم عکس زیاد است', code: 'TOO_LARGE' });

    const [row] = await this.db.insert(avatarImages).values({ userId: user.id, mime, data: buf }).returning({ id: avatarImages.id });
    // keep only the latest few uploads, plus the one in use
    const keep = (await this.db.select({ id: avatarImages.id }).from(avatarImages).where(eq(avatarImages.userId, user.id)).orderBy(desc(avatarImages.createdAt)).limit(KEEP_PER_USER)).map((r) => r.id);
    const current = PHOTO_AVATAR.exec(user.avatar)?.[1];
    if (current) keep.push(photoIdToUuid(current));
    await this.db.delete(avatarImages).where(and(eq(avatarImages.userId, user.id), notInArray(avatarImages.id, keep)));
    return { avatar: `photo:${row.id.replace(/-/g, '')}` };
  }

  /** Images of PICTURE questions: public, cached for a year (new upload = new id). */
  @Get('qimg/:id')
  async questionImage(@Param('id') id: string, @Res() res: Response) {
    if (!/^[0-9a-f]{32}$/.test(id)) throw new NotFoundException();
    const [row] = await this.db.select({ mime: questionImages.mime, data: questionImages.data }).from(questionImages).where(eq(questionImages.id, photoIdToUuid(id)));
    if (!row) throw new NotFoundException();
    res.set({ 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    res.send(row.data);
  }

  /** Public, cached for a year: the id changes with every upload. */
  @Get('avatars/:id')
  async image(@Param('id') id: string, @Res() res: Response) {
    if (!/^[0-9a-f]{32}$/.test(id)) throw new NotFoundException();
    const [row] = await this.db.select({ mime: avatarImages.mime, data: avatarImages.data }).from(avatarImages).where(eq(avatarImages.id, photoIdToUuid(id)));
    if (!row) throw new NotFoundException();
    res.set({ 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    res.send(row.data);
  }
}

import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Ip, Patch, Post, Req, Res, HttpException, HttpStatus, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type Redis from 'ioredis';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { REDIS } from '../common/redis';
import { parse } from '../common/util';
import { config } from '../config';
import { AuthedRequest, AuthGuard } from './auth.guard';
import { normalizePhone, SmsService } from './sms.service';
import { SessionsService } from './sessions.service';
import { blockedReason, canEditContent, isAdmin, UsersService } from './users.service';

const phoneSchema = z.object({
  phone: z
    .string()
    .max(30)
    .transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: 'custom', message: 'شماره موبایل نامعتبر است' }), z.NEVER)),
});
const verifySchema = phoneSchema.extend({ code: z.string().regex(/^\d{4}$/) });
const profileSchema = z.object({
  displayName: z.string().trim().min(2).max(24).optional(),
  avatar: z
    .string()
    .regex(/^(?:[a-zA-Z-]+:[a-zA-Z0-9]{1,24}|photo:[0-9a-f]{32})$/)
    .optional(),
});

class TooManyRequestsException extends HttpException {
  constructor(body: object) {
    super(body, HttpStatus.TOO_MANY_REQUESTS);
  }
}

const hash = (s: string) => createHash('sha256').update(s).digest();

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly sms: SmsService,
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
  ) {}

  @Post('request-code')
  @HttpCode(200)
  async requestCode(@Body() body: unknown, @Ip() ip: string) {
    const { phone } = parse(phoneSchema, body);
    const existing = await this.users.byPhone(phone);
    if (existing?.status === 'BANNED') throw new ForbiddenException({ message: 'این حساب مسدود شده است', code: 'BANNED' });

    const ipKey = `otpip:${ip}`;
    const ipCount = await this.redis.incr(ipKey);
    if (ipCount === 1) await this.redis.expire(ipKey, 3600);
    if (ipCount > 20) throw new TooManyRequestsException({ message: 'تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.' });

    const ok = await this.redis.set(`otpwait:${phone}`, '1', 'EX', 60, 'NX');
    if (!ok) {
      const ttl = await this.redis.ttl(`otpwait:${phone}`);
      throw new TooManyRequestsException({ message: `لطفاً ${ttl} ثانیه دیگر دوباره تلاش کنید`, retryAfter: ttl });
    }
    const code = String(randomInt(1000, 10000));
    await this.redis.set(`otp:${phone}`, JSON.stringify({ h: hash(code).toString('hex'), a: 0 }), 'EX', 600);
    try {
      await this.sms.sendLoginCode(phone, code);
    } catch (e) {
      await this.redis.del(`otp:${phone}`, `otpwait:${phone}`);
      throw e;
    }
    return { ok: true, resendIn: 60 };
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { phone, code } = parse(verifySchema, body);
    const raw = await this.redis.get(`otp:${phone}`);
    if (!raw) throw new UnauthorizedException({ message: 'کد منقضی شده است. دوباره درخواست کنید.', code: 'EXPIRED' });
    const otp = JSON.parse(raw) as { h: string; a: number };
    if (otp.a >= 5) {
      await this.redis.del(`otp:${phone}`);
      throw new UnauthorizedException({ message: 'تلاش بیش از حد. دوباره کد بگیرید.', code: 'EXPIRED' });
    }
    if (!timingSafeEqual(Buffer.from(otp.h, 'hex'), hash(code))) {
      otp.a++;
      // Keep the remaining lifetime (no KEEPTTL: it needs Redis 6, local Windows runs Redis 5).
      const ttl = await this.redis.pttl(`otp:${phone}`);
      if (ttl > 0) await this.redis.set(`otp:${phone}`, JSON.stringify(otp), 'PX', ttl);
      throw new UnauthorizedException({ message: 'کد اشتباه است', code: 'WRONG_CODE', attemptsLeft: 5 - otp.a });
    }
    await this.redis.del(`otp:${phone}`, `otpwait:${phone}`);

    const user = await this.users.findOrCreate(phone);
    const blocked = blockedReason(user);
    if (blocked) throw new ForbiddenException({ message: 'دسترسی شما محدود شده است', code: blocked, until: user.suspendedUntil });

    const token = await this.sessions.create(user.id);
    res.cookie(config.sessionCookie, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'lax',
      maxAge: config.sessionTtlSec * 1000,
      path: '/',
    });
    return this.me({ user, isAdmin: isAdmin(user), canEditContent: canEditContent(user) } as AuthedRequest);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@Req() req: AuthedRequest) {
    const u = req.user;
    return {
      id: u.id,
      phone: u.phone,
      friendCode: u.friendCode,
      displayName: u.displayName,
      avatar: u.avatar,
      xp: u.xp,
      gamesPlayed: u.gamesPlayed,
      preferredLevel: u.preferredLevel,
      isAdmin: req.isAdmin,
      isEditor: !req.isAdmin && req.user.isEditor,
      canEditContent: req.canEditContent,
      needsOnboarding: !u.displayName,
    };
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  async profile(@Req() req: AuthedRequest, @Body() body: unknown) {
    const patch = parse(profileSchema, body);
    const photo = patch.avatar?.match(/^photo:([0-9a-f]{32})$/)?.[1];
    if (photo && !(await this.users.ownsPhoto(req.user.id, photo))) throw new BadRequestException({ message: 'عکس پیدا نشد', code: 'BAD_AVATAR' });
    const user = await this.users.update(req.user.id, patch);
    return this.me({ ...req, user } as AuthedRequest);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.sessions.destroy(req.sessionToken);
    res.clearCookie(config.sessionCookie, { path: '/' });
    return { ok: true };
  }
}

import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { config } from '../config';
import { SessionsService } from './sessions.service';
import { blockedReason, canEditContent, isAdmin, UsersService } from './users.service';
import type { User } from '../db/schema';

export type AuthedRequest = Request & {
  user: User;
  isAdmin: boolean;
  /** main admin or content editor: may add questions and words */
  canEditContent: boolean;
  sessionToken: string;
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = req.cookies?.[config.sessionCookie];
    const userId = await this.sessions.resolve(token);
    if (!userId) throw new UnauthorizedException({ message: 'ابتدا وارد شوید', code: 'UNAUTHENTICATED' });
    const user = await this.users.byId(userId);
    if (!user) throw new UnauthorizedException({ message: 'ابتدا وارد شوید', code: 'UNAUTHENTICATED' });
    const blocked = blockedReason(user);
    if (blocked) throw new ForbiddenException({ message: 'دسترسی شما محدود شده است', code: blocked, until: user.suspendedUntil });
    req.user = user;
    req.isAdmin = isAdmin(user);
    req.canEditContent = canEditContent(user);
    req.sessionToken = token;
    return true;
  }
}

@Injectable()
export class AdminGuard extends AuthGuard {
  async canActivate(ctx: ExecutionContext) {
    await super.canActivate(ctx);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.isAdmin) throw new ForbiddenException({ message: 'فقط ادمین', code: 'NOT_ADMIN' });
    return true;
  }
}

/** Main admin or a content editor (adding questions and words only). */
@Injectable()
export class ContentGuard extends AuthGuard {
  async canActivate(ctx: ExecutionContext) {
    await super.canActivate(ctx);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.canEditContent) throw new ForbiddenException({ message: 'فقط ادمین', code: 'NOT_ADMIN' });
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().user);

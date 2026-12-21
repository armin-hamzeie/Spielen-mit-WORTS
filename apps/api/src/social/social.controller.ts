import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard, AuthedRequest, AuthGuard, CurrentUser } from '../auth/auth.guard';
import { parse } from '../common/util';
import type { User } from '../db/schema';
import { ChatService, MAX_MESSAGE } from './chat.service';
import { FriendsService } from './friends.service';
import { PushService } from './push.service';

const cursorSchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  after: z.coerce.number().int().min(0).optional(),
});
const sendSchema = z.object({ body: z.string().min(1).max(MAX_MESSAGE * 2), clientId: z.string().regex(/^[\w-]{6,64}$/).optional() });

@Controller()
@UseGuards(AuthGuard)
export class SocialController {
  constructor(
    private readonly friends: FriendsService,
    private readonly chat: ChatService,
    private readonly push: PushService,
  ) {}

  // ── friends ──

  @Get('friends')
  list(@CurrentUser() user: User) {
    return this.friends.list(user.id);
  }

  @Post('friends')
  add(@CurrentUser() user: User, @Body() body: unknown) {
    const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/) }), body);
    return this.friends.add(user, code);
  }

  @Get('friends/requests')
  requests(@CurrentUser() user: User) {
    return this.friends.incoming(user.id);
  }

  @Post('friends/requests')
  @HttpCode(200)
  sendRequest(@CurrentUser() user: User, @Body() body: unknown) {
    const { userId } = parse(z.object({ userId: z.string().uuid() }), body);
    return this.friends.request(user, userId);
  }

  @Post('friends/requests/:id/:answer')
  @HttpCode(200)
  answerRequest(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Param('answer') answer: string) {
    if (answer !== 'accept' && answer !== 'decline') throw new NotFoundException();
    return this.friends.answer(user, id, answer === 'accept');
  }

  @Post('friends/relations')
  @HttpCode(200)
  relations(@CurrentUser() user: User, @Body() body: unknown) {
    const { userIds } = parse(z.object({ userIds: z.array(z.string().uuid()).max(10) }), body);
    return this.friends.relations(user.id, userIds);
  }

  @Delete('friends/:id')
  remove(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.friends.remove(user.id, id);
  }

  @Post('friends/:id/chat')
  @HttpCode(200)
  openChat(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.friends.openChat(user.id, id);
  }

  @Post('rooms/:id/invite')
  @HttpCode(200)
  invite(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { userIds } = parse(z.object({ userIds: z.array(z.string().uuid()).min(1).max(10) }), body);
    return this.friends.invite(user, id, userIds);
  }

  // ── chats ──

  @Get('chats')
  chats(@CurrentUser() user: User) {
    return this.chat.list(user.id);
  }

  @Get('chats/unread')
  async unread(@CurrentUser() user: User) {
    return { unread: await this.chat.unreadTotal(user.id) };
  }

  @Get('chats/room/:roomId')
  async roomChat(@Req() req: AuthedRequest, @Param('roomId', ParseUUIDPipe) roomId: string) {
    const id = await this.chat.roomConversationId(roomId);
    if (!id) return null;
    return this.chat.detail(id, req.user.id, req.isAdmin);
  }

  @Get('chats/:id')
  detail(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.detail(id, req.user.id, req.isAdmin);
  }

  /** removes the chat from my own list (only for me) */
  @Delete('chats/:id')
  clear(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.clearForMe(user.id, id);
  }

  @Get('chats/:id/messages')
  messages(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Query() q: unknown) {
    return this.chat.messagesFor(id, req.user.id, req.isAdmin, parse(cursorSchema, q));
  }

  /** REST fallback for sending (the app normally sends over the socket). */
  @Post('chats/:id/messages')
  send(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const d = parse(sendSchema, body);
    return this.chat.send(req.user, req.isAdmin, id, d.body, d.clientId);
  }

  @Post('chats/:id/read')
  @HttpCode(200)
  read(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { messageId } = parse(z.object({ messageId: z.number().int().min(0) }), body);
    return this.chat.markRead(user.id, id, messageId);
  }

  // ── push notifications ──

  @Get('push/key')
  async key(@CurrentUser() user: User) {
    return { publicKey: this.push.publicKey, subscribed: await this.push.hasSubscription(user.id) };
  }

  @Post('push/subscribe')
  @HttpCode(200)
  async subscribe(@CurrentUser() user: User, @Body() body: unknown) {
    const d = parse(
      z.object({
        endpoint: z.string().url().max(1000).startsWith('https://'),
        keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
      }),
      body,
    );
    await this.push.subscribe(user.id, { endpoint: d.endpoint, p256dh: d.keys.p256dh, auth: d.keys.auth });
    return { ok: true };
  }

  @Post('push/unsubscribe')
  @HttpCode(200)
  async unsubscribe(@Body() body: unknown) {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(1000) }), body);
    await this.push.unsubscribe(endpoint);
    return { ok: true };
  }
}

@Controller('admin/chats')
@UseGuards(AdminGuard)
export class AdminChatsController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  list(@Query() q: unknown) {
    const d = parse(
      z.object({ kind: z.enum(['ROOM', 'DIRECT']).optional(), q: z.string().max(60).optional(), page: z.coerce.number().int().min(1).default(1) }),
      q,
    );
    return this.chat.adminList(d);
  }

  @Get(':id')
  detail(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.detail(id, req.user.id, true);
  }

  @Delete(':id')
  removeChat(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.adminDeleteConversation(id);
  }

  @Delete('messages/:id')
  remove(@Param('id') id: string) {
    const { n } = parse(z.object({ n: z.coerce.number().int().positive() }), { n: id });
    return this.chat.adminDelete(n);
  }
}
